use super::*;
#[test]
fn parses_structured_plan_and_rejects_invalid_contract() {
    let plan: Plan =
        parse_json("```json\n{\"search\":true,\"entity\":null,\"queries\":[\"redis\"]}\n```")
            .unwrap();
    assert!(plan.search);
    assert!(parse_json::<Plan>("{\"search\":true}").is_err());
}
#[test]
fn blocked_hosts_and_invalid_urls_are_rejected() {
    let blocked = vec!["csdn.net".to_string()];
    assert!(!allowed("https://blog.csdn.net/a", &blocked));
    assert!(allowed("https://othercsdn.net/a", &blocked));
    assert!(!allowed("file:///etc/passwd", &blocked));
}
#[test]
fn source_selection_prefers_distinct_domains_then_fills_remaining_slots() {
    let hit = |url: &str| Hit {
        title: url.into(),
        url: url.into(),
        summary: String::new(),
        date: None,
    };
    let selected = diverse_hits(
        vec![
            hit("https://a.example/1"),
            hit("https://a.example/2"),
            hit("https://b.example/1"),
            hit("https://c.example/1"),
        ],
        4,
    );
    assert_eq!(
        selected
            .iter()
            .map(|item| item.url.as_str())
            .collect::<Vec<_>>(),
        vec![
            "https://a.example/1",
            "https://b.example/1",
            "https://c.example/1",
            "https://a.example/2"
        ]
    );
}

#[test]
fn fetch_service_404_is_not_reported_as_a_missing_webpage() {
    let error = post_error(
        "fetch",
        reqwest::StatusCode::NOT_FOUND,
        r#"{"error":{"message":"failed to fetch URL secret-key"}}"#,
        "secret-key",
    );
    assert!(matches!(error, PostError::FetchUnavailable(_)));
    let message = String::from(error);
    assert!(message.contains("抓取服务无法读取"));
    assert!(message.contains("不代表原网页不存在"));
    assert!(message.contains("failed to fetch URL"));
    assert!(!message.contains("secret-key"));
    assert!(matches!(
        post_error(
            "search",
            reqwest::StatusCode::NOT_FOUND,
            "route missing",
            ""
        ),
        PostError::Other(_)
    ));
    for status in [
        reqwest::StatusCode::TOO_MANY_REQUESTS,
        reqwest::StatusCode::BAD_GATEWAY,
    ] {
        assert!(matches!(
            post_error("fetch", status, "try later", ""),
            PostError::Retryable(_)
        ));
    }
}

fn mock_model(
    delay: std::time::Duration,
    complete: bool,
) -> (
    crate::model_client::config::ModelProfile,
    std::thread::JoinHandle<()>,
) {
    use std::io::{BufRead, Read, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let base_url = format!("http://{}", listener.local_addr().unwrap());
    let server = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        stream
            .set_read_timeout(Some(std::time::Duration::from_secs(5)))
            .unwrap();
        let mut reader = std::io::BufReader::new(stream.try_clone().unwrap());
        let mut content_length = 0;
        loop {
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            if line == "\r\n" {
                break;
            }
            if let Some(value) = line.to_lowercase().strip_prefix("content-length:") {
                content_length = value.trim().parse::<usize>().unwrap();
            }
        }
        reader.read_exact(&mut vec![0; content_length]).unwrap();
        let first = "data: {\"choices\":[{\"delta\":{\"content\":\"已收到的文字\"}}]}\n\n";
        let last = "data: [DONE]\n\n";
        let length = first.len() + last.len();
        write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n{first}").unwrap();
        stream.flush().unwrap();
        std::thread::sleep(delay);
        if complete {
            stream.write_all(last.as_bytes()).unwrap();
        }
    });
    (
        crate::model_client::config::ModelProfile {
            base_url,
            api_key: "mock-key".into(),
            model: "mock".into(),
            mode: crate::model_client::config::Mode::ChatCompletions,
        },
        server,
    )
}

#[tokio::test]
async fn answer_streams_immediately_and_can_finish_after_fifteen_seconds() {
    let (model, server) = mock_model(std::time::Duration::from_secs(16), true);
    let (sender, mut receiver) = tokio::sync::mpsc::unbounded_channel();
    let channel = Channel::new(move |body| {
        if let tauri::ipc::InvokeResponseBody::Json(body) = body {
            sender.send(body).unwrap();
        }
        Ok(())
    });
    let task = tokio::spawn(async move {
        model_answer(
            &super::super::build_client().unwrap(),
            &model,
            "test",
            &[],
            &channel,
        )
        .await
    });
    let first = tokio::time::timeout(std::time::Duration::from_secs(5), receiver.recv())
        .await
        .unwrap()
        .unwrap();
    let event: serde_json::Value = serde_json::from_str(&first).unwrap();
    assert_eq!(event["type"], "delta");
    assert_eq!(event["text"], "已收到的文字");
    assert!(!task.is_finished());
    task.await.unwrap().unwrap();
    server.join().unwrap();
    assert!(receiver.recv().await.is_none());
}

