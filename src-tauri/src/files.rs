//! The app's own files: your lists, drawings, alerts and saved market days. They live in this app's
//! folder on your computer, and nothing outside its `data` and `custom` folders can be touched.

use crate::{body_of, header_of, net::framed};
use flate2::{read::MultiGzDecoder, write::GzEncoder, Compression};
use serde::Serialize;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;
use tauri::ipc::{Request, Response};
use tauri::{AppHandle, Manager, State};

pub struct Home {
    dir: PathBuf,
    first: bool,
    one_at_a_time: Mutex<()>,
}

impl Home {
    pub fn open(app: &AppHandle) -> Result<Home, Box<dyn std::error::Error>> {
        #[cfg(feature = "selftest")]
        let dir = std::env::var("SKYLINE_TEST_HOME").map(PathBuf::from).or_else(|_| app.path().app_data_dir())?;
        #[cfg(not(feature = "selftest"))]
        let dir = app.path().app_data_dir()?;
        Self::at(dir)
    }
    fn at(dir: PathBuf) -> Result<Home, Box<dyn std::error::Error>> {
        let first = !dir.join("custom").exists();
        std::fs::create_dir_all(dir.join("data"))?;
        std::fs::create_dir_all(dir.join("custom"))?;
        Ok(Home { dir, first, one_at_a_time: Mutex::new(()) })
    }
    /// True when the person chose the light look, so the window can open in the right colour.
    pub fn light(&self) -> bool {
        let state = std::fs::read(self.dir.join("data/state.json")).ok().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok());
        state.is_some_and(|s| s["settings"]["theme"] == "light")
    }
    /// Only plain paths inside `data` and `custom`: no "..", no other drives, no names Windows reserves.
    fn place(&self, path: &str) -> Result<PathBuf, String> {
        let p = Path::new(path);
        let plain = p.components().all(|c| matches!(c, Component::Normal(_))) && !path.contains(['\\', ':', '\0']);
        if !plain || p.components().count() < 2 || !(path.starts_with("data/") || path.starts_with("custom/")) {
            return Err("That file isn't part of the app".into());
        }
        Ok(self.dir.join(p))
    }
    fn write(&self, path: &str, bytes: &[u8]) -> Result<(), String> {
        let file = self.place(path)?;
        let _turn = self.one_at_a_time.lock().map_err(|e| e.to_string())?;
        self.write_whole(&file, bytes).map_err(|e| e.to_string())
    }
    /// Writes a new copy first and then swaps it in, so a crash can't leave half a file.
    fn write_whole(&self, file: &Path, bytes: &[u8]) -> std::io::Result<()> {
        if let Some(dir) = file.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let packed;
        let bytes = if file.extension().is_some_and(|e| e == "gz") {
            let mut z = GzEncoder::new(Vec::new(), Compression::default());
            z.write_all(bytes)?;
            packed = z.finish()?;
            &packed
        } else {
            bytes
        };
        let mut tmp = file.as_os_str().to_owned();
        tmp.push(".tmp");
        let tmp = PathBuf::from(tmp);
        {
            let mut options = std::fs::OpenOptions::new();
            options.write(true).create(true).truncate(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            let mut f = options.open(&tmp)?;
            f.write_all(bytes)?;
            f.sync_data()?;
        }
        // Antivirus on Windows can hold a file for a moment, so try a few times before giving up.
        let mut tries = 0;
        while let Err(e) = std::fs::rename(&tmp, file) {
            tries += 1;
            if tries > 5 {
                let _ = std::fs::remove_file(&tmp);
                return Err(e);
            }
            std::thread::sleep(std::time::Duration::from_millis(60 * tries));
        }
        Ok(())
    }
}

#[derive(Serialize)]
struct Item {
    path: String,
    size: usize,
    time: u64,
}
#[derive(Serialize)]
struct List {
    first: bool,
    files: Vec<Item>,
}

fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        match e.file_type() {
            Ok(t) if t.is_dir() => walk(&e.path(), out),
            Ok(t) if t.is_file() && e.path().extension().is_none_or(|x| x != "tmp") => out.push(e.path()),
            _ => {}
        }
    }
}

