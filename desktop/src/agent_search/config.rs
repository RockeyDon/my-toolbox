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
    pub fn effective_search_api_key(&self) -> &str {
        if self.search_api_key.is_empty() {
            self.model_profile
                .as_ref()
                .map_or("", |model| model.api_key.as_str())
        } else {
            &self.search_api_key
        }
    }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_key_defaults_to_chat_key_and_explicit_key_takes_precedence() {
        let mut config = Config {
            model_profile: Some(ModelProfile {
                base_url: "https://example.com".into(),
                api_key: "chat-key".into(),
                model: "test".into(),
                mode: crate::model_client::config::Mode::ChatCompletions,
            }),
            ..Default::default()
        };
        assert_eq!(config.effective_search_api_key(), "chat-key");
        config.search_api_key = "search-key".into();
        assert_eq!(config.effective_search_api_key(), "search-key");
        config.search_api_key = "  ".into();
        config.normalize();
        assert_eq!(config.effective_search_api_key(), "chat-key");
        assert!(config.search_api_key.is_empty());
    }
}
