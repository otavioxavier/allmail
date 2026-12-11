//! OAuth 2.0 (PKCE, loopback redirect) for Google. Refresh tokens live in the OS keychain.

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, path::PathBuf, sync::Mutex, time::{Duration, Instant}};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;
use tokio::{io::{AsyncReadExt, AsyncWriteExt}, net::TcpListener};

const SERVICE: &str = "dev.allmail.app";
const SCOPES: &str = "openid email https://www.googleapis.com/auth/gmail.modify";

#[derive(Default)]
pub struct AuthState {
    tokens: Mutex<HashMap<String, (String, Instant)>>,
    /// Refresh tokens by account, mirrored from the single keychain "vault" item.
    vault: Mutex<Option<HashMap<String, String>>>,
}

#[derive(Deserialize)]
struct Config {
    client_id: String,
    #[serde(default)]
    client_secret: String,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: u64,
    refresh_token: Option<String>,
}

fn config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Client credentials: env vars first, then `<app config dir>/config.json`.
fn load_config(app: &AppHandle) -> Result<Config, String> {
    if let Ok(id) = std::env::var("ALLMAIL_GOOGLE_CLIENT_ID") {
        return Ok(Config { client_id: id, client_secret: std::env::var("ALLMAIL_GOOGLE_CLIENT_SECRET").unwrap_or_default() });
    }
    let path = config_dir(app)?.join("config.json");
    let raw = std::fs::read_to_string(&path)
        .map_err(|_| format!("Google OAuth não configurado. Crie {} com client_id e client_secret.", path.display()))?;
    serde_json::from_str(&raw).map_err(|e| format!("config.json inválido: {e}"))
}

fn accounts_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(config_dir(app)?.join("accounts.json"))
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Google,
    Imap,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Account {
    pub email: String,
    pub provider: Provider,
}

/// Reads `accounts.json`. The legacy format was a plain list of emails (all Google).
fn parse_accounts(raw: &str) -> Vec<Account> {
    let Ok(items) = serde_json::from_str::<Vec<serde_json::Value>>(raw) else { return vec![] };
    items
        .into_iter()
        .filter_map(|v| match v {
            serde_json::Value::String(email) => Some(Account { email, provider: Provider::Google }),
            other => serde_json::from_value(other).ok(),
        })
        .collect()
}

pub fn accounts(app: &AppHandle) -> Vec<Account> {
    accounts_path(app)
        .ok()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .map(|s| parse_accounts(&s))
        .unwrap_or_default()
}

pub fn list(app: &AppHandle) -> Vec<String> {
    accounts(app).into_iter().map(|a| a.email).collect()
}

pub fn provider_of(app: &AppHandle, email: &str) -> Provider {
    accounts(app).into_iter().find(|a| a.email == email).map(|a| a.provider).unwrap_or(Provider::Google)
}

fn save_accounts(app: &AppHandle, list: &[Account]) -> Result<(), String> {
    std::fs::write(accounts_path(app)?, serde_json::to_string(list).unwrap()).map_err(|e| e.to_string())
}

/// Adds the account, or switches its provider if the email is already registered.
pub fn register(app: &AppHandle, email: &str, provider: Provider) -> Result<(), String> {
    let mut l = accounts(app);
    match l.iter_mut().find(|a| a.email == email) {
        Some(a) => a.provider = provider,
        None => l.push(Account { email: email.to_string(), provider }),
    }
    save_accounts(app, &l)
}

fn entry(email: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, email).map_err(|e| e.to_string())
}

/// All refresh tokens live in ONE keychain item, so macOS asks for access once, not once per account.
const VAULT: &str = "__vault__";

fn vault_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, VAULT).map_err(|e| e.to_string())
}

