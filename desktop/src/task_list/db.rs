use super::models::*;
use rusqlite::{params, Connection, OptionalExtension};
use std::{collections::HashMap, path::Path, time::Instant};

pub struct Undo {
    pub task: Task,
    pub after: Task,
    pub expires: Instant,
}
pub struct PendingLine {
    pub task_id: String,
    pub generation: u64,
}
pub struct Store {
    pub conn: Connection,
    pub undo: HashMap<String, Undo>,
    pub generations: HashMap<String, u64>,
    pub pending: HashMap<String, PendingLine>,
    pub captures: HashMap<String, Recognition>,
}
impl Store {
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let conn = Connection::open(path).map_err(|e| e.to_string())?;
        conn.busy_timeout(std::time::Duration::from_secs(5))
            .map_err(|e| e.to_string())?;
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;")
            .map_err(|e| e.to_string())?;
        let version: u32 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        if version > 1 {
            return Err("任务清单数据库版本高于当前应用支持的版本".into());
        }
        if version == 0 {
            conn.execute_batch("BEGIN;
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
                PRAGMA user_version=1; COMMIT;").map_err(|e| e.to_string())?;
        }
        Ok(Self {
            conn,
            undo: HashMap::new(),
            generations: HashMap::new(),
            pending: HashMap::new(),
            captures: HashMap::new(),
        })
    }
    pub fn invalidate(&mut self, task_id: &str) {
        *self.generations.entry(task_id.into()).or_default() += 1;
    }
}
pub fn load(conn: &Connection) -> Result<Vec<Task>> {
    let mut stmt = conn.prepare("SELECT id,title,status,position,touched_at,stop_line_id,waiting,created_at,done_at,deleted_at FROM task
        WHERE status!='deleted' ORDER BY position,created_at,id").map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok((
                Task {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    status: row.get(2)?,
                    position: row.get(3)?,
                    touched_at: row.get(4)?,
                    stop_line_id: row.get(5)?,
                    waiting: Vec::new(),
                    created_at: row.get(7)?,
                    done_at: row.get(8)?,
                    deleted_at: row.get(9)?,
                    lines: Vec::new(),
                },
                row.get::<_, String>(6)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    let mut tasks = Vec::new();
    for row in rows {
        let (mut task, waiting) = row.map_err(|e| e.to_string())?;
        task.waiting = serde_json::from_str(&waiting).map_err(|e| format!("等待数据无效：{e}"))?;
        task.lines = lines(conn, &task.id)?;
        tasks.push(task);
    }
    Ok(tasks)
}
pub fn lines(conn: &Connection, task_id: &str) -> Result<Vec<Line>> {
    let mut stmt = conn.prepare("SELECT id,task_id,kind,text,created_at,edited_at,checked_at,answer,answered_at FROM line
        WHERE task_id=? ORDER BY created_at,id").map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([task_id], |r| {
            Ok((
                r.get::<_, String>(2)?,
                Line {
                    id: r.get(0)?,
                    task_id: r.get(1)?,
                    kind: Kind::Note,
                    text: r.get(3)?,
                    created_at: r.get(4)?,
                    edited_at: r.get(5)?,
                    checked_at: r.get(6)?,
                    answer: r.get(7)?,
                    answered_at: r.get(8)?,
                },
            ))
        })
        .map_err(|e| e.to_string())?;
    rows.map(|r| {
        let (kind, mut line) = r.map_err(|e| e.to_string())?;
        line.kind = Kind::parse(kind)?;
        Ok(line)
    })
    .collect()
}
pub fn task(conn: &Connection, task_id: &str) -> Result<Task> {
    load(conn)?
        .into_iter()
        .find(|t| t.id == task_id)
        .ok_or("任务不存在或已删除".into())
}
pub fn active(conn: &Connection, task_id: &str) -> Result<Task> {
    let task = task(conn, task_id)?;
    if task.status != "active" {
        return Err("已完成任务只读，请先恢复".into());
    }
    Ok(task)
}
pub fn owner(conn: &Connection, line_id: &str) -> Result<Task> {
    let task_id: String = conn
        .query_row("SELECT task_id FROM line WHERE id=?", [line_id], |r| {
            r.get(0)
        })
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or("行不存在")?;
    active(conn, &task_id)
}
pub fn save_waiting(conn: &Connection, task: &Task) -> Result<()> {
    exec(
        conn,
        "UPDATE task SET waiting=? WHERE id=?",
        params![
            serde_json::to_string(&task.waiting).map_err(|e| e.to_string())?,
            task.id
        ],
    )
}
pub fn touch(conn: &Connection, task_id: &str, at: &str) -> Result<()> {
    exec(
        conn,
        "UPDATE task SET touched_at=? WHERE id=?",
        params![at, task_id],
    )
}
pub fn exec(conn: &Connection, sql: &str, params: impl rusqlite::Params) -> Result<()> {
    conn.execute(sql, params)
        .map(|_| ())
        .map_err(|e| e.to_string())
}
pub fn create(conn: &Connection, title: &str, at: &str) -> Result<String> {
    let title = text(title)?;
    let task_id = id();
    exec(
        conn,
        "INSERT INTO task(id,title,status,position,touched_at,created_at) VALUES(?,?,'active',
        (SELECT COALESCE(MIN(position),1)-1 FROM task WHERE status='active'),?,?)",
        params![task_id, title, at, at],
    )?;
    Ok(task_id)
}
pub fn insert_line(
    conn: &Connection,
    task_id: &str,
    kind: Kind,
    value: &str,
    at: &str,
) -> Result<String> {
    let line_id = id();
    let value = text(value)?;
    exec(
        conn,
        "INSERT INTO line(id,task_id,kind,text,created_at) VALUES(?,?,?,?,?)",
        params![line_id, task_id, kind.sql(), value, at],
    )?;
    Ok(line_id)
}
pub fn add_waiting(conn: &Connection, task: &mut Task, name: &str, at: &str) -> Result<()> {
    let name = text(name)?;
    if !task
        .waiting
        .iter()
        .any(|w| w.name == name && w.until.is_none())
    {
        task.waiting.push(Waiting {
            name,
            since: at.into(),
            until: None,
            heard_line_id: None,
        });
        save_waiting(conn, task)?;
    }
    Ok(())
}
pub fn clear_refs(conn: &Connection, task: &mut Task, line_id: &str) -> Result<()> {
    if task.stop_line_id.as_deref() == Some(line_id) {
        exec(
            conn,
            "UPDATE task SET stop_line_id=NULL WHERE id=?",
            [&task.id],
        )?;
    }
    for wait in &mut task.waiting {
        if wait.heard_line_id.as_deref() == Some(line_id) {
            wait.heard_line_id = None;
        }
    }
    save_waiting(conn, task)
}
