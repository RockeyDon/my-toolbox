pub mod config;
pub mod stream;

use crate::model_client::{execute, redact};
use config::{Config, ConfigStore};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use stream::build_request;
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
            result = execute(&client, http, model.mode, |text| {
                let elapsed = start.elapsed().as_millis() as u64;
                let _ = first.compare_exchange(u64::MAX, elapsed, Ordering::SeqCst, Ordering::SeqCst);
                let _ = channel.send(Event::Delta { text });
            }) => Some(result),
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
