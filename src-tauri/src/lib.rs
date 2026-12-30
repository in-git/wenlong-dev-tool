mod ports;
mod process;
mod scanner;

use process::{AppState, ProcEntry};
use scanner::Project;
use serde::Serialize;
use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::net::UdpSocket;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AddOutcome {
    added: Vec<Project>,
    duplicates: Vec<Project>,
    scanned_dirs: usize,
    truncated: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RunningInfo {
    id: String,
    pid: u32,
    command: String,
    started_at: u64,
}

fn persist(state: &AppState) {
    let path = state.store.lock().map(|value| value.clone()).ok();
    let projects = state.projects.lock().map(|value| value.clone()).ok();
    if let (Some(path), Some(projects)) = (path, projects) {
        process::save_projects(&path, &projects);
    }
    if let Ok(roots) = state.roots.lock() {
        process::save_roots(&state.root_store, &roots);
    }
}

fn normalize_path(path: &str) -> String {
    let trimmed = path.trim().replace('/', "\\");
    let stripped = trimmed.trim_end_matches('\\');
    if stripped.len() == 2 && stripped.as_bytes()[1] == b':' {
        format!("{}\\", stripped)
    } else {
        stripped.to_string()
    }
}

fn path_under(path: &str, root: &str) -> bool {
    let path = normalize_path(path).to_lowercase();
    let root = normalize_path(root).to_lowercase();
    path == root || path.starts_with(&format!("{}\\", root))
}

/// 判断是否为工具自动生成的 Maven 启动命令（旧版本或通用写法），
/// 便于重新扫描时用新命令覆盖，同时保留用户手动修改过的命令。
fn is_generated_java_command(command: &str) -> bool {
    let command = command.trim();
    command == "mvn spring-boot:run"
        || command == "mvnw spring-boot:run"
        || ((command.starts_with("mvn ") || command.starts_with("mvnw "))
            && command.contains(" -am install && ")
            && command.ends_with("spring-boot:run"))
}

#[tauri::command]
fn scan_and_add(state: State<'_, AppState>, path: String) -> Result<AddOutcome, String> {
    let root = Path::new(&path);
    if !root.exists() {
        return Err("路径不存在或无法访问".to_string());
    }

    let result = scanner::scan(root);
    let mut added = Vec::new();
    let mut duplicates = Vec::new();

    {
        let mut projects = state.projects.lock().map_err(|_| "状态锁定失败")?;
        for mut project in result.projects {
            if let Some(existing) = projects
                .iter_mut()
                .find(|existing| existing.path.eq_ignore_ascii_case(&project.path))
            {
                if existing.scripts.is_empty() && !project.scripts.is_empty() {
                    existing.scripts = project.scripts.clone();
                }
                if existing.port.is_none() || scanner::declared_port(&project.start_command, &project.scripts).is_some() {
                    existing.port = project.port;
                }
                if project.base_path.is_some() {
                    existing.base_path = project.base_path.clone();
                }
                if existing.kind == "java" {
                    if is_generated_java_command(&existing.start_command)
                        && !project.start_command.is_empty()
                    {
                        existing.start_command = project.start_command.clone();
                    }
                    if let Some(port) = project.port {
                        if existing.port.is_none() || existing.port == Some(8080) {
                            existing.port = Some(port);
                        }
                    }
                }
                duplicates.push(project);
                continue;
            }
            project.added_at = process::now_ms() as i64;
            projects.push(project.clone());
            added.push(project);
        }
    }

    if !added.is_empty() || !duplicates.is_empty() {
        let norm = normalize_path(&path);
        if let Ok(mut roots) = state.roots.lock() {
            if !roots
                .iter()
                .any(|item| normalize_path(item).eq_ignore_ascii_case(&norm))
            {
                roots.push(norm);
            }
        }
    }
    persist(state.inner());

    Ok(AddOutcome {
        added,
        duplicates,
        scanned_dirs: result.scanned_dirs,
        truncated: result.truncated,
    })
}

#[tauri::command]
fn list_roots(state: State<'_, AppState>) -> Vec<String> {
    state
        .roots
        .lock()
        .map(|roots| roots.clone())
        .unwrap_or_default()
}

#[tauri::command]
fn remove_root(app: AppHandle, state: State<'_, AppState>, path: String) -> Result<Vec<String>, String> {
    let inner = state.inner();
    let ids: Vec<String> = inner
        .projects
        .lock()
        .map_err(|_| "状态锁定失败")?
        .iter()
        .filter(|project| path_under(&project.path, &path))
        .map(|project| project.id.clone())
        .collect();
    for id in &ids {
        remove_project_inner(&app, inner, id);
    }
    let norm = normalize_path(&path);
    if let Ok(mut roots) = inner.roots.lock() {
        roots.retain(|item| !normalize_path(item).eq_ignore_ascii_case(&norm));
    }
    persist(inner);
    Ok(ids)
}

#[tauri::command]
fn reorder_roots(state: State<'_, AppState>, roots: Vec<String>) -> Result<(), String> {
    let mut current = state.roots.lock().map_err(|_| "状态锁定失败")?;
    let mut ordered = Vec::with_capacity(current.len());
    for root in &roots {
        if let Some(index) = current.iter().position(|item| item == root) {
            ordered.push(current.remove(index));
        }
    }
    ordered.extend(current.iter().cloned());
    *current = ordered;
    drop(current);
    persist(state.inner());
    Ok(())
}

#[tauri::command]
fn rescan_projects(state: State<'_, AppState>) -> Result<Vec<Project>, String> {
    let inner = state.inner();
    let roots: Vec<String> = inner
        .roots
        .lock()
        .map_err(|_| "状态锁定失败")?
        .clone();
    let existing: Vec<Project> = inner
        .projects
        .lock()
        .map_err(|_| "状态锁定失败")?
        .clone();

    let mut next: Vec<Project> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    let now = process::now_ms() as i64;
    for root in &roots {
        let path = Path::new(root);
        if !path.exists() {
            continue;
        }
        for mut project in scanner::scan(path).projects {
            if !seen.insert(project.path.to_lowercase()) {
                continue;
            }
            if let Some(old) = existing
                .iter()
                .find(|item| item.path.eq_ignore_ascii_case(&project.path))
            {
                project.id = old.id.clone();
                project.alias = old.alias.clone();
                project.run_count = old.run_count;
                project.added_at = old.added_at;
                if project.port.is_none() {
                    project.port = old.port;
                }
                if project.base_path.is_none() {
                    project.base_path = old.base_path.clone();
                }
                if old.kind == "java" && !is_generated_java_command(&old.start_command) {
                    project.start_command = old.start_command.clone();
                }
            } else {
                project.added_at = now;
            }
            next.push(project);
        }
    }

    if let Ok(mut projects) = inner.projects.lock() {
        *projects = next;
    }

    // 重新扫描不会停止正在运行的进程，仅清理已不存在项目的记录
    if let (Ok(mut running), Ok(projects)) = (inner.running.lock(), inner.projects.lock()) {
        let ids: std::collections::HashSet<String> =
            projects.iter().map(|project| project.id.clone()).collect();
        running.retain(|id, _| ids.contains(id));
    }
    process::persist_running(inner);
    persist(inner);
    Ok(inner
        .projects
        .lock()
        .map(|projects| projects.clone())
        .unwrap_or_default())
}

#[tauri::command]
fn list_projects(state: State<'_, AppState>) -> Vec<Project> {
    state
        .projects
        .lock()
        .map(|projects| projects.clone())
        .unwrap_or_default()
}

/// 按拖拽后的顺序保存项目排列；未传入的项目保持原有相对顺序追加在末尾
#[tauri::command]
fn reorder_projects(state: State<'_, AppState>, ids: Vec<String>) -> Result<(), String> {
    let mut pending = state
        .projects
        .lock()
        .map_err(|_| "状态锁定失败")?
        .clone();
    let mut ordered = Vec::with_capacity(pending.len());
    for id in &ids {
        if let Some(index) = pending.iter().position(|project| &project.id == id) {
            ordered.push(pending.remove(index));
        }
    }
    ordered.extend(pending);
    *state.projects.lock().map_err(|_| "状态锁定失败")? = ordered;
    persist(state.inner());
    Ok(())
}

#[tauri::command]
fn set_project_alias(
    state: State<'_, AppState>,
    id: String,
    alias: Option<String>,
) -> Result<(), String> {
    let trimmed = alias
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    {
        let mut projects = state.projects.lock().map_err(|_| "状态锁定失败")?;
        let project = projects
            .iter_mut()
            .find(|project| project.id == id)
            .ok_or_else(|| "项目不存在".to_string())?;
        project.alias = trimmed;
    }
    persist(state.inner());
    Ok(())
}

#[tauri::command]
fn list_running(state: State<'_, AppState>) -> Vec<RunningInfo> {
    state
        .running
        .lock()
        .map(|running| {
            running
                .iter()
                .map(|(id, entry)| RunningInfo {
                    id: id.clone(),
                    pid: entry.pid,
                    command: entry.command.clone(),
                    started_at: entry.started_at,
                })
                .collect()
        })
        .unwrap_or_default()
}

/// 增量读取项目日志，返回新增内容、新偏移与解析到的端口
#[tauri::command]
fn read_project_log(
    app: AppHandle,
    id: String,
    out_offset: u64,
    err_offset: u64,
) -> process::LogChunk {
    let chunk = process::read_logs(&app, &id, out_offset, err_offset);
    if let Some(port) = chunk.port {
        process::sync_port(&app, &id, port);
    }
    chunk
}

#[tauri::command]
fn read_projects_logs(
    app: AppHandle,
    entries: Vec<process::LogCursor>,
) -> Vec<process::ProjectLogChunk> {
    let chunks = process::read_logs_batch(&app, &entries);
    for chunk in &chunks {
        if let Some(port) = chunk.port {
            process::sync_port(&app, &chunk.id, port);
        }
    }
    chunks
}

#[tauri::command]
fn read_project_log_page(
    app: AppHandle,
    id: String,
    before_out: Option<u64>,
    before_err: Option<u64>,
    max_lines: Option<usize>,
) -> process::LogPage {
    let before = before_out.zip(before_err);
    process::read_log_page(&app, &id, before, max_lines.unwrap_or(120).clamp(1, 500))
}

fn start_inner(
    app: &AppHandle,
    state: &AppState,
    id: &str,
    command: Option<String>,
    port_hint: Option<u16>,
) -> Result<u32, String> {
    {
        let running = state.running.lock().map_err(|_| "状态锁定失败")?;
        if let Some(entry) = running.get(id) {
            return Err(format!("项目已在运行中（PID {}）", entry.pid));
        }
    }

    let project = state
        .projects
        .lock()
        .map_err(|_| "状态锁定失败")?
        .iter()
        .find(|project| project.id == id)
        .cloned()
        .ok_or_else(|| "项目不存在".to_string())?;

    let chosen = command
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| project.start_command.clone());

    if chosen.is_empty() {
        return Err("启动命令为空，请先设置启动命令".to_string());
    }

    let explicit_port = scanner::script_port(&chosen)
        .or(port_hint)
        .or_else(|| scanner::script_port_for_command(&chosen, &project.scripts));
    let mut desired_port = explicit_port.or(project.port);
    if let Some(port) = desired_port {
        let active_ids: std::collections::HashSet<String> = state
            .running
            .lock()
            .map(|running| running.keys().cloned().collect())
            .unwrap_or_default();
        let used_by_other = state
            .projects
            .lock()
            .map(|projects| {
                projects.iter().any(|item| {
                    item.id != id
                        && item.port == Some(port)
                        && active_ids.contains(&item.id)
                })
            })
            .unwrap_or(false);
        if used_by_other {
            if explicit_port.is_some() {
                return Err(format!("端口 {port} 已被其他运行中的项目占用"));
            }
            // 历史端口记录可能来自日志误判，忽略后让服务按自身配置启动再从日志解析
            desired_port = None;
        }
    }
    if let Some(port) = desired_port {
        ensure_port_free(app, id, port)?;
    }

    if let Some(plan) = dependency_plan(app, &project) {
        let _ = app.emit(
            "project-status",
            serde_json::json!({ "id": id, "status": "installing" }),
        );
        let mut outcome: Result<(), String> = Err("依赖安装未执行".to_string());
        for (index, command) in plan.commands.iter().enumerate() {
            if index == 0 {
                process::append_log(app, id, "out", &format!("检查并安装依赖：{command}"));
            } else {
                process::append_log(app, id, "err", &format!("上一步失败，改用：{command}"));
            }
            match run_install(app, state, id, command, &project.path) {
                Ok(()) => {
                    outcome = Ok(());
                    break;
                }
                Err(error) if error == "启动已取消" => return Err(error),
                Err(error) => outcome = Err(error),
            }
        }

        match outcome {
            Ok(()) => {
                plan.commit();
                process::append_log(app, id, "out", "依赖安装完成，正在启动…");
            }
            Err(error) if error == "启动已取消" => return Err(error),
            Err(error) if plan.fatal => {
                let _ = app.emit(
                    "project-status",
                    serde_json::json!({ "id": id, "status": "error" }),
                );
                return Err(format!(
                    "{error}。请查看控制台日志，确认是依赖冲突还是目录写入权限不足"
                ));
            }
            Err(error) => process::append_log(
                app,
                id,
                "err",
                &format!("{error}，仍在尝试启动；若启动失败请检查依赖"),
            ),
        }
    }

    if let Some(port) = desired_port {
        ensure_port_free(app, id, port)?;
    }

    let mut spawn_target = project.clone();
    spawn_target.start_command = chosen.clone();

    let pid = process::spawn(app, &spawn_target, desired_port)?;
    if let Ok(mut running) = state.running.lock() {
        running.insert(
            id.to_string(),
            ProcEntry {
                pid,
                command: chosen,
                started_at: process::now_ms(),
            },
        );
    }
    process::persist_running(state);
    if let Ok(mut projects) = state.projects.lock() {
        if let Some(project) = projects.iter_mut().find(|project| project.id == id) {
            project.run_count += 1;
            if let Some(port) = desired_port {
                project.port = Some(port);
            }
        }
    }
    persist(state);

    let _ = app.emit(
        "project-status",
        serde_json::json!({ "id": id, "status": "running", "pid": pid, "port": desired_port }),
    );
    Ok(pid)
}

