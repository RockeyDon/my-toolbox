pub mod config;
pub mod db;
pub mod models;
pub mod operations;
pub mod recognition;
pub mod search;

use models::*;
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{Arc, Mutex},
};
use tauri::{Manager, State};

pub struct TaskList {
    store: Arc<Mutex<db::Store>>,
    config_path: PathBuf,
    config_lock: Mutex<()>,
    client: reqwest::Client,
    queues: Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>,
}
pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    let dir = app.path().app_data_dir()?;
    let store = db::Store::open(&dir.join("task-list.sqlite")).map_err(std::io::Error::other)?;
    app.manage(TaskList {
        store: Arc::new(Mutex::new(store)),
        config_path: dir.join("task-list.json"),
        config_lock: Mutex::new(()),
        client: reqwest::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(15))
            .build()
            .map_err(std::io::Error::other)?,
        queues: Mutex::new(HashMap::new()),
    });
    Ok(())
}
async fn blocking<T: Send + 'static>(
    state: &TaskList,
    f: impl FnOnce(&mut db::Store) -> Result<T> + Send + 'static,
) -> Result<T> {
    let store = state.store.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = store.lock().map_err(|e| e.to_string())?;
        f(&mut guard)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn tl_load(state: State<'_, TaskList>) -> Result<Vec<Task>> {
    blocking(&state, |s| db::load(&s.conn)).await
}
#[tauri::command]
pub async fn tl_mutate(state: State<'_, TaskList>, action: Action) -> Result<Mutation> {
    blocking(&state, move |s| operations::mutate(s, action)).await
}
#[tauri::command]
pub fn tl_load_config(state: State<'_, TaskList>) -> Result<config::Config> {
    let _guard = state.config_lock.lock().map_err(|e| e.to_string())?;
    config::Config::load(&state.config_path)
}
#[tauri::command]
pub fn tl_save_config(
    state: State<'_, TaskList>,
    config: config::Config,
) -> Result<config::Config> {
    let _guard = state.config_lock.lock().map_err(|e| e.to_string())?;
    config.save(&state.config_path)
}
#[tauri::command]
pub async fn tl_search(
    state: State<'_, TaskList>,
    query: String,
    filter: String,
) -> Result<Vec<SearchHit>> {
    blocking(&state, move |s| search::search(&s.conn, &query, &filter)).await
}
fn profile(state: &TaskList) -> Result<crate::model_client::config::ModelProfile> {
    let _guard = state.config_lock.lock().map_err(|e| e.to_string())?;
    config::Config::load(&state.config_path)?
        .model_profile
        .ok_or("请先在设置中配置识别模型".into())
}
#[tauri::command]
pub async fn tl_recognize_line(
    state: State<'_, TaskList>,
    line_id: String,
) -> Result<Option<Mutation>> {
    let lid = line_id.clone();
    let tid = blocking(&state, move |s| {
        s.pending
            .get(&lid)
            .map(|p| p.task_id.clone())
            .ok_or("这行没有待处理的输入识别".into())
    })
    .await?;
    let queue = state
        .queues
        .lock()
        .map_err(|e| e.to_string())?
        .entry(tid)
        .or_default()
        .clone();
    let _guard = queue.lock().await;
    let lid = line_id.clone();
    let input = blocking(&state, move |s| recognition::prepare(s, &lid)).await?;
    let Some((input, pending, tasks)) = input else {
        return Ok(None);
    };
    let model = profile(&state)?;
    let raw =
        crate::model_client::complete(&state.client, &model, recognition::SYSTEM, &input).await?;
    let result: Recognition =
        serde_json::from_str(&raw).map_err(|e| format!("模型返回的 JSON 无效：{e}"))?;
    recognition::validate(&result, &tasks, Some(&pending.task_id))?;
    blocking(&state, move |s| {
        recognition::finish(s, &result, pending, &line_id)
    })
    .await
}
#[tauri::command]
pub async fn tl_recognize_capture(state: State<'_, TaskList>, text: String) -> Result<Capture> {
    let value = models::text(&text)?;
    let model = profile(&state)?;
    let tasks = blocking(&state, |s| db::load(&s.conn)).await?;
    let input = recognition::context(&tasks, &value, None).to_string();
    let raw =
        crate::model_client::complete(&state.client, &model, recognition::SYSTEM, &input).await?;
    let result: Recognition =
        serde_json::from_str(&raw).map_err(|e| format!("模型返回的 JSON 无效：{e}"))?;
    recognition::validate(&result, &tasks, None)?;
    blocking(&state, move |s| {
        let token = id();
        s.captures.insert(token.clone(), result.clone());
        Ok(Capture { token, result })
    })
    .await
}
#[tauri::command]
pub async fn tl_confirm_capture(
    state: State<'_, TaskList>,
    token: String,
    target: Target,
) -> Result<Mutation> {
    blocking(&state, move |s| {
        let result = s
            .captures
            .get(&token)
            .ok_or("识别预览已失效或已确认")?
            .clone();
        let mutation = recognition::apply(s, &result, &target, None)?;
        s.captures.remove(&token);
        Ok(mutation)
    })
    .await
}
#[tauri::command]
pub async fn tl_cancel_capture(state: State<'_, TaskList>, token: String) -> Result<()> {
    blocking(&state, move |s| {
        s.captures.remove(&token);
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests;
