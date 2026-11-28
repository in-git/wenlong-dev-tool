use super::common::{dir_name, env_port, make_project, read_text};
use super::Project;
use std::path::Path;

pub fn detect(dir: &Path) -> Option<Project> {
    let go_mod = dir.join("go.mod");
    if !go_mod.is_file() {
        return None;
    }
    let text = read_text(&go_mod)?;
    let name = go_module(&text).unwrap_or_else(|| dir_name(dir));
    Some(make_project(
        dir,
        "go",
        name,
        None,
        None,
        "go run .".to_string(),
        env_port(dir),
        None,
        Vec::new(),
    ))
}

fn go_module(text: &str) -> Option<String> {
    text.lines().find_map(|line| {
        let line = line.trim();
        line.strip_prefix("module ")
            .map(|module| module.trim().to_string())
            .filter(|module| !module.is_empty())
    })
}
