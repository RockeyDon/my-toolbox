use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Mode {
    ChatCompletions,
    Responses,
    Messages,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ModelProfile {
    pub base_url: String,
    pub api_key: String,
    pub model: String,
    pub mode: Mode,
}
impl ModelProfile {
    pub fn normalize(&mut self) {
        self.base_url = self.base_url.trim().into();
        self.api_key = self.api_key.trim().into();
        self.model = self.model.trim().into();
    }
    pub fn validate(&self) -> Result<(), String> {
        if self.base_url.trim().is_empty()
            || self.api_key.trim().is_empty()
            || self.model.trim().is_empty()
        {
            return Err("BASE_URL、API Key、Model 均不可为空".into());
        }
        let url = reqwest::Url::parse(&self.base_url).map_err(|_| "BASE_URL 无效")?;
        if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
            return Err("BASE_URL 必须是有效的 HTTP 或 HTTPS 地址".into());
        }
        Ok(())
    }
}
