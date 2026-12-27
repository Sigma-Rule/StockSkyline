// The small Rust part of the app: internet, files, time and the window. Everything else is in app/.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod files;
mod net;
#[cfg(feature = "selftest")]
mod selftest;

use percent_encoding::percent_decode_str;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Emitter, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

/// Set once the window has saved everything, so the next request to close goes through.
struct Saved(AtomicBool);

/// A command's raw bytes. Some systems send them as a list of numbers instead.
pub fn body_of(request: &Request<'_>) -> Result<Vec<u8>, String> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes.clone()),
        InvokeBody::Json(value) => serde_json::from_value(value.clone()).map_err(|_| "Unreadable data".into()),
    }
}
pub fn header_of(request: &Request<'_>, name: &str) -> Result<String, String> {
    let value = request.headers().get(name).and_then(|v| v.to_str().ok()).ok_or("Missing name")?;
    Ok(percent_decode_str(value).decode_utf8_lossy().into_owned())
}

/// Asks where to put a download, then writes it there. False when the person cancels.
#[tauri::command]
async fn save_file(app: AppHandle, request: Request<'_>) -> Result<bool, String> {
    let bytes = body_of(&request)?;
    let name: String = header_of(&request, "name")?.chars().map(|c| if r#"/\:*?"<>|"#.contains(c) || c.is_control() { '-' } else { c }).collect();
    let Some(place) = tauri::async_runtime::spawn_blocking(move || app.dialog().file().set_file_name(name).blocking_save_file()).await.map_err(|e| e.to_string())? else {
        return Ok(false);
    };
    std::fs::write(place.into_path().map_err(|e| e.to_string())?, bytes).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Opens a web link in the person's own browser.
#[tauri::command]
fn open_link(app: AppHandle, url: String) -> Result<(), String> {
    let link = tauri::Url::parse(&url).map_err(|_| "That link doesn't work")?;
    if !matches!(link.scheme(), "http" | "https") {
        return Err("That link doesn't work".into());
    }
    app.opener().open_url(link.as_str(), None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn close_now(app: AppHandle) {
    app.state::<Saved>().0.store(true, Ordering::SeqCst);
    app.exit(0);
}

/// Lets the window finish saving before the app closes, but never keeps it open for long.
fn save_then_close(app: &AppHandle) {
    let _ = app.emit("closing", ());
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(4));
        close_now(app);
    });
}

/// The Mac's menu bar. Its usual Quit closes at once, so this one saves first. The window does the rest.
#[cfg(target_os = "macos")]
fn menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
    let name = app.package_info().name.clone();
    let about = MenuItemBuilder::with_id("about", format!("About {name}")).build(app)?;
    let quit = MenuItemBuilder::with_id("quit", format!("Quit {name}")).accelerator("Cmd+Q").build(app)?;
    let item = |id: &str, text: &str, keys: &str| {
        let item = MenuItemBuilder::with_id(id, text);
        if keys.is_empty() { item } else { item.accelerator(keys) }.build(app)
    };
    let settings = item("settings", "Settings…", "Cmd+,")?;
    let main = SubmenuBuilder::new(app, name).item(&about).separator().item(&settings).separator().hide().hide_others().show_all().separator().item(&quit).build()?;
    let edit = SubmenuBuilder::new(app, "Edit").undo().redo().separator().cut().copy().paste().select_all().build()?;
    let pages = [("chart", "Charts"), ("markets", "Markets"), ("scanner", "Scanner"), ("options", "Options"), ("risk", "Portfolio"), ("planner", "Planner")];
    let mut view = SubmenuBuilder::new(app, "View").item(&item("search", "Search…", "Cmd+K")?).separator();
    for (i, (id, text)) in pages.iter().enumerate() {
        view = view.item(&item(&format!("go-{id}"), text, &format!("Cmd+{}", i + 1))?);
    }
    let view = view.separator().item(&item("look", "Switch Light or Dark", "")?).build()?;
    let help = SubmenuBuilder::new(app, "Help").item(&item("keys", "Keyboard Shortcuts", "")?).build()?;
    let window = SubmenuBuilder::new(app, "Window").minimize().maximize().fullscreen().separator().close_window().build()?;
    MenuBuilder::new(app).items(&[&main, &edit, &view, &window, &help]).build()
}

