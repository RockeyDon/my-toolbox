mod config;
mod engine;
mod reader;
mod rules;
mod trace;

use crate::model_client::protocol::Message;
use config::Config;
use rules::Official;
use serde::{Deserialize, Serialize};
use std::{
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{ipc::Channel, Manager, State};
use tokio::sync::oneshot;

type Running = Arc<Mutex<Option<(String, Option<oneshot::Sender<()>>)>>>;
pub struct AgentSearch {
    store: Arc<Mutex<rules::Store>>,
    running: Running,
    client: reqwest::Client,
}
pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    let dir = app.path().app_data_dir()?;
    std::fs::create_dir_all(&dir)?;
    let store =
        rules::Store::open(dir.join("agentic-search.json")).map_err(std::io::Error::other)?;
    let client = build_client().map_err(std::io::Error::other)?;
    app.manage(AgentSearch {
        store: Arc::new(Mutex::new(store)),
        running: Arc::new(Mutex::new(None)),
        client,
    });
    Ok(())
}
fn build_client() -> Result<reqwest::Client, reqwest::Error> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(5))
        .read_timeout(Duration::from_secs(60))
        .timeout(Duration::from_secs(300))
        .build()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RunRequest {
    request_id: String,
    text: String,
    history: Vec<Message>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Source {
    id: usize,
    title: String,
    url: String,
    date: Option<String>,
    official: bool,
    content: String,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceInfo {
    id: usize,
    title: String,
    url: String,
    date: Option<String>,
    official: bool,
    excerpt: String,
}
impl Source {
    fn public(&self) -> SourceInfo {
        SourceInfo {
            id: self.id,
            title: self.title.clone(),
            url: self.url.clone(),
            date: self.date.clone(),
            official: self.official,
            excerpt: self.content.chars().take(400).collect(),
        }
    }
}
#[allow(clippy::large_enum_variant)]
#[derive(Clone, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Event {
    Trace { trace: trace::Trace },
    Progress { stage: String },
    Sources { sources: Vec<SourceInfo> },
    Delta { text: String },
    Done,
    Stopped,
    Error { message: String },
}
#[tauri::command]
pub fn search_load_config(state: State<'_, AgentSearch>) -> Result<Config, String> {
    state.store.lock().map_err(|e| e.to_string())?.config()
}
#[tauri::command]
pub fn search_save_config(state: State<'_, AgentSearch>, config: Config) -> Result<Config, String> {
    state
        .store
        .lock()
        .map_err(|e| e.to_string())?
        .save_config(config)
}
#[tauri::command]
pub fn search_list_official(state: State<'_, AgentSearch>) -> Result<Vec<Official>, String> {
    state.store.lock().map_err(|e| e.to_string())?.officials()
}
#[tauri::command]
pub fn search_save_official(state: State<'_, AgentSearch>, item: Official) -> Result<(), String> {
    state
        .store
        .lock()
        .map_err(|e| e.to_string())?
        .save_official(item, false)
}
#[tauri::command]
pub fn search_delete_official(
    state: State<'_, AgentSearch>,
    entity: String,
    domain: String,
) -> Result<(), String> {
    state
        .store
        .lock()
        .map_err(|e| e.to_string())?
        .delete_official(&entity, &domain)
}
#[tauri::command]
pub fn search_list_blacklist(state: State<'_, AgentSearch>) -> Result<Vec<String>, String> {
    state.store.lock().map_err(|e| e.to_string())?.blacklist()
}
#[tauri::command]
pub fn search_save_blacklist(state: State<'_, AgentSearch>, domain: String) -> Result<(), String> {
    state
        .store
        .lock()
        .map_err(|e| e.to_string())?
        .save_blacklist(&domain)
}
#[tauri::command]
pub fn search_delete_blacklist(
    state: State<'_, AgentSearch>,
    domain: String,
) -> Result<(), String> {
    state
        .store
        .lock()
        .map_err(|e| e.to_string())?
        .delete_blacklist(&domain)
}
#[tauri::command]
pub fn search_run(
    state: State<'_, AgentSearch>,
    request: RunRequest,
    channel: Channel<Event>,
) -> Result<(), String> {
    if request.request_id.trim().is_empty() || request.text.trim().is_empty() {
        return Err("请求 ID 和内容不可为空".into());
    }
    if request
        .history
        .iter()
        .any(|m| !matches!(m.role.as_str(), "user" | "assistant") || m.content.trim().is_empty())
    {
        return Err("对话历史无效".into());
    }
    let config = { state.store.lock().map_err(|e| e.to_string())?.config()? };
    if config.model_profile.is_none() {
        return Err("请先配置搜索模块模型".into());
    }
    let (cancel, cancelled) = oneshot::channel();
    {
        let mut running = state.running.lock().map_err(|e| e.to_string())?;
        if running.is_some() {
            return Err("已有搜索请求正在运行".into());
        }
        *running = Some((request.request_id.clone(), Some(cancel)));
    }
    let id = request.request_id.clone();
    let running = state.running.clone();
    let store = state.store.clone();
    let client = state.client.clone();
    let secrets = [
        config.search_api_key.clone(),
        config
            .model_profile
            .as_ref()
            .map(|model| model.api_key.clone())
            .unwrap_or_default(),
    ];
    tauri::async_runtime::spawn(async move {
        let outcome = tokio::select! { result = engine::run(client, store, config, request, &channel) => match result { Ok(()) => Event::Done, Err(message) => Event::Error { message } }, _ = cancelled => Event::Stopped };
        if let Ok(mut guard) = running.lock() {
            if guard.as_ref().is_some_and(|(current, _)| current == &id) {
                *guard = None;
            }
        }
        let outcome = match outcome {
            Event::Error { message } => {
                let message = secrets
                    .iter()
                    .filter(|secret| !secret.is_empty())
                    .fold(message, |text, secret| text.replace(secret, "[REDACTED]"));
                Event::Error { message }
            }
            event => event,
        };
        let _ = channel.send(outcome);
    });
    Ok(())
}

#[tauri::command]
pub async fn search_export_markdown(
    app: tauri::AppHandle,
    markdown: String,
) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;
    tauri::async_runtime::spawn_blocking(move || {
        let file = app
            .dialog()
            .file()
            .set_file_name("智能搜索.md")
            .add_filter("Markdown", &["md"])
            .blocking_save_file();
        let Some(file) = file else {
            return Ok(false);
        };
        let path = file.into_path().map_err(|error| error.to_string())?;
        std::fs::write(path, markdown).map_err(|error| format!("导出失败：{error}"))?;
        Ok(true)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn search_open_url(url: String) -> Result<(), String> {
    let parsed = validate_url(&url)?;
    let status = tokio::process::Command::new("/usr/bin/open")
        .arg(parsed.as_str())
        .status()
        .await
        .map_err(|error| error.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("无法打开系统浏览器".into())
    }
}

fn validate_url(url: &str) -> Result<reqwest::Url, String> {
    let parsed = reqwest::Url::parse(url).map_err(|_| "网页地址无效")?;
    if !matches!(parsed.scheme(), "http" | "https")
        || parsed.host_str().is_none()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err("只允许 HTTP/HTTPS 网页地址".into());
    }
    Ok(parsed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn external_links_only_accept_web_urls_without_credentials() {
        assert!(validate_url("https://example.com/docs?q=hello").is_ok());
        assert!(validate_url("http://example.com").is_ok());
        for url in [
            "javascript:alert(1)",
            "file:///tmp/example",
            "https://user:pass@example.com",
            "--help",
            "mailto:a@example.com",
        ] {
            assert!(validate_url(url).is_err(), "{url}");
        }
    }

    #[test]
    fn existing_and_trace_events_keep_camel_case_contracts() {
        assert_eq!(
            serde_json::to_value(Event::Done).unwrap(),
            serde_json::json!({"type":"done"})
        );
        let value = serde_json::to_value(Event::Trace {
            trace: trace::Trace::default(),
        })
        .unwrap();
        assert_eq!(value["type"], "trace");
        assert_eq!(value["trace"]["historyCount"], 0);
        assert!(value["trace"]["pages"].is_array());
    }
}
#[tauri::command]
pub fn search_stop(state: State<'_, AgentSearch>, request_id: String) -> Result<(), String> {
    let mut running = state.running.lock().map_err(|e| e.to_string())?;
    if let Some((id, sender)) = running.as_mut() {
        if id == &request_id {
            if let Some(sender) = sender.take() {
                let _ = sender.send(());
            }
        }
    }
    Ok(())
}