fn run_install(
    app: &AppHandle,
    state: &AppState,
    id: &str,
    command: &str,
    dir: &str,
) -> Result<(), String> {
    let mut child = process::install_deps(app, id, command, dir)?;
    let install_pid = child.id();
    if let Ok(mut running) = state.running.lock() {
        running.insert(
            id.to_string(),
            ProcEntry {
                pid: install_pid,
                command: command.to_string(),
                started_at: process::now_ms(),
            },
        );
    }
    process::persist_running(state);

    let outcome = process::wait_install(&mut child);
    let cancelled = state
        .running
        .lock()
        .map(|running| running.get(id).map(|entry| entry.pid) != Some(install_pid))
        .unwrap_or(false);
    if let Ok(mut running) = state.running.lock() {
        if running.get(id).map(|entry| entry.pid) == Some(install_pid) {
            running.remove(id);
        }
    }
    process::persist_running(state);

    if cancelled {
        return Err("启动已取消".to_string());
    }
    outcome
}

fn has_node_modules(path: &str) -> bool {
    let mut dir = Path::new(path);
    for _ in 0..3 {
        if dir.join("node_modules").is_dir() {
            return true;
        }
        match dir.parent() {
            Some(parent) => dir = parent,
            None => break,
        }
    }
    false
}

