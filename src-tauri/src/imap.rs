//! Gmail over IMAP/SMTP with an app password. Mirrors the Gmail REST commands in `gmail.rs`.
//!
//! Threads use Gmail's `X-GM-THRID` extension, search uses `X-GM-RAW` (same syntax as the Gmail
//! search box) and archiving toggles the `\Inbox` label, so the frontend contract stays the same.

use crate::auth::{self, AuthState, Provider};
use crate::gmail::{Message, Outgoing, ThreadSummary};
use async_imap::types::NameAttribute;
use base64::{Engine, engine::general_purpose::STANDARD};
use futures::{FutureExt, TryStreamExt, future::BoxFuture};
use imap_proto::{AttributeValue, Response};
use mail_parser::MimeHeaders;
use std::{collections::HashMap, sync::Arc};
use tauri::{AppHandle, State};
use tokio::{net::TcpStream, sync::Mutex};
use tokio_rustls::{TlsConnector, client::TlsStream, rustls};

const IMAP_HOST: &str = "imap.gmail.com";
const SMTP_HOST: &str = "smtp.gmail.com";
const PAGE: usize = 30;

type Sess = async_imap::Session<TlsStream<TcpStream>>;

struct Conn {
    sess: Sess,
    all_mail: String,
    trash: String,
}

#[derive(Default)]
pub struct ImapState {
    conns: Mutex<HashMap<String, Arc<Mutex<Conn>>>>,
}

pub async fn forget(st: &ImapState, email: &str) {
    st.conns.lock().await.remove(email);
}

// ---------- connection ----------

/// Google shows app passwords as "abcd efgh ijkl mnop"; accept it with or without spaces.
pub fn normalize_password(raw: &str) -> String {
    raw.chars().filter(|c| !c.is_whitespace()).collect()
}

fn tls_config() -> rustls::ClientConfig {
    let mut roots = rustls::RootCertStore::empty();
    roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    rustls::ClientConfig::builder_with_provider(Arc::new(rustls::crypto::aws_lc_rs::default_provider()))
        .with_safe_default_protocol_versions()
        .expect("protocol versions")
        .with_root_certificates(roots)
        .with_no_client_auth()
}

fn friendly(e: impl std::fmt::Display) -> String {
    format!("Falha na conexão com o Gmail: {e}")
}

async fn connect(email: &str, password: &str) -> Result<Conn, String> {
    let tcp = tokio::time::timeout(std::time::Duration::from_secs(15), TcpStream::connect((IMAP_HOST, 993)))
        .await
        .map_err(|_| "Tempo esgotado ao conectar no Gmail. Verifique sua internet.".to_string())?
        .map_err(friendly)?;
    let name = rustls::pki_types::ServerName::try_from(IMAP_HOST).map_err(friendly)?;
    let tls = TlsConnector::from(Arc::new(tls_config())).connect(name, tcp).await.map_err(friendly)?;
    let mut client = async_imap::Client::new(tls);
    client.read_response().await.map_err(friendly)?;
    let mut sess = client.login(email, password).await.map_err(|(e, _)| match e {
        async_imap::error::Error::No(_) | async_imap::error::Error::Bad(_) => "Senha de app recusada pelo Google.".to_string(),
        other => friendly(other),
    })?;
    // Folder names are localized ("[Gmail]/Todos os e-mails"), so find them by SPECIAL-USE attributes.
    let (mut all_mail, mut trash) = (String::new(), String::new());
    {
        let names: Vec<_> = sess.list(None, Some("*")).await.map_err(friendly)?.try_collect().await.map_err(friendly)?;
        for n in &names {
            for a in n.attributes() {
                match a {
                    NameAttribute::All => all_mail = n.name().to_string(),
                    NameAttribute::Trash => trash = n.name().to_string(),
                    _ => {}
                }
            }
        }
    }
    if all_mail.is_empty() || trash.is_empty() {
        return Err("Não encontrei as pastas do Gmail. Confirme que o IMAP está ativo nas configurações do Gmail.".into());
    }
    Ok(Conn { sess, all_mail, trash })
}

