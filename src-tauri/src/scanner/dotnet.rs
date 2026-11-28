use super::common::{dir_name, env_port, localhost_port, make_project, read_text};
use super::Project;
use std::fs;
use std::path::Path;

pub fn detect(dir: &Path) -> Option<Project> {
    let Ok(entries) = fs::read_dir(dir) else {
        return None;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let ext = path
            .extension()
            .map(|value| value.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if ext != "csproj" && ext != "fsproj" && ext != "vbproj" {
            continue;
        }
        let text = fs::read_to_string(&path).unwrap_or_default();
        let is_web = text.contains("Microsoft.NET.Sdk.Web");
        let name = path
            .file_stem()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_else(|| dir_name(dir));

        let port = env_port(dir)
            .or_else(|| launch_settings_port(dir))
            .or_else(|| if is_web { Some(5000) } else { None });

        return Some(make_project(
            dir,
            "dotnet",
            name,
            Some(if is_web { "ASP.NET Core" } else { ".NET" }),
            None,
            "dotnet run".to_string(),
            port,
            None,
            Vec::new(),
        ));
    }
    None
}

fn launch_settings_port(dir: &Path) -> Option<u16> {
    let path = dir
        .join("Properties")
        .join("launchSettings.json");
    let text = read_text(&path)?;
    localhost_port(&text)
}