/// 依赖安装计划：命令、失败重试命令、失败是否阻断启动、安装成功后写入的标记
struct DepsPlan {
    /// 依次尝试的安装命令，前一个失败才试下一个
    commands: Vec<String>,
    fatal: bool,
    marker: Option<(PathBuf, String)>,
}

impl DepsPlan {
    fn simple(command: String) -> Self {
        Self {
            commands: vec![command],
            fatal: false,
            marker: None,
        }
    }

    fn commit(&self) {
        let Some((path, stamp)) = &self.marker else {
            return;
        };
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let _ = fs::write(path, stamp);
    }
}

/// 按语言判断依赖是否需要处理，返回对应安装命令
fn dependency_plan(app: &AppHandle, project: &Project) -> Option<DepsPlan> {
    let dir = Path::new(&project.path);
    match project.kind.as_str() {
        "node" => {
            if has_node_modules(&project.path) || !dir.join("package.json").is_file() {
                return None;
            }
            // 优先 npm，失败再按 pnpm / yarn / bun 依次尝试
            let mut commands = vec![
                "npm install".to_string(),
                "npm install --legacy-peer-deps".to_string(),
            ];
            for manager in ["pnpm", "yarn", "bun"] {
                if scanner::command_available(manager) {
                    commands.push(format!("{manager} install"));
                }
            }
            Some(DepsPlan {
                commands,
                fatal: true,
                marker: None,
            })
        }
        "php" => {
            if !dir.join("composer.json").is_file() || dir.join("vendor").is_dir() {
                return None;
            }
            Some(DepsPlan::simple(
                "composer install --no-interaction --prefer-dist".to_string(),
            ))
        }
        "java" | "kotlin" => {
            let command = java_install_command(dir)?;
            let files: &[&str] = if dir.join("pom.xml").is_file() {
                &["pom.xml"]
            } else {
                &[
                    "build.gradle",
                    "build.gradle.kts",
                    "settings.gradle",
                    "settings.gradle.kts",
                    "gradle.properties",
                ]
            };
            marker_plan(app, &project.id, dir, files, command)
        }
        "python" => {
            let command = python_install_command(dir)?;
            marker_plan(
                app,
                &project.id,
                dir,
                &[
                    "requirements.txt",
                    "pyproject.toml",
                    "Pipfile",
                    "Pipfile.lock",
                    "poetry.lock",
                ],
                command,
            )
        }
        "go" => {
            if !dir.join("go.mod").is_file() || dir.join("vendor").is_dir() {
                return None;
            }
            marker_plan(
                app,
                &project.id,
                dir,
                &["go.mod", "go.sum"],
                "go mod download".to_string(),
            )
        }
        "rust" => {
            if !dir.join("Cargo.toml").is_file() {
                return None;
            }
            marker_plan(
                app,
                &project.id,
                dir,
                &["Cargo.toml", "Cargo.lock"],
                "cargo fetch".to_string(),
            )
        }
        "dotnet" => {
            if dir.join("obj").join("project.assets.json").is_file() {
                None
            } else {
                Some(DepsPlan::simple("dotnet restore".to_string()))
            }
        }
        "ruby" => {
            if !dir.join("Gemfile").is_file() {
                return None;
            }
            // bundle check 通过则不安装；失败时执行 bundle install
            Some(DepsPlan::simple(
                "bundle check >nul 2>nul || bundle install".to_string(),
            ))
        }
        _ => None,
    }
}

