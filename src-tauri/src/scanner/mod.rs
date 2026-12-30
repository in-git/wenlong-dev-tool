mod common;
mod dotnet;
mod go;
mod java;
mod node;
mod php;
mod python;
mod ruby;
mod rust;

pub(crate) use common::{command_available, script_port, script_port_for_command};

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptItem {
    pub name: String,
    pub command: String,
    pub port: Option<u16>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub alias: Option<String>,
    pub path: String,
    pub kind: String,
    pub framework: Option<String>,
    pub version: Option<String>,
    pub start_command: String,
    pub port: Option<u16>,
    #[serde(default)]
    pub base_path: Option<String>,
    pub description: Option<String>,
    #[serde(default)]
    pub scripts: Vec<ScriptItem>,
    pub added_at: i64,
    #[serde(default)]
    pub run_count: i64,
}

pub struct ScanResult {
    pub projects: Vec<Project>,
    pub scanned_dirs: usize,
    pub truncated: bool,
}

const MAX_DEPTH: usize = 4;
const MAX_DIRS: usize = 6000;
const MAX_PROJECTS: usize = 60;

const SKIP_DIRS: &[&str] = &[
    "node_modules",
    "target",
    "dist",
    "build",
    "out",
    "obj",
    "bin",
    "venv",
    "env",
    "__pycache__",
    "coverage",
    "vendor",
    "Pods",
    "logs",
    "tmp",
    "temp",
];

/// 命令或对应 script 显式声明的端口，优先级高于日志解析结果
pub(crate) fn declared_port(command: &str, scripts: &[ScriptItem]) -> Option<u16> {
    script_port(command).or_else(|| script_port_for_command(command, scripts))
}

pub fn scan(root: &Path) -> ScanResult {
    let mut result = ScanResult {
        projects: Vec::new(),
        scanned_dirs: 0,
        truncated: false,
    };

    let start = if root.is_file() {
        match root.parent() {
            Some(parent) => parent.to_path_buf(),
            None => {
                result.truncated = true;
                return result;
            }
        }
    } else {
        root.to_path_buf()
    };

    // 先一次性遍历完整个目录树，收集所有候选目录
    let mut dirs: Vec<PathBuf> = Vec::new();
    collect_dirs(&start, 0, &mut dirs, &mut result);

    // 再逐个识别项目，避免命中第一个项目后不再继续下探、漏掉同级的其他项目
    for dir in dirs {
        if result.projects.len() >= MAX_PROJECTS {
            result.truncated = true;
            break;
        }
        if let Some(project) = detect(&dir, &start) {
            result.projects.push(project);
        }
    }

    result
}

fn collect_dirs(dir: &Path, depth: usize, dirs: &mut Vec<PathBuf>, result: &mut ScanResult) {
    if result.scanned_dirs >= MAX_DIRS {
        result.truncated = true;
        return;
    }
    result.scanned_dirs += 1;
    dirs.push(dir.to_path_buf());

    if depth >= MAX_DEPTH {
        return;
    }

    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };

    let mut children: Vec<PathBuf> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        if SKIP_DIRS.iter().any(|skip| skip.eq_ignore_ascii_case(&name)) {
            continue;
        }
        children.push(path);
    }
    children.sort();

    for child in children {
        if result.scanned_dirs >= MAX_DIRS {
            result.truncated = true;
            return;
        }
        collect_dirs(&child, depth + 1, dirs, result);
    }
}

fn detect(dir: &Path, root: &Path) -> Option<Project> {
    node::detect(dir)
        .or_else(|| java::detect_maven(dir, root))
        .or_else(|| java::detect_gradle(dir))
        .or_else(|| python::detect(dir))
        .or_else(|| rust::detect(dir))
        .or_else(|| go::detect(dir))
        .or_else(|| php::detect(dir))
        .or_else(|| dotnet::detect(dir))
        .or_else(|| ruby::detect(dir))
}
