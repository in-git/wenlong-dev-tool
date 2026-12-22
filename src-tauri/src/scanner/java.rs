use super::common::{
    dir_name, env_port, first_tag, quoted_after, read_text, strip_parent,
};
use super::Project;
use std::fs;
use std::path::Path;

pub fn detect_maven(dir: &Path, root: &Path) -> Option<Project> {
    let pom = dir.join("pom.xml");
    if !pom.is_file() {
        return None;
    }
    // 多模块工程只在聚合工程上生成一个项目，模块目录不再单独列为项目
    if !same_dir(dir, root) && is_aggregator_module(dir, root) {
        return None;
    }
    let text = read_text(&pom)?;
    let stripped = strip_parent(&text);
    let version = first_tag(&stripped, "version").filter(|v| !v.contains("${"));

    let spring = text.contains("spring-boot");
    let quarkus = text.contains("quarkus");
    let framework = if spring {
        "Spring Boot"
    } else if quarkus {
        "Quarkus"
    } else {
        "Maven"
    };
    let wrapper = if dir.join("mvnw.cmd").is_file() || dir.join("mvnw").is_file() {
        "mvnw"
    } else {
        "mvn"
    };

    let aggregator = text.contains("<packaging>pom</packaging>");
    let boot_module = if aggregator && spring {
        boot_module(dir, &text)
    } else {
        None
    };

    // 聚合工程对外显示启动模块名，避免列表里出现无法直接运行的父工程名
    let name = boot_module
        .as_deref()
        .and_then(|module| module_artifact_id(dir, module))
        .unwrap_or_else(|| first_tag(&stripped, "artifactId").unwrap_or_else(|| dir_name(dir)));

    let command = if let Some(module) = boot_module.as_deref() {
        match boot_jar(dir, module, version.as_deref(), &text) {
            // 先构建启动模块及其依赖，再直接运行打出的可执行 jar。
            // 不走 install + spring-boot:run：后者会从本地仓库读取兄弟模块的 POM，
            // 一旦某个模块的 POM 有校验问题（如 systemPath 使用表达式），
            // Maven 会丢弃其传递依赖，启动时出现 NoClassDefFoundError。
            Some(jar) => format!(
                "{wrapper} -DskipTests -pl {module} -am package && cd \"{module}\" && java -jar \"target/{jar}\""
            ),
            None => format!(
                "{wrapper} -DskipTests -pl {module} -am install && {wrapper} -pl {module} spring-boot:run"
            ),
        }
    } else if spring {
        format!("{wrapper} spring-boot:run")
    } else if quarkus {
        format!("{wrapper} quarkus:dev")
    } else {
        format!("{wrapper} exec:java")
    };
    let port = env_port(dir)
        .or_else(|| resource_port(dir, boot_module.as_deref()))
        .or_else(|| {
            if spring || quarkus {
                Some(8080)
            } else {
                None
            }
        });

    Some(super::common::make_project(
        dir, "java", name, Some(framework), version, command, port, None, Vec::new(),
    ))
}

pub fn detect_gradle(dir: &Path) -> Option<Project> {
    let groovy = dir.join("build.gradle");
    let kts = dir.join("build.gradle.kts");
    if !groovy.is_file() && !kts.is_file() {
        return None;
    }
    let mut text = String::new();
    if let Ok(body) = fs::read_to_string(&groovy) {
        text.push_str(&body);
    }
    if let Ok(body) = fs::read_to_string(&kts) {
        text.push_str(&body);
    }

    let name = gradle_project_name(dir).unwrap_or_else(|| dir_name(dir));
    let spring = text.contains("org.springframework.boot");
    let quarkus = text.contains("quarkus");
    let kotlin = kts.is_file();

    let wrapper = if dir.join("gradlew.bat").is_file() || dir.join("gradlew").is_file() {
        "gradlew"
    } else {
        "gradle"
    };
    let command = if spring {
        format!("{wrapper} bootRun")
    } else if quarkus {
        format!("{wrapper} quarkusDev")
    } else {
        format!("{wrapper} run")
    };
    let framework = if spring {
        "Spring Boot"
    } else if quarkus {
        "Quarkus"
    } else {
        "Gradle"
    };
    let port = env_port(dir)
        .or_else(|| resource_port(dir, None))
        .or_else(|| {
            if spring || quarkus {
                Some(8080)
            } else {
                None
            }
        });

    Some(super::common::make_project(
        dir,
        if kotlin { "kotlin" } else { "java" },
        name,
        Some(framework),
        None,
        command,
        port,
        None,
        Vec::new(),
    ))
}

