use super::config::{Mode, ModelProfile};
use serde_json::{json, Value};

#[derive(Debug, Clone, PartialEq)]
pub struct SseEvent {
    pub event: Option<String>,
    pub data: String,
}

#[derive(Default)]
pub struct SseParser {
    buffer: Vec<u8>,
    event: Option<String>,
    data: Vec<String>,
}

impl SseParser {
    pub fn push(&mut self, chunk: &[u8]) -> Vec<SseEvent> {
        self.buffer.extend_from_slice(chunk);
        let mut events = Vec::new();
        while let Some(position) = self.buffer.iter().position(|byte| *byte == b'\n') {
            let mut line: Vec<u8> = self.buffer.drain(..=position).collect();
            line.pop();
            if line.last() == Some(&b'\r') {
                line.pop();
            }
            self.line(&String::from_utf8_lossy(&line), &mut events);
        }
        events
    }

    pub fn finish(&mut self) -> Vec<SseEvent> {
        let mut events = Vec::new();
        if !self.buffer.is_empty() {
            let rest = std::mem::take(&mut self.buffer);
            self.line(
                String::from_utf8_lossy(&rest).trim_end_matches('\r'),
                &mut events,
            );
        }
        self.line("", &mut events);
        events
    }

    fn line(&mut self, line: &str, events: &mut Vec<SseEvent>) {
        if line.is_empty() {
            if !self.data.is_empty() {
                events.push(SseEvent {
                    event: self.event.take(),
                    data: self.data.join("\n"),
                });
                self.data.clear();
            }
            self.event = None;
            return;
        }
        if line.starts_with(':') {
            return;
        }
        let (field, value) = match line.split_once(':') {
            Some((field, value)) => (field, value.strip_prefix(' ').unwrap_or(value)),
            None => (line, ""),
        };
        match field {
            "event" => self.event = Some(value.into()),
            "data" => self.data.push(value.into()),
            _ => {}
        }
    }
}

#[derive(Debug, PartialEq)]
pub enum Step {
    Delta(String),
    Done,
    Ignore,
}

pub struct Request {
    pub url: String,
    pub headers: Vec<(&'static str, String)>,
    pub body: Value,
}

pub fn build_request(model: &ModelProfile, system: &str, user: &str) -> Request {
    let base = model.base_url.trim().trim_end_matches('/');
    let system = system.trim();
    let bearer = vec![("authorization", format!("Bearer {}", model.api_key))];
    match model.mode {
        Mode::ChatCompletions => {
            let mut messages = Vec::new();
            if !system.is_empty() {
                messages.push(json!({ "role": "system", "content": system }));
            }
            messages.push(json!({ "role": "user", "content": user }));
            Request {
                url: format!("{base}/chat/completions"),
                headers: bearer,
                body: json!({ "model": model.model, "messages": messages, "stream": true, "thinking": { "type": "disabled" } }),
            }
        }
        Mode::Responses => {
            let mut body = json!({ "model": model.model, "input": user, "stream": true });
            if !system.is_empty() {
                body["instructions"] = json!(system);
            }
            Request {
                url: format!("{base}/responses"),
                headers: bearer,
                body,
            }
        }
        Mode::Messages => {
            let mut body = json!({
                "model": model.model,
                "max_tokens": 4096,
                "messages": [{ "role": "user", "content": user }],
                "stream": true,
            });
            if !system.is_empty() {
                body["system"] = json!(system);
            }
            Request {
                url: format!("{base}/messages"),
                headers: vec![
                    ("x-api-key", model.api_key.clone()),
                    ("anthropic-version", "2023-06-01".into()),
                ],
                body,
            }
        }
    }
}

#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Message {
    pub role: String,
    pub content: String,
}

pub fn build_messages_request(model: &ModelProfile, system: &str, messages: &[Message]) -> Request {
    let mut request = build_request(model, system, "");
    let values: Vec<Value> = messages
        .iter()
        .map(|m| json!({"role": m.role, "content": m.content}))
        .collect();
    match model.mode {
        Mode::ChatCompletions => {
            let mut all = Vec::new();
            if !system.trim().is_empty() {
                all.push(json!({"role": "system", "content": system.trim()}));
            }
            all.extend(values);
            request.body["messages"] = json!(all);
        }
        Mode::Responses => request.body["input"] = json!(values),
        Mode::Messages => request.body["messages"] = json!(values),
    }
    request
}

fn error_message(value: &Value) -> String {
    let error = value.get("error").unwrap_or(value);
    let error = error.get("error").unwrap_or(error);
    error
        .get("message")
        .and_then(Value::as_str)
        .map(String::from)
        .unwrap_or_else(|| error.to_string())
}

pub fn parse_event(mode: Mode, event: &SseEvent) -> Result<Step, String> {
    let data = event.data.trim();
    if data == "[DONE]" {
        return Ok(Step::Done);
    }
    let value: Value = match serde_json::from_str(data) {
        Ok(value) => value,
        Err(error) => return Err(format!("模型事件不是有效 JSON：{error}")),
    };
    let kind = value
        .get("type")
        .and_then(Value::as_str)
        .or(event.event.as_deref())
        .unwrap_or("");
    let text = |value: Option<&Value>| match value.and_then(Value::as_str) {
        Some(text) if !text.is_empty() => Step::Delta(text.into()),
        _ => Step::Ignore,
    };
    match mode {
        Mode::ChatCompletions => {
            if value.get("error").is_some() {
                return Err(error_message(&value));
            }
            if let Some(reason) = value
                .pointer("/choices/0/finish_reason")
                .and_then(Value::as_str)
            {
                if reason != "stop" && reason != "tool_calls" {
                    return Err(format!("模型输出未完整结束：{reason}"));
                }
            }
            Ok(text(value.pointer("/choices/0/delta/content")))
        }
        Mode::Responses => match kind {
            "response.output_text.delta" => Ok(text(value.get("delta"))),
            "response.completed" => Ok(Step::Done),
            "response.incomplete" => Err("模型响应不完整".into()),
            "response.failed" => Err(value
                .pointer("/response/error/message")
                .and_then(Value::as_str)
                .unwrap_or("响应失败")
                .into()),
            "error" => Err(error_message(&value)),
            _ => Ok(Step::Ignore),
        },
        Mode::Messages => match kind {
            "content_block_delta" => Ok(text(value.pointer("/delta/text"))),
            "message_delta"
                if value.pointer("/delta/stop_reason").and_then(Value::as_str)
                    == Some("max_tokens") =>
            {
                Err("模型输出达到长度限制".into())
            }
            "message_stop" => Ok(Step::Done),
            "error" => Err(error_message(&value)),
            _ => Ok(Step::Ignore),
        },
    }
}