fn main() {
    // Some Linux graphics drivers show an empty window without this.
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
    let builder = tauri::Builder::default();
    // Not in the test copy, which has its own files and has to run while the real app is open.
    #[cfg(not(feature = "selftest"))]
    let builder = builder
        // Two copies would write over each other's files, so a second start shows the first window.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build());
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Saved(AtomicBool::new(false)))
        .manage(net::client());
    #[cfg(not(feature = "selftest"))]
    let builder = builder.invoke_handler(tauri::generate_handler![files::files_load, files::file_write, files::file_remove, net::net_fetch, save_file, open_link, close_now]);
    #[cfg(feature = "selftest")]
    let builder = builder.invoke_handler(tauri::generate_handler![files::files_load, files::file_write, files::file_remove, net::net_fetch, save_file, open_link, close_now, selftest::selftest_report, selftest::selftest_window, selftest::selftest_picture]);

    let app = builder
        .setup(|app| {
            let home = files::Home::open(app.handle())?;
            // The window opens in the app's own colour, so there's no white or black flash.
            let (look, theme, colour) = if home.light() {
                ("light", tauri::Theme::Light, tauri::window::Color(245, 246, 248, 255))
            } else {
                ("dark", tauri::Theme::Dark, tauri::window::Color(15, 17, 21, 255))
            };
            app.manage(home);
            #[cfg(target_os = "macos")]
            {
                app.set_menu(menu(app.handle())?)?;
                app.on_menu_event(|app, event| match event.id().as_ref() {
                    "quit" => save_then_close(app),
                    other => drop(app.emit("menu", other)),
                });
            }
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title(app.package_info().name.clone())
                .inner_size(1440.0, 900.0)
                .min_inner_size(760.0, 520.0)
                .center()
                .theme(Some(theme))
                .background_color(colour)
                .initialization_script(format!("window.__look = '{look}'; window.__version = '{}';", app.package_info().version))
                .disable_drag_drop_handler()
                .zoom_hotkeys_enabled(true)
                .background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled)
                // The window only ever shows the app itself. Links open in the browser.
                .on_navigation(|url| url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost"));
            // On a Mac the app fills the whole window, with the three round buttons sitting on its side bar.
            #[cfg(target_os = "macos")]
            let window = window.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true).traffic_light_position(tauri::LogicalPosition::new(12.0, 25.0));
            #[cfg(windows)]
            let window = window.additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows");
            #[cfg(feature = "selftest")]
            let window = window.initialization_script(selftest::COLLECT_ERRORS);
            let window = window.build()?;
            #[cfg(feature = "selftest")]
            selftest::run(&window);
            #[cfg(not(feature = "selftest"))]
            let _ = window;
            stay_awake();
            let app = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_secs(1));
                let _ = app.emit("beat", ());
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if !window.state::<Saved>().0.load(Ordering::SeqCst) {
                    api.prevent_close();
                    save_then_close(window.app_handle());
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("the app could not start");

    app.run(|app, event| {
        if let RunEvent::ExitRequested { api, .. } = event {
            if !app.state::<Saved>().0.load(Ordering::SeqCst) {
                api.prevent_exit();
                save_then_close(app);
            }
        }
    });
}

/// macOS puts minimised apps to sleep, which would delay price alerts. The Mac itself can still sleep.
#[cfg(target_os = "macos")]
fn stay_awake() {
    use objc2_foundation::{NSActivityOptions, NSProcessInfo, NSString};
    let reason = NSString::from_str("Checking price alerts");
    std::mem::forget(NSProcessInfo::processInfo().beginActivityWithOptions_reason(NSActivityOptions::UserInitiatedAllowingIdleSystemSleep, &reason));
}
#[cfg(not(target_os = "macos"))]
fn stay_awake() {}
