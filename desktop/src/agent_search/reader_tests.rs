use super::*;
use std::{
    collections::VecDeque,
    io::{BufRead, BufReader, Write},
    net::TcpListener,
    sync::{Arc, Mutex},
};

struct Fixture {
    replies: Mutex<VecDeque<Vec<u8>>>,
    requests: Arc<Mutex<Vec<String>>>,
}

impl Fixture {
    fn new(replies: Vec<String>) -> Self {
        Self {
            replies: Mutex::new(replies.into_iter().map(String::into_bytes).collect()),
            requests: Arc::default(),
        }
    }
}

impl Transport for Fixture {
    async fn resolve(&self, url: &Url) -> Result<Vec<SocketAddr>, ReadError> {
        if url.host_str() == Some("private.test") {
            return Err(ReadError::Unsafe("安全校验拒绝非公网地址".into()));
        }
        Ok(vec!["93.184.216.34:80".parse().unwrap()])
    }

    async fn send(&self, url: &Url, _addresses: &[SocketAddr]) -> Result<Response, String> {
        let reply = self
            .replies
            .lock()
            .unwrap()
            .pop_front()
            .expect("出现未预期的原生请求");
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let requests = self.requests.clone();
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(2)))
                .unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut request = String::new();
            loop {
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                if line == "\r\n" || line.is_empty() {
                    break;
                }
                request.push_str(&line);
            }
            requests.lock().unwrap().push(request);
            let _ = stream.write_all(&reply);
        });
        let mut local = url.clone();
        local.set_port(Some(address.port())).unwrap();
        PublicHttp.send(&local, &[address]).await
    }
}

fn response(status: u16, headers: &str, body: &str) -> String {
    format!(
        "HTTP/1.1 {status} Test\r\nConnection: close\r\nContent-Length: {}\r\n{headers}\r\n{body}",
        body.len()
    )
}

fn markdown(body: &str) -> String {
    response(200, "Content-Type: text/markdown; charset=utf-8\r\n", body)
}

async fn no_fallback() -> Result<Page, String> {
    panic!("原生成功不应调用 DeepSeek")
}

#[tokio::test]
async fn native_markdown_uses_accept_and_never_sends_credentials() {
    let fixture = Fixture::new(vec![markdown(
        "# Installation\nRun the documented installer.",
    )]);
    let result = read_with(
        &fixture,
        "http://public.test/docs?q=1#top",
        NATIVE_BUDGET,
        no_fallback,
    )
    .await;
    assert!(result.page.unwrap().content.contains("Installation"));
    assert_eq!(result.method.as_deref(), Some("native_accept"));
    assert_eq!(result.attempts.len(), 1);
    assert!(!result.final_url.unwrap().contains('#'));
    let request = fixture.requests.lock().unwrap()[0].to_ascii_lowercase();
    assert!(request.starts_with("get /docs?q=1 "));
    assert!(request.contains("accept: text/markdown"));
    assert!(request.contains("accept-encoding: identity"));
    assert!(!request.contains("authorization:"));
    assert!(!request.contains("cookie:"));
}

#[tokio::test]
#[ignore = "requires public Internet; never calls paid APIs"]
async fn live_docker_markdown_without_deepseek() {
    let result = read("https://docs.docker.com/engine/install/centos/", || async {
        Err("本次验证禁止调用 DeepSeek fetch".into())
    })
    .await;
    let method = result.method.clone();
    let final_url = result.final_url.clone();
    assert!(result.page.unwrap().content.contains("Docker"));
    assert!(method
        .as_deref()
        .is_some_and(|method| method.starts_with("native_")));
    println!("method={method:?}, final_url={final_url:?}");
}

#[tokio::test]
async fn declared_markdown_is_used_before_suffix() {
    let fixture = Fixture::new(vec![
        response(200, "Content-Type: text/html\r\nLink: </ignored>; rel=help, </export?format=md>; rel=\"alternate\"; type=\"text/markdown\"\r\n", "<html>Page</html>"),
        response(200, "Content-Type: text/plain\r\n", "# Export\nUseful page contents."),
    ]);
    let result = read_with(
        &fixture,
        "http://public.test/docs",
        NATIVE_BUDGET,
        no_fallback,
    )
    .await;
    assert!(result.page.is_ok());
    assert_eq!(result.method.as_deref(), Some("native_link"));
    assert_eq!(
        result.attempts[1].url,
        "http://public.test/export?format=md"
    );
    assert!(result.attempts[0].error.is_some());
}

#[tokio::test]
async fn unsupported_html_uses_index_md_and_preserves_query() {
    let fixture = Fixture::new(vec![
        response(200, "Content-Type: text/html\r\n", "<html>Page</html>"),
        markdown("# Contents"),
    ]);
    let result = read_with(
        &fixture,
        "http://public.test/docs/?version=2",
        NATIVE_BUDGET,
        no_fallback,
    )
    .await;
    assert!(result.page.is_ok());
    assert_eq!(result.method.as_deref(), Some("native_path"));
    assert_eq!(
        result.attempts[1].url,
        "http://public.test/docs/index.md?version=2"
    );
}

