//! Thin Gmail REST client exposed as Tauri commands.

use crate::auth::{self, AuthState, Provider};
use crate::imap::{self, ImapState};
use base64::{Engine, engine::general_purpose::{STANDARD, URL_SAFE, URL_SAFE_NO_PAD}};
use futures::future::join_all;
use std::collections::HashMap;
use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, State};

const API: &str = "https://gmail.googleapis.com/gmail/v1/users/me";

#[derive(Serialize, Clone)]
pub struct ThreadSummary {
    pub(crate) id: String,
    pub(crate) account: String,
    pub(crate) from: String,
    pub(crate) subject: String,
    pub(crate) snippet: String,
    pub(crate) date: i64,
    pub(crate) unread: bool,
}

#[derive(Serialize)]
pub struct Message {
    pub(crate) id: String,
    pub(crate) from: String,
    pub(crate) to: String,
    pub(crate) cc: String,
    pub(crate) subject: String,
    pub(crate) date: i64,
    pub(crate) message_id: String,
    pub(crate) references: String,
    pub(crate) html: Option<String>,
    pub(crate) text: Option<String>,
    pub(crate) unread: bool,
    pub(crate) list_unsubscribe: Option<String>,
    pub(crate) list_unsubscribe_post: bool,
}

#[derive(Serialize)]
pub struct Page {
    threads: Vec<ThreadSummary>,
    /// Per-account token of the next page; accounts without an entry are exhausted.
    next: HashMap<String, String>,
}

async fn get(app: &AppHandle, st: &AuthState, email: &str, path: &str, query: &[(&str, &str)]) -> Result<Value, String> {
    let tok = auth::access_token(app, st, email).await?;
    let mut wait = 1;
    loop {
        let res = reqwest::Client::new()
            .get(format!("{API}/{path}"))
            .query(query)
            .bearer_auth(&tok)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        // Gmail answers rate/quota limits with 429 or 403; back off and retry a few times.
        let limited = res.status() == 429 || res.status() == 403;
        if limited && wait <= 8 {
            let status = res.status();
            let body = res.text().await.unwrap_or_default();
            if status == 429 || body.contains("uota") || body.contains("ate limit") {
                tokio::time::sleep(std::time::Duration::from_secs(wait)).await;
                wait *= 2;
                continue;
            }
            return Err(format!("Gmail 403 Forbidden: {body}"));
        }
        return check(res).await;
    }
}

async fn post(app: &AppHandle, st: &AuthState, email: &str, path: &str, body: Value) -> Result<Value, String> {
    let tok = auth::access_token(app, st, email).await?;
    let res = reqwest::Client::new()
        .post(format!("{API}/{path}"))
        .bearer_auth(tok)
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    check(res).await
}

async fn check(res: reqwest::Response) -> Result<Value, String> {
    if !res.status().is_success() {
        return Err(format!("Gmail {}: {}", res.status(), res.text().await.unwrap_or_default()));
    }
    res.json().await.map_err(|e| e.to_string())
}

fn header(msg: &Value, name: &str) -> String {
    msg["payload"]["headers"]
        .as_array()
        .and_then(|hs| hs.iter().find(|h| h["name"].as_str().is_some_and(|n| n.eq_ignore_ascii_case(name))))
        .and_then(|h| h["value"].as_str())
        .unwrap_or("")
        .to_string()
}

fn has_label(msg: &Value, label: &str) -> bool {
    msg["labelIds"].as_array().is_some_and(|l| l.iter().any(|x| x == label))
}

fn date_of(msg: &Value) -> i64 {
    msg["internalDate"].as_str().and_then(|s| s.parse().ok()).unwrap_or(0)
}

async fn thread_summary(app: &AppHandle, st: &AuthState, email: &str, id: &str) -> Option<ThreadSummary> {
    let t = get(app, st, email, &format!("threads/{id}"), &[
        ("format", "metadata"), ("metadataHeaders", "From"), ("metadataHeaders", "Subject"),
    ]).await.ok()?;
    let msgs = t["messages"].as_array()?;
    let last = msgs.last()?;
    Some(ThreadSummary {
        id: id.to_string(),
        account: email.to_string(),
        from: header(last, "From"),
        subject: header(&msgs[0], "Subject"),
        snippet: last["snippet"].as_str().unwrap_or("").to_string(),
        date: date_of(last),
        unread: msgs.iter().any(|m| has_label(m, "UNREAD")),
    })
}

