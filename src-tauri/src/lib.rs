mod auth;
mod gmail;
mod guide;
mod imap;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_notification::init())
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_clipboard_manager::init())
    .manage(auth::AuthState::default())
    .manage(imap::ImapState::default())
    .invoke_handler(tauri::generate_handler![
      auth::add_account, auth::list_accounts, auth::list_account_providers, auth::google_configured, imap::add_imap_account, guide::open_guide, auth::remove_account, auth::keychain_status, auth::keychain_authorize,
      gmail::list_page, gmail::get_thread, gmail::modify_thread, gmail::send_message, gmail::unsubscribe, gmail::trash_from_sender
    ])
    .setup(|app| {
      #[cfg(target_os = "macos")]
      set_dock_icon();
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}

/// `tauri dev` runs a bare binary, so macOS shows a generic Dock icon; set ours explicitly.
#[cfg(target_os = "macos")]
fn set_dock_icon() {
  use objc2::{AnyThread, MainThreadMarker};
  use objc2_app_kit::{NSApplication, NSImage};
  use objc2_foundation::NSData;
  let Some(mtm) = MainThreadMarker::new() else { return };
  let data = NSData::with_bytes(include_bytes!("../icons/icon.png"));
  if let Some(img) = NSImage::initWithData(NSImage::alloc(), &data) {
    unsafe { NSApplication::sharedApplication(mtm).setApplicationIconImage(Some(&img)) };
  }
}