#[tokio::test]
async fn duplicate_alternative_is_not_requested_twice() {
    let fixture = Fixture::new(vec![
        response(200, "Content-Type: text/html\r\nLink: </docs.md>; rel=alternate; type=\"text/markdown\"\r\n", "HTML"),
        response(404, "Content-Type: text/markdown\r\n", "# Missing"),
    ]);
    let result = read_with(
        &fixture,
        "http://public.test/docs",
        NATIVE_BUDGET,
        || async {
            Ok(Page {
                title: "Fetched".into(),
                content: "Fallback contents".into(),
            })
        },
    )
    .await;
    assert!(result.page.is_ok());
    assert_eq!(result.method.as_deref(), Some("deepseek"));
    assert_eq!(result.attempts.len(), 3);
    assert_eq!(fixture.requests.lock().unwrap().len(), 2);
}

#[tokio::test]
async fn invalid_native_bodies_fall_back_and_empty_fallback_is_an_error() {
    for body in [
        "",
        "<html>fake markdown</html>",
        "# 404 Not Found",
        "# Access denied",
        "# Just a moment...",
        "> ## Documentation Index\n> Browse documentation\n\n# Page Not Found",
    ] {
        let fixture = Fixture::new(vec![markdown(body)]);
        let result = read_with(
            &fixture,
            "http://public.test/page.md",
            NATIVE_BUDGET,
            || async {
                Ok(Page {
                    title: String::new(),
                    content: " ".into(),
                })
            },
        )
        .await;
        assert!(result.page.unwrap_err().contains("空网页正文"));
        assert_eq!(result.attempts.len(), 2);
        assert!(result.attempts[0].error.is_some());
        assert!(result.attempts[1].error.is_some());
    }
}

#[tokio::test]
async fn oversized_invalid_encoding_and_plain_original_are_rejected() {
    let replies = [
        response(
            200,
            "Content-Type: text/markdown\r\n",
            &"x".repeat(MAX_BODY + 1),
        ),
        response(
            200,
            "Content-Type: text/plain\r\n",
            "# Not negotiated Markdown",
        ),
    ];
    for reply in replies {
        let fixture = Fixture::new(vec![reply]);
        let result = read_with(
            &fixture,
            "http://public.test/page.pdf",
            NATIVE_BUDGET,
            || async { Err("fetch unavailable".into()) },
        )
        .await;
        assert!(result.page.is_err());
        assert_eq!(result.attempts.len(), 2);
    }
    let mut invalid_utf8 = markdown("x").into_bytes();
    *invalid_utf8.last_mut().unwrap() = 0xff;
    let body = "x".repeat(MAX_BODY + 1);
    let chunked = format!("HTTP/1.1 200 OK\r\nContent-Type: text/markdown\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n{:X}\r\n{}\r\n0\r\n\r\n", body.len(), body).into_bytes();
    for (reply, expected) in [(invalid_utf8, "UTF-8"), (chunked, "1 MiB")] {
        let fixture = Fixture {
            replies: Mutex::new(VecDeque::from([reply])),
            requests: Arc::default(),
        };
        let result = read_with(
            &fixture,
            "http://public.test/page.md",
            NATIVE_BUDGET,
            || async { Err("fetch failed".into()) },
        )
        .await;
        assert!(result.attempts[0]
            .error
            .as_ref()
            .unwrap()
            .contains(expected));
    }
}

struct Rebinding {
    fixture: Fixture,
    resolutions: std::sync::atomic::AtomicUsize,
}

impl Transport for Rebinding {
    async fn resolve(&self, _: &Url) -> Result<Vec<SocketAddr>, ReadError> {
        let count = self
            .resolutions
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let address = if count == 0 {
            "93.184.216.34:80"
        } else {
            "127.0.0.1:80"
        };
        let addresses = vec![address.parse().unwrap()];
        check_addresses(&addresses)?;
        Ok(addresses)
    }
    async fn send(&self, url: &Url, addresses: &[SocketAddr]) -> Result<Response, String> {
        self.fixture.send(url, addresses).await
    }
}

#[tokio::test]
async fn redirect_dns_rebinding_is_rejected_before_connecting() {
    let transport = Rebinding {
        fixture: Fixture::new(vec![response(302, "Location: /redirected.md\r\n", "")]),
        resolutions: 0.into(),
    };
    let result = read_with(
        &transport,
        "http://public.test/page.md",
        NATIVE_BUDGET,
        || async { Err("fetch failed".into()) },
    )
    .await;
    assert!(result.attempts[0]
        .error
        .as_ref()
        .unwrap()
        .contains("非公网"));
    assert_eq!(transport.fixture.requests.lock().unwrap().len(), 1);
    assert_eq!(
        transport
            .resolutions
            .load(std::sync::atomic::Ordering::SeqCst),
        2
    );
}

