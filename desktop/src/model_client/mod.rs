pub mod config;
pub mod protocol;

use config::{Mode, ModelProfile};
use protocol::{build_request, parse_event, Request, SseParser, Step};

pub fn redact(message: &str, key: &str) -> String {
    if key.is_empty() {
        message.into()
    } else {
        message.replace(key, "***")
    }
}
fn describe(error: reqwest::Error) -> String {
    let mut message = error.to_string();
    let mut source = std::error::Error::source(&error);
    while let Some(cause) = source {
        message.push_str(&format!("：{cause}"));
        source = cause.source();
    }
    format!("请求失败：{message}")
}
pub async fn execute(
    client: &reqwest::Client,
    request: Request,
    mode: Mode,
    mut delta: impl FnMut(String),
) -> Result<(), String> {
    let mut builder = client
        .post(&request.url)
        .header("accept", "text/event-stream")
        .json(&request.body);
    for (name, value) in &request.headers {
        builder = builder.header(*name, value);
    }
    let mut response = builder.send().await.map_err(describe)?;
    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.map_err(describe)?;
        return Err(format!(
            "HTTP {status}：{}",
            body.chars().take(2048).collect::<String>()
        ));
    }
    let mut parser = SseParser::default();
    let mut handle = |events: Vec<protocol::SseEvent>| -> Result<bool, String> {
        for event in events {
            match parse_event(mode, &event)? {
                Step::Delta(text) => delta(text),
                Step::Done => return Ok(true),
                Step::Ignore => {}
            }
        }
        Ok(false)
    };
    while let Some(chunk) = response.chunk().await.map_err(describe)? {
        if handle(parser.push(&chunk))? {
            return Ok(());
        }
    }
    if handle(parser.finish())? {
        Ok(())
    } else {
        Err("模型响应提前结束".into())
    }
}
pub async fn complete(
    client: &reqwest::Client,
    model: &ModelProfile,
    system: &str,
    user: &str,
) -> Result<String, String> {
    model.validate()?;
    let mut text = String::new();
    let result = tokio::time::timeout(
        std::time::Duration::from_secs(15),
        execute(
            client,
            build_request(model, system, user),
            model.mode,
            |part| text.push_str(&part),
        ),
    )
    .await;
    match result {
        Ok(Ok(())) if !text.trim().is_empty() => Ok(text),
        Ok(Ok(())) => Err("模型返回空文本".into()),
        Ok(Err(error)) => Err(redact(&error, &model.api_key)),
        Err(_) => Err("模型识别超时（15 秒）".into()),
    }
}
