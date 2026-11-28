use crate::scanner::Project;
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

pub struct ProcEntry {
    pub pid: u32,
    pub command: String,
    pub started_at: u64,
}

pub struct AppState {
    pub projects: Mutex<Vec<Project>>,
    pub running: Mutex<HashMap<String, ProcEntry>>,
    pub store: Mutex<PathBuf>,
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or_default()
}

pub fn spawn(app: &AppHandle, project: &Project) -> Result<u32, String> {
    let mut command = Command::new("cmd");
    command
        .arg("/C")
        .current_dir(&project.path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // 命令原样交给 cmd，避免 std 的引号转义破坏 cd "目录" 这类参数
        command.raw_arg(&project.start_command);
        command.creation_flags(0x0800_0000);
    }
    #[cfg(not(windows))]
    command.arg(&project.start_command);

    let mut child = command
        .spawn()
        .map_err(|error| format!("无法启动进程：{error}"))?;
    let pid = child.id();

    if let Some(stdout) = child.stdout.take() {
        read_stream(app.clone(), project.id.clone(), "stdout", stdout);
    }
    if let Some(stderr) = child.stderr.take() {
        read_stream(app.clone(), project.id.clone(), "stderr", stderr);
    }

    let handle = app.clone();
    let project_id = project.id.clone();
    std::thread::spawn(move || {
        let status = child.wait();
        let exit_code = status.ok().and_then(|value| value.code());

        let mut removed = false;
        if let Some(state) = handle.try_state::<AppState>() {
            if let Ok(mut running) = state.running.lock() {
                if running.get(&project_id).map(|entry| entry.pid) == Some(pid) {
                    running.remove(&project_id);
                    removed = true;
                }
            }
        }

        if removed {
            let _ = handle.emit(
                "project-status",
                serde_json::json!({
                    "id": project_id,
                    "status": "stopped",
                    "pid": pid,
                    "exitCode": exit_code
                }),
            );
        }
    });

    Ok(pid)
}

fn read_stream<R: Read + Send + 'static>(
    app: AppHandle,
    project_id: String,
    stream: &'static str,
    reader: R,
) {
    std::thread::spawn(move || {
        let mut buffer = BufReader::new(reader);
        let mut raw: Vec<u8> = Vec::new();
        let mut reported_port: Option<u16> = None;
        loop {
            raw.clear();
            match buffer.read_until(b'\n', &mut raw) {
                Ok(0) => break,
                Ok(_) => {
                    let text = decode(&raw);
                    let line = strip_ansi(text.trim_end_matches(['\r', '\n']));
                    if line.trim().is_empty() {
                        continue;
                    }

                    if let Some(port) = crate::ports::from_line(&line) {
                        if reported_port != Some(port) {
                            reported_port = Some(port);
                            sync_port(&app, &project_id, port);
                            let _ = app.emit(
                                "project-port",
                                serde_json::json!({ "id": project_id, "port": port }),
                            );
                        }
                    }

                    let _ = app.emit(
                        "project-log",
                        serde_json::json!({
                            "id": project_id,
                            "stream": stream,
                            "line": line,
                            "ts": now_ms()
                        }),
                    );
                }
                Err(_) => break,
            }
        }
    });
}

pub fn install_deps(
    app: &AppHandle,
    project_id: &str,
    command: &str,
    dir: &str,
) -> Result<std::process::Child, String> {
    let mut cmd = Command::new("cmd");
    cmd.arg("/C")
        .current_dir(dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.raw_arg(command);
        cmd.creation_flags(0x0800_0000);
    }
    #[cfg(not(windows))]
    cmd.arg(command);

    let mut child = cmd
        .spawn()
        .map_err(|error| format!("无法启动依赖安装：{error}"))?;

    if let Some(stdout) = child.stdout.take() {
        read_stream(app.clone(), project_id.to_string(), "stdout", stdout);
    }
    if let Some(stderr) = child.stderr.take() {
        read_stream(app.clone(), project_id.to_string(), "stderr", stderr);
    }

    Ok(child)
}

pub fn wait_install(child: &mut std::process::Child) -> Result<(), String> {
    let status = child
        .wait()
        .map_err(|error| format!("依赖安装等待失败：{error}"))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!(
            "依赖安装失败（退出码 {}）",
            status.code().unwrap_or(-1)
        ))
    }
}

fn sync_port(app: &AppHandle, project_id: &str, port: u16) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let changed = if let Ok(mut projects) = state.projects.lock() {
        match projects.iter_mut().find(|project| project.id == project_id) {
            Some(project) if project.port != Some(port) => {
                project.port = Some(port);
                true
            }
            _ => false,
        }
    } else {
        false
    };
    if changed {
        if let (Ok(store), Ok(projects)) = (state.store.lock(), state.projects.lock()) {
            save_projects(&store, &projects);
        }
    }
}

fn decode(bytes: &[u8]) -> String {
    match std::str::from_utf8(bytes) {
        Ok(text) => text.to_string(),
        Err(_) => {
            let (text, _, _) = encoding_rs::GBK.decode(bytes);
            text.into_owned()
        }
    }
}

fn strip_ansi(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch != '\u{1b}' {
            out.push(ch);
            continue;
        }
        match chars.peek() {
            Some('[') => {
                chars.next();
                for next in chars.by_ref() {
                    if ('\u{40}'..='\u{7e}').contains(&next) {
                        break;
                    }
                }
            }
            Some(']') => {
                chars.next();
                while let Some(next) = chars.next() {
                    if next == '\u{7}' {
                        break;
                    }
                    if next == '\u{1b}' && chars.peek() == Some(&'\\') {
                        chars.next();
                        break;
                    }
                }
            }
            Some(_) => {
                chars.next();
            }
            None => {}
        }
    }
    out
}

pub fn kill_tree(pid: u32) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let mut command = Command::new("taskkill");
        command
            .arg("/PID")
            .arg(pid.to_string())
            .arg("/T")
            .arg("/F")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(0x0800_0000);
        let _ = command.status();
    }

    #[cfg(not(windows))]
    {
        let _ = Command::new("kill").arg("-9").arg(pid.to_string()).status();
    }
}

pub fn load_projects(path: &Path) -> Vec<Project> {
    fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn save_projects(path: &Path, projects: &[Project]) {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(text) = serde_json::to_string_pretty(projects) {
        let _ = fs::write(path, text);
    }
}
