/// 从运行日志中解析真实服务端口
pub fn from_line(line: &str) -> Option<u16> {
    let lower = line.to_ascii_lowercase();

    // 形如 http://localhost:3000 / 127.0.0.1:8080 / [::1]:5173
    for (index, _) in lower.match_indices(':') {
        let rest = &lower[index + 1..];
        let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        if !(2..=5).contains(&digits.len()) {
            continue;
        }
        let Ok(port) = digits.parse::<u16>() else {
            continue;
        };
        if port == 0 {
            continue;
        }
        let prefix = &lower[..index];
        let host = prefix.split_whitespace().last().unwrap_or("");
        let known_host = host.ends_with("localhost")
            || host.ends_with("127.0.0.1")
            || host.ends_with("0.0.0.0")
            || host.ends_with(']')
            || host.contains("://");
        if known_host {
            return Some(port);
        }
    }

    // 形如 "port 3000" / "port: 8080" / "端口 8080"
    for pattern in ["port ", "port=", "port:", "端口 ", "端口:", "端口："] {
        let mut search = lower.as_str();
        while let Some(index) = search.find(pattern) {
            let before = search[..index].chars().last();
            if before.map(|c| c.is_ascii_alphanumeric()).unwrap_or(false) {
                search = &search[index + pattern.len()..];
                continue;
            }
            let after = &search[index + pattern.len()..];
            let after = after.trim_start_matches([' ', '\t', '=', '"', '\'', '：']);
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
