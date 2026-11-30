use crate::model_client::config::ModelProfile;
use serde::{Deserialize, Serialize};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Config {
    pub version: u32,
    pub model_profile: Option<ModelProfile>,
    pub search_api_key: String,
}
impl Default for Config {
    fn default() -> Self {
        Self {
            version: 1,
            model_profile: None,
            search_api_key: String::new(),
        }
    }
}
impl Config {
    pub fn validate(&self) -> Result<(), String> {
        if self.version != 1 {
            return Err("搜索配置版本不支持".into());
        }
        if let Some(model) = &self.model_profile {
            model.validate()?;
        }
        Ok(())
    }
    pub fn normalize(&mut self) {
        if let Some(model) = &mut self.model_profile {
            model.normalize();
        }
        self.search_api_key = self.search_api_key.trim().into();
    }
}
