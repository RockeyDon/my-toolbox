use super::Event;
use serde::Serialize;
use std::time::Instant;
use tauri::ipc::Channel;

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Trace {
    pub started_at: Option<String>,
    pub request_id: Option<String>,
    pub model: Option<String>,
    pub protocol: Option<String>,
    pub diagnostics: Vec<Diagnostic>,
    pub search: Option<bool>,
    pub reason: Option<String>,
    pub entity: Option<String>,
    pub queries: Vec<Query>,
    pub pages: Vec<Page>,
    pub stages: Vec<Stage>,
    pub official: String,
    pub history_count: usize,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    pub stage: String,
    pub attempts: Vec<Attempt>,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Attempt {
    pub elapsed_ms: u64,
    pub result: String,
    pub parse_error: Option<String>,
    pub response_text: Option<String>,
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
    pub read_method: Option<String>,
    pub final_url: Option<String>,
    pub read_attempts: Vec<super::reader::ReadAttempt>,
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
    pub fn metadata(&mut self, request_id: String, model: String, protocol: String) {
        self.data.request_id = Some(request_id);
        self.data.model = Some(model);
        self.data.protocol = Some(protocol);
        self.publish();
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
        data.reason = data.reason.as_ref().map(|reason| self.redact(reason));
        data.entity = data.entity.as_ref().map(|entity| self.redact(entity));
        data.model = data.model.as_ref().map(|model| self.redact(model));
        for diagnostic in &mut data.diagnostics {
            diagnostic.stage = self.redact(&diagnostic.stage);
            for attempt in &mut diagnostic.attempts {
                attempt.result = self.redact(&attempt.result);
                attempt.parse_error = attempt.parse_error.as_ref().map(|value| self.redact(value));
                attempt.response_text = attempt
                    .response_text
                    .as_ref()
                    .map(|value| self.redact(value));
            }
        }
        data.official = self.redact(&data.official);
        for page in &mut data.pages {
            page.url = self.redact(&page.url);
            page.title = self.redact(&page.title);
            page.status = self.redact(&page.status);
            page.excerpt = self.redact(&page.excerpt);
            page.final_url = page.final_url.as_ref().map(|url| self.redact(url));
            for attempt in &mut page.read_attempts {
                attempt.url = self.redact(&attempt.url);
                attempt.final_url = attempt.final_url.as_ref().map(|url| self.redact(url));
                attempt.error = attempt.error.as_ref().map(|error| self.redact(error));
            }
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
    pub fn reading(&mut self, url: &str, result: &super::reader::ReadResult) {
        if let Some(page) = self.page(url) {
            page.read_method = result.method.clone();
            page.final_url = result.final_url.clone();
            page.read_attempts.extend(result.attempts.iter().cloned());
        }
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
                read_method: None,
                final_url: None,
                read_attempts: Vec::new(),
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
            recorder.metadata(
                "request-1".into(),
                "secret-model".into(),
                "ChatCompletions".into(),
            );
            recorder.data.reason = Some("secret-model 判断 secret-search".into());
            recorder.data.diagnostics.push(Diagnostic {
                stage: "分析问题".into(),
                attempts: vec![Attempt {
                    elapsed_ms: 10,
                    result: "解析失败 secret-model".into(),
                    parse_error: Some("secret-search parse error".into()),
                    response_text: Some("secret-model response".into()),
                }],
            });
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
                read_method: Some("native_accept".into()),
                final_url: Some("https://example.com/secret-search".into()),
                read_attempts: vec![super::super::reader::ReadAttempt {
                    method: "native_accept".into(),
                    url: "https://example.com/secret-model".into(),
                    final_url: Some("https://example.com/secret-search".into()),
                    status_code: Some(403),
                    elapsed_ms: 12,
                    error: Some("secret-search failed secret-model".into()),
                }],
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
        assert_eq!(value["trace"]["requestId"], "request-1");
        assert_eq!(value["trace"]["reason"], "[REDACTED] 判断 [REDACTED]");
        assert_eq!(
            value["trace"]["diagnostics"][0]["attempts"][0]["responseText"],
            "[REDACTED] response"
        );
        assert_eq!(value["trace"]["pages"][0]["status"], "读取中");
        assert_eq!(
            value["trace"]["pages"][0]["readAttempts"][0]["error"],
            "[REDACTED] failed [REDACTED]"
        );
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
