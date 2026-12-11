//! The floating helper window that walks the user through creating a Google app password.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "guide";
const WIDTH: f64 = 340.0;
const HEIGHT: f64 = 480.0;

/// Opens (or focuses) the always-on-top guide window at the top-right of the screen.
#[tauri::command]
pub fn open_guide(app: AppHandle, email: String) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(LABEL) {
        w.set_focus().map_err(|e| e.to_string())?;
        return Ok(());
    }
    let url = format!("index.html?guide=1&email={}", url::form_urlencoded::byte_serialize(email.as_bytes()).collect::<String>());
    let mut builder = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App(url.into()))
        .title("Guia AllMail")
        .inner_size(WIDTH, HEIGHT)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .always_on_top(true)
        .focused(true);
    if let Ok(Some(m)) = app.primary_monitor() {
        let scale = m.scale_factor();
        let x = m.position().x as f64 / scale + m.size().width as f64 / scale - WIDTH - 24.0;
        builder = builder.position(x, m.position().y as f64 / scale + 64.0);
    }
    builder.build().map_err(|e| e.to_string())?;
    Ok(())
}
