use super::common::{
    dir_name, env_port, make_project, port_after_key, read_text, script_port,
};
use super::{Project, ScriptItem};
use std::path::Path;

pub fn detect(dir: &Path) -> Option<Project> {
    let pkg_path = dir.join("package.json");
    if !pkg_path.is_file() {
        return None;
    }
    // Laravel/Symfony 等项目根目录常带 package.json 用于前端资源，应交给 PHP 识别
    if is_php_project(dir) {
        return None;
    }
    let text = read_text(&pkg_path)?;
    let json: serde_json::Value = serde_json::from_str(&text).ok()?;

    let name = json
        .get("name")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| dir_name(dir));
    let version = json
        .get("version")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let description = json
        .get("description")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let mut deps: Vec<String> = Vec::new();
    for key in ["dependencies", "devDependencies", "peerDependencies"] {
        if let Some(map) = json.get(key).and_then(|v| v.as_object()) {
            deps.extend(map.keys().cloned());
        }
    }

    let framework = node_framework(&deps);
    let pm = package_manager(dir);
    let (start_command, script_port_value) = main_script(pm, json.get("scripts"));
    let port = script_port_value
        .or_else(|| config_port(dir))
        .or_else(|| env_port(dir))
        .or_else(|| framework_port(framework.as_deref()));
    let scripts = script_items(pm, json.get("scripts"));
    if scripts.is_empty() {
        return None;
    }

    let mut project = make_project(
        dir,
        "node",
        name,
        framework.as_deref(),
        version,
        start_command,
        port,
        description,
        scripts,
    );
    project.base_path = vite_base(dir);
    Some(project)
}

fn is_php_project(dir: &Path) -> bool {
    if !dir.join("composer.json").is_file() {
        return false;
    }
    ["artisan", "think", "spark", "yii"]
        .iter()
        .any(|name| dir.join(name).is_file())
        || dir.join("bin").join("console").is_file()
        || dir.join("bin").join("cake.php").is_file()
        || dir.join("bin").join("cake").is_file()
        || dir.join("public").join("index.php").is_file()
}

/// 包管理器选择：npm 优先，bun 最后；锁文件对应的命令不存在时回退 npm
pub(crate) fn package_manager(dir: &Path) -> &'static str {
    if dir.join("package-lock.json").is_file() {
        return "npm";
    }
    if dir.join("pnpm-lock.yaml").is_file() && super::common::command_available("pnpm") {
        return "pnpm";
    }
    if dir.join("yarn.lock").is_file() && super::common::command_available("yarn") {
        return "yarn";
    }
    if (dir.join("bun.lockb").is_file() || dir.join("bun.lock").is_file())
        && super::common::command_available("bun")
    {
        return "bun";
    }
    "npm"
}

fn main_script(pm: &str, scripts: Option<&serde_json::Value>) -> (String, Option<u16>) {
    let Some(scripts) = scripts.and_then(|v| v.as_object()) else {
        return (format!("{pm} start"), None);
    };
    for key in ["dev", "start", "serve", "develop"] {
        if let Some(script) = scripts.get(key).and_then(|v| v.as_str()) {
            return (format!("{pm} run {key}"), script_port(script));
        }
    }
    (format!("{pm} start"), None)
}

fn script_items(pm: &str, scripts: Option<&serde_json::Value>) -> Vec<ScriptItem> {
    let Some(map) = scripts.and_then(|v| v.as_object()) else {
        return Vec::new();
    };
    let mut items: Vec<ScriptItem> = map
        .iter()
        .map(|(name, value)| {
            let body = value.as_str().unwrap_or_default();
            ScriptItem {
                name: name.clone(),
                command: format!("{pm} run {name}"),
                port: script_port(body),
            }
        })
        .collect();
    items.sort_by_key(|item| script_rank(&item.name));
    items.truncate(24);
    items
}

