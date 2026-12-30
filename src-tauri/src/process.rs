use crate::scanner::Project;
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

/// 单个日志文件超过该大小时，下次启动会重建，避免无限增长
const LOG_LIMIT: u64 = 2 * 1024 * 1024;
/// 单次读取上限，避免日志爆发时一次性把大文件读入内存并拖慢界面
const MAX_READ_BYTES: u64 = 64 * 1024;
const MAX_LINES: usize = 100;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcEntry {
    pub pid: u32,
    pub command: String,
    pub started_at: u64,
}

pub struct AppState {
    pub projects: Mutex<Vec<Project>>,
    pub running: Mutex<HashMap<String, ProcEntry>>,
    pub roots: Mutex<Vec<String>>,
    pub store: Mutex<PathBuf>,
    pub root_store: PathBuf,
    pub running_store: PathBuf,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogChunk {
    pub out: String,
    pub out_offset: u64,
    pub err: String,
    pub err_offset: u64,
    pub port: Option<u16>,
    pub truncated: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogCursor {
    pub id: String,
    pub out_offset: u64,
    pub err_offset: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectLogChunk {
    pub id: String,
    pub out: String,
    pub out_offset: u64,
    pub err: String,
    pub err_offset: u64,
    pub port: Option<u16>,
    pub truncated: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogPage {
    pub out: String,
    pub out_start: u64,
    pub out_end: u64,
    pub err: String,
    pub err_start: u64,
    pub err_end: u64,
    pub has_more: bool,
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or_default()
}

pub fn logs_dir(app: &AppHandle) -> PathBuf {
    app.path()
        .app_config_dir()
        .map(|dir| dir.join("logs"))
        .unwrap_or_else(|_| PathBuf::from("logs"))
}

fn safe_id(id: &str) -> String {
    id.chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
                ch
            } else {
                '_'
            }
        })
        .collect()
}

fn log_path(dir: &Path, id: &str, stream: &str) -> PathBuf {
    dir.join(format!("{}.{stream}.log", safe_id(id)))
}

fn open_append(path: &Path) -> Result<fs::File, String> {
    if fs::metadata(path).map(|meta| meta.len()).unwrap_or(0) > LOG_LIMIT {
        let _ = fs::remove_file(path);
    }
    fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|error| format!("无法打开日志文件：{error}"))
}

fn prepare_logs(app: &AppHandle, id: &str) -> Result<(fs::File, fs::File), String> {
    let dir = logs_dir(app);
    fs::create_dir_all(&dir).map_err(|error| format!("无法创建日志目录：{error}"))?;
    let out = open_append(&log_path(&dir, id, "out"))?;
    let err = open_append(&log_path(&dir, id, "err"))?;
    Ok((out, err))
}

