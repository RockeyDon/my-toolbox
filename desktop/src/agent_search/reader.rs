use reqwest::{header, redirect::Policy, Response, Url};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    future::Future,
    net::{IpAddr, SocketAddr},
    time::{Duration, Instant},
};

const NATIVE_BUDGET: Duration = Duration::from_secs(8);
const MAX_BODY: usize = 1024 * 1024;

#[derive(Debug, Deserialize)]
pub(super) struct Page {
    pub title: String,
    pub content: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadAttempt {
    pub method: String,
    pub url: String,
    pub final_url: Option<String>,
    pub status_code: Option<u16>,
    pub elapsed_ms: u64,
    pub error: Option<String>,
}

pub(super) struct ReadResult {
    pub page: Result<Page, String>,
    pub method: Option<String>,
    pub final_url: Option<String>,
    pub attempts: Vec<ReadAttempt>,
}

enum ReadError {
    Unsafe(String),
    Failed(String),
}

impl ReadError {
    fn message(self) -> String {
        match self {
            Self::Unsafe(message) | Self::Failed(message) => message,
        }
    }
}

trait Transport {
    fn resolve(&self, url: &Url)
        -> impl Future<Output = Result<Vec<SocketAddr>, ReadError>> + Send;
    fn send(
        &self,
        url: &Url,
        addresses: &[SocketAddr],
    ) -> impl Future<Output = Result<Response, String>> + Send;
}

struct PublicHttp;

fn network_error(error: reqwest::Error) -> String {
    let mut message = error.to_string();
    let mut source = std::error::Error::source(&error);
    while let Some(cause) = source {
        message.push_str(&format!("；{cause}"));
        source = cause.source();
    }
    message
}

impl Transport for PublicHttp {
    async fn resolve(&self, url: &Url) -> Result<Vec<SocketAddr>, ReadError> {
        let port = url
            .port_or_known_default()
            .ok_or_else(|| ReadError::Unsafe("网页端口无效".into()))?;
        let host = url
            .host_str()
            .ok_or_else(|| ReadError::Unsafe("网页缺少主机名".into()))?;
        let addresses = match host.trim_matches(['[', ']']).parse::<IpAddr>() {
            Ok(address) => vec![SocketAddr::new(address, port)],
            Err(_) => tokio::net::lookup_host((host, port))
                .await
                .map_err(|error| ReadError::Failed(format!("DNS 解析失败：{error}")))?
                .collect(),
        };
        check_addresses(&addresses)?;
        Ok(addresses)
    }

    async fn send(&self, url: &Url, addresses: &[SocketAddr]) -> Result<Response, String> {
        let client = reqwest::Client::builder()
            .no_proxy()
            .http1_only()
            .redirect(Policy::none())
            .referer(false)
            .connect_timeout(Duration::from_secs(3))
            .timeout(NATIVE_BUDGET)
            .user_agent("Toolbox/0.1 MarkdownReader")
            .resolve_to_addrs(url.host_str().ok_or("网页缺少主机名")?, addresses)
            .build()
            .map_err(|error| error.to_string())?;
        client
            .get(url.clone())
            .header(header::ACCEPT, "text/markdown")
            .header(header::ACCEPT_ENCODING, "identity")
            .send()
            .await
            .map_err(network_error)
    }
}

fn public_ip(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(address) => {
            let [first, second, third, _] = address.octets();
            !(matches!(first, 0 | 10 | 127 | 224..=255)
                || (first == 100 && (64..=127).contains(&second))
                || (first == 169 && second == 254)
                || (first == 172 && (16..=31).contains(&second))
                || (first == 192
                    && (second == 168
                        || (second == 0 && matches!(third, 0 | 2))
                        || (second == 88 && third == 99)))
                || (first == 198 && (matches!(second, 18 | 19) || (second == 51 && third == 100)))
                || (first == 203 && second == 0 && third == 113))
        }
        IpAddr::V6(address) => {
            let segments = address.segments();
            (segments[0] & 0xe000) == 0x2000
                && !(segments[0] == 0x2001 && ((segments[1] & 0xfe00) == 0 || segments[1] == 0xdb8))
                && segments[0] != 0x2002
                && !(segments[0] == 0x3fff && (segments[1] & 0xf000) == 0)
        }
    }
}