/// Runs `f` on the cached session for `email`, reconnecting once if the session went stale.
async fn with_conn<T: Send>(
    app: &AppHandle,
    auth: &AuthState,
    st: &ImapState,
    email: &str,
    f: impl for<'a> Fn(&'a mut Conn) -> BoxFuture<'a, Result<T, String>>,
) -> Result<T, String> {
    for attempt in 0..2 {
        let cached = st.conns.lock().await.get(email).cloned();
        let conn = match cached {
            Some(c) => c,
            None => {
                let _ = app;
                let password = auth::secret(auth, email)?;
                let c = match connect(email, &password).await {
                    Ok(c) => c,
                    Err(e) if e.starts_with("Senha de app recusada") => return Err("reauth".into()),
                    Err(e) => return Err(e),
                };
                let c = Arc::new(Mutex::new(c));
                st.conns.lock().await.insert(email.to_string(), c.clone());
                c
            }
        };
        let mut guard = conn.lock().await;
        match f(&mut guard).await {
            Ok(v) => return Ok(v),
            Err(e) if attempt == 0 && e.starts_with("imap:") => {
                drop(guard);
                st.conns.lock().await.remove(email);
            }
            Err(e) => return Err(e.trim_start_matches("imap:").trim().to_string()),
        }
    }
    Err("Conexão com o Gmail perdida.".into())
}

/// IMAP-level failures are tagged so `with_conn` can retry them on a fresh connection.
fn ie(e: impl std::fmt::Display) -> String {
    format!("imap: {e}")
}

/// A FETCH result with just the attributes we use.
#[derive(Default)]
struct Row {
    uid: u32,
    thrid: u64,
    seen: bool,
    header: Vec<u8>,
    body: Vec<u8>,
}

/// Sends a raw command and gathers the FETCH rows. The high-level client does not expose `X-GM-THRID`.
async fn raw_fetch(sess: &mut Sess, command: &str) -> Result<Vec<Row>, String> {
    let tag = sess.run_command(command).await.map_err(ie)?;
    let mut rows = vec![];
    loop {
        let Some(resp) = sess.read_response().await.map_err(ie)? else { return Err(ie("conexão encerrada")) };
        match resp.parsed() {
            Response::Fetch(_, attrs) => {
                let mut r = Row::default();
                for a in attrs {
                    match a {
                        AttributeValue::Uid(u) => r.uid = *u,
                        AttributeValue::GmailThrId(t) => r.thrid = *t,
                        AttributeValue::Flags(f) => r.seen = f.iter().any(|x| x.eq_ignore_ascii_case("\\Seen")),
                        AttributeValue::BodySection { data: Some(d), section, .. } => {
                            // HEADER.FIELDS comes back as a section; BODY[] has no section path.
                            if section.is_none() { r.body = d.to_vec() } else { r.header = d.to_vec() }
                        }
                        AttributeValue::Rfc822(Some(d)) => r.body = d.to_vec(),
                        _ => {}
                    }
                }
                rows.push(r);
            }
            Response::Done { tag: t, status, .. } if *t == tag => {
                return match status {
                    imap_proto::Status::Ok => Ok(rows),
                    other => Err(format!("O Gmail recusou o comando ({other:?}).")),
                };
            }
            _ => {}
        }
    }
}

fn uid_set(uids: &[u32]) -> String {
    uids.iter().map(u32::to_string).collect::<Vec<_>>().join(",")
}

fn quote(s: &str) -> String {
    format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))
}

// ---------- parsing ----------

