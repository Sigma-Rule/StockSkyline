//! Only in test builds (`--features selftest`), never in the app people install. Runs the script named in
//! SKYLINE_TEST_SCRIPT inside the real window and writes what it reports to the SKYLINE_TEST_OUT folder.

use crate::save_then_close;
use std::path::PathBuf;
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewWindow};

pub const COLLECT_ERRORS: &str = r#"window.__errs = [];
addEventListener("error", (e) => __errs.push(`error: ${e.message} ${e.filename}:${e.lineno}`));
addEventListener("unhandledrejection", (e) => __errs.push(`promise: ${e.reason?.stack || e.reason}`));
addEventListener("securitypolicyviolation", (e) => __errs.push(`blocked: ${e.violatedDirective} ${e.blockedURI}`));"#;

pub fn run(window: &WebviewWindow) {
    let Some(script) = std::env::var("SKYLINE_TEST_SCRIPT").ok().and_then(|p| std::fs::read_to_string(p).ok()) else { return };
    let window = window.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(1));
        let _ = window.eval(script);
    });
}

fn out(name: &str) -> PathBuf {
    PathBuf::from(std::env::var("SKYLINE_TEST_OUT").expect("SKYLINE_TEST_OUT")).join(name)
}

#[tauri::command]
pub fn selftest_report(name: String, text: String) {
    let _ = std::fs::write(out(&name), text);
}

#[tauri::command]
pub fn selftest_window(app: AppHandle, act: String) {
    let w = app.get_webview_window("main").unwrap();
    match act.as_str() {
        "minimize" => drop(w.minimize()),
        "restore" => drop(w.unminimize()),
        "full" => drop(w.set_fullscreen(true)),
        "unfull" => drop(w.set_fullscreen(false)),
        "close" => drop(w.close()),
        _ => save_then_close(&app),
    }
}

/// A picture of the window's contents, as a TIFF file.
#[tauri::command]
pub fn selftest_picture(app: AppHandle, name: String) {
    #[cfg(target_os = "macos")]
    let _ = app.get_webview_window("main").unwrap().with_webview(move |v| unsafe {
        let view = &*(v.inner() as *const objc2_web_kit::WKWebView);
        let window = &*(v.ns_window() as *const objc2_app_kit::NSWindow);
        let _ = std::fs::write(out("frames.txt"), format!("view {:?}\nin window {:?}\nroom {:?}\nwindow {:?}\ninsets {:?}", view.frame(), view.convertRect_toView(view.bounds(), None), window.contentLayoutRect(), window.frame(), view.safeAreaInsets()));
        let done = block2::RcBlock::new(move |image: *mut objc2_app_kit::NSImage, _: *mut objc2_foundation::NSError| {
            if let Some(data) = image.as_ref().and_then(|i| i.TIFFRepresentation()) {
                let _ = std::fs::write(out(&name), data.to_vec());
            }
        });
        view.takeSnapshotWithConfiguration_completionHandler(None, &done);
    });
    #[cfg(not(target_os = "macos"))]
    let _ = (app, name);
}