fn script_rank(name: &str) -> u8 {
    match name {
        "dev" => 0,
        "start" => 1,
        "serve" => 2,
        "develop" => 3,
        "preview" => 4,
        _ => 9,
    }
}

fn node_framework(deps: &[String]) -> Option<String> {
    let has = |name: &str| deps.iter().any(|dep| dep == name);
    let framework = if has("next") {
        "Next.js"
    } else if has("nuxt") || has("nuxt3") {
        "Nuxt"
    } else if has("@angular/core") {
        "Angular"
    } else if has("@nestjs/core") {
        "NestJS"
    } else if has("@sveltejs/kit") {
        "SvelteKit"
    } else if has("svelte") {
        "Svelte"
    } else if has("astro") {
        "Astro"
    } else if has("electron") {
        "Electron"
    } else if has("vite") {
        "Vite"
    } else if has("react-scripts") {
        "Create React App"
    } else if has("react") {
        "React"
    } else if has("vue") {
        "Vue"
    } else if has("express") {
        "Express"
    } else if has("fastify") {
        "Fastify"
    } else if has("koa") {
        "Koa"
    } else {
        return None;
    };
    Some(framework.to_string())
}

fn framework_port(framework: Option<&str>) -> Option<u16> {
    match framework {
        Some("Next.js") | Some("Nuxt") | Some("Create React App") | Some("NestJS")
        | Some("Express") | Some("React") => Some(3000),
        Some("Vite") | Some("SvelteKit") => Some(5173),
        Some("Angular") => Some(4200),
        Some("Astro") => Some(4321),
        Some("Vue") => Some(8080),
        _ => None,
    }
}

/// 读取 Vite 配置中的 base 路径（仅识别字面量，如 base: '/base/'）
fn vite_base(dir: &Path) -> Option<String> {
    for file in [
        "vite.config.ts",
        "vite.config.js",
        "vite.config.mjs",
        "vite.config.cjs",
        "vite.config.mts",
        "vite.config.cts",
    ] {
        let Some(text) = read_text(&dir.join(file)) else {
            continue;
        };
        if let Some(base) = base_after_key(&text) {
            return Some(base);
        }
    }
    None
}

fn base_after_key(text: &str) -> Option<String> {
    let mut search = text;
    while let Some(index) = search.find("base") {
        let before = search[..index].chars().next_back();
        let after_key = &search[index + 4..];
        search = after_key;
        if before.is_some_and(|c| c.is_alphanumeric() || c == '_' || c == '$') {
            continue;
        }
        let rest = after_key.trim_start();
        let Some(rest) = rest.strip_prefix(':').or_else(|| rest.strip_prefix('=')) else {
            continue;
        };
        let rest = rest.trim_start();
        let Some(quote) = rest.chars().next().filter(|c| matches!(c, '"' | '\'' | '`')) else {
            continue;
        };
        let tail = &rest[1..];
        let Some(end) = tail.find(quote) else {
            continue;
        };
        if let Some(base) = normalize_base(&tail[..end]) {
            return Some(base);
        }
    }
    None
}

fn normalize_base(raw: &str) -> Option<String> {
    let value = raw.trim();
    if !value.starts_with('/') {
        return None;
    }
    let trimmed = value.trim_matches('/');
    if trimmed.is_empty() {
        return None;
    }
    Some(format!("/{trimmed}/"))
}

/// 读取框架配置中显式声明的端口
fn config_port(dir: &Path) -> Option<u16> {
    for file in [
        "vite.config.ts",
        "vite.config.js",
        "vite.config.mjs",
        "nuxt.config.ts",
        "nuxt.config.js",
        "next.config.js",
        "next.config.mjs",
    ] {
        if let Some(text) = read_text(&dir.join(file)) {
            if let Some(port) = port_after_key(&text, &["port:", "port ="]) {
                return Some(port);
            }
        }
    }

    if let Some(text) = read_text(&dir.join("angular.json")) {
        if let Some(port) = port_after_key(&text, &["\"port\""]) {
            return Some(port);
        }
    }

    None
}