/// `None` when the vault item does not exist yet.
fn load_vault(state: &AuthState) -> Result<Option<HashMap<String, String>>, String> {
    if let Some(v) = state.vault.lock().unwrap().clone() { return Ok(Some(v)); }
    match vault_entry()?.get_password() {
        Ok(raw) => {
            let map: HashMap<String, String> = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
            *state.vault.lock().unwrap() = Some(map.clone());
            Ok(Some(map))
        }
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

fn save_vault(state: &AuthState, map: HashMap<String, String>) -> Result<(), String> {
    vault_entry()?.set_password(&serde_json::to_string(&map).unwrap()).map_err(|e| e.to_string())?;
    *state.vault.lock().unwrap() = Some(map);
    Ok(())
}

/// Secret stored for an account in the vault: the OAuth refresh token (Google) or the app password (IMAP).
pub fn secret(state: &AuthState, email: &str) -> Result<String, String> {
    load_vault(state)?.and_then(|v| v.get(email).cloned()).ok_or_else(|| "reauth".to_string())
}

pub fn set_secret(state: &AuthState, email: &str, value: &str) -> Result<(), String> {
    let mut v = load_vault(state)?.unwrap_or_default();
    v.insert(email.to_string(), value.to_string());
    save_vault(state, v)?;
    state.tokens.lock().unwrap().remove(email);
    Ok(())
}

#[derive(serde::Serialize)]
pub struct Authorization {
    migrated: usize,
    failed: Vec<String>,
}

/// "ready" when tokens can be read without any system prompt, "needs_auth" when the old
/// per-account keychain items still have to be moved (that is what triggers the macOS dialogs).
#[tauri::command]
pub fn keychain_status(app: AppHandle, state: State<'_, AuthState>) -> Result<String, String> {
    let accounts = list(&app);
    if accounts.is_empty() { return Ok("ready".into()); }
    let vault = load_vault(&state)?.unwrap_or_default();
    Ok(if accounts.iter().all(|a| vault.contains_key(a)) { "ready" } else { "needs_auth" }.into())
}

/// The one moment the app touches the old keychain items: reads each (macOS asks the user),
/// stores them in the vault and removes the old ones.
#[tauri::command]
pub async fn keychain_authorize(app: AppHandle, state: State<'_, AuthState>) -> Result<Authorization, String> {
    let accounts = list(&app);
    let mut vault = load_vault(&state)?.unwrap_or_default();
    let mut migrated = 0;
    let mut failed = vec![];
    for a in accounts {
        if vault.contains_key(&a) { continue; }
        let acc = a.clone();
        let got = tokio::task::spawn_blocking(move || entry(&acc).and_then(|e| e.get_password().map_err(|e| e.to_string())))
            .await
            .map_err(|e| e.to_string())?;
        match got {
            Ok(t) => { vault.insert(a, t); migrated += 1; }
            Err(_) => failed.push(a),
        }
    }
    save_vault(&state, vault.clone())?;
    for a in vault.keys() { let _ = entry(a).and_then(|e| e.delete_credential().map_err(|e| e.to_string())); }
    Ok(Authorization { migrated, failed })
}

fn random_url_safe(n: usize) -> String {
    let bytes: Vec<u8> = (0..n).map(|_| rand::random::<u8>()).collect();
    B64.encode(bytes)
}

/// Returns a valid access token for `email`, refreshing it if needed.
pub async fn access_token(app: &AppHandle, state: &AuthState, email: &str) -> Result<String, String> {
    if let Some((tok, exp)) = state.tokens.lock().unwrap().get(email) {
        if *exp > Instant::now() + Duration::from_secs(60) {
            return Ok(tok.clone());
        }
    }
    let refresh = load_vault(state)?.and_then(|v| v.get(email).cloned()).ok_or_else(|| "reauth".to_string())?;
    let cfg = load_config(app)?;
    let res = reqwest::Client::new()
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("client_id", cfg.client_id.as_str()),
            ("client_secret", cfg.client_secret.as_str()),
            ("refresh_token", refresh.as_str()),
            ("grant_type", "refresh_token"),
        ])
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err("reauth".into());
    }
    let tr: TokenResponse = res.json().await.map_err(|e| e.to_string())?;
    state.tokens.lock().unwrap().insert(
        email.to_string(),
        (tr.access_token.clone(), Instant::now() + Duration::from_secs(tr.expires_in)),
    );
    Ok(tr.access_token)
}

#[tauri::command]
pub fn list_accounts(app: AppHandle) -> Vec<String> {
    list(&app)
}

/// Whether Google OAuth credentials are available (otherwise only app-password accounts can be added).
#[tauri::command]
pub fn google_configured(app: AppHandle) -> bool {
    load_config(&app).is_ok()
}

#[tauri::command]
pub fn list_account_providers(app: AppHandle) -> Vec<Account> {
    accounts(&app)
}

#[tauri::command]
pub async fn remove_account(app: AppHandle, state: State<'_, AuthState>, im: State<'_, crate::imap::ImapState>, email: String) -> Result<(), String> {
    if let Some(mut v) = load_vault(&state)? { v.remove(&email); save_vault(&state, v)?; }
    crate::imap::forget(&im, &email).await;
    state.tokens.lock().unwrap().remove(&email);
    let mut l = accounts(&app);
    l.retain(|a| a.email != email);
    save_accounts(&app, &l)
}