fn fmt_addrs(a: Option<&mail_parser::Address>) -> String {
    let Some(a) = a else { return String::new() };
    a.iter()
        .map(|x| match (x.name(), x.address()) {
            (Some(n), Some(ad)) if !n.is_empty() => format!("{n} <{ad}>"),
            (_, Some(ad)) => ad.to_string(),
            (Some(n), None) => n.to_string(),
            _ => String::new(),
        })
        .collect::<Vec<_>>()
        .join(", ")
}

fn millis(m: &mail_parser::Message) -> i64 {
    m.date().map(|d| d.to_timestamp() * 1000).unwrap_or(0)
}

fn summary(account: &str, id: String, row: &Row) -> Option<ThreadSummary> {
    let m = mail_parser::MessageParser::default().parse(&row.header)?;
    Some(ThreadSummary {
        id,
        account: account.to_string(),
        from: fmt_addrs(m.from()),
        subject: m.subject().unwrap_or("").to_string(),
        snippet: String::new(),
        date: millis(&m),
        unread: !row.seen,
    })
}

fn header_text(m: &mail_parser::Message, name: &str) -> String {
    m.header_raw(name).map(|v| v.trim().to_string()).unwrap_or_default()
}

fn to_message(row: &Row) -> Option<Message> {
    let m = mail_parser::MessageParser::default().parse(&row.body)?;
    let mut html = m.body_html(0).map(|h| h.into_owned());
    if let Some(h) = html.as_mut() {
        if h.contains("cid:") {
            for part in m.attachments() {
                let (Some(cid), Some(ct)) = (part.content_id(), part.content_type()) else { continue };
                let bytes = part.contents();
                if bytes.len() > 3_000_000 { continue; }
                let mime = format!("{}/{}", ct.ctype(), ct.subtype().unwrap_or("octet-stream"));
                let cid = cid.trim_start_matches('<').trim_end_matches('>');
                *h = h.replace(&format!("cid:{cid}"), &format!("data:{mime};base64,{}", STANDARD.encode(bytes)));
            }
        }
    }
    let lu = header_text(&m, "List-Unsubscribe");
    Some(Message {
        id: row.uid.to_string(),
        from: fmt_addrs(m.from()),
        to: fmt_addrs(m.to()),
        cc: fmt_addrs(m.cc()),
        subject: m.subject().unwrap_or("").to_string(),
        date: millis(&m),
        message_id: m.message_id().map(|i| format!("<{i}>")).unwrap_or_default(),
        references: header_text(&m, "References"),
        html,
        text: m.body_text(0).map(|t| t.into_owned()),
        unread: !row.seen,
        list_unsubscribe: if lu.is_empty() { None } else { Some(lu) },
        list_unsubscribe_post: header_text(&m, "List-Unsubscribe-Post").to_ascii_lowercase().contains("one-click"),
    })
}

// ---------- commands (called from gmail.rs) ----------

/// One page of the inbox (or of a search) for an IMAP account. The page token is the lowest UID seen.
pub async fn list_page(app: &AppHandle, auth: &AuthState, st: &ImapState, email: &str, token: Option<String>, query: Option<String>) -> Result<(Vec<ThreadSummary>, Option<String>), String> {
    let query = query.unwrap_or_default();
    let below: Option<u32> = token.and_then(|t| t.parse().ok());
    with_conn(app, auth, st, email, |c| {
        let (query, email) = (query.clone(), email.to_string());
        async move {
            let searching = !query.is_empty();
            let mailbox = if searching { c.all_mail.clone() } else { "INBOX".to_string() };
            c.sess.select(&mailbox).await.map_err(ie)?;
            let crit = if searching { format!("X-GM-RAW {}", quote(&query)) } else { "ALL".to_string() };
            let mut uids: Vec<u32> = c.sess.uid_search(crit).await.map_err(ie)?.into_iter().collect();
            uids.sort_unstable_by(|a, b| b.cmp(a));
            if let Some(b) = below { uids.retain(|u| *u < b); }
            let more = uids.len() > PAGE;
            uids.truncate(PAGE);
            if uids.is_empty() { return Ok((vec![], None)); }
            let next = if more { uids.last().map(u32::to_string) } else { None };
            let rows = raw_fetch(&mut c.sess, &format!(
                "UID FETCH {} (UID X-GM-THRID FLAGS BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])", uid_set(&uids)
            )).await?;
            // One row per thread: keep the newest message of each.
            let mut seen = std::collections::HashSet::new();
            let mut rows = rows;
            rows.sort_unstable_by(|a, b| b.uid.cmp(&a.uid));
            let threads = rows
                .iter()
                .filter(|r| seen.insert(r.thrid))
                .filter_map(|r| summary(&email, r.thrid.to_string(), r))
                .collect();
            Ok((threads, next))
        }
        .boxed()
    })
    .await
}

