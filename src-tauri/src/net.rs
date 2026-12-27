//! Fetches prices, files and news from the internet for the window.

use serde::Serialize;
use std::time::Duration;
use tauri::ipc::Response;
use tauri::State;

pub struct Net(reqwest::Client);

pub fn client() -> Net {
    let c = reqwest::Client::builder()
        // BSE sometimes sends a header with a stray space, which strict readers refuse.
        .http1_ignore_invalid_headers_in_responses(true)
        .http1_allow_spaces_after_header_name_in_responses(true)
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(60))
        .build()
        .expect("secure connections are not available");
    Net(c)
}

/// Everything is read over https, except the Moscow exchange's prices: its certificate is one that other
/// countries' computers don't know. Plain http is also for sending an alert to an address you typed in.
fn allowed(link: &tauri::Url, method: &str) -> bool {
    match link.scheme() {
        "https" => true,
        "http" => method == "POST" || (method == "GET" && link.host_str() == Some("iss.moex.com")),
        _ => false,
    }
}

#[derive(Serialize)]
struct Head {
    status: u16,
    headers: Vec<(String, String)>,
}

/// One request. The answer is a small JSON head (with its length first) followed by the body's bytes.
#[tauri::command]
pub async fn net_fetch(net: State<'_, Net>, url: String, method: String, headers: Vec<(String, String)>, body: Option<String>) -> Result<Response, String> {
    let link = tauri::Url::parse(&url).map_err(|_| "Bad web address")?;
    if !allowed(&link, &method) {
        return Err("Only https addresses are allowed".into());
    }
    let method = method.parse::<reqwest::Method>().map_err(|_| "Bad request")?;
    let mut ask = net.0.request(method, link);
    for (k, v) in headers {
        ask = ask.header(k, v);
    }
    if let Some(b) = body {
        ask = ask.body(b);
    }
    let res = ask.send().await.map_err(reason)?;
    let keep = ["content-type", "retry-after"];
    let head = Head {
        status: res.status().as_u16(),
        headers: res.headers().iter().filter(|(k, _)| keep.contains(&k.as_str())).filter_map(|(k, v)| Some((k.to_string(), v.to_str().ok()?.to_string()))).collect(),
    };
    let bytes = res.bytes().await.map_err(reason)?;
    Ok(Response::new(framed(&head, &[&bytes])))
}

/// The innermost cause, without the address (which can hold a private webhook).
fn reason(e: reqwest::Error) -> String {
    let e = e.without_url();
    if e.is_timeout() {
        return "Timed out".into();
    }
    let mut cause: &dyn std::error::Error = &e;
    while let Some(next) = cause.source() {
        cause = next;
    }
    cause.to_string()
}

pub fn framed<T: Serialize>(head: &T, parts: &[&[u8]]) -> Vec<u8> {
    let head = serde_json::to_vec(head).unwrap_or_default();
    let mut out = Vec::with_capacity(4 + head.len() + parts.iter().map(|p| p.len()).sum::<usize>());
    out.extend_from_slice(&(head.len() as u32).to_le_bytes());
    out.extend_from_slice(&head);
    for p in parts {
        out.extend_from_slice(p);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_only_over_https() {
        let ok = |url: &str, method: &str| allowed(&tauri::Url::parse(url).unwrap(), method);
        assert!(ok("https://example.com/a", "GET") && ok("http://192.168.1.5/alert", "POST") && ok("http://iss.moex.com/x", "GET"));
        assert!(!ok("http://example.com/a", "GET") && !ok("file:///etc/hosts", "GET") && !ok("file:///etc/hosts", "POST") && !ok("http://iss.moex.com.example.com/", "GET"));
    }
}