/// One page (30 threads per account) of the inbox, or of a search when `query` is set.
#[tauri::command]
pub async fn list_page(app: AppHandle, st: State<'_, AuthState>, im: State<'_, ImapState>, accounts: Vec<String>, tokens: HashMap<String, String>, query: Option<String>) -> Result<Page, String> {
    let st: &AuthState = &st;
    let im: &ImapState = &im;
    let per_account = join_all(accounts.iter().map(|email| {
        let app = app.clone();
        let query = query.clone();
        let token = tokens.get(email).cloned();
        async move {
            if auth::provider_of(&app, email) == Provider::Imap {
                let (v, n) = imap::list_page(&app, st, im, email, token, query).await?;
                return Ok::<_, String>((email.clone(), v, n));
            }
            let mut q: Vec<(&str, &str)> = vec![("maxResults", "30")];
            let search = query.unwrap_or_default();
            if search.is_empty() { q.push(("labelIds", "INBOX")); } else { q.push(("q", search.as_str())); }
            if let Some(t) = token.as_deref() { q.push(("pageToken", t)); }
            let list = get(&app, st, email, "threads", &q).await?;
            let ids: Vec<String> = list["threads"].as_array().map(|a| a.iter().filter_map(|t| t["id"].as_str().map(String::from)).collect()).unwrap_or_default();
            let next = list["nextPageToken"].as_str().map(String::from);
            let mut sums: Vec<Option<ThreadSummary>> = vec![];
            for chunk in ids.chunks(5) {
                sums.extend(join_all(chunk.iter().map(|id| thread_summary(&app, st, email, id))).await);
            }
            Ok::<_, String>((email.clone(), sums.into_iter().flatten().collect::<Vec<_>>(), next))
        }
    })).await;
    let mut all = vec![];
    let mut next = HashMap::new();
    let mut first_err = None;
    let mut any_ok = false;
    for r in per_account {
        match r {
            Ok((email, v, n)) => { any_ok = true; all.extend(v); if let Some(n) = n { next.insert(email, n); } }
            Err(e) => first_err = first_err.or(Some(e)),
        }
    }
    if !any_ok { if let Some(e) = first_err { return Err(e); } }
    all.sort_by(|a, b| b.date.cmp(&a.date));
    Ok(Page { threads: all, next })
}