impl Home {
    fn load(&self) -> Vec<u8> {
        let mut found = Vec::new();
        walk(&self.dir.join("data"), &mut found);
        walk(&self.dir.join("custom"), &mut found);
        found.sort();
        let (mut items, mut bodies) = (Vec::new(), Vec::new());
        for file in found {
            let (Ok(raw), Ok(inside)) = (std::fs::read(&file), file.strip_prefix(&self.dir)) else { continue };
            let path = inside.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/");
            let time = file.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
            let mut body = raw;
            if path.ends_with(".gz") {
                let mut plain = Vec::new();
                // A damaged file counts as empty, so the app fetches it again.
                body = if MultiGzDecoder::new(&body[..]).read_to_end(&mut plain).is_ok() { plain } else { Vec::new() };
            }
            items.push(Item { path, size: body.len(), time });
            bodies.push(body);
        }
        framed(&List { first: self.first, files: items }, &bodies.iter().map(|b| &b[..]).collect::<Vec<_>>())
    }
}

#[tauri::command]
pub async fn files_load(home: State<'_, Home>) -> Result<Response, String> {
    Ok(Response::new(home.load()))
}

#[tauri::command]
pub async fn file_write(home: State<'_, Home>, request: Request<'_>) -> Result<(), String> {
    home.write(&header_of(&request, "path")?, &body_of(&request)?)
}

#[tauri::command]
pub async fn file_remove(home: State<'_, Home>, path: String) -> Result<(), String> {
    let file = home.place(&path)?;
    let _turn = home.one_at_a_time.lock().map_err(|e| e.to_string())?;
    match std::fs::remove_file(file) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn home(name: &str) -> Home {
        let dir = std::env::temp_dir().join(format!("stockskyline-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        Home::at(dir).unwrap()
    }

    #[test]
    fn stays_inside_its_own_folders() {
        let h = home("inside");
        for bad in ["../x", "data/../../x", "/etc/passwd", "data", "other/x", "data/..", "custom/../data/../../x", "C:\\x", "data/C:x", "data\\..\\x", ""] {
            assert!(h.place(bad).is_err(), "{bad} should be refused");
        }
        for good in ["data/state.json", "data/india/nse/2026-12-24.json.gz", "custom/my-indicator.js"] {
            assert!(h.place(good).is_ok(), "{good} should be allowed");
        }
        std::fs::remove_dir_all(&h.dir).unwrap();
    }

    #[test]
    fn saves_and_loads_the_same_bytes() {
        let h = home("same");
        assert!(h.first);
        h.write("data/state.json", b"one").unwrap();
        h.write("data/state.json", "₹ two".as_bytes()).unwrap();
        h.write("data/india/day.json.gz", b"[1,2,3]").unwrap();
        std::fs::write(h.dir.join("data/broken.json.gz"), b"not packed").unwrap();
        std::fs::write(h.dir.join("data/left.json.tmp"), b"half").unwrap();
        assert_ne!(std::fs::read(h.dir.join("data/india/day.json.gz")).unwrap(), b"[1,2,3]");
        let all = h.load();
        let n = u32::from_le_bytes(all[..4].try_into().unwrap()) as usize;
        let head: serde_json::Value = serde_json::from_slice(&all[4..4 + n]).unwrap();
        let mut at = 4 + n;
        let mut got = std::collections::HashMap::new();
        for f in head["files"].as_array().unwrap() {
            let size = f["size"].as_u64().unwrap() as usize;
            got.insert(f["path"].as_str().unwrap().to_string(), all[at..at + size].to_vec());
            at += size;
        }
        assert_eq!(at, all.len());
        assert_eq!(got["data/state.json"], "₹ two".as_bytes());
        assert_eq!(got["data/india/day.json.gz"], b"[1,2,3]");
        assert!(got["data/broken.json.gz"].is_empty());
        assert_eq!(got.len(), 3);
        std::fs::remove_dir_all(&h.dir).unwrap();
    }
}
