use serde::{Deserialize, Serialize};
use std::{fs, io::Write, os::unix::fs::OpenOptionsExt, path::PathBuf};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Official {
    pub entity: String,
    pub aliases: Vec<String>,
    pub domain: String,
    pub evidence_url: String,
    pub manual: bool,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Rules {
    version: u32,
    config: super::config::Config,
    officials: Vec<Official>,
    blacklist: Vec<String>,
}
impl Default for Rules {
    fn default() -> Self {
        Self {
            version: 1,
            config: super::config::Config::default(),
            officials: vec![],
            blacklist: vec!["csdn.net".into()],
        }
    }
}
pub fn domain(value: &str) -> Result<String, String> {
    let value = value.trim().trim_end_matches('.').to_ascii_lowercase();
    let url = reqwest::Url::parse(&format!("https://{value}/")).map_err(|_| "域名无效")?;
    if url.host_str() != Some(value.as_str())
        || value.contains(':')
        || !value.contains('.')
        || value.contains('/')
    {
        return Err("域名无效".into());
    }
    Ok(value)
}
pub fn host_matches(host: &str, rule: &str) -> bool {
    host.eq_ignore_ascii_case(rule)
        || host
            .to_ascii_lowercase()
            .strip_suffix(rule)
            .is_some_and(|p| p.ends_with('.'))
}
fn validate_official(item: &Official) -> Result<(), String> {
    if item.entity.trim().is_empty()
        || item.entity != item.entity.trim()
        || domain(&item.domain)? != item.domain
    {
        return Err("官方来源实体或域名无效".into());
    }
    if item.manual && item.evidence_url.is_empty() {
        return Ok(());
    }
    let url = reqwest::Url::parse(&item.evidence_url).map_err(|_| "证据地址无效")?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("证据地址无效".into());
    }
    Ok(())
}
impl Rules {
    fn validate(&self) -> Result<(), String> {
        if self.version != 1 {
            return Err("搜索规则版本不支持".into());
        }
        self.config.validate()?;
        for (i, item) in self.officials.iter().enumerate() {
            validate_official(item)?;
            if self.officials[..i].iter().any(|other| {
                other.entity.eq_ignore_ascii_case(&item.entity) && other.domain == item.domain
            }) {
                return Err("官方来源重复".into());
            }
        }
        for (i, value) in self.blacklist.iter().enumerate() {
            if domain(value)? != *value || self.blacklist[..i].contains(value) {
                return Err("黑名单域名无效或重复".into());
            }
        }
        Ok(())
    }
}
pub struct Store {
    path: PathBuf,
}
impl Store {
    pub fn open(path: PathBuf) -> Result<Self, String> {
        let store = Self { path };
        store.load()?;
        Ok(store)
    }
    fn load(&self) -> Result<Rules, String> {
        match fs::read(&self.path) {
            Ok(bytes) => {
                let rules: Rules =
                    serde_json::from_slice(&bytes).map_err(|e| format!("搜索规则解析失败：{e}"))?;
                rules.validate()?;
                Ok(rules)
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Rules::default()),
            Err(e) => Err(format!("搜索规则读取失败：{e}")),
        }
    }
    fn save(&self, rules: &Rules) -> Result<(), String> {
        rules.validate()?;
        let parent = self.path.parent().ok_or("搜索规则路径无效")?;
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        let tmp = parent.join(format!(".search-rules-{}.tmp", uuid::Uuid::new_v4()));
        let result = (|| -> Result<(), Box<dyn std::error::Error>> {
            let mut file = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(0o600)
                .open(&tmp)?;
            file.write_all(&serde_json::to_vec_pretty(rules)?)?;
            file.sync_all()?;
            fs::rename(&tmp, &self.path)?;
            fs::File::open(parent)?.sync_all()?;
            Ok(())
        })();
        if result.is_err() {
            let _ = fs::remove_file(tmp);
        }
        result.map_err(|e| format!("搜索规则保存失败：{e}"))
    }
    pub fn config(&self) -> Result<super::config::Config, String> {
        Ok(self.load()?.config)
    }
    pub fn save_config(
        &self,
        mut config: super::config::Config,
    ) -> Result<super::config::Config, String> {
        config.normalize();
        config.validate()?;
        let mut rules = self.load()?;
        rules.config = config.clone();
        self.save(&rules)?;
        Ok(config)
    }
    pub fn officials(&self) -> Result<Vec<Official>, String> {
        let mut rules = self.load()?;
        rules.officials.sort_by(|a, b| {
            a.entity
                .to_lowercase()
                .cmp(&b.entity.to_lowercase())
                .then(a.domain.cmp(&b.domain))
        });
        Ok(rules.officials)
    }
    pub fn blacklist(&self) -> Result<Vec<String>, String> {
        let mut rules = self.load()?;
        rules.blacklist.sort();
        Ok(rules.blacklist)
    }
    pub fn save_official(&self, mut item: Official, automatic: bool) -> Result<(), String> {
        item.entity = item.entity.trim().into();
        item.domain = domain(&item.domain)?;
        item.manual = !automatic;
        validate_official(&item)?;
        let mut rules = self.load()?;
        if automatic
            && rules
                .officials
                .iter()
                .any(|o| o.entity.eq_ignore_ascii_case(&item.entity))
        {
            return Ok(());
        }
        if let Some(existing) = rules
            .officials
            .iter_mut()
            .find(|o| o.entity.eq_ignore_ascii_case(&item.entity) && o.domain == item.domain)
        {
            *existing = item;
        } else {
            rules.officials.push(item);
        }
        self.save(&rules)
    }
    pub fn delete_official(&self, entity: &str, value: &str) -> Result<(), String> {
        let value = domain(value)?;
        let mut rules = self.load()?;
        rules
            .officials
            .retain(|o| !o.entity.eq_ignore_ascii_case(entity) || o.domain != value);
        self.save(&rules)
    }
    pub fn save_blacklist(&self, value: &str) -> Result<(), String> {
        let value = domain(value)?;
        let mut rules = self.load()?;
        if !rules.blacklist.contains(&value) {
            rules.blacklist.push(value);
        }
        self.save(&rules)
    }
    pub fn delete_blacklist(&self, value: &str) -> Result<(), String> {
        let value = domain(value)?;
        let mut rules = self.load()?;
        rules.blacklist.retain(|v| v != &value);
        self.save(&rules)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn dir() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("search-rules-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }
    fn item(domain: &str, manual: bool) -> Official {
        Official {
            entity: "Redis".into(),
            aliases: vec!["redis oss".into()],
            domain: domain.into(),
            evidence_url: format!("https://{domain}/"),
            manual,
        }
    }
    #[test]
    fn rules_persist_and_manual_sources_take_precedence() {
        let dir = dir();
        let path = dir.join("rules.json");
        let store = Store::open(path.clone()).unwrap();
        assert_eq!(store.blacklist().unwrap(), vec!["csdn.net"]);
        store.save_official(item("redis.io", true), false).unwrap();
        store
            .save_official(item("wrong.example", false), true)
            .unwrap();
        store.save_blacklist(" Example.COM ").unwrap();
        let reopened = Store::open(path).unwrap();
        assert_eq!(reopened.officials().unwrap().len(), 1);
        assert!(reopened.officials().unwrap()[0].manual);
        assert_eq!(
            reopened.blacklist().unwrap(),
            vec!["csdn.net", "example.com"]
        );
        reopened.delete_blacklist("csdn.net").unwrap();
        reopened.delete_official("redis", "redis.io").unwrap();
        assert!(reopened.officials().unwrap().is_empty());
        assert_eq!(reopened.blacklist().unwrap(), vec!["example.com"]);
        assert!(host_matches("blog.csdn.net", "csdn.net"));
        assert!(!host_matches("fakecsdn.net", "csdn.net"));
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn config_and_rules_share_a_file_without_overwriting_each_other() {
        let dir = dir();
        let path = dir.join("agentic-search.json");
        let store = Store::open(path.clone()).unwrap();
        let config = super::super::config::Config {
            search_api_key: "test-key".into(),
            ..Default::default()
        };
        store.save_config(config).unwrap();
        store.save_official(item("redis.io", true), false).unwrap();
        store.save_blacklist("example.com").unwrap();
        let reopened = Store::open(path).unwrap();
        assert_eq!(reopened.config().unwrap().search_api_key, "test-key");
        let mut config = reopened.config().unwrap();
        config.search_api_key = "new-key".into();
        reopened.save_config(config).unwrap();
        assert_eq!(reopened.officials().unwrap()[0].domain, "redis.io");
        assert!(reopened
            .blacklist()
            .unwrap()
            .contains(&"example.com".into()));
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn manual_official_needs_no_evidence_but_automatic_discovery_does() {
        let dir = dir();
        let store = Store::open(dir.join("rules.json")).unwrap();
        let mut manual = item("redis.io", true);
        manual.evidence_url.clear();
        store.save_official(manual.clone(), false).unwrap();
        assert!(store.officials().unwrap()[0].evidence_url.is_empty());
        assert!(store.save_official(manual, true).is_err());
        let mut invalid = item("bad.example", true);
        invalid.evidence_url = "not a URL".into();
        assert!(store.save_official(invalid, false).is_err());
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn invalid_rules_do_not_fall_back_to_defaults() {
        let dir = dir();
        let path = dir.join("rules.json");
        fs::write(&path, "{bad json").unwrap();
        assert!(Store::open(path).is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}
