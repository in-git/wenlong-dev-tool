use super::common::{dir_name, env_port, make_project, read_text, toml_section_value};
use super::Project;
use std::path::Path;

pub fn detect(dir: &Path) -> Option<Project> {
    let markers = [
        "pyproject.toml",
        "requirements.txt",
        "Pipfile",
        "manage.py",
        "setup.py",
        "main.py",
        "app.py",
    ];
    if !markers.iter().any(|marker| dir.join(marker).is_file()) {
        return None;
    }

    let mut deps_text = String::new();
    for file in ["pyproject.toml", "requirements.txt", "Pipfile"] {
        if let Some(text) = read_text(&dir.join(file)) {
            deps_text.push_str(&text);
            deps_text.push('\n');
        }
    }
    let lowered = deps_text.to_lowercase();
    let python = python_interpreter(dir);

    let has_main = dir.join("main.py").is_file();
    let has_app = dir.join("app.py").is_file();
    let env = env_port(dir);

    let (framework, command, port) = if dir.join("manage.py").is_file() {
        (
            Some("Django"),
            format!("{python} manage.py runserver"),
            env.or(Some(8000)),
        )
    } else if lowered.contains("fastapi") {
        let module = if has_main {
            "main"
        } else if has_app {
            "app"
        } else if dir.join("app").join("main.py").is_file() {
            "app.main"
        } else if dir.join("src").join("main.py").is_file() {
            "src.main"
        } else {
            "main"
        };
        (
            Some("FastAPI"),
            format!("{python} -m uvicorn {module}:app --reload"),
            env.or(Some(8000)),
        )
    } else if lowered.contains("flask") {
        (
            Some("Flask"),
            format!("{python} -m flask run"),
            env.or(Some(5000)),
        )
    } else if has_main {
        (None, format!("{python} main.py"), env)
    } else if has_app {
        (None, format!("{python} app.py"), env)
    } else {
        return None;
    };

    let name = toml_section_value(&deps_text, "project", "name").unwrap_or_else(|| dir_name(dir));
    let version = toml_section_value(&deps_text, "project", "version");

    Some(make_project(
        dir,
        "python",
        name,
        framework,
        version,
        command,
        port,
        None,
        Vec::new(),
    ))
}

fn python_interpreter(dir: &Path) -> String {
    for venv in [".venv", "venv"] {
        if dir.join(venv).join("Scripts").join("python.exe").is_file() {
            return format!(".\\{venv}\\Scripts\\python.exe");
        }
        if dir.join(venv).join("bin").join("python").is_file() {
            return format!("./{venv}/bin/python");
        }
    }
    "python".to_string()
}