fn check_addresses(addresses: &[SocketAddr]) -> Result<(), ReadError> {
    if addresses.is_empty() {
        return Err(ReadError::Failed("DNS 未返回地址".into()));
    }
    if addresses.iter().any(|address| !public_ip(address.ip())) {
        return Err(ReadError::Unsafe("安全校验拒绝非公网地址".into()));
    }
    Ok(())
}

fn target(input: &str) -> Result<Url, String> {
    let mut url = Url::parse(input).map_err(|_| "网页地址无效")?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("只允许不含凭据的公网 HTTP/HTTPS 地址".into());
    }
    let host = url.host_str().ok_or("网页缺少主机名")?;
    match host.trim_matches(['[', ']']).parse::<IpAddr>() {
        Ok(address) if !public_ip(address) => return Err("安全校验拒绝非公网地址".into()),
        Err(_) => {
            let host = host.trim_end_matches('.').to_ascii_lowercase();
            if host == "localhost"
                || host.ends_with(".localhost")
                || host.ends_with(".local")
                || !host.contains('.')
            {
                return Err("安全校验拒绝本地主机名".into());
            }
        }
        Ok(_) => {}
    }
    url.set_fragment(None);
    Ok(url)
}

fn markdown_path(url: &Url) -> bool {
    let path = url.path().to_ascii_lowercase();
    path.ends_with(".md") || path.ends_with(".md.txt") || path.ends_with(".markdown")
}

fn suffix_candidate(url: &Url) -> Option<Url> {
    let path = url.path().to_ascii_lowercase();
    if markdown_path(url)
        || [
            ".pdf", ".zip", ".gz", ".tar", ".png", ".jpg", ".jpeg", ".gif", ".svg", ".mp4", ".mp3",
            ".exe", ".dmg", ".woff", ".woff2",
        ]
        .iter()
        .any(|extension| path.ends_with(extension))
    {
        return None;
    }
    let mut candidate = url.clone();
    candidate.set_path(&format!(
        "{}{}",
        url.path(),
        if path.ends_with('/') {
            "index.md"
        } else {
            ".md"
        }
    ));
    Some(candidate)
}

fn alternate(headers: &header::HeaderMap, base: &Url) -> Option<Url> {
    for value in headers.get_all(header::LINK) {
        let Ok(value) = value.to_str() else { continue };
        let mut quoted = false;
        let mut angled = false;
        let mut escaped = false;
        let entries = value.split(|character| {
            if escaped {
                escaped = false;
                return false;
            }
            match character {
                '\\' if quoted => escaped = true,
                '"' => quoted = !quoted,
                '<' if !quoted => angled = true,
                '>' if !quoted => angled = false,
                ',' if !quoted && !angled => return true,
                _ => {}
            }
            false
        });
        for entry in entries {
            let Some((address, params)) = entry
                .trim()
                .strip_prefix('<')
                .and_then(|entry| entry.split_once('>'))
            else {
                continue;
            };
            let mut is_alternate = false;
            let mut is_markdown = false;
            for param in params.split(';') {
                let Some((name, value)) = param.trim().split_once('=') else {
                    continue;
                };
                let value = value.trim().trim_matches('"');
                if name.trim().eq_ignore_ascii_case("rel") {
                    is_alternate = value
                        .split_whitespace()
                        .any(|rel| rel.eq_ignore_ascii_case("alternate"));
                }
                if name.trim().eq_ignore_ascii_case("type") {
                    is_markdown = value.eq_ignore_ascii_case("text/markdown");
                }
            }
            if is_alternate && is_markdown {
                if let Ok(url) = base.join(address) {
                    return Some(url);
                }
            }
        }
    }
    None
}

