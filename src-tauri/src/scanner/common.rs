use super::{Project, ScriptItem};
use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::Path;

pub fn read_text(path: &Path) -> Option<String> {
    fs::read_to_string(path).ok()
}

/// 命令是否在 PATH 中可用（Windows 用 where 探测，避免直接执行）
pub fn command_available(name: &str) -> bool {
    std::process::Command::new("where")
        .arg(name)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map(|status| status.success())
        .unwrap_or(false)
}

#[allow(clippy::too_many_arguments)]
pub fn make_project(
    dir: &Path,
    kind: &str,
    name: impl Into<String>,
    framework: Option<&str>,
    version: Option<String>,
    start_command: String,
    port: Option<u16>,
    description: Option<String>,
    scripts: Vec<ScriptItem>,
) -> Project {
    let path = normalized_path(dir);
    let mut hasher = DefaultHasher::new();
    path.to_lowercase().hash(&mut hasher);
    let id = format!("{:016x}", hasher.finish());

    Project {
        id,
        name: name.into(),
        alias: None,
        path,
        kind: kind.to_string(),
        framework: framework.map(|value| value.to_string()),
        version,
        start_command,
        port,
        base_path: None,
        description,
        scripts,
        added_at: 0,
        run_count: 0,
    }
}

pub fn normalized_path(dir: &Path) -> String {
    let path = fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf());
    let text = path.to_string_lossy().to_string();
    text.strip_prefix(r"\\?\")
        .map(|stripped| stripped.to_string())
        .unwrap_or(text)
}

pub fn dir_name(dir: &Path) -> String {
    dir.file_name()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| dir.to_string_lossy().to_string())
}

pub fn strip_parent(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(start) = rest.find("<parent>") {
        out.push_str(&rest[..start]);
        if let Some(end) = rest[start..].find("</parent>") {
            rest = &rest[start + end + "</parent>".len()..];
        } else {
            break;
        }
    }
    out.push_str(rest);
    out
}

pub fn first_tag(text: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let start = text.find(&open)? + open.len();
    let end = text[start..].find(&close)? + start;
    let value = text[start..end].trim();
    if value.is_empty() {
        None
    } else {
        Some(value.to_string())
    }
}

pub fn quoted_after(text: &str, key: &str) -> Option<String> {
    let index = text.find(key)?;
    let rest = &text[index + key.len()..];
    let equals = rest.find('=')?;
    let after = &rest[equals + 1..];
    let quote_index = after.find(|c| c == '"' || c == '\'')?;
    let quote = after.chars().nth(quote_index)?;
    let tail = &after[quote_index + 1..];
    let end = tail.find(quote)?;
    let value = tail[..end].trim();
    if value.is_empty() {
        None
    } else {
        Some(value.to_string())
    }
}

pub fn toml_section_value(text: &str, section: &str, key: &str) -> Option<String> {
    let mut current = String::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            current = trimmed
                .trim_matches(|c| c == '[' || c == ']')
                .trim()
                .to_string();
            continue;
        }
        if current == section {
            if let Some(rest) = trimmed.strip_prefix(key) {
                let rest = rest.trim_start();
                if let Some(value) = rest.strip_prefix('=') {
                    let value = value
                        .trim()
                        .trim_matches(|c| c == '"' || c == '\'')
                        .trim();
                    if !value.is_empty() {
                        return Some(value.to_string());
                    }
                }
            }
        }
    }
    None
}

/// 从脚本命令中解析 --port / -p 参数
pub fn script_port(script: &str) -> Option<u16> {
    let tokens: Vec<&str> = script.split_whitespace().collect();
    for (index, token) in tokens.iter().enumerate() {
        if let Some(value) = token.strip_prefix("--port=") {
            if let Ok(port) = value.parse::<u16>() {
                return Some(port);
            }
        }
        if (*token == "--port" || *token == "-p") && index + 1 < tokens.len() {
            if let Ok(port) = tokens[index + 1].parse::<u16>() {
                return Some(port);
            }
        }
    }
    None
}

/// 从 `npm run dev` 这类命令中找到对应 script 显式声明的端口
pub fn script_port_for_command(command: &str, scripts: &[ScriptItem]) -> Option<u16> {
    let mut tokens = command.split_whitespace();
    let pm = tokens.next()?;
    if !matches!(pm, "npm" | "pnpm" | "yarn" | "bun") {
        return None;
    }
    if tokens.clone().next().is_some_and(|token| token == "run") {
        tokens.next();
    }
    let name = tokens.next()?;
    scripts
        .iter()
        .find(|item| item.name == name)
        .and_then(|item| item.port)
}

/// 读取 .env 中的 PORT
pub fn env_port(dir: &Path) -> Option<u16> {
    for file in [".env", ".env.local", ".env.development"] {
        let Some(text) = read_text(&dir.join(file)) else {
            continue;
        };
        for line in text.lines() {
            let line = line.trim();
            if line.starts_with('#') {
                continue;
            }
            let Some((key, value)) = line.split_once('=') else {
                continue;
            };
            if key.trim().eq_ignore_ascii_case("PORT") {
                let value = value.trim().trim_matches(|c| c == '"' || c == '\'');
                if let Ok(port) = value.parse::<u16>() {
                    if port > 0 {
                        return Some(port);
                    }
                }
            }
        }
    }
    None
}

/// 在配置文本中查找指定 key 后紧跟的端口号
pub fn port_after_key(text: &str, keys: &[&str]) -> Option<u16> {
    for key in keys {
        let mut search = text;
        while let Some(index) = search.find(key) {
            let after = &search[index + key.len()..];
            let after = after.trim_start_matches([' ', '\t', ':', '=', '"', '\'', '：']);
            let digits: String = after.chars().take_while(|c| c.is_ascii_digit()).collect();
            if (2..=5).contains(&digits.len()) {
                if let Ok(port) = digits.parse::<u16>() {
                    if port > 0 {
                        return Some(port);
                    }
                }
            }
            search = after;
            if search.is_empty() {
                break;
            }
        }
    }
    None
}

/// 从 URL 文本中取 localhost 一类的端口
pub fn localhost_port(text: &str) -> Option<u16> {
    let lower = text.to_ascii_lowercase();
    for host in ["localhost:", "127.0.0.1:", "0.0.0.0:"] {
        if let Some(index) = lower.find(host) {
            let rest = &lower[index + host.len()..];
            let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
            if let Ok(port) = digits.parse::<u16>() {
                if port > 0 {
                    return Some(port);
                }
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::script_port_for_command;
    use crate::scanner::{declared_port, ScriptItem};

    fn scripts() -> Vec<ScriptItem> {
        vec![
            ScriptItem {
                name: "dev".to_string(),
                command: "npm run dev".to_string(),
                port: Some(17900),
            },
            ScriptItem {
                name: "start".to_string(),
                command: "npm run start".to_string(),
                port: Some(3003),
            },
            ScriptItem {
                name: "build".to_string(),
                command: "npm run build".to_string(),
                port: None,
            },
        ]
    }

    #[test]
    fn resolves_declared_script_port() {
        let list = scripts();
        assert_eq!(script_port_for_command("npm run dev", &list), Some(17900));
        assert_eq!(script_port_for_command("npm run start", &list), Some(3003));
        assert_eq!(script_port_for_command("yarn dev", &list), Some(17900));
        assert_eq!(script_port_for_command("pnpm run dev", &list), Some(17900));
        assert_eq!(script_port_for_command("npm run build", &list), None);
        assert_eq!(
            declared_port("next dev -p 44013", &list),
            Some(44013)
        );
        assert_eq!(declared_port("npm run dev", &list), Some(17900));
    }
}
