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
        return;
    }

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
        if result.projects.len() >= MAX_PROJECTS {
            result.truncated = true;
            return;
        }
        walk(&child, depth + 1, result);
    }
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