fn validate_content(content: &str) -> Result<(), String> {
    let trimmed = content.trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() {
        return Err("正文为空".into());
    }
    if trimmed.contains('\0') {
        return Err("正文包含二进制内容".into());
    }
    let prefix: String = trimmed
        .chars()
        .take(4096)
        .collect::<String>()
        .to_ascii_lowercase();
    if prefix.starts_with('<')
        || prefix.contains("<!doctype html")
        || prefix.contains("<html")
        || prefix.contains("<script")
    {
        return Err("返回 HTML 而非 Markdown 正文".into());
    }
    let error_titles = [
        "404",
        "404 not found",
        "page not found",
        "not found",
        "access denied",
        "403 forbidden",
        "just a moment...",
        "just a moment",
        "sign in",
        "log in",
        "verify you are human",
        "页面不存在",
        "访问被拒绝",
        "请登录",
    ];
    if prefix.lines().enumerate().any(|(index, line)| {
        (index == 0 || line.starts_with("# "))
            && error_titles.contains(&line.trim_start_matches('#').trim())
    }) || prefix.contains("cf-chl-")
        || prefix.contains("enable javascript and cookies to continue")
    {
        return Err("返回错误页、登录页或验证页面".into());
    }
    Ok(())
}

async fn native_candidate<T: Transport>(
    transport: &T,
    mut url: Url,
    method: &str,
    attempt: &mut ReadAttempt,
    discovered: &mut Option<Url>,
    blocked_original: &mut bool,
) -> Result<Page, String> {
    let mut visited = HashSet::new();
    for hop in 0..=3 {
        url = target(url.as_str())?;
        if !visited.insert(url.as_str().to_owned()) {
            return Err("重定向循环".into());
        }
        attempt.final_url = Some(url.to_string());
        let addresses = match transport.resolve(&url).await {
            Ok(addresses) => addresses,
            Err(error) => {
                if method == "native_accept" && hop == 0 && matches!(error, ReadError::Unsafe(_)) {
                    *blocked_original = true;
                }
                return Err(error.message());
            }
        };
        let mut response = transport.send(&url, &addresses).await?;
        attempt.status_code = Some(response.status().as_u16());
        if matches!(response.status().as_u16(), 301 | 302 | 303 | 307 | 308) {
            if hop == 3 {
                return Err("重定向次数超过限制".into());
            }
            let location = response
                .headers()
                .get(header::LOCATION)
                .and_then(|value| value.to_str().ok())
                .ok_or("重定向缺少有效地址")?;
            url = url.join(location).map_err(|_| "重定向地址无效")?;
            continue;
        }
        if method == "native_accept" {
            *discovered = alternate(response.headers(), &url);
        }
        if !response.status().is_success() {
            return Err(format!("HTTP {}", response.status().as_u16()));
        }
        let content_type = response
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .unwrap_or("")
            .split(';')
            .next()
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        if content_type != "text/markdown"
            && !(content_type == "text/plain" && (method == "native_link" || markdown_path(&url)))
        {
            return Err(format!(
                "不支持的正文类型：{}",
                if content_type.is_empty() {
                    "未声明"
                } else {
                    &content_type
                }
            ));
        }
        if response
            .content_length()
            .is_some_and(|length| length > MAX_BODY as u64)
        {
            return Err("正文超过 1 MiB 限制".into());
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(network_error)? {
            if bytes.len() + chunk.len() > MAX_BODY {
                return Err("正文超过 1 MiB 限制".into());
            }
            bytes.extend_from_slice(&chunk);
        }
        let content = String::from_utf8(bytes).map_err(|_| "正文不是有效 UTF-8")?;
        validate_content(&content)?;
        return Ok(Page {
            title: String::new(),
            content,
        });
    }
    Err("重定向次数超过限制".into())
}

async fn read_with<T, F, Fut>(
    transport: &T,
    input: &str,
    budget: Duration,
    fallback: F,
) -> ReadResult
where
    T: Transport + Sync,
    F: FnOnce() -> Fut,
    Fut: Future<Output = Result<Page, String>>,
{
    let original = match target(input) {
        Ok(url) => url,
        Err(error) => {
            return ReadResult {
                page: Err(error),
                method: None,
                final_url: None,
                attempts: Vec::new(),
            }
        }
    };
    let mut attempts = Vec::new();
    let mut discovered = None;
    let mut blocked_original = false;
    let suffix = suffix_candidate(&original);
    let mut visited = HashSet::new();
    let native = tokio::time::timeout(budget, async {
        for method in ["native_accept", "native_link", "native_path"] {
            let candidate = match method {
                "native_accept" => Some(original.clone()),
                "native_link" => discovered.clone(),
                _ => suffix.clone(),
            };
            let Some(mut candidate) = candidate else {
                continue;
            };
            candidate.set_fragment(None);
            if !visited.insert(candidate.to_string()) {
                continue;
            }
            let started = Instant::now();
            attempts.push(ReadAttempt {
                method: method.into(),
                url: candidate.to_string(),
                final_url: None,
                status_code: None,
                elapsed_ms: 0,
                error: None,
            });
            let attempt = attempts.last_mut().expect("读取尝试已记录");
            let result = native_candidate(
                transport,
                candidate,
                method,
                attempt,
                &mut discovered,
                &mut blocked_original,
            )
            .await;
            attempt.elapsed_ms = started.elapsed().as_millis() as u64;
            match result {
                Ok(page) => return Some(page),
                Err(error) => attempt.error = Some(error),
            }
            if blocked_original {
                break;
            }
        }
        None
    })
    .await;
    match native {
        Ok(Some(page)) => {
            let last = attempts.last().expect("读取尝试已记录");
            return ReadResult {
                page: Ok(page),
                method: Some(last.method.clone()),
                final_url: last.final_url.clone(),
                attempts,
            };
        }
        Err(_) => {
            if let Some(attempt) = attempts.last_mut() {
                attempt.error = Some("原生读取超过总时间预算".into());
                let previous: u64 = attempts
                    .iter()
                    .take(attempts.len().saturating_sub(1))
                    .map(|attempt| attempt.elapsed_ms)
                    .sum();
                attempts.last_mut().unwrap().elapsed_ms =
                    (budget.as_millis() as u64).saturating_sub(previous);
            }
        }
        _ => {}
    }
    if blocked_original {
        return ReadResult {
            page: Err("安全校验拒绝原始目标，未调用 DeepSeek fetch".into()),
            method: None,
            final_url: None,
            attempts,
        };
    }
    let started = Instant::now();
    let page = fallback().await.and_then(|page| {
        if page.content.trim().is_empty() {
            Err("DeepSeek fetch 返回空网页正文".into())
        } else {
            Ok(page)
        }
    });
    let error = page.as_ref().err().cloned();
    attempts.push(ReadAttempt {
        method: "deepseek".into(),
        url: original.to_string(),
        final_url: None,
        status_code: None,
        elapsed_ms: started.elapsed().as_millis() as u64,
        error,
    });
    let method = page.as_ref().ok().map(|_| "deepseek".into());
    let page = page.map_err(|_| {
        format!(
            "网页读取失败：{}",
            attempts
                .iter()
                .filter_map(|attempt| attempt
                    .error
                    .as_ref()
                    .map(|error| format!("{}：{error}", attempt.method)))
                .collect::<Vec<_>>()
                .join("；")
        )
    });
    ReadResult {
        page,
        method,
        final_url: None,
        attempts,
    }
}

pub(super) async fn read<F, Fut>(input: &str, fallback: F) -> ReadResult
where
    F: FnOnce() -> Fut,
    Fut: Future<Output = Result<Page, String>>,
{
    read_with(&PublicHttp, input, NATIVE_BUDGET, fallback).await
}

#[cfg(test)]
#[path = "reader_tests.rs"]
mod tests;
