use super::{db::*, models::*, operations::mutate, recognition, search};
use rusqlite::params;

struct Fixture {
    store: Store,
    path: std::path::PathBuf,
}
impl Fixture {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!("toolbox-task-list-{}", id()));
        Self {
            store: Store::open(&path.join("data.sqlite")).unwrap(),
            path,
        }
    }
    fn create(&mut self, title: &str) -> String {
        mutate(
            &mut self.store,
            Action::Create {
                title: title.into(),
            },
        )
        .unwrap()
        .task_id
        .unwrap()
    }
    fn line(&mut self, tid: &str, value: &str) -> String {
        mutate(
            &mut self.store,
            Action::AddLine {
                task_id: tid.into(),
                text: value.into(),
            },
        )
        .unwrap()
        .line_id
        .unwrap()
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}
fn recognized(tid: &str) -> Recognition {
    serde_json::from_value(
        serde_json::json!({"task":{"id":tid},"lines":[{"kind":"ask","text":"密钥如何下发？"},
        {"kind":"todo","text":"等老周回复"}],"waiting":["老周"]}),
    )
    .unwrap()
}
#[test]
fn schema_foreign_keys_and_persistence() {
    let mut f = Fixture::new();
    let tid = f.create("任务");
    let lid = f.line(&tid, "原文");
    assert!(f.store.conn.execute("INSERT INTO line(id,task_id,kind,text,created_at) VALUES('bad','missing','note','x','x')",[]).is_err());
    let reopened = Store::open(&f.path.join("data.sqlite")).unwrap();
    assert_eq!(task(&reopened.conn, &tid).unwrap().lines[0].id, lid);
    f.store.conn.pragma_update(None, "user_version", 2).unwrap();
    assert!(Store::open(&f.path.join("data.sqlite")).is_err());
}
#[test]
fn version_one_database_opens_without_rebuilding_or_losing_data() {
    let path = std::env::temp_dir().join(format!("toolbox-task-list-migration-{}", id()));
    std::fs::create_dir_all(&path).unwrap();
    let database = path.join("data.sqlite");
    let conn = rusqlite::Connection::open(&database).unwrap();
    conn.execute_batch("PRAGMA foreign_keys=ON;
        CREATE TABLE task (
            id TEXT PRIMARY KEY, title TEXT NOT NULL CHECK(length(trim(title))>0),
            status TEXT NOT NULL CHECK(status IN ('active','done','deleted')), position INTEGER NOT NULL,
            touched_at TEXT NOT NULL, stop_line_id TEXT REFERENCES line(id) ON DELETE SET NULL,
            waiting TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, done_at TEXT, deleted_at TEXT);
        CREATE TABLE line (
            id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES task(id) ON DELETE CASCADE,
            kind TEXT NOT NULL CHECK(kind IN ('todo','note','ask')), text TEXT NOT NULL,
            created_at TEXT NOT NULL, edited_at TEXT, checked_at TEXT, answer TEXT, answered_at TEXT);
        CREATE INDEX idx_task_status_position ON task(status,position);
        CREATE INDEX idx_line_task_created ON line(task_id,created_at);
        INSERT INTO task(id,title,status,position,touched_at,waiting,created_at,done_at)
            VALUES('task','旧任务','active',0,'now','[]','then',NULL);
        INSERT INTO line(id,task_id,kind,text,created_at,checked_at)
            VALUES('todo','task','todo','已勾选待办','then','checked');
        UPDATE task SET stop_line_id='todo' WHERE id='task';
        PRAGMA user_version=1;").unwrap();
    drop(conn);
    let migrated = Store::open(&database).unwrap();
    let restored = task(&migrated.conn, "task").unwrap();
    assert_eq!(restored.title, "旧任务");
    assert_eq!(restored.lines[0].checked_at.as_deref(), Some("checked"));
    assert_eq!(restored.stop_line_id.as_deref(), Some("todo"));
    let version: u32 = migrated
        .conn
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .unwrap();
    assert_eq!(version, 1);
    let violations: i64 = migrated
        .conn
        .query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(violations, 0);
    drop(migrated);
    let _ = std::fs::remove_dir_all(path);
}
#[test]
fn task_and_todo_abandonment_can_be_restored_and_persists() {
    let mut f = Fixture::new();
    let tid = f.create("放弃任务");
    let lid = f.line(&tid, "放弃待办");
    mutate(
        &mut f.store,
        Action::ChangeKind {
            line_id: lid.clone(),
            kind: Kind::Todo,
        },
    )
    .unwrap();
    mutate(
        &mut f.store,
        Action::AbandonLine {
            line_id: lid.clone(),
        },
    )
    .unwrap();
    let line = task(&f.store.conn, &tid).unwrap().lines.remove(0);
    assert_eq!(line.checked_at.as_deref(), Some(ABANDONED_AT));
    let reopened = Store::open(&f.path.join("data.sqlite")).unwrap();
    assert_eq!(
        task(&reopened.conn, &tid).unwrap().lines[0]
            .checked_at
            .as_deref(),
        Some(ABANDONED_AT)
    );
    mutate(
        &mut f.store,
        Action::RestoreLine {
            line_id: lid.clone(),
        },
    )
    .unwrap();
    assert!(task(&f.store.conn, &tid).unwrap().lines[0]
        .checked_at
        .is_none());
    mutate(
        &mut f.store,
        Action::Check {
            line_id: lid.clone(),
            checked: true,
        },
    )
    .unwrap();
    let checked = task(&f.store.conn, &tid).unwrap().lines[0]
        .checked_at
        .clone()
        .unwrap();
    assert_ne!(checked, ABANDONED_AT);
    assert!(mutate(
        &mut f.store,
        Action::AbandonLine {
            line_id: lid.clone()
        }
    )
    .is_err());
    mutate(
        &mut f.store,
        Action::Check {
            line_id: lid,
            checked: false,
        },
    )
    .unwrap();
    mutate(
        &mut f.store,
        Action::AbandonTask {
            task_id: tid.clone(),
        },
    )
    .unwrap();
    let abandoned = task(&f.store.conn, &tid).unwrap();
    assert_eq!(abandoned.status, "done");
    assert_eq!(abandoned.done_at.as_deref(), Some(ABANDONED_AT));
    assert!(f
        .store
        .conn
        .execute("UPDATE task SET status='abandoned' WHERE id=?", [&tid])
        .is_err());
    let reopened = Store::open(&f.path.join("data.sqlite")).unwrap();
    assert_eq!(task(&reopened.conn, &tid).unwrap().status, "done");
    assert_eq!(
        task(&reopened.conn, &tid).unwrap().done_at.as_deref(),
        Some(ABANDONED_AT)
    );
    mutate(
        &mut f.store,
        Action::Restore {
            task_id: tid.clone(),
        },
    )
    .unwrap();
    assert_eq!(task(&f.store.conn, &tid).unwrap().status, "active");
}
#[test]
fn writes_keep_manual_order_and_drag_only_touches_dragged_task() {
    let mut f = Fixture::new();
    let a = f.create("A");
    let b = f.create("B");
    let lid = f.line(&a, "做这件事");
    let order = |s: &Store| {
        load(&s.conn)
            .unwrap()
            .into_iter()
            .map(|t| t.id)
            .collect::<Vec<_>>()
    };
    assert_eq!(order(&f.store), vec![b.clone(), a.clone()]);
    mutate(
        &mut f.store,
        Action::ChangeKind {
            line_id: lid.clone(),
            kind: Kind::Todo,
        },
    )
    .unwrap();
    mutate(
        &mut f.store,
        Action::Check {
            line_id: lid,
            checked: true,
        },
    )
    .unwrap();
    mutate(
        &mut f.store,
        Action::AddWaiting {
            task_id: a.clone(),
            name: "老周".into(),
        },
    )
    .unwrap();
    assert_eq!(order(&f.store), vec![b.clone(), a.clone()]);
    let before = task(&f.store.conn, &b).unwrap().touched_at;
    mutate(
        &mut f.store,
        Action::Reorder {
            ids: vec![a.clone(), b.clone()],
            dragged_id: a.clone(),
        },
    )
    .unwrap();
    assert_eq!(order(&f.store), vec![a, b.clone()]);
    assert_eq!(task(&f.store.conn, &b).unwrap().touched_at, before);
}
#[test]
fn invalid_reorder_and_empty_input_roll_back() {
    let mut f = Fixture::new();
    let a = f.create("A");
    let b = f.create("B");
    let before = load(&f.store.conn).unwrap();
    assert!(mutate(
        &mut f.store,
        Action::Reorder {
            ids: vec![a.clone(), a.clone()],
            dragged_id: a.clone()
        }
    )
    .is_err());
    assert!(mutate(&mut f.store, Action::Create { title: "  ".into() }).is_err());
    assert!(mutate(
        &mut f.store,
        Action::AddLine {
            task_id: b,
            text: " ".into()
        }
    )
    .is_err());
    assert_eq!(load(&f.store.conn).unwrap(), before);
}
#[test]
fn move_clears_stop_and_reply_references_without_moving_waiting_history() {
    let mut f = Fixture::new();
    let a = f.create("A");
    let b = f.create("B");
    mutate(
        &mut f.store,
        Action::AddWaiting {
            task_id: a.clone(),
            name: "周".into(),
        },
    )
    .unwrap();
    let lid = mutate(
        &mut f.store,
        Action::Reply {
            task_id: a.clone(),
            name: "周".into(),
            text: "周五交付".into(),
        },
    )
    .unwrap()
    .line_id
    .unwrap();
    mutate(
        &mut f.store,
        Action::Stop {
            task_id: a.clone(),
            line_id: Some(lid.clone()),
        },
    )
    .unwrap();
    let at = task(&f.store.conn, &a).unwrap().lines[0].created_at.clone();
    mutate(
        &mut f.store,
        Action::MoveLine {
            line_id: lid.clone(),
            target_id: b.clone(),
        },
    )
    .unwrap();
    let source = task(&f.store.conn, &a).unwrap();
    let target = task(&f.store.conn, &b).unwrap();
    assert!(source.stop_line_id.is_none());
    assert!(source.waiting[0].heard_line_id.is_none());
    assert_eq!(source.waiting.len(), 1);
    assert!(target.waiting.is_empty());
    assert_eq!(target.lines[0].created_at, at);
    assert!(mutate(
        &mut f.store,
        Action::Stop {
            task_id: a,
            line_id: Some(lid)
        }
    )
    .is_err());
}
#[test]
fn deleting_a_reply_clears_all_history_references() {
    let mut f = Fixture::new();
    let tid = f.create("A");
    mutate(
        &mut f.store,
        Action::AddWaiting {
            task_id: tid.clone(),
            name: "周".into(),
        },
    )
    .unwrap();
    let lid = mutate(
        &mut f.store,
        Action::Reply {
            task_id: tid.clone(),
            name: "周".into(),
            text: "消息".into(),
        },
    )
    .unwrap()
    .line_id
    .unwrap();
    mutate(&mut f.store, Action::DeleteLine { line_id: lid }).unwrap();
    assert!(task(&f.store.conn, &tid).unwrap().waiting[0]
        .heard_line_id
        .is_none());
}
#[test]
fn waiting_preserves_history_and_does_not_treat_manual_line_as_reply() {
    let mut f = Fixture::new();
    let tid = f.create("A");
    f.line(&tid, "等老周");
    for _ in 0..2 {
        mutate(
            &mut f.store,
            Action::AddWaiting {
                task_id: tid.clone(),
                name: "老周".into(),
            },
        )
        .unwrap();
    }
    let t = task(&f.store.conn, &tid).unwrap();
    assert_eq!(t.waiting.len(), 1);
    assert!(t.waiting[0].heard_line_id.is_none());
    mutate(
        &mut f.store,
        Action::EndWaiting {
            task_id: tid.clone(),
            name: "老周".into(),
        },
    )
    .unwrap();
    mutate(
        &mut f.store,
        Action::AddWaiting {
            task_id: tid.clone(),
            name: "老周".into(),
        },
    )
    .unwrap();
    assert_eq!(task(&f.store.conn, &tid).unwrap().waiting.len(), 2);
}
#[test]
fn archived_content_is_read_only_and_completion_undo_restores_waiting() {
    let mut f = Fixture::new();
    let tid = f.create("A");
    let lid = f.line(&tid, "原文");
    mutate(
        &mut f.store,
        Action::AddWaiting {
            task_id: tid.clone(),
            name: "周".into(),
        },
    )
    .unwrap();
    let before = task(&f.store.conn, &tid).unwrap();
    let token = mutate(
        &mut f.store,
        Action::Complete {
            task_id: tid.clone(),
        },
    )
    .unwrap()
    .token
    .unwrap();
    let done = task(&f.store.conn, &tid).unwrap();
    assert!(done.waiting[0].until.is_some());
    for action in [
        Action::AddLine {
            task_id: tid.clone(),
            text: "新行".into(),
        },
        Action::EditLine {
            line_id: lid.clone(),
            text: "变更".into(),
        },
        Action::ChangeKind {
            line_id: lid.clone(),
            kind: Kind::Todo,
        },
        Action::DeleteLine {
            line_id: lid.clone(),
        },
        Action::Stop {
            task_id: tid.clone(),
            line_id: Some(lid),
        },
        Action::AddWaiting {
            task_id: tid.clone(),
            name: "李".into(),
        },
    ] {
        assert!(mutate(&mut f.store, action).is_err());
    }
    mutate(
        &mut f.store,
        Action::Undo {
            token: token.clone(),
        },
    )
    .unwrap();
    assert_eq!(task(&f.store.conn, &tid).unwrap(), before);
    assert!(mutate(&mut f.store, Action::Undo { token }).is_err());
}
#[test]
fn undo_preserves_other_tasks_new_positions_and_expires() {
    let mut f = Fixture::new();
    let a = f.create("A");
    let b = f.create("B");
    let c = f.create("C");
    let token = mutate(&mut f.store, Action::Delete { task_id: a.clone() })
        .unwrap()
        .token
        .unwrap();
    mutate(
        &mut f.store,
        Action::Reorder {
            ids: vec![b.clone(), c.clone()],
            dragged_id: b.clone(),
        },
    )
    .unwrap();
    mutate(&mut f.store, Action::Undo { token }).unwrap();
    assert_eq!(task(&f.store.conn, &b).unwrap().position, 0);
    assert_eq!(task(&f.store.conn, &c).unwrap().position, 1);
    let token = mutate(&mut f.store, Action::Delete { task_id: a })
        .unwrap()
        .token
        .unwrap();
    f.store.undo.get_mut(&token).unwrap().expires = std::time::Instant::now();
    assert!(mutate(&mut f.store, Action::Undo { token }).is_err());
}
#[test]
fn restoring_does_not_restart_waiting_or_move_to_top() {
    let mut f = Fixture::new();
    let a = f.create("A");
    let b = f.create("B");
    mutate(
        &mut f.store,
        Action::AddWaiting {
            task_id: a.clone(),
            name: "周".into(),
        },
    )
    .unwrap();
    let position = task(&f.store.conn, &a).unwrap().position;
    mutate(&mut f.store, Action::Complete { task_id: a.clone() }).unwrap();
    mutate(&mut f.store, Action::Restore { task_id: a.clone() }).unwrap();
    let task = task(&f.store.conn, &a).unwrap();
    assert_eq!(task.position, position);
    assert!(task.waiting[0].until.is_some());
    assert_eq!(load(&f.store.conn).unwrap()[0].id, b);
}
#[test]
fn recognition_preserves_first_id_and_orders_split_lines() {
    let mut f = Fixture::new();
    let tid = f.create("A");
    let lid = f.line(&tid, "密钥如何下发，等老周回复");
    let (_, pending, _) = recognition::prepare(&mut f.store, &lid).unwrap().unwrap();
    let at = task(&f.store.conn, &tid).unwrap().touched_at;
    let result = recognized(&tid);
    recognition::finish(&mut f.store, &result, pending, &lid)
        .unwrap()
        .unwrap();
    let task = task(&f.store.conn, &tid).unwrap();
    assert_eq!(task.lines[0].id, lid);
    assert_eq!(task.lines[0].kind, Kind::Ask);
    assert_eq!(task.lines[1].kind, Kind::Todo);
    assert!(task.lines[1].created_at > task.lines[0].created_at);
    assert_eq!(task.waiting[0].name, "老周");
    assert_eq!(task.touched_at, at);
    assert!(recognition::prepare(&mut f.store, &lid).is_err());
}
#[test]
fn recognition_is_discarded_even_if_user_edits_then_reverts() {
    let mut f = Fixture::new();
    let tid = f.create("A");
    let lid = f.line(&tid, "原文");
    let (_, pending, _) = recognition::prepare(&mut f.store, &lid).unwrap().unwrap();
    for value in ["修改", "原文"] {
        mutate(
            &mut f.store,
            Action::EditLine {
                line_id: lid.clone(),
                text: value.into(),
            },
        )
        .unwrap();
    }
    assert!(
        recognition::finish(&mut f.store, &recognized(&tid), pending, &lid)
            .unwrap()
            .is_none()
    );
    assert_eq!(task(&f.store.conn, &tid).unwrap().lines[0].text, "原文");
}
#[test]
fn dragging_during_recognition_does_not_cancel_or_override_order() {
    let mut f = Fixture::new();
    let a = f.create("A");
    let b = f.create("B");
    let lid = f.line(&a, "原文");
    let (_, pending, _) = recognition::prepare(&mut f.store, &lid).unwrap().unwrap();
    mutate(
        &mut f.store,
        Action::Reorder {
            ids: vec![a.clone(), b.clone()],
            dragged_id: a.clone(),
        },
    )
    .unwrap();
    assert!(
        recognition::finish(&mut f.store, &recognized(&a), pending, &lid)
            .unwrap()
            .is_some()
    );
    assert_eq!(
        load(&f.store.conn)
            .unwrap()
            .iter()
            .map(|t| t.id.clone())
            .collect::<Vec<_>>(),
        vec![a, b]
    );
}
#[test]
fn recognition_validates_entire_result_and_transactions_roll_back() {
    let mut f = Fixture::new();
    let tid = f.create("A");
    let lid = f.line(&tid, "原文");
    let mut result = recognized(&tid);
    result.lines[1].text = " ".into();
    let before = load(&f.store.conn).unwrap();
    let target = Target::Existing(ExistingTarget { id: tid.clone() });
    assert!(recognition::validate(&result, &before, Some(&tid)).is_err());
    assert!(recognition::apply(&mut f.store, &result, &target, Some(&lid)).is_err());
    assert_eq!(load(&f.store.conn).unwrap(), before);
    for raw in [
        r#"{"task":{"id":"a","new_title":"x"},"lines":[],"waiting":[]}"#,
        r#"{"task":{"id":"a"},"lines":[{"kind":"other","text":"x"}],"waiting":[]}"#,
    ] {
        assert!(serde_json::from_str::<Recognition>(raw).is_err());
    }
}
#[test]
fn type_switch_preserves_original_states() {
    let mut f = Fixture::new();
    let tid = f.create("A");
    let lid = f.line(&tid, "问题");
    mutate(
        &mut f.store,
        Action::ChangeKind {
            line_id: lid.clone(),
            kind: Kind::Ask,
        },
    )
    .unwrap();
    mutate(
        &mut f.store,
        Action::Answer {
            line_id: lid.clone(),
            answer: "结论".into(),
        },
    )
    .unwrap();
    mutate(
        &mut f.store,
        Action::ChangeKind {
            line_id: lid.clone(),
            kind: Kind::Todo,
        },
    )
    .unwrap();
    mutate(
        &mut f.store,
        Action::Check {
            line_id: lid.clone(),
            checked: true,
        },
    )
    .unwrap();
    mutate(
        &mut f.store,
        Action::ChangeKind {
            line_id: lid,
            kind: Kind::Ask,
        },
    )
    .unwrap();
    let t = task(&f.store.conn, &tid).unwrap();
    assert_eq!(t.lines[0].answer.as_deref(), Some("结论"));
    assert!(t.lines[0].checked_at.is_some());
}
#[test]
fn search_handles_chinese_case_multiple_terms_literals_and_archive() {
    let mut f = Fixture::new();
    let a = f.create("签名方案");
    let b = f.create("B");
    let note = f.line(&a, r"签名 HMAC 100% under_score C:\keys");
    let ask = f.line(&a, "是否加密");
    mutate(
        &mut f.store,
        Action::ChangeKind {
            line_id: ask.clone(),
            kind: Kind::Ask,
        },
    )
    .unwrap();
    assert!(search::search(&f.store.conn, "加密", "all")
        .unwrap()
        .is_empty());
    mutate(
        &mut f.store,
        Action::Answer {
            line_id: ask.clone(),
            answer: "只防篡改".into(),
        },
    )
    .unwrap();
    for query in ["签名 hmac", "100%", "under_score", r"C:\keys"] {
        assert_eq!(
            search::search(&f.store.conn, query, "note").unwrap()[0]
                .line_id
                .as_deref(),
            Some(note.as_str())
        );
    }
    assert_eq!(
        search::search(&f.store.conn, "加密 篡改", "answer").unwrap()[0]
            .line_id
            .as_deref(),
        Some(ask.as_str())
    );
    mutate(&mut f.store, Action::Complete { task_id: a.clone() }).unwrap();
    assert_eq!(
        search::search(&f.store.conn, "签名", "task").unwrap()[0].status,
        "done"
    );
    mutate(&mut f.store, Action::Delete { task_id: a }).unwrap();
    assert!(search::search(&f.store.conn, "签名", "all")
        .unwrap()
        .is_empty());
    exec(
        &f.store.conn,
        "UPDATE task SET waiting=? WHERE id=?",
        params!["invalid", b],
    )
    .unwrap();
    assert!(load(&f.store.conn).is_err());
}

#[test]
fn model_config_is_private_persistent_and_rejects_invalid_contracts() {
    use super::config::Config;
    use crate::model_client::config::{Mode, ModelProfile};
    use std::os::unix::fs::PermissionsExt;
    let fixture = Fixture::new();
    let path = fixture.path.join("task-list.json");
    assert!(Config::load(&path).unwrap().model_profile.is_none());
    let model = ModelProfile {
        base_url: " https://example.com/v1 ".into(),
        api_key: " secret ".into(),
        model: " test ".into(),
        mode: Mode::Responses,
    };
    Config {
        version: 1,
        model_profile: Some(model),
    }
    .save(&path)
    .unwrap();
    assert_eq!(
        Config::load(&path).unwrap().model_profile.unwrap().api_key,
        "secret"
    );
    assert_eq!(
        std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
        0o600
    );
    for raw in [
        r#"{"version":1}"#,
        r#"{"version":2,"modelProfile":null}"#,
        r#"{"version":1,"modelProfile":{}}"#,
        "{bad",
    ] {
        std::fs::write(&path, raw).unwrap();
        assert!(Config::load(&path).is_err(), "{raw}");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), raw);
    }
}