/// 启动项目进程，stdout/stderr 直接写入日志文件，不再通过管道连回 UI 进程
pub fn spawn(app: &AppHandle, project: &Project, port: Option<u16>) -> Result<u32, String> {
    let (out, err) = prepare_logs(app, &project.id)?;

    let mut command = Command::new("cmd");
    command
        .arg("/C")
        .current_dir(&project.path)
        .stdin(Stdio::null())
        .stdout(Stdio::from(out))
        .stderr(Stdio::from(err));
    if let Some(port) = port {
        command.env("PORT", port.to_string());
    }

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

    let handle = app.clone();
    let project_id = project.id.clone();
    std::thread::spawn(move || {
        let status = child.wait();
        let exit_code = status.ok().and_then(|value| value.code());

        // 进程可能在运行记录写入前就退出，短暂等待记录落位，避免漏报“启动失败”
        let deadline = std::time::Instant::now() + std::time::Duration::from_millis(1000);
        let mut removed = false;
        let mut settled = false;
        while !settled {
            if let Some(state) = handle.try_state::<AppState>() {
                if let Ok(mut running) = state.running.lock() {
                    match running.get(&project_id) {
                        Some(entry) if entry.pid == pid => {
                            running.remove(&project_id);
                            removed = true;
                            settled = true;
                        }
                        Some(_) => settled = true,
                        None => {}
                    }
                }
            }
            if !settled {
                if std::time::Instant::now() >= deadline {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
        }

        if removed {
            persist_running_handle(&handle);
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

pub fn install_deps(
    app: &AppHandle,
    project_id: &str,
    command: &str,
    dir: &str,
) -> Result<Child, String> {
    let (out, err) = prepare_logs(app, project_id)?;

    let mut cmd = Command::new("cmd");
    cmd.arg("/C")
        .current_dir(dir)
        .stdin(Stdio::null())
        .stdout(Stdio::from(out))
        .stderr(Stdio::from(err));

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.raw_arg(command);
        cmd.creation_flags(0x0800_0000);
    }
    #[cfg(not(windows))]
    cmd.arg(command);

    cmd.spawn()
        .map_err(|error| format!("无法启动依赖安装：{error}"))
}

pub fn wait_install(child: &mut Child) -> Result<(), String> {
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

/// 向日志文件追加一行（用于安装提示等由后端产生的输出）
pub fn append_log(app: &AppHandle, project_id: &str, stream: &str, line: &str) {
    let dir = logs_dir(app);
    if fs::create_dir_all(&dir).is_err() {
        return;
    }
    if let Ok(mut file) = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path(&dir, project_id, stream))
    {
        use std::io::Write;
        let _ = writeln!(file, "{line}");
    }
}

/// 从指定偏移读取新增日志，只返回完整行，超出上限的部分留待下一轮
fn read_chunk(path: &Path, offset: u64) -> (String, u64, bool) {
    let Ok(mut file) = fs::File::open(path) else {
        return (String::new(), offset, false);
    };
    let len = file.metadata().map(|meta| meta.len()).unwrap_or(0);
    let mut start = offset;
    let mut truncated = false;
    if start > len {
        start = 0;
        truncated = true;
    }
    if start >= len {
        return (String::new(), start, truncated);
    }
    if file.seek(SeekFrom::Start(start)).is_err() {
        return (String::new(), start, truncated);
    }
    let limit = (len - start).min(MAX_READ_BYTES);
    let mut buffer = Vec::new();
    if file.take(limit).read_to_end(&mut buffer).is_err() {
        return (String::new(), start, truncated);
    }
    let mut consumed = 0usize;
    let mut lines = 0usize;
    let mut text = String::new();
    for segment in buffer.split_inclusive(|&byte| byte == b'\n') {
        if lines >= MAX_LINES || segment.last() != Some(&b'\n') {
            break;
        }
        let content = segment
            .strip_suffix(b"\r\n")
            .or_else(|| segment.strip_suffix(b"\n"))
            .unwrap_or(segment);
        let decoded = decode(content);
        text.push_str(&strip_ansi(&decoded));
        text.push('\n');
        consumed += segment.len();
        lines += 1;
    }
    (text, start + consumed as u64, truncated)
}

pub fn read_logs(app: &AppHandle, id: &str, out_offset: u64, err_offset: u64) -> LogChunk {
    let dir = logs_dir(app);
    let (out, out_offset, out_truncated) = read_chunk(&log_path(&dir, id, "out"), out_offset);
    let (err, err_offset, err_truncated) = read_chunk(&log_path(&dir, id, "err"), err_offset);

    let mut port = None;
    for line in out.lines().chain(err.lines()) {
        if let Some(value) = crate::ports::from_line(line) {
            port = Some(value);
            break;
        }
    }

    LogChunk {
        out,
        out_offset,
        err,
        err_offset,
        port,
        truncated: out_truncated || err_truncated,
    }
}

pub fn read_logs_batch(app: &AppHandle, cursors: &[LogCursor]) -> Vec<ProjectLogChunk> {
    cursors
        .iter()
        .map(|cursor| {
            let chunk = read_logs(app, &cursor.id, cursor.out_offset, cursor.err_offset);
            ProjectLogChunk {
                id: cursor.id.clone(),
                out: chunk.out,
                out_offset: chunk.out_offset,
                err: chunk.err,
                err_offset: chunk.err_offset,
                port: chunk.port,
                truncated: chunk.truncated,
            }
        })
        .collect()
}

/// 从 end 向前读取最多 max_lines 个完整行，返回文本及该段的起止偏移
fn read_window(path: &Path, end: u64, max_lines: usize) -> (String, u64, u64, bool) {
    let Ok(mut file) = fs::File::open(path) else {
        return (String::new(), 0, 0, false);
    };
    let len = file.metadata().map(|meta| meta.len()).unwrap_or(0);
    let mut end = end.min(len);
    if end == 0 {
        return (String::new(), 0, 0, false);
    }
    if end < len {
        let mut last = [0u8; 1];
        if file.seek(SeekFrom::Start(end - 1)).is_ok()
            && file.read_exact(&mut last).is_ok()
            && last[0] != b'\n'
        {
            let mut pos = end;
            loop {
                let probe = 4096.min(pos);
                let from = pos - probe;
                if file.seek(SeekFrom::Start(from)).is_err() {
                    return (String::new(), 0, 0, false);
                }
                let mut buf = vec![0u8; probe as usize];
                if file.read_exact(&mut buf).is_err() {
                    return (String::new(), 0, 0, false);
                }
                if let Some(idx) = buf.iter().rposition(|&byte| byte == b'\n') {
                    end = from + idx as u64 + 1;
                    break;
                }
                pos = from;
                if pos == 0 {
                    return (String::new(), 0, 0, false);
                }
            }
        }
    }

    let mut cursor = end;
    let mut lines = 0usize;
    let mut start = 0u64;
    const STEP: u64 = 8192;
    while cursor > 0 {
        let step = STEP.min(cursor);
        let from = cursor - step;
        if file.seek(SeekFrom::Start(from)).is_err() {
            break;
        }
        let mut buf = vec![0u8; step as usize];
        if file.read_exact(&mut buf).is_err() {
            break;
        }
        let mut boundary = None;
        for idx in (0..buf.len()).rev() {
            if buf[idx] == b'\n' {
                lines += 1;
                if lines > max_lines {
                    boundary = Some(from + idx as u64 + 1);
                    break;
                }
            }
        }
        if let Some(value) = boundary {
            start = value;
            break;
        }
        cursor = from;
    }

    let to_read = (end - start).min(MAX_READ_BYTES);
    if file.seek(SeekFrom::Start(start)).is_err() {
        return (String::new(), 0, end, false);
    }
    let mut buffer = Vec::new();
    let _ = file.take(to_read).read_to_end(&mut buffer);
    let text = strip_ansi(&decode(&buffer)).into_owned();
    (text, start, end, start > 0)
}

/// 读取日志尾部一页，或沿 before 偏移继续向前加载更早的日志
pub fn read_log_page(
    app: &AppHandle,
    id: &str,
    before: Option<(u64, u64)>,
    max_lines: usize,
) -> LogPage {
    let dir = logs_dir(app);
    let out_path = log_path(&dir, id, "out");
    let err_path = log_path(&dir, id, "err");
    let out_len = fs::metadata(&out_path).map(|m| m.len()).unwrap_or(0);
    let err_len = fs::metadata(&err_path).map(|m| m.len()).unwrap_or(0);
    let (out_end, err_end) = match before {
        Some((out, err)) => (out.min(out_len), err.min(err_len)),
        None => (out_len, err_len),
    };
    let (out, out_start, out_end, out_more) = read_window(&out_path, out_end, max_lines);
    let (err, err_start, err_end, err_more) = read_window(&err_path, err_end, max_lines);
    LogPage {
        out,
        out_start,
        out_end,
        err,
        err_start,
        err_end,
        has_more: out_more || err_more,
    }
}

pub fn remove_logs(app: &AppHandle, id: &str) {
    let dir = logs_dir(app);
    let _ = fs::remove_file(log_path(&dir, id, "out"));
    let _ = fs::remove_file(log_path(&dir, id, "err"));
}

pub fn sync_port(app: &AppHandle, project_id: &str, port: u16) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let active_command = state
        .running
        .lock()
        .ok()
        .and_then(|running| running.get(project_id).map(|entry| entry.command.clone()));
    let changed = if let Ok(mut projects) = state.projects.lock() {
        match projects.iter_mut().find(|project| project.id == project_id) {
            Some(project) => {
                let command = active_command.as_deref().unwrap_or(&project.start_command);
                // 脚本已声明端口时，日志解析结果不得覆盖它
                if let Some(declared) = crate::scanner::declared_port(command, &project.scripts) {
                    if declared != port {
                        return;
                    }
                }
                if project.port != Some(port) {
                    project.port = Some(port);
                    true
                } else {
                    false
                }
            }
            None => false,
        }
    } else {
        false
    };
    if changed {
        if let (Ok(store), Ok(projects)) = (state.store.lock(), state.projects.lock()) {
            save_projects(&store, &projects);
        }
        let _ = app.emit(
            "project-port",
            serde_json::json!({ "id": project_id, "port": port }),
        );
    }
}

fn decode(bytes: &[u8]) -> Cow<'_, str> {
    match std::str::from_utf8(bytes) {
        Ok(text) => Cow::Borrowed(text),
        Err(_) => {
            let (text, _, _) = encoding_rs::GBK.decode(bytes);
            Cow::Owned(text.into_owned())
        }
    }
}

fn strip_ansi(input: &str) -> Cow<'_, str> {
    if !input.contains('\u{1b}') {
        return Cow::Borrowed(input);
    }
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
    Cow::Owned(out)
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

/// 一次性取出全部存活 PID，避免接管时反复调用 tasklist 拖慢启动
#[cfg(windows)]
fn tasklist_pids() -> Option<std::collections::HashSet<u32>> {
    use std::os::windows::process::CommandExt;
    let output = Command::new("tasklist")
        .args(["/NH", "/FO", "CSV"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(0x0800_0000)
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&output.stdout);
    let mut pids = std::collections::HashSet::new();
    for line in text.lines() {
        let mut fields = line.split("\",\"");
        fields.next();
        if let Some(pid) = fields.next().and_then(|value| value.parse::<u32>().ok()) {
            pids.insert(pid);
        }
    }
    Some(pids)
}

/// 判断 PID 是否仍存活，用于软件重启后接管上次启动的进程
fn is_alive(pid: u32) -> bool {
    if pid == 0 {
        return false;
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let output = Command::new("tasklist")
            .args(["/FI", &format!("PID eq {pid}"), "/NH", "/FO", "CSV"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(0x0800_0000)
            .output();
        match output {
            Ok(result) => String::from_utf8_lossy(&result.stdout).contains(&format!("\"{pid}\"")),
            // 无法确认时保守保留，交由人工停止
            Err(_) => true,
        }
    }

    #[cfg(not(windows))]
    {
        Command::new("kill")
            .arg("-0")
            .arg(pid.to_string())
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|status| status.success())
            .unwrap_or(true)
    }
}

pub fn load_running(path: &Path) -> HashMap<String, ProcEntry> {
    let stored: HashMap<String, ProcEntry> = fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();

    #[cfg(windows)]
    {
        if let Some(alive) = tasklist_pids() {
            return stored
                .into_iter()
                .filter(|(_, entry)| alive.contains(&entry.pid))
                .collect();
        }
    }

    stored
        .into_iter()
        .filter(|(_, entry)| is_alive(entry.pid))
        .collect()
}

pub fn save_running(path: &Path, running: &HashMap<String, ProcEntry>) {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(text) = serde_json::to_string_pretty(running) {
        let _ = fs::write(path, text);
    }
}

pub fn persist_running(state: &AppState) {
    let snapshot = state
        .running
        .lock()
        .map(|running| running.clone())
        .unwrap_or_default();
    save_running(&state.running_store, &snapshot);
}

pub fn persist_running_handle(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        persist_running(&state);
    }
}

/// 软件重启后接管的进程没有 wait 句柄，这里轮询其存活状态并同步 UI
pub fn watch_adopted(app: AppHandle, project_id: String, pid: u32) {
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_secs(2));
        if is_alive(pid) {
            continue;
        }
        let mut removed = false;
        if let Some(state) = app.try_state::<AppState>() {
            if let Ok(mut running) = state.running.lock() {
                if running.get(&project_id).map(|entry| entry.pid) == Some(pid) {
                    running.remove(&project_id);
                    removed = true;
                }
            }
        }
        if removed {
            persist_running_handle(&app);
            let _ = app.emit(
                "project-status",
                serde_json::json!({
                    "id": project_id,
                    "status": "stopped",
                    "pid": pid,
                    "exitCode": null
                }),
            );
        }
        break;
    });
}

/// 清理已经结束的进程留下的日志，运行中的日志保留以便接管时继续展示
pub fn cleanup_logs(dir: &Path, alive: &HashMap<String, ProcEntry>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let keep: Vec<String> = alive.keys().map(|id| safe_id(id)).collect();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if keep
            .iter()
            .any(|id| name == format!("{id}.out.log") || name == format!("{id}.err.log"))
        {
            continue;
        }
        let _ = fs::remove_file(entry.path());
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

pub fn load_roots(path: &Path) -> Vec<String> {
    fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn save_roots(path: &Path, roots: &[String]) {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(text) = serde_json::to_string_pretty(roots) {
        let _ = fs::write(path, text);
    }
}