#[tokio::test]
async fn safe_redirect_is_recorded_but_private_redirect_is_not_requested() {
    let fixture = Fixture::new(vec![
        response(302, "Location: http://other.test/final.md\r\n", ""),
        markdown("# Final"),
    ]);
    let result = read_with(
        &fixture,
        "http://public.test/page.md",
        NATIVE_BUDGET,
        no_fallback,
    )
    .await;
    assert!(result.page.is_ok());
    assert_eq!(
        result.final_url.as_deref(),
        Some("http://other.test/final.md")
    );
    let fixture = Fixture::new(vec![response(
        302,
        "Location: http://127.0.0.1/secret\r\n",
        "",
    )]);
    let result = read_with(
        &fixture,
        "http://public.test/page.md",
        NATIVE_BUDGET,
        || async { Err("fetch failed".into()) },
    )
    .await;
    assert!(result.page.is_err());
    assert!(result.attempts[0]
        .error
        .as_ref()
        .unwrap()
        .contains("非公网"));
    assert_eq!(fixture.requests.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn unsafe_alternate_is_skipped_and_safe_suffix_can_succeed() {
    let fixture = Fixture::new(vec![
        response(200, "Content-Type: text/html\r\nLink: <http://private.test/secret>; rel=alternate; type=\"text/markdown\"\r\n", "HTML"),
        markdown("# Public page"),
    ]);
    let result = read_with(
        &fixture,
        "http://public.test/docs",
        NATIVE_BUDGET,
        no_fallback,
    )
    .await;
    assert!(result.page.is_ok());
    assert_eq!(result.attempts.len(), 3);
    assert!(result.attempts[1]
        .error
        .as_ref()
        .unwrap()
        .contains("非公网"));
    assert_eq!(fixture.requests.lock().unwrap().len(), 2);
}

#[tokio::test]
async fn unsafe_original_never_calls_native_or_fallback() {
    let fixture = Fixture::new(vec![]);
    for url in [
        "http://127.1/",
        "http://[::1]/",
        "http://private.test/",
        "http://user:pass@public.test/",
        "file:///etc/passwd",
    ] {
        let result = read_with(&fixture, url, NATIVE_BUDGET, no_fallback).await;
        assert!(result.page.is_err(), "{url}");
        assert!(fixture.requests.lock().unwrap().is_empty());
    }
}

struct Slow;
impl Transport for Slow {
    async fn resolve(&self, _: &Url) -> Result<Vec<SocketAddr>, ReadError> {
        tokio::time::sleep(Duration::from_secs(1)).await;
        unreachable!()
    }
    async fn send(&self, _: &Url, _: &[SocketAddr]) -> Result<Response, String> {
        unreachable!()
    }
}

#[tokio::test]
async fn native_budget_records_timeout_and_falls_back_once() {
    let result = read_with(
        &Slow,
        "http://public.test/docs",
        Duration::from_millis(10),
        || async {
            Ok(Page {
                title: String::new(),
                content: "Fallback".into(),
            })
        },
    )
    .await;
    assert!(result.page.is_ok());
    assert_eq!(result.attempts.len(), 2);
    assert!(result.attempts[0]
        .error
        .as_ref()
        .unwrap()
        .contains("总时间预算"));
    assert_eq!(result.attempts[0].elapsed_ms, 10);
}

#[test]
fn rejects_special_ip_ranges_and_mixed_dns_answers() {
    for address in [
        "0.0.0.0",
        "10.1.2.3",
        "100.64.1.1",
        "127.0.0.1",
        "169.254.169.254",
        "172.16.1.1",
        "192.168.1.1",
        "192.0.0.8",
        "192.0.2.1",
        "192.88.99.1",
        "198.18.0.1",
        "198.51.100.2",
        "203.0.113.1",
        "224.0.0.1",
        "255.255.255.255",
        "::1",
        "::",
        "::ffff:127.0.0.1",
        "64:ff9b::7f00:1",
        "fc00::1",
        "fe80::1",
        "ff02::1",
        "2001:db8::1",
        "2002:7f00:1::",
        "3fff::1",
    ] {
        assert!(!public_ip(address.parse().unwrap()), "{address}");
    }
    for address in [
        "1.1.1.1",
        "8.8.8.8",
        "93.184.216.34",
        "2606:4700:4700::1111",
        "2001:4860:4860::8888",
    ] {
        assert!(public_ip(address.parse().unwrap()), "{address}");
    }
    assert!(check_addresses(&[
        "1.1.1.1:80".parse().unwrap(),
        "127.0.0.1:80".parse().unwrap()
    ])
    .is_err());
    assert!(check_addresses(&[]).is_err());
}

#[test]
fn suffixes_are_bounded_and_link_parser_handles_quoted_commas() {
    for path in [
        "page.md",
        "page.md.txt",
        "page.markdown",
        "file.pdf",
        "file.zip",
        "logo.PNG",
    ] {
        assert!(
            suffix_candidate(&Url::parse(&format!("https://public.test/{path}")).unwrap())
                .is_none()
        );
    }
    let mut headers = header::HeaderMap::new();
    headers.insert(
        header::LINK,
        "</page.md?q=a,b>; title=\"a,b\"; rel=\"alternate help\"; type=\"text/markdown\""
            .parse()
            .unwrap(),
    );
    assert_eq!(
        alternate(&headers, &Url::parse("https://public.test/docs").unwrap())
            .unwrap()
            .as_str(),
        "https://public.test/page.md?q=a,b"
    );
}