fn thread_id(id: &str) -> Result<u64, String> {
    id.parse().map_err(|_| "id de conversa inválido".to_string())
}

pub async fn get_thread(app: &AppHandle, auth: &AuthState, st: &ImapState, email: &str, id: &str) -> Result<Vec<Message>, String> {
    let thrid = thread_id(id)?;
    with_conn(app, auth, st, email, |c| {
        async move {
            c.sess.select(&c.all_mail).await.map_err(ie)?;
            let mut uids: Vec<u32> = c.sess.uid_search(format!("X-GM-THRID {thrid}")).await.map_err(ie)?.into_iter().collect();
            uids.sort_unstable();
            if uids.is_empty() { return Ok(vec![]); }
            let rows = raw_fetch(&mut c.sess, &format!("UID FETCH {} (UID FLAGS BODY.PEEK[])", uid_set(&uids))).await?;
            let mut msgs: Vec<Message> = rows.iter().filter_map(to_message).collect();
            msgs.sort_by_key(|m| m.date);
            Ok(msgs)
        }
        .boxed()
    })
    .await
}

/// Collects the UIDs of a thread in `mailbox`.
async fn thread_uids(sess: &mut Sess, mailbox: &str, thrid: u64) -> Result<Vec<u32>, String> {
    sess.select(mailbox).await.map_err(ie)?;
    let mut v: Vec<u32> = sess.uid_search(format!("X-GM-THRID {thrid}")).await.map_err(ie)?.into_iter().collect();
    v.sort_unstable();
    Ok(v)
}

async fn store(sess: &mut Sess, set: &str, what: &str) -> Result<(), String> {
    let _: Vec<_> = sess.uid_store(set, what).await.map_err(ie)?.try_collect().await.map_err(ie)?;
    Ok(())
}

pub async fn modify_thread(app: &AppHandle, auth: &AuthState, st: &ImapState, email: &str, id: &str, action: &str) -> Result<(), String> {
    let thrid = thread_id(id)?;
    let action = action.to_string();
    with_conn(app, auth, st, email, |c| {
        let action = action.clone();
        async move {
            let (all, trash) = (c.all_mail.clone(), c.trash.clone());
            // Restoring from the trash is the only action whose messages are not in All Mail.
            let from = if action == "untrash" { &trash } else { &all };
            let uids = thread_uids(&mut c.sess, from, thrid).await?;
            if uids.is_empty() { return Ok(()); }
            let set = uid_set(&uids);
            match action.as_str() {
                "read" => store(&mut c.sess, &set, "+FLAGS.SILENT (\\Seen)").await?,
                "unread" => store(&mut c.sess, &set, "-FLAGS.SILENT (\\Seen)").await?,
                "archive" => store(&mut c.sess, &set, "-X-GM-LABELS.SILENT (\\Inbox)").await?,
                "unarchive" => store(&mut c.sess, &set, "+X-GM-LABELS.SILENT (\\Inbox)").await?,
                "trash" => c.sess.uid_mv(&set, &trash).await.map_err(ie)?,
                "untrash" => c.sess.uid_mv(&set, "INBOX").await.map_err(ie)?,
                other => return Err(format!("ação desconhecida: {other}")),
            }
            Ok(())
        }
        .boxed()
    })
    .await
}