/// Opens the browser, waits for the loopback redirect, stores the refresh token. Returns the account email.
#[tauri::command]
pub async fn add_account(app: AppHandle, state: State<'_, AuthState>) -> Result<String, String> {
    let cfg = load_config(&app)?;
    let verifier = random_url_safe(48);
    let challenge = B64.encode(Sha256::digest(verifier.as_bytes()));
    let oauth_state = random_url_safe(16);

    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(|e| e.to_string())?;
    let redirect = format!("http://127.0.0.1:{}", listener.local_addr().map_err(|e| e.to_string())?.port());

    let mut url = url::Url::parse("https://accounts.google.com/o/oauth2/v2/auth").unwrap();
    url.query_pairs_mut()
        .append_pair("client_id", &cfg.client_id)
        .append_pair("redirect_uri", &redirect)
        .append_pair("response_type", "code")
        .append_pair("scope", SCOPES)
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent select_account")
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", &oauth_state);
    app.opener().open_url(url.as_str(), None::<&str>).map_err(|e| e.to_string())?;

    let code = tokio::time::timeout(Duration::from_secs(180), async {
        loop {
            let (mut sock, _) = listener.accept().await.map_err(|e| e.to_string())?;
            let mut buf = vec![0u8; 4096];
            let n = sock.read(&mut buf).await.map_err(|e| e.to_string())?;
            let req = String::from_utf8_lossy(&buf[..n]).to_string();
            let path = req.split_whitespace().nth(1).unwrap_or("/");
            let parsed = url::Url::parse(&format!("http://localhost{path}")).map_err(|e| e.to_string())?;
            let q: HashMap<_, _> = parsed.query_pairs().into_owned().collect();
            let (status, title, msg) = if q.contains_key("error") {
                ("200 OK", "Conexão cancelada", "Volte ao AllMail e tente novamente.")
            } else if q.contains_key("code") {
                ("200 OK", "Conta conectada", "Pode fechar esta aba e voltar ao AllMail.")
            } else {
                ("404 Not Found", "", "")
            };
            let body = include_str!("callback.html").replace("__TITLE__", title).replace("__TEXT__", msg);
            let _ = sock
                .write_all(format!("HTTP/1.1 {status}\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes())
                .await;
            if let Some(err) = q.get("error") {
                return Err(format!("Autorização negada: {err}"));
            }
            if let Some(code) = q.get("code") {
                if q.get("state") != Some(&oauth_state) {
                    return Err("state inválido".to_string());
                }
                return Ok(code.clone());
            }
        }
    })
    .await
    .map_err(|_| "Tempo esgotado esperando o login.".to_string())??;

    let client = reqwest::Client::new();
    let res = client
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("client_id", cfg.client_id.as_str()),
            ("client_secret", cfg.client_secret.as_str()),
            ("code", code.as_str()),
            ("code_verifier", verifier.as_str()),
            ("redirect_uri", redirect.as_str()),
            ("grant_type", "authorization_code"),
        ])
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("Falha ao trocar o código: {}", res.text().await.unwrap_or_default()));
    }
    let tr: TokenResponse = res.json().await.map_err(|e| e.to_string())?;
    let refresh = tr.refresh_token.ok_or("Google não devolveu refresh token")?;

    #[derive(Deserialize)]
    struct UserInfo {
        email: String,
    }
    let info: UserInfo = client
        .get("https://openidconnect.googleapis.com/v1/userinfo")
        .bearer_auth(&tr.access_token)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    let mut vault = load_vault(&state)?.unwrap_or_default();
    vault.insert(info.email.clone(), refresh);
    save_vault(&state, vault)?;
    state.tokens.lock().unwrap().insert(
        info.email.clone(),
        (tr.access_token, Instant::now() + Duration::from_secs(tr.expires_in)),
    );
    register(&app, &info.email, Provider::Google)?;
    Ok(info.email)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_accounts_are_google() {
        let a = parse_accounts(r#"["a@gmail.com"]"#);
        assert_eq!(a.len(), 1);
        assert_eq!(a[0].provider, Provider::Google);
    }

    #[test]
    fn mixed_accounts_keep_provider() {
        let a = parse_accounts(r#"["a@gmail.com", {"email":"b@gmail.com","provider":"imap"}]"#);
        assert_eq!(a[1].provider, Provider::Imap);
        assert_eq!(a[1].email, "b@gmail.com");
    }
}
