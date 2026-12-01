use super::Event;
use serde::Serialize;
use std::time::Instant;
use tauri::ipc::Channel;

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Trace {
    pub search: Option<bool>,
    pub entity: Option<String>,
    pub queries: Vec<Query>,
    pub pages: Vec<Page>,
    pub stages: Vec<Stage>,
    pub official: String,
    pub history_count: usize,
}
#[derive(Clone, Serialize)]
pub struct Query {
    pub query: String,
    pub count: Option<usize>,
    pub error: Option<String>,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    pub url: String,
    pub title: String,
    pub queries: Vec<String>,
    pub status: String,
    pub purpose: String,
    pub official: bool,
    pub excerpt: String,
    pub source_id: Option<usize>,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stage {
    pub name: String,
    pub elapsed_ms: u64,
}
pub struct Recorder<'a> {
    pub data: Trace,
    channel: &'a Channel<Event>,
    started: Instant,
    secrets: Vec<String>,
}
impl<'a> Recorder<'a> {
    pub fn new(channel: &'a Channel<Event>, history_count: usize, secrets: Vec<String>) -> Self {
        Self {
            data: Trace {
                history_count,
                ..Trace::default()
            },
            channel,
            started: Instant::now(),
            secrets,
        }
    }
    fn finish_stage(&mut self) {
        if let Some(stage) = self.data.stages.last_mut() {
            stage.elapsed_ms = self.started.elapsed().as_millis() as u64;
        }
    }
    pub fn stage(&mut self, name: &str) {
        self.finish_stage();
        self.started = Instant::now();
        self.data.stages.push(Stage {
            name: name.into(),
            elapsed_ms: 0,
        });
        let _ = self.channel.send(Event::Progress { stage: name.into() });
        self.publish();
    }
    pub fn publish(&mut self) {
        self.finish_stage();
        let mut data = self.data.clone();
        for query in &mut data.queries {
            query.query = self.redact(&query.query);
            query.error = query.error.as_ref().map(|error| self.redact(error));
        }
        data.entity = data.entity.as_ref().map(|entity| self.redact(entity));
        data.official = self.redact(&data.official);
        for page in &mut data.pages {
            page.url = self.redact(&page.url);
            page.title = self.redact(&page.title);
            page.status = self.redact(&page.status);
            page.excerpt = self.redact(&page.excerpt);
            page.queries = page
                .queries
                .iter()
                .map(|query| self.redact(query))
                .collect();
        }
        let _ = self.channel.send(Event::Trace { trace: data });
    }
    fn redact(&self, value: &str) -> String {
        self.secrets
            .iter()
            .filter(|secret| !secret.is_empty())
            .fold(value.to_owned(), |text, secret| {
                text.replace(secret, "[REDACTED]")
            })
    }
    pub fn page(&mut self, url: &str) -> Option<&mut Page> {
        self.data.pages.iter_mut().find(|page| page.url == url)
    }
    pub fn hit(&mut self, url: &str, title: &str, summary: &str, query: &str) {
        if let Some(page) = self.page(url) {
            if !page.queries.iter().any(|existing| existing == query) {
                page.queries.push(query.into());
            }
        } else {
            self.data.pages.push(Page {
                url: url.into(),
                title: title.into(),
                queries: vec![query.into()],
                status: "候选".into(),
                purpose: String::new(),
                official: false,
                excerpt: summary.chars().take(400).collect(),
                source_id: None,
            });
        }
    }
}
impl Drop for Recorder<'_> {
    fn drop(&mut self) {
        self.publish();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use tauri::ipc::InvokeResponseBody;

    #[test]
    fn snapshots_redact_secrets_and_flush_on_drop() {
        let events = Arc::new(Mutex::new(Vec::new()));
        let output = events.clone();
        let channel = Channel::new(move |body| {
            if let InvokeResponseBody::Json(json) = body {
                output.lock().unwrap().push(json);
            }
            Ok(())
        });
        {
            let mut recorder = Recorder::new(
                &channel,
                3,
                vec!["secret-model".into(), "secret-search".into()],
            );
            recorder.stage("搜索网页");
            recorder.data.queries.push(Query {
                query: "secret-model query".into(),
                count: Some(0),
                error: Some("secret-search error".into()),
            });
            recorder.data.pages.push(Page {
                url: "https://example.com".into(),
                title: "secret-model".into(),
                queries: vec!["secret-search".into()],
                status: "读取中".into(),
                purpose: "回答取材".into(),
                official: false,
                excerpt: "secret-search".into(),
                source_id: None,
            });
            assert!(recorder.page("https://example.com").is_some());
            assert!(recorder.page("https://other.example").is_none());
        }
        let events = events.lock().unwrap();
        let last = events.last().unwrap();
        assert!(!last.contains("secret-model"));
        assert!(!last.contains("secret-search"));
        let value: serde_json::Value = serde_json::from_str(last).unwrap();
        assert_eq!(value["trace"]["historyCount"], 3);
        assert_eq!(value["trace"]["pages"][0]["status"], "读取中");
        assert_eq!(value["trace"]["stages"][0]["name"], "搜索网页");
    }

    #[test]
    fn duplicate_hits_share_one_page_and_accumulate_distinct_queries() {
        let channel = Channel::new(|_| Ok(()));
        let mut recorder = Recorder::new(&channel, 0, vec![]);
        recorder.hit("https://example.com", "标题", "摘要", "查询一");
        recorder.hit("https://example.com", "标题", "摘要", "查询二");
        recorder.hit("https://example.com", "标题", "摘要", "查询一");
        assert_eq!(recorder.data.pages.len(), 1);
        assert_eq!(recorder.data.pages[0].queries, vec!["查询一", "查询二"]);
        recorder.page("https://example.com").unwrap().status = "读取失败".into();
        assert_eq!(recorder.data.pages[0].status, "读取失败");
    }
}
