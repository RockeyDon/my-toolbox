use super::models::Result;
use crate::model_client::config::ModelProfile;
use serde::{Deserialize, Serialize};
use std::{fs, io::Write, os::unix::fs::OpenOptionsExt, path::Path};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Config {
    pub version: u32,
    #[serde(deserialize_with = "Option::deserialize")]
    pub model_profile: Option<ModelProfile>,
}
impl Config {
    fn validate(&self) -> Result<()> {
        if self.version != 1 {
            return Err("任务清单配置版本不支持".into());
        }
        if let Some(model) = &self.model_profile {
            model.validate()?;
        }
        Ok(())
    }
    pub fn load(path: &Path) -> Result<Self> {
        match fs::read(path) {
            Ok(bytes) => {
                let config: Self = serde_json::from_slice(&bytes)
                    .map_err(|e| format!("任务清单配置解析失败：{e}"))?;
                config.validate()?;
                Ok(config)
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self {
                version: 1,
                model_profile: None,
            }),
            Err(e) => Err(format!("任务清单配置读取失败：{e}")),
        }
    }
    pub fn save(mut self, path: &Path) -> Result<Self> {
        if let Some(model) = &mut self.model_profile {
            model.normalize();
        }
        self.validate()?;
        let parent = path.parent().ok_or("配置路径无效")?;
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        let tmp = parent.join(format!(".task-list-{}.tmp", super::models::id()));
        let result = (|| -> std::result::Result<(), Box<dyn std::error::Error>> {
            let mut file = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(0o600)
                .open(&tmp)?;
            file.write_all(&serde_json::to_vec_pretty(&self)?)?;
            file.sync_all()?;
            fs::rename(&tmp, path)?;
            fs::File::open(parent)?.sync_all()?;
            Ok(())
        })();
        if result.is_err() {
            let _ = fs::remove_file(tmp);
        }
        result.map_err(|e| format!("任务清单配置保存失败：{e}"))?;
        Ok(self)
    }
}
