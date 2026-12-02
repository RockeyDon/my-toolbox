use super::*;

#[test]
fn redirected_pages_only_keep_official_status_within_the_official_domain() {
    assert!(official_page(
        "https://docs.example.com/page",
        Some("https://docs.example.com/page.md"),
        "example.com"
    ));
    assert!(!official_page(
        "https://docs.example.com/page",
        Some("https://external.test/page.md"),
        "example.com"
    ));
    assert!(!official_page(
        "https://external.test/page",
        Some("https://docs.example.com/page.md"),
        "example.com"
    ));
    assert!(official_page(
        "https://docs.example.com/page",
        None,
        "example.com"
    ));
}

#[test]
fn deepseek_fallback_does_not_erase_observed_cross_domain_redirects() {
    let result = reader::ReadResult {
        page: Ok(Page {
            title: String::new(),
            content: "Fallback content".into(),
        }),
        method: Some("deepseek".into()),
        final_url: None,
        attempts: vec![reader::ReadAttempt {
            method: "native_accept".into(),
            url: "https://docs.example.com/page".into(),
            final_url: Some("https://external.test/page".into()),
            status_code: Some(200),
            elapsed_ms: 10,
            error: Some("HTML".into()),
        }],
    };
    assert!(!official_reading(
        "https://docs.example.com/page",
        &result,
        "example.com"
    ));
}
#[test]
fn parses_structured_plan_and_rejects_invalid_contract() {
    let plan: Plan =
        parse_json("```json\n{\"search\":true,\"reason\":\"核验资料\",\"entity\":null,\"queries\":[\"redis\"]}\n```")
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

fn scripted_model(
    responses: Vec<String>,
) -> (
    crate::model_client::config::ModelProfile,
    std::thread::JoinHandle<Vec<serde_json::Value>>,
) {
    use std::io::{BufRead, Read, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let base_url = format!("http://{}", listener.local_addr().unwrap());
    let server = std::thread::spawn(move || {
        let mut requests = Vec::new();
        for response in responses {
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
            let (mut stream, _) = loop {
                match listener.accept() {
                    Ok(connection) => break connection,
                    Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                        assert!(std::time::Instant::now() < deadline, "预期的模型请求未到达");
                        std::thread::sleep(std::time::Duration::from_millis(5));
                    }
                    Err(error) => panic!("{error}"),
                }
            };
            stream.set_nonblocking(false).unwrap();
            stream
                .set_read_timeout(Some(std::time::Duration::from_secs(5)))
                .unwrap();
            let mut reader = std::io::BufReader::new(stream.try_clone().unwrap());
            let mut content_length = 0;
            loop {
                let mut line = String::new();
                assert!(reader.read_line(&mut line).unwrap() > 0);
                if line == "\r\n" {
                    break;
                }
                if let Some(value) = line.to_lowercase().strip_prefix("content-length:") {
                    content_length = value.trim().parse().unwrap();
                }
            }
            let mut body = vec![0; content_length];
            reader.read_exact(&mut body).unwrap();
            requests.push(serde_json::from_slice(&body).unwrap());
            let event = json!({"choices":[{"delta":{"content":response}}]});
            let body = format!("data: {event}\n\ndata: [DONE]\n\n");
            write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
        }
        requests
    });
    (
        crate::model_client::config::ModelProfile {
            base_url,
            api_key: "test-secret".into(),
            model: "test".into(),
            mode: crate::model_client::config::Mode::ChatCompletions,
        },
        server,
    )
}

fn plan_text(search: bool, queries: Vec<&str>) -> String {
    json!({"search":search,"reason":"结合本轮输入判断","entity":null,"queries":queries}).to_string()
}

#[test]
fn rejects_invalid_plans_and_missing_reasons() {
    for text in [
        r#"{"search":true,"entity":null,"queries":["docker"]}"#.to_string(),
        plan_text(true, vec![]),
        plan_text(false, vec!["docker"]),
        plan_text(true, vec![" "]),
        plan_text(true, vec!["a", "b", "c"]),
        plan_text(true, vec![&"字".repeat(129)]),
        json!({"search":false,"reason":" ","entity":null,"queries":[]}).to_string(),
    ] {
        assert!(
            parse_json::<Plan>(&text)
                .and_then(|plan| plan.validate())
                .is_err(),
            "{text}"
        );
    }
    for text in [
        plan_text(false, vec![]),
        plan_text(true, vec!["安装 Docker", "container-selinux 下载失败"]),
    ] {
        parse_json::<Plan>(&text).unwrap().validate().unwrap();
    }
    assert!(parse_json::<Plan>("这个错误是因为软件源失效").is_err());
}

#[tokio::test]
async fn planning_retry_corrects_prose_and_preserves_multiturn_context() {
    let (model, server) = scripted_model(vec![
        "先执行 yum install test-secret".into(),
        plan_text(true, vec!["CentOS Docker container-selinux 下载失败"]),
    ]);
    let output = Arc::new(Mutex::new(Vec::new()));
    let events = output.clone();
    let channel = Channel::new(move |body| {
        if let tauri::ipc::InvokeResponseBody::Json(body) = body {
            events.lock().unwrap().push(body);
        }
        Ok(())
    });
    let mut trace = super::super::trace::Recorder::new(&channel, 2, vec![model.api_key.clone()]);
    trace.stage("分析问题");
    let messages = vec![
        Message {
            role: "user".into(),
            content: "CentOS 安装 Docker".into(),
        },
        Message {
            role: "assistant".into(),
            content: "历史回答 [1]".into(),
        },
        Message {
            role: "user".into(),
            content: "container-selinux 下载失败".into(),
        },
    ];
    let plan: Plan = model_json(
        &super::super::build_client().unwrap(),
        &model,
        PLAN_SYSTEM,
        &plan_messages(&messages),
        Plan::validate,
        &mut trace,
    )
    .await
    .unwrap();
    assert!(plan.search);
    assert!(plan.queries[0].contains("container-selinux"));
    let requests = server.join().unwrap();
    let first = &requests[0]["messages"];
    assert_eq!(first.as_array().unwrap().len(), 2);
    let input: serde_json::Value =
        serde_json::from_str(first[1]["content"].as_str().unwrap()).unwrap();
    assert_eq!(input["history"][0]["content"], "CentOS 安装 Docker");
    assert_eq!(input["history"][1]["role"], "assistant");
    assert_eq!(input["latestRequest"], "container-selinux 下载失败");
    assert_eq!(requests[1]["messages"][1], first[1]);
    assert_eq!(requests[1]["messages"][2]["role"], "assistant");
    assert!(requests[1]["messages"][3]["content"]
        .as_str()
        .unwrap()
        .contains("上一轮输出未通过校验"));
    assert_eq!(trace.data.diagnostics[0].attempts.len(), 2);
    assert_eq!(trace.data.diagnostics[0].attempts[1].result, "校验通过");
    assert!(!output
        .lock()
        .unwrap()
        .last()
        .unwrap()
        .contains("test-secret"));
}

#[tokio::test]
async fn invalid_query_contract_is_corrected_and_exhausted_retries_are_recorded() {
    let (model, server) = scripted_model(vec![
        plan_text(false, vec!["invalid"]),
        plan_text(false, vec![]),
    ]);
    let channel = Channel::new(|_| Ok(()));
    let mut trace = super::super::trace::Recorder::new(&channel, 0, vec![]);
    trace.stage("分析问题");
    let client = super::super::build_client().unwrap();
    let plan: Plan = model_json(
        &client,
        &model,
        PLAN_SYSTEM,
        &[],
        Plan::validate,
        &mut trace,
    )
    .await
    .unwrap();
    assert!(!plan.search);
    let requests = server.join().unwrap();
    assert!(requests[1]["messages"][2]["content"]
        .as_str()
        .unwrap()
        .contains("搜索词与检索决定不符"));
    let (model, server) = scripted_model(vec!["普通回答".into(); 3]);
    let result: Result<Plan, _> = model_json(
        &client,
        &model,
        PLAN_SYSTEM,
        &[],
        Plan::validate,
        &mut trace,
    )
    .await;
    assert!(result.err().unwrap().contains("结构化数据无效"));
    assert_eq!(server.join().unwrap().len(), 3);
    assert_eq!(trace.data.diagnostics.last().unwrap().attempts.len(), 3);
}

#[test]
fn answers_require_current_evidence_and_constrain_direct_responses() {
    let plan: Plan = parse_json(&plan_text(true, vec!["docker"])).unwrap();
    assert!(answer_system(&plan, &[])
        .unwrap_err()
        .contains("没有可用网页正文"));
    let sources = vec![super::super::Source {
        id: 1,
        title: "本轮文档".into(),
        url: "https://example.com".into(),
        date: None,
        official: true,
        content: "已核验正文".into(),
    }];
    let system = answer_system(&plan, &sources).unwrap();
    assert!(system.contains("已核验正文"));
    assert!(system.contains("历史引用编号不可复用"));
    assert!(system.contains("资料不足时说明具体缺口"));
    let plan: Plan = parse_json(&plan_text(false, vec![])).unwrap();
    let system = answer_system(&plan, &[]).unwrap();
    assert!(system.contains("本轮检索决定：直接回答"));
    assert!(system.contains("不生成来源引用，不声称已联网核验"));
}

#[tokio::test]
async fn direct_followup_runs_analysis_and_answer_without_search_sources() {
    let (model, server) = scripted_model(vec![
        plan_text(false, vec![]),
        "这是对已有命令的解释".into(),
    ]);
    let directory = std::env::temp_dir().join(format!("toolbox-direct-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&directory).unwrap();
    let store = rules::Store::open(directory.join("agentic-search.json")).unwrap();
    let config = Config {
        model_profile: Some(model),
        ..Default::default()
    };
    let events = Arc::new(Mutex::new(Vec::new()));
    let output = events.clone();
    let channel = Channel::new(move |body| {
        if let tauri::ipc::InvokeResponseBody::Json(body) = body {
            output
                .lock()
                .unwrap()
                .push(serde_json::from_str::<serde_json::Value>(&body).unwrap());
        }
        Ok(())
    });
    run(
        super::super::build_client().unwrap(),
        Arc::new(Mutex::new(store)),
        config,
        RunRequest {
            request_id: "direct-followup".into(),
            text: "解释刚才这条命令".into(),
            history: vec![
                Message {
                    role: "user".into(),
                    content: "安装 Docker".into(),
                },
                Message {
                    role: "assistant".into(),
                    content: "systemctl start docker [1]".into(),
                },
            ],
        },
        &channel,
    )
    .await
    .unwrap();
    let requests = server.join().unwrap();
    assert_eq!(requests.len(), 2);
    assert_eq!(requests[1]["messages"].as_array().unwrap().len(), 4);
    let events = events.lock().unwrap();
    assert!(!events.iter().any(|event| event["type"] == "sources"));
    assert!(!events.iter().any(|event| event["stage"] == "搜索网页"));
    let trace = events
        .iter()
        .rev()
        .find(|event| event["type"] == "trace")
        .unwrap();
    assert_eq!(trace["trace"]["search"], false);
    assert_eq!(trace["trace"]["reason"], "结合本轮输入判断");
    assert!(events
        .iter()
        .any(|event| event["text"] == "这是对已有命令的解释"));
    std::fs::remove_dir_all(directory).unwrap();
}

#[tokio::test]
async fn every_turn_replans_installation_errors_and_environment_changes() {
    let scenarios = [
        ("CentOS 安装新版 Docker", "CentOS Docker 安装"),
        (
            "container-selinux 下载失败",
            "CentOS Docker container-selinux 下载失败",
        ),
        ("换成 Ubuntu 了，如何安装？", "Ubuntu Docker 安装"),
        ("最新版兼容当前系统吗？", "Ubuntu Docker 最新版 系统兼容性"),
    ];
    let (model, server) = scripted_model(
        scenarios
            .iter()
            .map(|(_, query)| plan_text(true, vec![query]))
            .collect(),
    );
    let channel = Channel::new(|_| Ok(()));
    let mut trace = super::super::trace::Recorder::new(&channel, 0, vec![]);
    let client = super::super::build_client().unwrap();
    let mut messages = Vec::new();
    for (question, query) in scenarios {
        messages.push(Message {
            role: "user".into(),
            content: question.into(),
        });
        trace.stage("分析问题");
        let plan: Plan = model_json(
            &client,
            &model,
            PLAN_SYSTEM,
            &plan_messages(&messages),
            Plan::validate,
            &mut trace,
        )
        .await
        .unwrap();
        assert!(plan.search);
        assert_eq!(plan.queries, vec![query]);
        messages.push(Message {
            role: "assistant".into(),
            content: "历史回答不是已核验事实".into(),
        });
    }
    let requests = server.join().unwrap();
    assert_eq!(requests.len(), scenarios.len());
    for (index, ((question, _), request)) in scenarios.iter().zip(&requests).enumerate() {
        let input: serde_json::Value =
            serde_json::from_str(request["messages"][1]["content"].as_str().unwrap()).unwrap();
        assert_eq!(input["latestRequest"], *question);
        assert_eq!(input["history"].as_array().unwrap().len(), index * 2);
        let system = request["messages"][0]["content"].as_str().unwrap();
        assert!(system.contains("每轮重新判断"));
        assert!(system.contains("安装操作、报错解决、版本兼容"));
        assert!(system.contains("不是已核验事实"));
    }
}
