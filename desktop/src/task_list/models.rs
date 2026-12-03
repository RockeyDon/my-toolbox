use serde::{Deserialize, Serialize};

pub const ABANDONED_AT: &str = "0001-01-01T00:00:00.000Z";

pub type Result<T> = std::result::Result<T, String>;
pub fn id() -> String {
    uuid::Uuid::new_v4().to_string()
}
pub fn now() -> String {
    stamp(time::OffsetDateTime::now_utc())
}
pub fn stamp(value: time::OffsetDateTime) -> String {
    value
        .format(
            &time::format_description::parse_borrowed::<2>(
                "[year]-[month]-[day]T[hour]:[minute]:[second].[subsecond digits:3]Z",
            )
            .expect("时间格式有效"),
        )
        .expect("UTC 时间可格式化")
}
pub fn text(value: &str) -> Result<String> {
    if value.trim().is_empty() {
        Err("内容不可为空".into())
    } else {
        Ok(value.trim().into())
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Waiting {
    pub name: String,
    pub since: String,
    pub until: Option<String>,
    pub heard_line_id: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub title: String,
    pub status: String,
    pub position: i64,
    pub touched_at: String,
    pub stop_line_id: Option<String>,
    pub waiting: Vec<Waiting>,
    pub created_at: String,
    pub done_at: Option<String>,
    pub deleted_at: Option<String>,
    pub lines: Vec<Line>,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Line {
    pub id: String,
    pub task_id: String,
    pub kind: Kind,
    pub text: String,
    pub created_at: String,
    pub edited_at: Option<String>,
    pub checked_at: Option<String>,
    pub answer: Option<String>,
    pub answered_at: Option<String>,
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Todo,
    Note,
    Ask,
}
impl Kind {
    pub fn sql(self) -> &'static str {
        match self {
            Self::Todo => "todo",
            Self::Note => "note",
            Self::Ask => "ask",
        }
    }
    pub fn parse(value: String) -> Result<Self> {
        match value.as_str() {
            "todo" => Ok(Self::Todo),
            "note" => Ok(Self::Note),
            "ask" => Ok(Self::Ask),
            _ => Err("数据库行类型无效".into()),
        }
    }
}
#[derive(Debug, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Action {
    Create {
        title: String,
    },
    Rename {
        task_id: String,
        title: String,
    },
    AddLine {
        task_id: String,
        text: String,
    },
    EditLine {
        line_id: String,
        text: String,
    },
    ChangeKind {
        line_id: String,
        kind: Kind,
    },
    Check {
        line_id: String,
        checked: bool,
    },
    Answer {
        line_id: String,
        answer: String,
    },
    DeleteLine {
        line_id: String,
    },
    MoveLine {
        line_id: String,
        target_id: String,
    },
    Stop {
        task_id: String,
        line_id: Option<String>,
    },
    AddWaiting {
        task_id: String,
        name: String,
    },
    EndWaiting {
        task_id: String,
        name: String,
    },
    Reply {
        task_id: String,
        name: String,
        text: String,
    },
    Reorder {
        ids: Vec<String>,
        dragged_id: String,
    },
    Complete {
        task_id: String,
    },
    AbandonTask {
        task_id: String,
    },
    AbandonLine {
        line_id: String,
    },
    RestoreLine {
        line_id: String,
    },
    Restore {
        task_id: String,
    },
    Delete {
        task_id: String,
    },
    Undo {
        token: String,
    },
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mutation {
    pub tasks: Vec<Task>,
    pub task_id: Option<String>,
    pub line_id: Option<String>,
    pub token: Option<String>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Recognition {
    pub task: Target,
    pub lines: Vec<RecognizedLine>,
    pub waiting: Vec<String>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Target {
    Existing(ExistingTarget),
    New(NewTarget),
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ExistingTarget {
    pub id: String,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewTarget {
    pub new_title: String,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RecognizedLine {
    pub kind: Kind,
    pub text: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Capture {
    pub token: String,
    pub result: Recognition,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub task_id: String,
    pub line_id: Option<String>,
    pub title: String,
    pub status: String,
    pub done_at: Option<String>,
    pub text: String,
    pub at: String,
}
