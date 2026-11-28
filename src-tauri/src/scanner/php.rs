use super::common::{dir_name, env_port, make_project, read_text};
use super::Project;
use std::path::Path;

pub fn detect(dir: &Path) -> Option<Project> {
    let composer = dir.join("composer.json");
    if !composer.is_file() {
        return None;
    }
    let text = read_text(&composer)?;
    let json: serde_json::Value = serde_json::from_str(&text).ok()?;
    let raw_name = json.get("name").and_then(|v| v.as_str()).unwrap_or("");
    let name = raw_name
        .rsplit('/')
        .next()
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| dir_name(dir));
    let description = json
        .get("description")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let port = env_port(dir).or(Some(8000));

    if dir.join("artisan").is_file() {
        return Some(make_project(
            dir,
            "php",
            name,
            Some("Laravel"),
            None,
            "php artisan serve".to_string(),
            port,
            description,
            Vec::new(),
        ));
    }

    let command = if dir.join("public").is_dir() {
        "php -S localhost:8000 -t public".to_string()
    } else {
        "php -S localhost:8000".to_string()
    };
    Some(make_project(
        dir,
        "php",
        name,
        None,
        None,
        command,
        port,
        description,
        Vec::new(),
    ))
}
