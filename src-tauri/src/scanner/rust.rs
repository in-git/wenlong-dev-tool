use super::common::{dir_name, env_port, make_project, read_text, toml_section_value};
use super::Project;
use std::path::Path;

pub fn detect(dir: &Path) -> Option<Project> {
    let cargo_path = dir.join("Cargo.toml");
    if !cargo_path.is_file() {
        return None;
    }
    let text = read_text(&cargo_path)?;
    if !text.contains("[package]") {
        return None;
    }
    let name = toml_section_value(&text, "package", "name").unwrap_or_else(|| dir_name(dir));
    let version = toml_section_value(&text, "package", "version");

    let framework = if text.contains("tauri") {
        Some("Tauri")
    } else if text.contains("axum") {
        Some("Axum")
    } else if text.contains("actix-web") {
        Some("Actix")
    } else if text.contains("rocket") {
        Some("Rocket")
    } else {
        None
    };

    Some(make_project(
        dir,
        "rust",
        name,
        framework,
        version,
        "cargo run".to_string(),
        env_port(dir),
        None,
        Vec::new(),
    ))
}
