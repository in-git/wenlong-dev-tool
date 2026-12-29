/// 从运行日志中解析真实服务监听端口
pub fn from_line(line: &str) -> Option<u16> {
    let lower = line.to_ascii_lowercase();
    if is_noise(&lower) {
        return None;
    }

    // 带协议的本机地址：http://localhost:3000 / http://127.0.0.1:8080 / http://[::1]:5173
    for (index, _) in lower.match_indices("://") {
        let rest = &lower[index + 3..];
        let host_end = rest
            .find(|c: char| c == ':' || c == '/' || c.is_whitespace())
            .unwrap_or(rest.len());
        if !is_local_host(&rest[..host_end]) {
            continue;
        }
        if let Some(after) = rest[host_end..].strip_prefix(':') {
            let digits: String = after.chars().take_while(|c| c.is_ascii_digit()).collect();
            if let Some(port) = parse_port(&digits) {
                return Some(port);
            }
        }
    }

    let listening = has_listen_hint(&lower);
    if listening {
        // 不带协议的监听地址：Listening on 0.0.0.0:3000 / localhost:8080
        for host in ["localhost:", "127.0.0.1:", "0.0.0.0:", "[::1]:"] {
            let mut search = lower.as_str();
            while let Some(index) = search.find(host) {
                let after = &search[index + host.len()..];
                let digits: String = after.chars().take_while(|c| c.is_ascii_digit()).collect();
                if let Some(port) = parse_port(&digits) {
                    let tail = &after[digits.len()..];
                    if tail.is_empty() || tail.starts_with(['/', ' ', '\t', ')', ',']) {
                        return Some(port);
                    }
                }
                search = after;
                if search.is_empty() {
                    break;
                }
            }
        }

        // 形如 "Tomcat started on port(s): 8080" / "port 3000" / "端口 8080"
        for pattern in [
            "port(s):",
            "port(s) ",
            "port ",
            "port=",
            "port:",
            "端口 ",
            "端口:",
            "端口：",
        ] {
            let mut search = lower.as_str();
            while let Some(index) = search.find(pattern) {
                let before = search[..index].chars().last();
                if before.map(|c| c.is_ascii_alphanumeric()).unwrap_or(false) {
                    search = &search[index + pattern.len()..];
                    continue;
                }
                let after = search[index + pattern.len()..]
                    .trim_start_matches([' ', '\t', '=', '"', '\'', '：', '(']);
                let digits: String = after.chars().take_while(|c| c.is_ascii_digit()).collect();
                if let Some(port) = parse_port(&digits) {
                    return Some(port);
                }
                search = after;
                if search.is_empty() {
                    break;
                }
            }
        }
    }

    None
}

fn is_noise(line: &str) -> bool {
    const NOISE: &[&str] = &[
        "econnrefused",
        "refused",
        "error",
        "exception",
        "failed",
        "could not",
        "cannot",
        "timeout",
        "get ",
        "post ",
        "put ",
        "delete ",
        "patch ",
        "fetch",
        "request",
        "proxy",
        "upstream",
        "callback",
        "connect ",
        "已占用",
        "已被占用",
        "改用",
    ];
    NOISE.iter().any(|word| line.contains(word))
}

fn has_listen_hint(line: &str) -> bool {
    const HINTS: &[&str] = &[
        "listen",
        "started",
        "starting",
        "running",
        "ready",
        "server",
        "local",
        "服务",
        "监听",
        "端口",
    ];
    HINTS.iter().any(|word| line.contains(word))
}

fn is_local_host(host: &str) -> bool {
    if matches!(host, "localhost" | "127.0.0.1" | "0.0.0.0" | "[::1]" | "[::]") {
        return true;
    }
    let Some(ip) = host.parse::<std::net::Ipv4Addr>().ok() else {
        return false;
    };
    let [a, b, ..] = ip.octets();
    a == 10 || (a == 172 && (16..=31).contains(&b)) || (a == 192 && b == 168)
}

fn parse_port(digits: &str) -> Option<u16> {
    if !(2..=5).contains(&digits.len()) {
        return None;
    }
    let port = digits.parse::<u16>().ok()?;
    (port > 0).then_some(port)
}

#[cfg(test)]
mod tests {
    use super::from_line;

    #[test]
    fn parses_listening_ports() {
        assert_eq!(from_line("http://localhost:1337"), Some(1337));
        assert_eq!(from_line("- Local:         http://localhost:13500"), Some(13500));
        assert_eq!(from_line("Server running on http://127.0.0.1:5173"), Some(5173));
        assert_eq!(from_line("➜  Local:   http://localhost:44013/"), Some(44013));
        assert_eq!(from_line("Tomcat started on port(s): 8080 (http)"), Some(8080));
        assert_eq!(from_line("Listening on 0.0.0.0:3000"), Some(3000));
        assert_eq!(from_line("端口 8080"), Some(8080));
    }

    #[test]
    fn ignores_error_and_request_lines() {
        assert_eq!(from_line("Error: connect ECONNREFUSED 127.0.0.1:1337"), None);
        assert_eq!(from_line("  port: 1337"), None);
        assert_eq!(
            from_line("端口 1337 已被占用，改用 44013：npm run dev -- --port 44013"),
            None
        );
        assert_eq!(
            from_line(" GET /api/connect/google?callback=http%3A%2F%2Flocalhost%3A11300%2F"),
            None
        );
        assert_eq!(from_line("[vite] hmr invalidate ... Could not Fast Refresh"), None);
    }
}
