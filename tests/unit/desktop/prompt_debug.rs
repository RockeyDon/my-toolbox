#![allow(dead_code)]
#[path = "../../../desktop/src/prompt_debug/config.rs"]
mod config;
#[path = "../../../desktop/src/model_client/mod.rs"]
mod model_client;
#[path = "../../../desktop/src/prompt_debug/stream.rs"]
mod stream;

use config::{Config, ConfigStore, Mode, ModelConfig};
use model_client::protocol::{parse_event, SseEvent, SseParser, Step};
use std::os::unix::fs::PermissionsExt;
use stream::build_request;

fn model(id: &str, name: &str, mode: Mode, selected: bool) -> ModelConfig {
    ModelConfig {
        id: id.into(),
        name: name.into(),
        base_url: "https://api.example.com/v1/".into(),
        api_key: "sk-secret".into(),
        model: "demo".into(),
        mode,
        selected,
    }
}

fn config(models: Vec<ModelConfig>) -> Config {
    Config { version: 1, models }
}

#[test]
fn validation_requires_exactly_one_selected() {
    assert!(config(vec![]).validate().is_ok());
    assert!(config(vec![model("a", "A", Mode::Responses, false)])
        .validate()
        .is_err());
    let both = config(vec![
        model("a", "A", Mode::Responses, true),
        model("b", "B", Mode::Messages, true),
    ]);
    assert!(both.validate().is_err());
}

#[test]
fn normalize_selects_first_when_none_selected() {
    let mut value = config(vec![
        model("a", " A ", Mode::Responses, false),
        model("b", "B", Mode::Messages, false),
    ]);
    value.normalize();
    assert!(value.models[0].selected && !value.models[1].selected);
    assert_eq!(value.models[0].name, "A");
    assert!(value.validate().is_ok());
}

#[test]
fn validation_rejects_bad_fields() {
    let mut bad = model("a", "A", Mode::Responses, true);
    bad.base_url = "ftp://x".into();
    assert!(config(vec![bad]).validate().is_err());
    let mut empty = model("a", "A", Mode::Responses, true);
    empty.api_key = " ".into();
    assert!(config(vec![empty]).validate().is_err());
    let duplicate = config(vec![
        model("a", "A", Mode::Responses, true),
        model("b", "A", Mode::Messages, false),
    ]);
    assert!(duplicate.validate().is_err());
}

#[test]
fn store_persists_with_private_permissions() {
    let directory = std::env::temp_dir().join(format!("toolbox-pd-{}", uuid::Uuid::new_v4()));
    let path = directory.join("prompt-debug.json");
    let store = ConfigStore::new(path.clone());
    assert!(store.load().unwrap().models.is_empty());
    store
        .save(config(vec![model("a", "A", Mode::ChatCompletions, false)]))
        .unwrap();
    let reloaded = ConfigStore::new(path.clone()).load().unwrap();
    assert!(reloaded.models[0].selected);
    assert_eq!(
        std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
        0o600
    );
    std::fs::remove_dir_all(directory).unwrap();
}

#[test]
fn sse_parser_handles_split_chunks_and_crlf() {
    let mut parser = SseParser::default();
    assert!(parser.push(b"event: ping\r\nda").is_empty());
    let events = parser.push(b"ta: {\"a\":1}\r\n\r\ndata: x\n");
    assert_eq!(
        events,
        vec![SseEvent {
            event: Some("ping".into()),
            data: "{\"a\":1}".into()
        }]
    );
    assert_eq!(
        parser.finish(),
        vec![SseEvent {
            event: None,
            data: "x".into()
        }]
    );
}

fn event(data: &str) -> SseEvent {
    SseEvent {
        event: None,
        data: data.into(),
    }
}

