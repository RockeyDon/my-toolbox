use super::{db::*, models::*};
use rusqlite::params;
use std::{
    collections::HashSet,
    time::{Duration, Instant},
};

pub fn mutate(store: &mut Store, action: Action) -> Result<Mutation> {
    store.undo.retain(|_, entry| entry.expires > Instant::now());
    let at = now();
    let mut task_id = None;
    let mut line_id = None;
    let mut token = None;
    let mut invalidate = Vec::new();
    let mut pending = None;
    let mut undo_entry = None;
    let mut used_undo = None;
    let tx = store.conn.transaction().map_err(|e| e.to_string())?;
    match action {
        Action::Create { title } => {
            task_id = Some(create(&tx, &title, &at)?);
        }
        Action::Rename {
            task_id: tid,
            title,
        } => {
            active(&tx, &tid)?;
            exec(
                &tx,
                "UPDATE task SET title=? WHERE id=?",
                params![text(&title)?, tid],
            )?;
        }
        Action::AddLine {
            task_id: tid,
            text: value,
        } => {
            active(&tx, &tid)?;
            let lid = insert_line(&tx, &tid, Kind::Note, &value, &at)?;
            touch(&tx, &tid, &at)?;
            pending = Some((lid.clone(), tid.clone()));
            task_id = Some(tid);
            line_id = Some(lid);
        }
        Action::EditLine {
            line_id: lid,
            text: value,
        } => {
            let task = owner(&tx, &lid)?;
            exec(
                &tx,
                "UPDATE line SET text=?,edited_at=? WHERE id=?",
                params![text(&value)?, at, lid],
            )?;
            invalidate.push(task.id);
        }
        Action::ChangeKind { line_id: lid, kind } => {
            let task = owner(&tx, &lid)?;
            exec(
                &tx,
                "UPDATE line SET kind=? WHERE id=?",
                params![kind.sql(), lid],
            )?;
            invalidate.push(task.id);
        }
        Action::Check {
            line_id: lid,
            checked,
        } => {
            let task = owner(&tx, &lid)?;
            if task
                .lines
                .iter()
                .find(|l| l.id == lid)
                .ok_or("行不存在")?
                .kind
                != Kind::Todo
            {
                return Err("只能勾选待办".into());
            }
            exec(
                &tx,
                "UPDATE line SET checked_at=? WHERE id=?",
                params![checked.then_some(&at), lid],
            )?;
            touch(&tx, &task.id, &at)?;
            invalidate.push(task.id);
        }
        Action::AbandonLine { line_id: lid } => {
            let task = owner(&tx, &lid)?;
            let line = task
                .lines
                .iter()
                .find(|line| line.id == lid)
                .ok_or("行不存在")?;
            if line.kind != Kind::Todo {
                return Err("只能放弃待办".into());
            }
            if line.checked_at.is_some() {
                return Err("只能放弃未完成的待办".into());
            }
            exec(
                &tx,
                "UPDATE line SET checked_at=? WHERE id=?",
                params![ABANDONED_AT, lid],
            )?;
            touch(&tx, &task.id, &at)?;
            invalidate.push(task.id);
        }
        Action::RestoreLine { line_id: lid } => {
            let task = owner(&tx, &lid)?;
            if !task.lines.iter().any(|line| {
                line.id == lid
                    && line.kind == Kind::Todo
                    && line.checked_at.as_deref() == Some(ABANDONED_AT)
            }) {
                return Err("只能恢复已放弃的待办".into());
            }
            exec(&tx, "UPDATE line SET checked_at=NULL WHERE id=?", [&lid])?;
            touch(&tx, &task.id, &at)?;
            invalidate.push(task.id);
        }
        Action::Answer {
            line_id: lid,
            answer,
        } => {
            let task = owner(&tx, &lid)?;
            if task
                .lines
                .iter()
                .find(|l| l.id == lid)
                .ok_or("行不存在")?
                .kind
                != Kind::Ask
            {
                return Err("只能回答疑问".into());
            }
            exec(
                &tx,
                "UPDATE line SET answer=?,answered_at=? WHERE id=?",
                params![text(&answer)?, at, lid],
            )?;
            touch(&tx, &task.id, &at)?;
            invalidate.push(task.id);
        }
        Action::DeleteLine { line_id: lid } => {
            let mut task = owner(&tx, &lid)?;
            clear_refs(&tx, &mut task, &lid)?;
            exec(&tx, "DELETE FROM line WHERE id=?", [&lid])?;
            invalidate.push(task.id);
        }
        Action::MoveLine {
            line_id: lid,
            target_id,
        } => {
            let mut source = owner(&tx, &lid)?;
            active(&tx, &target_id)?;
            if source.id == target_id {
                return Err("目标任务与原任务相同".into());
            }
            clear_refs(&tx, &mut source, &lid)?;
            exec(
                &tx,
                "UPDATE line SET task_id=? WHERE id=?",
                params![target_id, lid],
            )?;
            touch(&tx, &target_id, &at)?;
            invalidate.extend([source.id, target_id]);
        }
        Action::Stop {
            task_id: tid,
            line_id: lid,
        } => {
            let task = active(&tx, &tid)?;
            if lid
                .as_ref()
                .is_some_and(|id| !task.lines.iter().any(|l| &l.id == id))
            {
                return Err("停在这必须属于当前任务".into());
            }
            exec(
                &tx,
                "UPDATE task SET stop_line_id=? WHERE id=?",
                params![lid, tid],
            )?;
        }
        Action::AddWaiting { task_id: tid, name } => {
            let mut task = active(&tx, &tid)?;
            add_waiting(&tx, &mut task, &name, &at)?;
            touch(&tx, &tid, &at)?;
            invalidate.push(tid);
        }
        Action::EndWaiting { task_id: tid, name } => {
            let mut task = active(&tx, &tid)?;
            let wait = task
                .waiting
                .iter_mut()
                .find(|w| w.name == name && w.until.is_none())
                .ok_or("等待项已结束或不存在")?;
            wait.until = Some(at.clone());
            save_waiting(&tx, &task)?;
            invalidate.push(tid);
        }
        Action::Reply {
            task_id: tid,
            name,
            text: value,
        } => {
            let mut task = active(&tx, &tid)?;
            let wait = task
                .waiting
                .iter_mut()
                .find(|w| w.name == name && w.until.is_none())
                .ok_or("等待项已结束或不存在")?;
            let lid = insert_line(&tx, &tid, Kind::Note, &value, &at)?;
            wait.heard_line_id = Some(lid.clone());
            save_waiting(&tx, &task)?;
            touch(&tx, &tid, &at)?;
            task_id = Some(tid.clone());
            line_id = Some(lid);
            invalidate.push(tid);
        }
        Action::Reorder { ids, dragged_id } => {
            let tasks = load(&tx)?;
            let current: HashSet<_> = tasks
                .iter()
                .filter(|t| t.status == "active")
                .map(|t| t.id.clone())
                .collect();
            let wanted: HashSet<_> = ids.iter().cloned().collect();
            if ids.len() != wanted.len() || current != wanted || !wanted.contains(&dragged_id) {
                return Err("排序列表与进行中任务不一致".into());
            }
            for (position, tid) in ids.iter().enumerate() {
                exec(
                    &tx,
                    "UPDATE task SET position=? WHERE id=?",
                    params![position as i64, tid],
                )?;
            }
            touch(&tx, &dragged_id, &at)?;
        }
        Action::Complete { task_id: tid } => {
            let before = active(&tx, &tid)?;
            let mut after = before.clone();
            after.status = "done".into();
            after.done_at = Some(at.clone());
            for wait in &mut after.waiting {
                if wait.until.is_none() {
                    wait.until = Some(at.clone());
                }
            }
            exec(
                &tx,
                "UPDATE task SET status='done',done_at=? WHERE id=?",
                params![at, tid],
            )?;
            save_waiting(&tx, &after)?;
            let key = id();
            token = Some(key.clone());
            undo_entry = Some((
                key,
                Undo {
                    task: before,
                    after,
                    expires: Instant::now() + Duration::from_secs(5),
                },
            ));
            invalidate.push(tid);
        }
        Action::AbandonTask { task_id: tid } => {
            let before = active(&tx, &tid)?;
            let mut after = before.clone();
            after.status = "done".into();
            after.done_at = Some(ABANDONED_AT.into());
            for wait in &mut after.waiting {
                if wait.until.is_none() {
                    wait.until = Some(at.clone());
                }
            }
            exec(
                &tx,
                "UPDATE task SET status='done',done_at=? WHERE id=?",
                params![ABANDONED_AT, tid],
            )?;
            save_waiting(&tx, &after)?;
            invalidate.push(tid);
        }
        Action::Restore { task_id: tid } => {
            let task = task(&tx, &tid)?;
            if task.status != "done" {
                return Err("只能恢复已归档任务".into());
            }
            exec(
                &tx,
                "UPDATE task SET status='active',done_at=NULL,touched_at=? WHERE id=?",
                params![at, tid],
            )?;
            invalidate.push(tid);
        }
        Action::Delete { task_id: tid } => {
            let before = task(&tx, &tid)?;
            let mut after = before.clone();
            after.status = "deleted".into();
            after.deleted_at = Some(at.clone());
            exec(
                &tx,
                "UPDATE task SET status='deleted',deleted_at=? WHERE id=?",
                params![at, tid],
            )?;
            let key = id();
            token = Some(key.clone());
            undo_entry = Some((
                key,
                Undo {
                    task: before,
                    after,
                    expires: Instant::now() + Duration::from_secs(5),
                },
            ));
            invalidate.push(tid);
        }
        Action::Undo { token: key } => {
            let entry = store.undo.get(&key).ok_or("撤销已过期")?;
            let current: (String, Option<String>, Option<String>) = tx
                .query_row(
                    "SELECT status,done_at,deleted_at FROM task WHERE id=?",
                    [&entry.task.id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .map_err(|e| e.to_string())?;
            if current
                != (
                    entry.after.status.clone(),
                    entry.after.done_at.clone(),
                    entry.after.deleted_at.clone(),
                )
            {
                return Err("任务状态已变化，无法撤销".into());
            }
            let before = &entry.task;
            exec(
                &tx,
                "UPDATE task SET status=?,done_at=?,deleted_at=?,touched_at=? WHERE id=?",
                params![
                    before.status,
                    before.done_at,
                    before.deleted_at,
                    before.touched_at,
                    before.id
                ],
            )?;
            save_waiting(&tx, before)?;
            invalidate.push(before.id.clone());
            used_undo = Some(key);
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    for tid in invalidate {
        store.invalidate(&tid);
    }
    if let Some((key, entry)) = undo_entry {
        store.undo.insert(key, entry);
    }
    if let Some(key) = used_undo {
        store.undo.remove(&key);
    }
    if let Some((lid, tid)) = pending {
        store.pending.insert(
            lid,
            PendingLine {
                generation: *store.generations.get(&tid).unwrap_or(&0),
                task_id: tid,
            },
        );
    }
    Ok(Mutation {
        tasks: load(&store.conn)?,
        task_id,
        line_id,
        token,
    })
}