fn java_install_command(dir: &Path) -> Option<String> {
    if dir.join("pom.xml").is_file() {
        let mvn = if dir.join("mvnw.cmd").is_file() || dir.join("mvnw").is_file() {
            ".\\mvnw"
        } else {
            "mvn"
        };
        return Some(format!("{mvn} -q -DskipTests dependency:resolve"));
    }
    if dir.join("build.gradle").is_file() || dir.join("build.gradle.kts").is_file() {
        let gradle = if dir.join("gradlew.bat").is_file() || dir.join("gradlew").is_file() {
            ".\\gradlew"
        } else {
            "gradle"
        };
        return Some(format!("{gradle} --console=plain classes"));
    }
    None
}

fn python_install_command(dir: &Path) -> Option<String> {
    if dir.join("Pipfile").is_file() {
        return Some("pipenv install".to_string());
    }
    if dir.join("poetry.lock").is_file() {
        return Some("poetry install".to_string());
    }
    if dir.join("requirements.txt").is_file() {
        return Some(format!(
            "{} -m pip install -r requirements.txt",
            python_command(dir)
        ));
    }
    if dir.join("pyproject.toml").is_file() {
        return Some(format!("{} -m pip install -e .", python_command(dir)));
    }
    None
}

fn python_command(dir: &Path) -> String {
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

/// 依赖清单内容变化才重新安装，避免每次启动重复执行
fn marker_plan(
    app: &AppHandle,
    id: &str,
    dir: &Path,
    files: &[&str],
    command: String,
) -> Option<DepsPlan> {
    let stamp = stamp_files(dir, files);
    if stamp.is_empty() {
        return None;
    }
    let path = deps_marker_path(app, id)?;
    if fs::read_to_string(&path)
        .map(|value| value.trim() == stamp)
        .unwrap_or(false)
    {
        return None;
    }
    Some(DepsPlan {
        commands: vec![command],
        fatal: false,
        marker: Some((path, stamp)),
    })
}

fn stamp_files(dir: &Path, files: &[&str]) -> String {
    let mut hasher = DefaultHasher::new();
    let mut found = false;
    for name in files {
        let Ok(bytes) = fs::read(dir.join(name)) else {
            continue;
        };
        found = true;
        name.hash(&mut hasher);
        bytes.hash(&mut hasher);
    }
    if found {
        format!("{:x}", hasher.finish())
    } else {
        String::new()
    }
}

fn deps_marker_path(app: &AppHandle, id: &str) -> Option<PathBuf> {
    let dir = app.path().app_config_dir().ok()?.join("deps");
    Some(dir.join(format!("{id}.hash")))
}

fn port_in_use(port: u16) -> bool {
    ["127.0.0.1", "0.0.0.0", "::1", "::"]
        .iter()
        .any(|host| std::net::TcpListener::bind((*host, port)).is_err())
}

#[cfg(windows)]
fn listening_pids(port: u16) -> Vec<u32> {
    use std::os::windows::process::CommandExt;
    let output = std::process::Command::new("netstat")
        .args(["-ano", "-p", "TCP"])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .creation_flags(0x0800_0000)
        .output();
    let Ok(output) = output else {
        return Vec::new();
    };
    let text = String::from_utf8_lossy(&output.stdout);
    let suffix = format!(":{port}");
    let mut pids = Vec::new();
    for line in text.lines() {
        let mut fields = line.split_whitespace();
        let Some(proto) = fields.next() else {
            continue;
        };
        if !proto.eq_ignore_ascii_case("TCP") {
            continue;
        }
        let Some(local) = fields.next() else {
            continue;
        };
        let _foreign = fields.next();
        let Some(state) = fields.next() else {
            continue;
        };
        let Some(pid) = fields.next().and_then(|value| value.parse::<u32>().ok()) else {
            continue;
        };
        if state.eq_ignore_ascii_case("LISTENING")
            && local.ends_with(&suffix)
            && !pids.contains(&pid)
        {
            pids.push(pid);
        }
    }
    pids
}

#[cfg(not(windows))]
fn listening_pids(port: u16) -> Vec<u32> {
    std::process::Command::new("lsof")
        .args(["-ti", &format!("tcp:{port}"), "-sTCP:LISTEN"])
        .output()
        .ok()
        .map(|output| {
            String::from_utf8_lossy(&output.stdout)
                .lines()
                .filter_map(|line| line.trim().parse::<u32>().ok())
                .collect()
        })
        .unwrap_or_default()
}

fn ensure_port_free(app: &AppHandle, id: &str, port: u16) -> Result<(), String> {
    if listening_pids(port).is_empty() && !port_in_use(port) {
        return Ok(());
    }
    process::append_log(app, id, "out", &format!("端口 {port} 已被占用，正在结束占用进程…"));
    free_port(port)
}

/// 结束监听指定端口的进程，并等待端口释放
fn free_port(port: u16) -> Result<(), String> {
    let self_pid = std::process::id();
    for _ in 0..3 {
        for pid in listening_pids(port) {
            if pid != self_pid {
                process::kill_tree(pid);
            }
        }
        for _ in 0..6 {
            if listening_pids(port).is_empty() && !port_in_use(port) {
                return Ok(());
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    }
    Err(format!("端口 {port} 已被占用，无法结束占用进程"))
}

#[tauri::command]
fn start_project(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    command: Option<String>,
    port: Option<u16>,
) -> Result<u32, String> {
    start_inner(&app, state.inner(), &id, command, port)
}

fn stop_inner(app: &AppHandle, state: &AppState, id: &str) -> Result<(), String> {
    let pid = state
        .running
        .lock()
        .map_err(|_| "状态锁定失败")?
        .get(id)
        .map(|entry| entry.pid);

    let Some(pid) = pid else {
        return Ok(());
    };

    let _ = app.emit(
        "project-status",
        serde_json::json!({ "id": id, "status": "stopping", "pid": pid }),
    );
    process::kill_tree(pid);
    Ok(())
}

#[tauri::command]
fn stop_project(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    stop_inner(&app, state.inner(), &id)
}

#[tauri::command]
fn restart_project(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    command: Option<String>,
    port: Option<u16>,
) -> Result<u32, String> {
    let inner = state.inner();
    stop_inner(&app, inner, &id)?;

    for _ in 0..40 {
        let still_running = inner
            .running
            .lock()
            .map(|running| running.contains_key(&id))
            .unwrap_or(false);
        if !still_running {
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    if let Ok(mut running) = inner.running.lock() {
        running.remove(&id);
    }
    process::persist_running(inner);

    start_inner(&app, inner, &id, command, port)
}

fn remove_project_inner(app: &AppHandle, inner: &AppState, id: &str) {
    let _ = stop_inner(app, inner, id);
    std::thread::sleep(Duration::from_millis(300));
    if let Ok(mut running) = inner.running.lock() {
        running.remove(id);
    }
    process::persist_running(inner);
    process::remove_logs(app, id);
    if let Some(marker) = deps_marker_path(app, id) {
        let _ = fs::remove_file(marker);
    }

    if let Ok(mut projects) = inner.projects.lock() {
        projects.retain(|project| project.id != id);
    }
    persist(inner);
}

#[tauri::command]
fn remove_project(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    remove_project_inner(&app, state.inner(), &id);
    Ok(())
}

/// 快速删除 Node 项目的 node_modules 目录
#[tauri::command]
fn remove_node_modules(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let project = state
        .projects
        .lock()
        .map_err(|_| "状态锁定失败")?
        .iter()
        .find(|project| project.id == id)
        .cloned()
        .ok_or_else(|| "项目不存在".to_string())?;

    if project.kind != "node" {
        return Err("仅支持 Node.js 项目".to_string());
    }

    let running = state
        .running
        .lock()
        .map(|running| running.contains_key(&id))
        .unwrap_or(false);
    if running {
        return Err("项目正在运行，请先停止后再删除 node_modules".to_string());
    }

    let target = Path::new(&project.path).join("node_modules");
    if !target.is_dir() {
        return Err("该项目没有 node_modules 目录".to_string());
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // 用系统 rd 删除目录，比逐个删除文件快很多
        let mut command = std::process::Command::new("cmd");
        command
            .arg("/C")
            .raw_arg(format!("rd /s /q \"{}\"", target.display()))
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .creation_flags(0x0800_0000);
        let status = command
            .status()
            .map_err(|error| format!("无法执行删除：{error}"))?;
        if !status.success() {
            return Err("node_modules 删除失败，可能有文件正在被占用".to_string());
        }
    }
    #[cfg(not(windows))]
    {
        fs::remove_dir_all(&target).map_err(|error| format!("删除失败：{error}"))?;
    }

    Ok(())
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// 隐藏主窗口，项目进程继续在后台运行
#[tauri::command]
fn hide_main_window(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
}

/// 退出应用（RunEvent::Exit 会同步结束所有项目进程）
#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// 获取本机局域网 IPv4 地址；不为局域网地址时返回 None
#[tauri::command]
fn get_lan_address() -> Option<String> {
    let ip = UdpSocket::bind("0.0.0.0:0")
        .and_then(|socket| {
            socket.connect("8.8.8.8:80")?;
            socket.local_addr()
        })
        .ok()?
        .ip();
    let std::net::IpAddr::V4(ip) = ip else {
        return None;
    };
    let [a, b, ..] = ip.octets();
    let is_lan = a == 10
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && b == 168);
    is_lan.then(|| ip.to_string())
}

#[tauri::command]
fn open_in_explorer(path: String) -> Result<(), String> {
    if !Path::new(&path).exists() {
        return Err("路径不存在".to_string());
    }

    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(&path)
            .spawn()
            .map_err(|error| format!("无法打开目录：{error}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|error| format!("无法打开目录：{error}"))?;
    }
    #[cfg(all(not(windows), not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|error| format!("无法打开目录：{error}"))?;
    }

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::Builder::new().app_name("Wenlong Project Manager").build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            let config_dir = app.path().app_config_dir()?;
            std::fs::create_dir_all(&config_dir)?;
            let store = config_dir.join("projects.json");
            let mut projects = process::load_projects(&store);
            // 修复历史版本从运行日志误判并持久化的端口
            let mut repaired = false;
            for project in &mut projects {
                if let Some(port) =
                    scanner::declared_port(&project.start_command, &project.scripts)
                {
                    if project.port != Some(port) {
                        project.port = Some(port);
                        repaired = true;
                    }
                }
            }
            if repaired {
                process::save_projects(&store, &projects);
            }
            let root_store = config_dir.join("roots.json");
            let roots = process::load_roots(&root_store);

            let logs = config_dir.join("logs");
            std::fs::create_dir_all(&logs)?;
            let running_store = config_dir.join("running.json");
            // 接管上次退出后仍在运行的进程
            let running = process::load_running(&running_store);
            process::save_running(&running_store, &running);
            process::cleanup_logs(&logs, &running);
            let adopted: Vec<(String, u32)> = running
                .iter()
                .map(|(id, entry)| (id.clone(), entry.pid))
                .collect();

            app.manage(AppState {
                projects: Mutex::new(projects),
                running: Mutex::new(running),
                roots: Mutex::new(roots),
                store: Mutex::new(store),
                root_store,
                running_store,
            });

            for (id, pid) in adopted {
                process::watch_adopted(app.handle().clone(), id, pid);
            }

            let show = MenuItem::with_id(app, "show", "显示主界面", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出程序", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("文龙项目管理器")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                })
                .build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            scan_and_add,
            rescan_projects,
            list_projects,
            list_roots,
            remove_root,
            reorder_roots,
            reorder_projects,
            list_running,
            read_project_log,
            read_projects_logs,
            read_project_log_page,
            start_project,
            stop_project,
            restart_project,
            remove_project,
            set_project_alias,
            remove_node_modules,
            open_in_explorer,
            get_lan_address,
            hide_main_window,
            quit_app
        ])
        // 退出时不再结束项目进程，运行中的程序脱离 UI 继续在后台运行
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
