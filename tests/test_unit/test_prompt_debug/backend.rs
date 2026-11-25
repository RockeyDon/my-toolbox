#[path = "../../../src-tauri/src/prompt_debug/config.rs"]
mod config;
#[path = "../../../src-tauri/src/prompt_debug/stream.rs"]
mod stream;

use config::{Config, ConfigStore, Mode, ModelConfig};
use std::os::unix::fs::PermissionsExt;
use stream::{build_request, parse_event, SseEvent, SseParser, Step};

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