/// 目录是否被扫描根内部的某个聚合工程通过 <modules> 引用（模块目录不是独立项目）
fn is_aggregator_module(dir: &Path, root: &Path) -> bool {
    let root = fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    let Ok(target) = fs::canonicalize(dir) else {
        return false;
    };

    let mut current = target.parent();
    while let Some(ancestor) = current {
        if !ancestor.starts_with(&root) {
            break;
        }
        if let Some(text) = read_text(&ancestor.join("pom.xml")) {
            if module_names(&text)
                .iter()
                .any(|name| same_dir(&ancestor.join(name), &target))
            {
                return true;
            }
        }
        if ancestor == root {
            break;
        }
        current = ancestor.parent();
    }
    false
}

fn same_dir(a: &Path, b: &Path) -> bool {
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    }
}

fn module_artifact_id(dir: &Path, module: &str) -> Option<String> {
    let text = read_text(&dir.join(module).join("pom.xml"))?;
    let stripped = strip_parent(&text);
    first_tag(&stripped, "artifactId").filter(|value| !value.contains("${"))
}

fn gradle_project_name(dir: &Path) -> Option<String> {
    for file in ["settings.gradle", "settings.gradle.kts"] {
        if let Some(text) = read_text(&dir.join(file)) {
            if let Some(name) = quoted_after(&text, "rootProject.name") {
                return Some(name);
            }
        }
    }
    None
}

/// 从 Spring / Quarkus 配置文件中读取端口
fn resource_port(dir: &Path, module: Option<&str>) -> Option<u16> {
    let mut bases = Vec::new();
    if let Some(module) = module {
        bases.push(dir.join(module).join("src").join("main").join("resources"));
    }
    bases.push(dir.join("src").join("main").join("resources"));

    for base in bases {
        for file in [
            "application.properties",
            "application.yml",
            "application.yaml",
            "application-dev.properties",
            "application-dev.yml",
        ] {
            if let Some(text) = read_text(&base.join(file)) {
                if let Some(port) = super::common::port_after_key(
                    &text,
                    &["server.port", "quarkus.http.port"],
                ) {
                    return Some(port);
                }
                if let Some(port) = super::common::port_after_key(&text, &["port:"]) {
                    return Some(port);
                }
            }
        }
    }
    None
}

/// 计算启动模块的可执行 jar 名称（默认 artifactId-version.jar，支持 build.finalName）
fn boot_jar(dir: &Path, module: &str, root_version: Option<&str>, root_pom: &str) -> Option<String> {
    let text = read_text(&dir.join(module).join("pom.xml"))?;

    // 没有配置 repackage（且未继承 spring-boot-starter-parent）时不会产出可执行 jar
    let executable = text.contains("repackage")
        || root_pom.contains("repackage")
        || root_pom.contains("spring-boot-starter-parent");
    if !executable {
        return None;
    }

    let stripped = strip_parent(&text);

    if let Some(final_name) = first_tag(&stripped, "finalName") {
        if !final_name.contains("${") {
            return Some(if final_name.ends_with(".jar") {
                final_name
            } else {
                format!("{final_name}.jar")
            });
        }
    }

    // 只在 <dependencies> 之前找模块自身的坐标，避免误取依赖的 artifactId/version
    let head = match stripped.find("<dependencies>") {
        Some(index) => &stripped[..index],
        None => stripped.as_str(),
    };
    let artifact = first_tag(head, "artifactId").filter(|value| !value.contains("${"))?;
    let version = first_tag(head, "version")
        .filter(|value| !value.contains("${"))
        .or_else(|| root_version.map(|value| value.to_string()))?;
    Some(format!("{artifact}-{version}.jar"))
}

/// 在聚合工程中定位带 spring-boot 插件的启动模块
fn boot_module(dir: &Path, root_pom: &str) -> Option<String> {
    let modules = module_names(root_pom);
    for module in &modules {
        if let Some(text) = read_text(&dir.join(module).join("pom.xml")) {
            if text.contains("spring-boot-maven-plugin") {
                return Some(module.clone());
            }
        }
    }
    for module in &modules {
        let resources = dir.join(module).join("src").join("main").join("resources");
        if resources.join("application.properties").is_file()
            || resources.join("application.yml").is_file()
            || resources.join("application.yaml").is_file()
        {
            return Some(module.clone());
        }
    }
    None
}

fn module_names(pom: &str) -> Vec<String> {
    let mut names = Vec::new();
    let mut rest = pom;
    while let Some(start) = rest.find("<module>") {
        let after = &rest[start + "<module>".len()..];
        let Some(end) = after.find("</module>") else {
            break;
        };
        let name = after[..end].trim().to_string();
        if !name.is_empty() {
            names.push(name);
        }
        rest = &after[end + "</module>".len()..];
    }
    names
}
