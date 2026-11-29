mod common;
mod dotnet;
mod go;
mod java;
mod node;
mod php;
mod python;
mod ruby;
mod rust;

pub(crate) use node::package_manager;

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

/// 已识别为项目后仍允许继续下探的子目录名，用于发现「后端里带前端」这类嵌套项目
const NESTED_DIRS: &[&str] = &[
    "frontend",
    "front-end",
    "front",
    "web",
    "webapp",
    "web-app",
    "client",
    "ui",
    "admin",
    "apps",
    "packages",
    "services",
    "server",
    "backend",
    "back-end",
];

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

pub fn scan(root: &Path) -> ScanResult {
    let mut result = ScanResult {
        projects: Vec::new(),
        scanned_dirs: 0,
        truncated: false,
    };

    let start = if root.is_file() {
        match root.parent() {
            Some(parent) => {
                if let Some(project) = detect(parent) {
                    result.projects.push(project);
                    result.scanned_dirs = 1;
                    walk_children(parent, 0, &mut result, true);
                    return result;
                }
                parent.to_path_buf()
            }
            None => {
                result.truncated = true;
                return result;
            }
        }
    } else {
        root.to_path_buf()
    };

    walk(&start, 0, &mut result);
    result
}

fn walk(dir: &Path, depth: usize, result: &mut ScanResult) {
    if result.scanned_dirs >= MAX_DIRS || result.projects.len() >= MAX_PROJECTS {
        result.truncated = true;
        return;
    }
    result.scanned_dirs += 1;

    if let Some(project) = detect(dir) {
        result.projects.push(project);
        // 命中项目后不再全量下探，只进入常见的子项目目录，避免把依赖或示例目录当成项目
        walk_children(dir, depth, result, true);
        return;
    }

    walk_children(dir, depth, result, false);
}

fn walk_children(dir: &Path, depth: usize, result: &mut ScanResult, nested_only: bool) {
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
        if nested_only && !is_nested_dir(&name) {
            continue;
        }
        children.push(path);
    }
    children.sort();

    for child in children {
        if result.projects.len() >= MAX_PROJECTS {
            result.truncated = true;
            return;
        }
        walk(&child, depth + 1, result);
    }
}

fn is_nested_dir(name: &str) -> bool {
    NESTED_DIRS
        .iter()
        .any(|candidate| candidate.eq_ignore_ascii_case(name))
}

fn detect(dir: &Path) -> Option<Project> {
    node::detect(dir)
        .or_else(|| java::detect_maven(dir))
        .or_else(|| java::detect_gradle(dir))
        .or_else(|| python::detect(dir))
        .or_else(|| rust::detect(dir))
        .or_else(|| go::detect(dir))
        .or_else(|| php::detect(dir))
        .or_else(|| dotnet::detect(dir))
        .or_else(|| ruby::detect(dir))
}