#[tokio::test]
async fn interrupted_answer_keeps_partial_output_and_does_not_restart() {
    let (model, server) = mock_model(std::time::Duration::ZERO, false);
    let events = Arc::new(Mutex::new(Vec::new()));
    let output = events.clone();
    let channel = Channel::new(move |body| {
        if let tauri::ipc::InvokeResponseBody::Json(body) = body {
            output.lock().unwrap().push(body);
        }
        Ok(())
    });
    let error = model_answer(
        &super::super::build_client().unwrap(),
        &model,
        "test",
        &[],
        &channel,
    )
    .await
    .unwrap_err();
    server.join().unwrap();
    assert!(
        error.contains("body") || error.contains("提前结束"),
        "{error}"
    );
    let events = events.lock().unwrap();
    assert_eq!(events.len(), 1);
    assert!(events[0].contains("已收到的文字"));
}

#[tokio::test]
#[ignore = "requires SEARCH_LIVE_CONFIG and SEARCH_LIVE_OUTPUT; calls configured paid APIs"]
async fn live_centos_docker_search() {
    let config_path = std::env::var_os("SEARCH_LIVE_CONFIG").expect("SEARCH_LIVE_CONFIG");
    let output_path = std::env::var_os("SEARCH_LIVE_OUTPUT").expect("SEARCH_LIVE_OUTPUT");
    let directory =
        std::env::temp_dir().join(format!("toolbox-search-live-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&directory).unwrap();
    let path = directory.join("agentic-search.json");
    std::fs::copy(config_path, &path).unwrap();
    let store = rules::Store::open(path).unwrap();
    let config = store.config().unwrap();
    let events = Arc::new(Mutex::new(Vec::<serde_json::Value>::new()));
    let output = events.clone();
    let channel = Channel::new(move |body| {
        if let tauri::ipc::InvokeResponseBody::Json(body) = body {
            let event: serde_json::Value = serde_json::from_str(&body).unwrap();
            if event["type"] == "progress" {
                eprintln!("阶段：{}", event["stage"]);
            }
            output.lock().unwrap().push(event);
        }
        Ok(())
    });
    let text =
        "一台全新的centOS服务器，如何安装新版docker\n逐步告诉我，我是Linux新手，什么命令都不知道";
    let started = std::time::Instant::now();
    let client = super::super::build_client().unwrap();
    let result = run(
        client,
        Arc::new(Mutex::new(store)),
        config,
        RunRequest {
            request_id: uuid::Uuid::new_v4().to_string(),
            text: text.into(),
            history: vec![],
        },
        &channel,
    )
    .await;
    std::fs::remove_dir_all(directory).unwrap();
    let events = events.lock().unwrap();
    let answer: String = events
        .iter()
        .filter_map(|e| (e["type"] == "delta").then(|| e["text"].as_str()).flatten())
        .collect();
    let report = json!({
        "question": text,
        "elapsedSeconds": started.elapsed().as_secs_f64(),
        "error": result.as_ref().err(),
        "answer": answer,
        "trace": events.iter().rev().find(|e| e["type"] == "trace").map(|e| &e["trace"]),
        "sources": events.iter().rev().find(|e| e["type"] == "sources").map(|e| &e["sources"]),
    });
    std::fs::write(output_path, serde_json::to_vec_pretty(&report).unwrap()).unwrap();
    eprintln!(
        "耗时 {:.1}s，回答 {} 字",
        started.elapsed().as_secs_f64(),
        answer.chars().count()
    );
    assert!(result.is_ok(), "{}", result.unwrap_err());
    assert!(!answer.trim().is_empty());
    let trace = &report["trace"];
    let primary_queries: Vec<_> = trace["queries"]
        .as_array()
        .unwrap()
        .iter()
        .take(2)
        .map(|query| query["query"].as_str().unwrap())
        .collect();
    assert!(
        trace["pages"].as_array().unwrap().iter().any(|page| {
            page["sourceId"].is_number()
                && page["queries"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|query| primary_queries.contains(&query.as_str().unwrap()))
        }),
        "No source from the user's installation queries was read"
    );
}