pub async fn trash_from_sender(app: &AppHandle, auth: &AuthState, st: &ImapState, email: &str, sender: &str) -> Result<usize, String> {
    let sender = sender.to_string();
    with_conn(app, auth, st, email, |c| {
        let sender = sender.clone();
        async move {
            c.sess.select(&c.all_mail).await.map_err(ie)?;
            let uids: Vec<u32> = c.sess.uid_search(format!("X-GM-RAW {}", quote(&format!("from:{sender}")))).await.map_err(ie)?.into_iter().collect();
            if uids.is_empty() { return Ok(0); }
            let trash = c.trash.clone();
            for chunk in uids.chunks(500) {
                c.sess.uid_mv(uid_set(chunk), &trash).await.map_err(ie)?;
            }
            Ok(uids.len())
        }
        .boxed()
    })
    .await
}

// ---------- sending ----------

/// Extracts the bare address from `Name <a@b.c>` or `a@b.c`.
fn bare_address(s: &str) -> &str {
    match (s.rfind('<'), s.rfind('>')) {
        (Some(a), Some(b)) if a < b => s[a + 1..b].trim(),
        _ => s.trim(),
    }
}

pub async fn send_message(auth: &AuthState, msg: &Outgoing, raw: String) -> Result<(), String> {
    use lettre::{AsyncSmtpTransport, AsyncTransport, Tokio1Executor, address::Envelope, transport::smtp::authentication::Credentials};
    let password = auth::secret(auth, &msg.account)?;
    let parse = |s: &str| bare_address(s).parse::<lettre::Address>().map_err(|_| format!("Endereço inválido: {s}"));
    let from = parse(&msg.account)?;
    let mut to = vec![];
    for part in msg.to.split(',').chain(msg.cc.as_deref().unwrap_or("").split(',')) {
        if !part.trim().is_empty() { to.push(parse(part)?); }
    }
    let envelope = Envelope::new(Some(from), to).map_err(|e| e.to_string())?;
    let mailer = AsyncSmtpTransport::<Tokio1Executor>::relay(SMTP_HOST)
        .map_err(|e| e.to_string())?
        .credentials(Credentials::new(msg.account.clone(), password))
        .build();
    mailer.send_raw(&envelope, raw.as_bytes()).await.map_err(|e| format!("Não foi possível enviar: {e}"))?;
    Ok(())
}

// ---------- adding an account ----------

/// Validates the app password with a real login, then stores it and registers the account.
#[tauri::command]
pub async fn add_imap_account(app: AppHandle, auth: State<'_, AuthState>, st: State<'_, ImapState>, email: String, app_password: String) -> Result<String, String> {
    let email = email.trim().to_lowercase();
    if !email.contains('@') { return Err("Informe um email válido.".into()); }
    let password = normalize_password(&app_password);
    if password.len() < 8 { return Err("Senha de app inválida.".into()); }
    let conn = connect(&email, &password).await?;
    auth::set_secret(&auth, &email, &password)?;
    auth::register(&app, &email, Provider::Imap)?;
    st.conns.lock().await.insert(email.clone(), Arc::new(Mutex::new(conn)));
    Ok(email)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_password_spaces_are_removed() {
        assert_eq!(normalize_password("abcd efgh ijkl mnop"), "abcdefghijklmnop");
        assert_eq!(normalize_password(" abcd\tefgh\n"), "abcdefgh");
    }

    #[test]
    fn bare_address_handles_display_names() {
        assert_eq!(bare_address("Ana <ana@x.com>"), "ana@x.com");
        assert_eq!(bare_address(" ana@x.com "), "ana@x.com");
    }

    #[test]
    fn quote_escapes() {
        assert_eq!(quote("a\"b\\c"), "\"a\\\"b\\\\c\"");
    }
}
