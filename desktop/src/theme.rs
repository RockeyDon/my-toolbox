use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::os::unix::fs::OpenOptionsExt;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::Manager;

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Light,
    Dark,
    System,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub version: u32,
    pub mode: Mode,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            version: 1,
            mode: Mode::Light,
        }
    }
}
impl Config {
    fn validate(&self) -> Result<(), String> {
        if self.version != 1 {
            return Err(format!("不支持的主题配置版本：{}", self.version));
        }
        Ok(())
    }
    fn apply(&self, app: &tauri::AppHandle) {
        app.set_theme(match self.mode {
            Mode::Light => Some(tauri::Theme::Light),
            Mode::Dark => Some(tauri::Theme::Dark),
            Mode::System => None,
        });
    }
}

pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    app.manage(ConfigStore::new(
        app.path().app_data_dir()?.join("theme.json"),
    ));
    Ok(())
}

#[tauri::command]
pub fn theme_load(
    app: tauri::AppHandle,
    state: tauri::State<'_, ConfigStore>,
) -> Result<Config, String> {
    let config = state.load()?;
    config.apply(&app);
    Ok(config)
}

#[tauri::command]
pub fn theme_save(
    app: tauri::AppHandle,
    state: tauri::State<'_, ConfigStore>,
    config: Config,
) -> Result<Config, String> {
    let saved = state.save(config)?;
    saved.apply(&app);
    Ok(saved)
}

pub struct ConfigStore {
    path: PathBuf,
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
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                let config = Config::default();
                self.write(&config)?;
                Ok(config)
            }
            Err(error) => Err(format!("读取配置失败（{}）：{error}", self.path.display())),
        }
    }

    fn write(&self, config: &Config) -> Result<(), String> {
        config.validate()?;
        let parent = self.path.parent().ok_or("配置目录无效")?;
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        let temporary = parent.join(format!(".theme-{}.tmp", uuid::Uuid::new_v4()));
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

    pub fn save(&self, config: Config) -> Result<Config, String> {
        let mut current = self.current.lock().map_err(|error| error.to_string())?;
        self.write(&config)?;
        *current = Some(config.clone());
        Ok(config)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    struct Directory(PathBuf);
    impl Directory {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("toolbox-theme-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }
        fn store(&self) -> ConfigStore {
            ConfigStore::new(self.0.join("theme.json"))
        }
    }
    impl Drop for Directory {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    #[test]
    fn creates_default_and_round_trips_all_modes() {
        let dir = Directory::new();
        assert_eq!(dir.store().load().unwrap(), Config::default());
        assert!(dir.0.join("theme.json").is_file());
        for mode in [Mode::Light, Mode::Dark, Mode::System] {
            let config = Config { version: 1, mode };
            assert_eq!(dir.store().save(config.clone()).unwrap(), config);
            assert_eq!(dir.store().load().unwrap(), config);
        }
    }
    #[test]
    fn rejects_corrupt_unknown_and_unsupported_configs_without_overwriting() {
        let dir = Directory::new();
        for bytes in [
            "{",
            r#"{"version":1,"mode":"auto"}"#,
            r#"{"version":2,"mode":"dark"}"#,
            r#"{"version":1,"mode":"light","extra":true}"#,
        ] {
            fs::write(dir.0.join("theme.json"), bytes).unwrap();
            assert!(dir.store().load().is_err());
            assert_eq!(fs::read_to_string(dir.0.join("theme.json")).unwrap(), bytes);
        }
    }
    #[test]
    fn failed_save_preserves_previous_memory_and_file() {
        let dir = Directory::new();
        let store = dir.store();
        let initial = store.load().unwrap();
        assert!(store
            .save(Config {
                version: 2,
                mode: Mode::Dark
            })
            .is_err());
        assert_eq!(dir.store().load().unwrap(), initial);
        fs::remove_file(dir.0.join("theme.json")).unwrap();
        fs::create_dir(dir.0.join("theme.json")).unwrap();
        assert!(store
            .save(Config {
                version: 1,
                mode: Mode::Dark
            })
            .is_err());
        assert_eq!(store.load().unwrap(), initial);
        assert!(fs::read_dir(&dir.0).unwrap().all(|entry| !entry
            .unwrap()
            .file_name()
            .to_string_lossy()
            .ends_with(".tmp")));
    }
}
