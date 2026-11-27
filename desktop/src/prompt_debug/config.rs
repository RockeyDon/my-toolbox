use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::os::unix::fs::OpenOptionsExt;
use std::path::PathBuf;
use std::sync::Mutex;

pub use crate::model_client::config::Mode;
use crate::model_client::config::ModelProfile;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ModelConfig {
    pub id: String,
    pub name: String,
    pub base_url: String,
    pub api_key: String,
    pub model: String,
    pub mode: Mode,
    pub selected: bool,
}

impl ModelConfig {
    pub fn profile(&self) -> ModelProfile {
        ModelProfile {
            base_url: self.base_url.clone(),
            api_key: self.api_key.clone(),
            model: self.model.clone(),
            mode: self.mode,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Config {
    pub version: u32,
    pub models: Vec<ModelConfig>,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            version: 1,
            models: Vec::new(),
        }
    }
}

impl Config {
    pub fn normalize(&mut self) {
        for model in &mut self.models {
            model.name = model.name.trim().into();
            model.base_url = model.base_url.trim().into();
            model.api_key = model.api_key.trim().into();
            model.model = model.model.trim().into();
        }
        let selected = self
            .models
            .iter()
            .position(|model| model.selected)
            .unwrap_or(0);
        for (index, model) in self.models.iter_mut().enumerate() {
            model.selected = index == selected;
        }
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.version != 1 {
            return Err(format!("不支持的配置版本：{}", self.version));
        }
        let mut ids = HashSet::new();
        let mut names = HashSet::new();
        for model in &self.models {
            if model.id.is_empty() || !ids.insert(&model.id) {
                return Err("模型 ID 为空或重复".into());
            }
            if model.name.trim().is_empty()
                || model.base_url.trim().is_empty()
                || model.api_key.trim().is_empty()
                || model.model.trim().is_empty()
            {
                return Err("名称、BASE_URL、API Key、Model 均不可为空".into());
            }
            if !names.insert(model.name.trim()) {
                return Err(format!("模型名称重复：{}", model.name.trim()));
            }
            model.profile().validate()?;
            let url = model.base_url.trim();
            if !(url.starts_with("http://") || url.starts_with("https://")) {
                return Err("BASE_URL 必须以 http:// 或 https:// 开头".into());
            }
        }
        let selected = self.models.iter().filter(|model| model.selected).count();
        if !self.models.is_empty() && selected != 1 {
            return Err("必须且只能选中一个模型".into());
        }
        Ok(())
    }

    pub fn find(&self, id: &str) -> Option<&ModelConfig> {
        self.models.iter().find(|model| model.id == id)
    }
}

pub struct ConfigStore {
    pub path: PathBuf,
    current: Mutex<Option<Config>>,
}

impl ConfigStore {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            current: Mutex::new(None),
        }
    }

    fn read(&self) -> Result<Config, String> {
        match fs::read(&self.path) {
            Ok(bytes) => {
                let config: Config = serde_json::from_slice(&bytes)
                    .map_err(|error| format!("配置解析失败（{}）：{error}", self.path.display()))?;
                config
                    .validate()
                    .map_err(|error| format!("配置无效（{}）：{error}", self.path.display()))?;
                Ok(config)
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Config::default()),
            Err(error) => Err(format!("读取配置失败（{}）：{error}", self.path.display())),
        }
    }

    fn write(&self, config: &Config) -> Result<(), String> {
        config.validate()?;
        let parent = self.path.parent().ok_or("配置目录无效")?;
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        let temporary = parent.join(format!(".prompt-debug-{}.tmp", uuid::Uuid::new_v4()));
        let result = (|| {
            let mut file = OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(0o600)
                .open(&temporary)?;
            file.write_all(&serde_json::to_vec_pretty(config)?)?;
            file.sync_all()?;
            fs::rename(&temporary, &self.path)?;
            std::fs::File::open(parent)?.sync_all()?;
            Ok::<(), Box<dyn std::error::Error>>(())
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temporary);
        }
        result.map_err(|error| format!("保存配置失败（{}）：{error}", self.path.display()))
    }

    pub fn load(&self) -> Result<Config, String> {
        let mut current = self.current.lock().map_err(|error| error.to_string())?;
        if current.is_none() {
            *current = Some(self.read()?);
        }
        Ok(current.as_ref().ok_or("配置尚未加载")?.clone())
    }

    pub fn save(&self, mut config: Config) -> Result<Config, String> {
        config.normalize();
        let mut current = self.current.lock().map_err(|error| error.to_string())?;
        self.write(&config)?;
        *current = Some(config.clone());
        Ok(config)
    }
}