#[test]
fn parses_chat_completions() {
    let mode = Mode::ChatCompletions;
    assert_eq!(
        parse_event(
            mode,
            &event(r#"{"choices":[{"delta":{"content":"你好"}}]}"#)
        ),
        Ok(Step::Delta("你好".into()))
    );
    assert_eq!(
        parse_event(
            mode,
            &event(r#"{"choices":[{"delta":{"role":"assistant","content":""}}]}"#)
        ),
        Ok(Step::Ignore)
    );
    assert_eq!(parse_event(mode, &event("[DONE]")), Ok(Step::Done));
    assert_eq!(
        parse_event(mode, &event(r#"{"error":{"message":"bad"}}"#)),
        Err("bad".into())
    );
}

#[test]
fn parses_responses() {
    let mode = Mode::Responses;
    assert_eq!(
        parse_event(
            mode,
            &event(r#"{"type":"response.output_text.delta","delta":"hi"}"#)
        ),
        Ok(Step::Delta("hi".into()))
    );
    assert_eq!(
        parse_event(mode, &event(r#"{"type":"response.created"}"#)),
        Ok(Step::Ignore)
    );
    assert_eq!(
        parse_event(mode, &event(r#"{"type":"response.completed"}"#)),
        Ok(Step::Done)
    );
    assert_eq!(
        parse_event(
            mode,
            &event(r#"{"type":"response.failed","response":{"error":{"message":"quota"}}}"#)
        ),
        Err("quota".into())
    );
}

#[test]
fn parses_messages() {
    let mode = Mode::Messages;
    assert_eq!(
        parse_event(
            mode,
            &event(r#"{"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}"#)
        ),
        Ok(Step::Delta("ok".into()))
    );
    assert_eq!(
        parse_event(mode, &event(r#"{"type":"message_stop"}"#)),
        Ok(Step::Done)
    );
    assert_eq!(
        parse_event(
            mode,
            &event(r#"{"type":"error","error":{"message":"overloaded"}}"#)
        ),
        Err("overloaded".into())
    );
}

#[test]
fn builds_requests_for_each_mode() {
    let chat = build_request(&model("a", "A", Mode::ChatCompletions, true), "", "u");
    assert_eq!(chat.url, "https://api.example.com/v1/chat/completions");
    assert_eq!(chat.body["messages"].as_array().unwrap().len(), 1);
    let chat = build_request(&model("a", "A", Mode::ChatCompletions, true), "s", "u");
    assert_eq!(chat.body["messages"][0]["role"], "system");
    assert_eq!(chat.body["thinking"]["type"], "disabled");
    let responses = build_request(&model("a", "A", Mode::Responses, true), "s", "u");
    assert_eq!(responses.url, "https://api.example.com/v1/responses");
    assert_eq!(responses.body["instructions"], "s");
    assert_eq!(responses.headers[0].1, "Bearer sk-secret");
    let messages = build_request(&model("a", "A", Mode::Messages, true), "", "u");
    assert_eq!(messages.url, "https://api.example.com/v1/messages");
    assert!(messages.body.get("system").is_none());
    assert_eq!(messages.body["max_tokens"], 4096);
    assert_eq!(messages.headers[0], ("x-api-key", "sk-secret".to_string()));
}

#[test]
fn find_returns_model_by_id() {
    let value = config(vec![
        model("a", "A", Mode::Responses, true),
        model("b", "B", Mode::Messages, false),
    ]);
    assert_eq!(value.find("b").map(|item| item.name.as_str()), Some("B"));
    assert!(value.find("missing").is_none());
}

#[test]
fn rejects_malformed_and_truncated_protocol_output() {
    assert!(parse_event(Mode::ChatCompletions, &event("{bad")).is_err());
    assert!(parse_event(
        Mode::ChatCompletions,
        &event(r#"{"choices":[{"finish_reason":"length"}]}"#)
    )
    .is_err());
    assert!(parse_event(Mode::Responses, &event(r#"{"type":"response.incomplete"}"#)).is_err());
    assert!(parse_event(
        Mode::Messages,
        &event(r#"{"type":"message_delta","delta":{"stop_reason":"max_tokens"}}"#)
    )
    .is_err());
}

async fn complete_response(mode: Mode, status: &str, body: &str) -> Result<String, String> {
    use std::io::{Read, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let response = format!("HTTP/1.1 {status}\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
    let server = std::thread::spawn(move || {
        let (mut connection, _) = listener.accept().unwrap();
        connection
            .set_read_timeout(Some(std::time::Duration::from_secs(5)))
            .unwrap();
        let mut request = Vec::new();
        let mut buffer = [0; 4096];
        loop {
            let size = connection.read(&mut buffer).unwrap();
            request.extend_from_slice(&buffer[..size]);
            if let Some(end) = request.windows(4).position(|part| part == b"\r\n\r\n") {
                let headers = String::from_utf8_lossy(&request[..end]).to_ascii_lowercase();
                let length: usize = headers
                    .lines()
                    .find_map(|line| line.strip_prefix("content-length: "))
                    .unwrap()
                    .parse()
                    .unwrap();
                if request.len() >= end + 4 + length {
                    break;
                }
            }
            assert_ne!(size, 0);
        }
        connection.write_all(response.as_bytes()).unwrap();
    });
    let mut profile = model("a", "A", mode, true).profile();
    profile.base_url = format!("http://{address}/v1");
    let result = model_client::complete(&reqwest::Client::new(), &profile, "system", "input").await;
    server.join().unwrap();
    result
}

#[tokio::test]
async fn collects_all_three_streaming_protocols() {
    let samples = [
        (Mode::ChatCompletions, "data: {\"choices\":[{\"delta\":{\"content\":\"你\"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"好\"}}]}\n\ndata: [DONE]\n\n"),
        (Mode::Responses, "data: {\"type\":\"response.output_text.delta\",\"delta\":\"你好\"}\n\ndata: {\"type\":\"response.completed\"}\n\n"),
        (Mode::Messages, "data: {\"type\":\"content_block_delta\",\"delta\":{\"text\":\"你好\"}}\n\ndata: {\"type\":\"message_stop\"}\n\n"),
    ];
    for (mode, body) in samples {
        assert_eq!(
            complete_response(mode, "200 OK", body).await.unwrap(),
            "你好"
        );
    }
}

#[tokio::test]
async fn reports_http_errors_empty_output_and_interrupted_streams() {
    let http = complete_response(
        Mode::ChatCompletions,
        "401 Unauthorized",
        "invalid sk-secret",
    )
    .await
    .unwrap_err();
    assert!(http.contains("401") && !http.contains("sk-secret"));
    assert!(
        complete_response(Mode::ChatCompletions, "200 OK", "data: [DONE]\n\n")
            .await
            .unwrap_err()
            .contains("空文本")
    );
    let partial = "data: {\"choices\":[{\"delta\":{\"content\":\"partial\"}}]}\n\n";
    assert!(complete_response(Mode::ChatCompletions, "200 OK", partial)
        .await
        .unwrap_err()
        .contains("提前结束"));
}
