use super::{db, models::*};
use rusqlite::{params_from_iter, Connection};

pub fn search(conn: &Connection, query: &str, filter: &str) -> Result<Vec<SearchHit>> {
    if !["all", "task", "note", "answer"].contains(&filter) {
        return Err("搜索筛选无效".into());
    }
    let terms: Vec<_> = query.split_whitespace().collect();
    if terms.is_empty() {
        return Ok(Vec::new());
    }
    let mut clauses = Vec::new();
    let mut values = Vec::new();
    for term in terms {
        clauses.push("text LIKE ? ESCAPE '\\'".to_string());
        let escaped = term
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_");
        values.push(format!("%{escaped}%"));
    }
    let source = match filter {
        "task" => "SELECT id task_id,NULL line_id,title text,created_at at FROM task",
        "note" => "SELECT task_id,id line_id,text,created_at at FROM line WHERE kind='note'",
        "answer" => "SELECT task_id,id line_id,text||char(10)||COALESCE(answer,'') text,created_at at FROM line WHERE kind='ask' AND answered_at IS NOT NULL",
        _ => "SELECT id task_id,NULL line_id,title text,created_at at FROM task UNION ALL
            SELECT task_id,id line_id,text,created_at at FROM line WHERE kind='note' UNION ALL
            SELECT task_id,id line_id,text||char(10)||COALESCE(answer,'') text,created_at at FROM line WHERE kind='ask' AND answered_at IS NOT NULL",
    };
    let sql = format!(
        "SELECT hit.task_id,hit.line_id,t.title,t.status,t.done_at,hit.text,hit.at FROM ({source}) hit
        JOIN task t ON t.id=hit.task_id WHERE t.status IN ('active','done') AND {}",
        clauses.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params_from_iter(values), |r| {
            Ok(SearchHit {
                task_id: r.get(0)?,
                line_id: r.get(1)?,
                title: r.get(2)?,
                status: r.get(3)?,
                done_at: r.get(4)?,
                text: r.get(5)?,
                at: r.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut hits = rows
        .collect::<std::result::Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    let tasks = db::load(conn)?;
    let mut latest = std::collections::HashMap::<String, String>::new();
    for hit in &hits {
        latest
            .entry(hit.task_id.clone())
            .and_modify(|at| {
                if *at < hit.at {
                    *at = hit.at.clone();
                }
            })
            .or_insert(hit.at.clone());
    }
    let line_matches: std::collections::HashSet<_> = hits
        .iter()
        .filter(|h| h.line_id.is_some())
        .map(|h| h.task_id.clone())
        .collect();
    hits.retain(|h| h.line_id.is_some() || !line_matches.contains(&h.task_id));
    for hit in &mut hits {
        if hit.line_id.is_none() {
            if let Some(task) = tasks.iter().find(|t| t.id == hit.task_id) {
                let detail = task
                    .lines
                    .iter()
                    .rev()
                    .find_map(|l| match l.kind {
                        Kind::Ask if l.answered_at.is_some() => l.answer.as_deref(),
                        Kind::Note => Some(l.text.as_str()),
                        _ => None,
                    })
                    .unwrap_or("暂无记录");
                hit.text = format!("任务命中 · 共 {} 行\n{}", task.lines.len(), detail);
            }
        }
    }
    hits.sort_by(|a, b| {
        a.status
            .cmp(&b.status)
            .then_with(|| latest[&b.task_id].cmp(&latest[&a.task_id]))
            .then_with(|| a.task_id.cmp(&b.task_id))
            .then_with(|| b.at.cmp(&a.at))
            .then_with(|| a.line_id.cmp(&b.line_id))
    });
    Ok(hits)
}