fn decode(data: &str) -> Option<String> {
    let bytes = URL_SAFE_NO_PAD.decode(data.trim_end_matches('=')).ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

fn find_body(part: &Value, mime: &str) -> Option<String> {
    if part["mimeType"] == mime {
        if let Some(d) = part["body"]["data"].as_str() { return decode(d); }
    }
    part["parts"].as_array()?.iter().find_map(|p| find_body(p, mime))
}

/// Collects inline image parts (Content-ID) as (cid, mime, attachment id | inline data).
fn inline_parts(part: &Value, out: &mut Vec<(String, String, Option<String>, Option<String>)>) {
    let mime = part["mimeType"].as_str().unwrap_or("");
    if mime.starts_with("image/") {
        let cid = header(part, "Content-ID");
        let cid = cid.trim().trim_start_matches('<').trim_end_matches('>').to_string();
        if !cid.is_empty() {
            out.push((cid, mime.to_string(), part["body"]["attachmentId"].as_str().map(String::from), part["body"]["data"].as_str().map(String::from)));
        }
    }
    if let Some(ps) = part["parts"].as_array() { for p in ps { inline_parts(p, out); } }
}

async fn inline_html(app: &AppHandle, st: &AuthState, account: &str, msg: &Value, html: Option<String>) -> Option<String> {
    let mut html = html?;
    if !html.contains("cid:") { return Some(html); }
    let mut parts = vec![];
    inline_parts(&msg["payload"], &mut parts);
    let id = msg["id"].as_str().unwrap_or("");
    let urls = join_all(parts.iter().map(|(cid, mime, att, data)| async move {
        let b64 = match (att, data) {
            (Some(a), _) => {
                let r = get(app, st, account, &format!("messages/{id}/attachments/{a}"), &[]).await.ok()?;
                r["data"].as_str()?.to_string()
            }
            (None, Some(d)) => d.clone(),
            _ => return None,
        };
        let bytes = URL_SAFE_NO_PAD.decode(b64.trim_end_matches('=')).ok()?;
        if bytes.len() > 3_000_000 { return None; }
        Some((cid.clone(), format!("data:{mime};base64,{}", STANDARD.encode(bytes))))
    })).await;
    for (cid, url) in urls.into_iter().flatten() { html = html.replace(&format!("cid:{cid}"), &url); }
    Some(html)
}

#[tauri::command]
pub async fn get_thread(app: AppHandle, st: State<'_, AuthState>, im: State<'_, ImapState>, account: String, id: String) -> Result<Vec<Message>, String> {
    if auth::provider_of(&app, &account) == Provider::Imap { return imap::get_thread(&app, &st, &im, &account, &id).await; }
    let t = get(&app, &st, &account, &format!("threads/{id}"), &[("format", "full")]).await?;
    let raw = t["messages"].as_array().cloned().unwrap_or_default();
    let mut out = Vec::with_capacity(raw.len());
    for m in &raw {
        let lu = header(m, "List-Unsubscribe");
        out.push(Message {
            id: m["id"].as_str().unwrap_or("").into(),
            from: header(m, "From"),
            to: header(m, "To"),
            cc: header(m, "Cc"),
            subject: header(m, "Subject"),
            date: date_of(m),
            message_id: header(m, "Message-ID"),
            references: header(m, "References"),
            html: inline_html(&app, &st, &account, m, find_body(&m["payload"], "text/html")).await,
            text: find_body(&m["payload"], "text/plain"),
            unread: has_label(m, "UNREAD"),
            list_unsubscribe: if lu.is_empty() { None } else { Some(lu) },
            list_unsubscribe_post: header(m, "List-Unsubscribe-Post").to_ascii_lowercase().contains("one-click"),
        });
    }
    Ok(out)
}

/// Unsubscribes using the List-Unsubscribe header: RFC 8058 one-click POST, else a mailto
/// message, else returns the https URL for the frontend to open in the browser.
#[tauri::command]
pub async fn unsubscribe(app: AppHandle, st: State<'_, AuthState>, im: State<'_, ImapState>, account: String, header_value: String, one_click: bool) -> Result<String, String> {
    let targets: Vec<String> = header_value
        .split(',')
        .filter_map(|p| { let p = p.trim(); p.strip_prefix('<').and_then(|p| p.strip_suffix('>')).map(|p| p.trim().to_string()) })
        .collect();
    let https = targets.iter().find(|t| t.to_ascii_lowercase().starts_with("https://"));
    let mailto = targets.iter().find(|t| t.to_ascii_lowercase().starts_with("mailto:"));
    if let (Some(url), true) = (https, one_click) {
        let res = reqwest::Client::new()
            .post(url)
            .form(&[("List-Unsubscribe", "One-Click")])
            .send()
            .await
            .map_err(|e| e.to_string())?;
        if res.status().is_success() { return Ok("done".into()); }
    }
    if let Some(m) = mailto {
        let u = url::Url::parse(m).map_err(|e| e.to_string())?;
        let to = u.path().to_string();
        let subject = u.query_pairs().find(|(k, _)| k.eq_ignore_ascii_case("subject")).map(|(_, v)| v.into_owned()).unwrap_or_else(|| "unsubscribe".into());
        let body = u.query_pairs().find(|(k, _)| k.eq_ignore_ascii_case("body")).map(|(_, v)| v.into_owned()).unwrap_or_else(|| "unsubscribe".into());
        if to.is_empty() { return Err("mailto inválido".into()); }
        send_message(app, st, im, Outgoing { account, to, cc: None, subject, body, thread_id: None, in_reply_to: None, references: None }).await?;
        return Ok("done".into());
    }
    match https {
        Some(url) => Ok(format!("open:{url}")),
        None => Err("Este remetente não oferece cancelamento de inscrição.".into()),
    }
}

/// Moves every message from `sender` (in this account) to the trash. Returns how many.
#[tauri::command]
pub async fn trash_from_sender(app: AppHandle, st: State<'_, AuthState>, im: State<'_, ImapState>, account: String, sender: String) -> Result<usize, String> {
    if sender.contains(char::is_whitespace) || sender.contains('"') { return Err("remetente inválido".into()); }
    if auth::provider_of(&app, &account) == Provider::Imap { return imap::trash_from_sender(&app, &st, &im, &account, &sender).await; }
    let q = format!("from:{sender}");
    let mut total = 0;
    let mut page: Option<String> = None;
    loop {
        let mut query = vec![("q", q.as_str()), ("maxResults", "500"), ("fields", "messages/id,nextPageToken")];
        if let Some(t) = page.as_deref() { query.push(("pageToken", t)); }
        let list = get(&app, &st, &account, "messages", &query).await?;
        let ids: Vec<String> = list["messages"].as_array().map(|a| a.iter().filter_map(|m| m["id"].as_str().map(String::from)).collect()).unwrap_or_default();
        if !ids.is_empty() {
            let tok = auth::access_token(&app, &st, &account).await?;
            let mut wait = 1;
            loop {
                let res = reqwest::Client::new()
                    .post(format!("{API}/messages/batchModify"))
                    .bearer_auth(&tok)
                    .json(&json!({"ids": ids, "addLabelIds": ["TRASH"], "removeLabelIds": ["INBOX"]}))
                    .send().await.map_err(|e| e.to_string())?;
                let status = res.status();
                if status.is_success() { break; }
                let body = res.text().await.unwrap_or_default();
                if (status == 429 || status == 403) && wait <= 8 { tokio::time::sleep(std::time::Duration::from_secs(wait)).await; wait *= 2; continue; }
                return Err(format!("Gmail {status}: {body}"));
            }
            total += ids.len();
        }
        match list["nextPageToken"].as_str() { Some(t) => page = Some(t.to_string()), None => break }
    }
    Ok(total)
}

/// action: archive | trash | read | unread | unarchive | untrash
#[tauri::command]
pub async fn modify_thread(app: AppHandle, st: State<'_, AuthState>, im: State<'_, ImapState>, account: String, id: String, action: String) -> Result<(), String> {
    if auth::provider_of(&app, &account) == Provider::Imap { return imap::modify_thread(&app, &st, &im, &account, &id, &action).await; }
    match action.as_str() {
        "trash" => { post(&app, &st, &account, &format!("threads/{id}/trash"), json!({})).await?; }
        "archive" => { post(&app, &st, &account, &format!("threads/{id}/modify"), json!({"removeLabelIds": ["INBOX"]})).await?; }
        "read" => { post(&app, &st, &account, &format!("threads/{id}/modify"), json!({"removeLabelIds": ["UNREAD"]})).await?; }
        "unarchive" => { post(&app, &st, &account, &format!("threads/{id}/modify"), json!({"addLabelIds": ["INBOX"]})).await?; }
        "untrash" => { post(&app, &st, &account, &format!("threads/{id}/untrash"), json!({})).await?; }
        "unread" => { post(&app, &st, &account, &format!("threads/{id}/modify"), json!({"addLabelIds": ["UNREAD"]})).await?; }
        other => return Err(format!("ação desconhecida: {other}")),
    }
    Ok(())
}

fn encode_header(v: &str) -> String {
    if v.is_ascii() { v.replace(['\r', '\n'], " ") } else { format!("=?UTF-8?B?{}?=", STANDARD.encode(v)) }
}

#[derive(serde::Deserialize)]
pub struct Outgoing {
    pub(crate) account: String,
    pub(crate) to: String,
    pub(crate) cc: Option<String>,
    pub(crate) subject: String,
    pub(crate) body: String,
    pub(crate) thread_id: Option<String>,
    pub(crate) in_reply_to: Option<String>,
    pub(crate) references: Option<String>,
}

#[tauri::command]
pub async fn send_message(app: AppHandle, st: State<'_, AuthState>, _im: State<'_, ImapState>, msg: Outgoing) -> Result<(), String> {
    let clean = |s: &str| s.replace(['\r', '\n'], " ");
    let mut raw = format!("From: {}\r\nTo: {}\r\n", clean(&msg.account), clean(&msg.to));
    if let Some(cc) = msg.cc.as_deref().filter(|c| !c.trim().is_empty()) { raw += &format!("Cc: {}\r\n", clean(cc)); }
    raw += &format!("Subject: {}\r\n", encode_header(&msg.subject));
    if let Some(r) = msg.in_reply_to.as_deref().filter(|r| !r.is_empty()) {
        raw += &format!("In-Reply-To: {}\r\nReferences: {} {}\r\n", clean(r), clean(msg.references.as_deref().unwrap_or_default()), clean(r));
    }
    raw += "MIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n";
    let b64 = STANDARD.encode(msg.body.as_bytes());
    for chunk in b64.as_bytes().chunks(76) { raw += std::str::from_utf8(chunk).unwrap(); raw += "\r\n"; }
    if auth::provider_of(&app, &msg.account) == Provider::Imap { return imap::send_message(&st, &msg, raw).await; }
    let mut body = json!({"raw": URL_SAFE.encode(raw.as_bytes())});
    if let Some(t) = &msg.thread_id { body["threadId"] = json!(t); }
    post(&app, &st, &msg.account, "messages/send", body).await?;
    Ok(())
}
