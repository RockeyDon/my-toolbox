pub mod config;
pub mod stream;

use config::{Config, ConfigStore, Mode};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use stream::{build_request, parse_event, Request, SseParser, Step};
use tauri::{ipc::Channel, Manager, State};
use tokio::sync::oneshot;

type Running = Arc<Mutex<Option<(String, oneshot::Sender<()>)>>>;

pub struct PromptDebug {
    pub config: ConfigStore,
    running: Running,
    client: reqwest::Client,
}

pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    let path = app.path().app_data_dir()?.join("prompt-debug.json");
    app.manage(PromptDebug::new(path));
    Ok(())
}

impl PromptDebug {
    pub fn new(path: std::path::PathBuf) -> Self {
        Self {
            config: ConfigStore::new(path),
            running: Arc::new(Mutex::new(None)),
            client: reqwest::Client::builder()
                .connect_timeout(Duration::from_secs(30))
                .build()
                .expect("HTTP 客户端初始化失败"),
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Event {
    Delta {
        text: String,
    },
    Done {
        first_token_ms: Option<u64>,
        total_ms: u64,
    },
    Error {
        message: String,
    },
    Stopped {
        first_token_ms: Option<u64>,
        total_ms: u64,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RunRequest {
    model_id: String,
    system: String,
    user: String,
}

#[tauri::command]
pub fn pd_load(state: State<'_, PromptDebug>) -> Result<Config, String> {
    state.config.load()
}

#[tauri::command]
pub fn pd_save(state: State<'_, PromptDebug>, config: Config) -> Result<Config, String> {
    state.config.save(config)
}

#[tauri::command]
pub fn pd_run(
    state: State<'_, PromptDebug>,
    request: RunRequest,
    channel: Channel<Event>,
) -> Result<String, String> {
    if request.user.trim().is_empty() {
        return Err("USER 不可为空".into());
    }
    let config = state.config.load()?;
    let model = config.find(&request.model_id).ok_or("模型不存在")?.clone();
    let (cancel, cancelled) = oneshot::channel();
    let run_id = uuid::Uuid::new_v4().to_string();
    {
        let mut running = state.running.lock().map_err(|error| error.to_string())?;
        if running.is_some() {
            return Err("已有请求正在运行".into());
        }
        *running = Some((run_id.clone(), cancel));
    }
    let http = build_request(&model, &request.system, &request.user);
    let client = state.client.clone();
    let running = state.running.clone();
    let id = run_id.clone();
    tauri::async_runtime::spawn(async move {
        let start = Instant::now();
        let first = Arc::new(AtomicU64::new(u64::MAX));
        let outcome = tokio::select! {
            result = execute(client, http, model.mode, &channel, start, first.clone()) => Some(result),
            _ = cancelled => None,
        };
        let total_ms = start.elapsed().as_millis() as u64;
        let first_token_ms = match first.load(Ordering::SeqCst) {
            u64::MAX => None,
            value => Some(value),
        };
        let event = match outcome {
            Some(Ok(())) => Event::Done {
                first_token_ms,
                total_ms,
            },
            Some(Err(message)) => Event::Error {
                message: redact(&message, &model.api_key),
            },
            None => Event::Stopped {
                first_token_ms,
                total_ms,
            },
        };
        if let Ok(mut running) = running.lock() {
            if running.as_ref().is_some_and(|(current, _)| *current == id) {
                *running = None;
            }
        }
        let _ = channel.send(event);
    });
    Ok(run_id)
}

#[tauri::command]
pub fn pd_stop(state: State<'_, PromptDebug>, run_id: String) -> Result<(), String> {
    let mut running = state.running.lock().map_err(|error| error.to_string())?;
    if running
        .as_ref()
        .is_some_and(|(current, _)| *current == run_id)
    {
        if let Some((_, cancel)) = running.take() {
            let _ = cancel.send(());
        }
    }
    Ok(())
}

fn redact(message: &str, key: &str) -> String {
    if key.len() < 4 {
        return message.into();
    }
    message.replace(key, "***")
}

fn describe(error: &reqwest::Error) -> String {
    let mut message = error.to_string();
    let mut source = std::error::Error::source(error);
    while let Some(cause) = source {
        message.push_str(&format!("：{cause}"));
        source = cause.source();
    }
    format!("请求失败：{message}")
}

async fn execute(
    client: reqwest::Client,
    request: Request,
    mode: Mode,
    channel: &Channel<Event>,
    start: Instant,
    first: Arc<AtomicU64>,
) -> Result<(), String> {
    let mut builder = client
        .post(&request.url)
        .header("accept", "text/event-stream")
        .json(&request.body);
    for (name, value) in &request.headers {
        builder = builder.header(*name, value);
    }
    let mut response = builder.send().await.map_err(|error| describe(&error))?;
    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        let body: String = body.chars().take(2048).collect();
        return Err(format!("HTTP {status}：{body}"));
    }
    let mut parser = SseParser::default();
    let handle = |events: Vec<stream::SseEvent>| -> Result<bool, String> {
        for event in events {
            match parse_event(mode, &event)? {
                Step::Delta(text) => {
                    let elapsed = start.elapsed().as_millis() as u64;
                    let _ = first.compare_exchange(
                        u64::MAX,
                        elapsed,
                        Ordering::SeqCst,
                        Ordering::SeqCst,
                    );
                    let _ = channel.send(Event::Delta { text });
                }
                Step::Done => return Ok(true),
                Step::Ignore => {}
            }
        }
        Ok(false)
    };
    while let Some(chunk) = response.chunk().await.map_err(|error| describe(&error))? {
        if handle(parser.push(&chunk))? {
            return Ok(());
        }
    }
    handle(parser.finish())?;
    Ok(())
}
