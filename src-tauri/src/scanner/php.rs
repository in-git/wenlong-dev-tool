use super::common::{dir_name, env_port, make_project, read_text, script_port};
use super::{Project, ScriptItem};
use std::path::Path;

/// 常见 PHP 框架的入口文件与默认端口
pub fn detect(dir: &Path) -> Option<Project> {
    let composer = dir.join("composer.json");
    let has_composer = composer.is_file();
    let root_index = dir.join("index.php").is_file();
    let public_index = dir.join("public").join("index.php").is_file();
    if !has_composer && !root_index && !public_index {
        return None;
    }

    let json = if has_composer {
        read_text(&composer).and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
    } else {
        None
    };

    let raw_name = json
        .as_ref()
        .and_then(|value| value.get("name"))
        .and_then(|value| value.as_str())
        .unwrap_or("");
    let name = raw_name
        .rsplit('/')
        .next()
        .filter(|value| !value.is_empty())
        .map(|value| value.to_string())
        .unwrap_or_else(|| dir_name(dir));
    let version = json
        .as_ref()
        .and_then(|value| value.get("version"))
        .and_then(|value| value.as_str())
        .map(|value| value.to_string());
    let description = json
        .as_ref()
        .and_then(|value| value.get("description"))
        .and_then(|value| value.as_str())
        .map(|value| value.to_string());

    let env = env_port(dir);
    let laravel = dir.join("artisan").is_file();
    let think = dir.join("think").is_file();
    let spark = dir.join("spark").is_file();
    let symfony = dir.join("bin").join("console").is_file();
    let yii = dir.join("yii").is_file();
    let cake_php = dir.join("bin").join("cake.php").is_file();
    let cake = cake_php || dir.join("bin").join("cake").is_file();
    let wordpress = dir.join("wp-config.php").is_file();

    let (framework, port, command) = if laravel {
        let port = env.unwrap_or(8000);
        let command = if env.is_some() {
            format!("php artisan serve --port {port}")
        } else {
            "php artisan serve".to_string()
        };
        (Some("Laravel"), port, command)
    } else if think {
        let port = env.unwrap_or(8000);
        let command = if env.is_some() {
            format!("php think run -p {port}")
        } else {
            "php think run".to_string()
        };
        (Some("ThinkPHP"), port, command)
    } else if spark {
        let port = env.unwrap_or(8080);
        let command = if env.is_some() {
            format!("php spark serve --port {port}")
        } else {
            "php spark serve".to_string()
        };
        (Some("CodeIgniter"), port, command)
    } else if yii {
        let port = env.unwrap_or(8080);
        let command = if env.is_some() {
            format!("php yii serve --port={port}")
        } else {
            "php yii serve".to_string()
        };
        (Some("Yii"), port, command)
    } else if cake {
        let port = env.unwrap_or(8765);
        let entry = if cake_php { "bin/cake.php" } else { "bin/cake" };
        (
            Some("CakePHP"),
            port,
            format!("php {entry} server -p {port}"),
        )
    } else if wordpress {
        let port = env.unwrap_or(8000);
        (Some("WordPress"), port, format!("php -S localhost:{port}"))
    } else if symfony {
        let port = env.unwrap_or(8000);
        (
            Some("Symfony"),
            port,
            format!("php -S localhost:{port} -t public"),
        )
    } else {
        let port = env.unwrap_or(8000);
        let command = if dir.join("public").is_dir() {
            format!("php -S localhost:{port} -t public")
        } else {
            format!("php -S localhost:{port}")
        };
        (None, port, command)
    };

    let scripts = composer_scripts(json.as_ref());

    Some(make_project(
        dir,
        "php",
        name,
        framework,
        version,
        command,
        Some(port),
        description,
        scripts,
    ))
}

/// composer scripts 里的 dev/serve/start 可直接作为启动项
fn composer_scripts(json: Option<&serde_json::Value>) -> Vec<ScriptItem> {
    let Some(map) = json
        .and_then(|value| value.get("scripts"))
        .and_then(|value| value.as_object())
    else {
        return Vec::new();
    };

    let mut scripts = Vec::new();
    for (name, value) in map {
        let Some(raw) = value.as_str() else {
            continue;
        };
        let lower = name.to_ascii_lowercase();
        if lower != "dev" && lower != "serve" && lower != "start" && !lower.contains("dev") {
            continue;
        }
        scripts.push(ScriptItem {
            name: name.clone(),
            command: format!("composer run {name}"),
            port: script_port(raw),
        });
    }
    scripts
}
