mod ports;
mod process;
mod scanner;

use process::{AppState, ProcEntry};
use scanner::Project;
use serde::Serialize;
use std::path::Path;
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
                if existing.port.is_none() {
                    existing.port = project.port;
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

    persist(state.inner());

    Ok(AddOutcome {
        added,
        duplicates,
        scanned_dirs: result.scanned_dirs,
        truncated: result.truncated,
    })
}

#[tauri::command]
fn rescan_projects(state: State<'_, AppState>) -> Result<Vec<Project>, String> {
    let inner = state.inner();
    let paths: Vec<String> = inner
        .projects
        .lock()
        .map_err(|_| "状态锁定失败")?
        .iter()
        .map(|project| project.path.clone())
        .collect();
    let run_counts: std::collections::HashMap<String, i64> = inner
        .projects
        .lock()
        .map(|projects| {
            projects
                .iter()
                .map(|project| (project.path.to_lowercase(), project.run_count))
                .collect()
        })
        .unwrap_or_default();
    let aliases: std::collections::HashMap<String, Option<String>> = inner
        .projects
        .lock()
        .map(|projects| {
            projects
                .iter()
                .map(|project| (project.path.to_lowercase(), project.alias.clone()))
                .collect()
        })
        .unwrap_or_default();

    if let Ok(mut projects) = inner.projects.lock() {
        projects.clear();
    }

    let mut seen: Vec<String> = Vec::new();
    for path in paths {
        let root = Path::new(&path);
        if !root.exists() {
            continue;
        }
        for mut project in scanner::scan(root).projects {
            if seen.iter().any(|item| item.eq_ignore_ascii_case(&project.path)) {
                continue;
            }
            seen.push(project.path.clone());
            project.added_at = process::now_ms() as i64;
            project.run_count = run_counts
                .get(&project.path.to_lowercase())
                .copied()
                .unwrap_or(0);
            project.alias = aliases
                .get(&project.path.to_lowercase())
                .cloned()
                .flatten();
            if let Ok(mut projects) = inner.projects.lock() {
                projects.push(project);
            }
        }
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

fn start_inner(
    app: &AppHandle,
    state: &AppState,
    id: &str,
    command: Option<String>,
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

    if project.kind == "node" && !has_node_modules(&project.path) {
        let pm = scanner::package_manager(Path::new(&project.path));
        let _ = app.emit(
            "project-status",
            serde_json::json!({ "id": id, "status": "installing" }),
        );

        let mut outcome = run_install(app, state, id, &format!("{pm} install"), &project.path);
        if outcome.is_err() && pm == "npm" {
            process::append_log(app, id, "err", "依赖安装失败，使用 --legacy-peer-deps 重试…");
            outcome = run_install(
                app,
                state,
                id,
                &format!("{pm} install --legacy-peer-deps"),
                &project.path,
            );
        }

        if let Err(error) = outcome {
            let _ = app.emit(
                "project-status",
                serde_json::json!({ "id": id, "status": "error" }),
            );
            return Err(format!(
                "{error}。请查看控制台日志，确认是依赖冲突还是目录写入权限不足"
            ));
        }

        process::append_log(app, id, "out", "依赖安装完成，正在启动…");
    }

    if project.kind == "php"
        && Path::new(&project.path).join("composer.json").is_file()
        && !Path::new(&project.path).join("vendor").is_dir()
    {
        let _ = app.emit(
            "project-status",
            serde_json::json!({ "id": id, "status": "installing" }),
        );

        match run_install(
            app,
            state,
            id,
            "composer install --no-interaction --prefer-dist",
            &project.path,
        ) {
            Ok(()) => process::append_log(app, id, "out", "依赖安装完成，正在启动…"),
            Err(error) if error == "启动已取消" => return Err(error),
            Err(error) => process::append_log(
                app,
                id,
                "err",
                &format!("composer install 未完成，继续尝试启动：{error}"),
            ),
        }
    }

    let mut spawn_target = project.clone();
    spawn_target.start_command = chosen.clone();

    let pid = process::spawn(app, &spawn_target)?;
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
        }
    }
    persist(state);

    let _ = app.emit(
        "project-status",
        serde_json::json!({ "id": id, "status": "running", "pid": pid }),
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

#[tauri::command]
fn start_project(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    command: Option<String>,
) -> Result<u32, String> {
    start_inner(&app, state.inner(), &id, command)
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

    start_inner(&app, inner, &id, command)
}

#[tauri::command]
fn remove_project(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    let inner = state.inner();
    let _ = stop_inner(&app, inner, &id);
    std::thread::sleep(Duration::from_millis(300));
    if let Ok(mut running) = inner.running.lock() {
        running.remove(&id);
    }
    process::persist_running(inner);
    process::remove_logs(&app, &id);

    if let Ok(mut projects) = inner.projects.lock() {
        projects.retain(|project| project.id != id);
    }
    persist(inner);
    Ok(())
}

#[tauri::command]
fn update_project_command(
    state: State<'_, AppState>,
    id: String,
    command: String,
) -> Result<(), String> {
    {
        let mut projects = state.projects.lock().map_err(|_| "状态锁定失败")?;
        let project = projects
            .iter_mut()
            .find(|project| project.id == id)
            .ok_or_else(|| "项目不存在".to_string())?;
        project.start_command = command;
    }
    persist(state.inner());
    Ok(())
}

#[tauri::command]
fn update_project_alias(
    state: State<'_, AppState>,
    id: String,
    alias: Option<String>,
) -> Result<(), String> {
    let cleaned = alias
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    {
        let mut projects = state.projects.lock().map_err(|_| "状态锁定失败")?;
        let project = projects
            .iter_mut()
            .find(|project| project.id == id)
            .ok_or_else(|| "项目不存在".to_string())?;
        project.alias = cleaned;
    }
    persist(state.inner());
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
            let projects = process::load_projects(&store);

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
                store: Mutex::new(store),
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
                .tooltip("文龙开发工具箱")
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
            list_running,
            read_project_log,
            start_project,
            stop_project,
            restart_project,
            remove_project,
            update_project_command,
            update_project_alias,
            open_in_explorer,
            hide_main_window,
            quit_app
        ])
        // 退出时不再结束项目进程，运行中的程序脱离 UI 继续在后台运行
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
