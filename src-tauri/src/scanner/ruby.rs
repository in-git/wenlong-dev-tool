use super::common::{dir_name, env_port, make_project};
use super::Project;
use std::path::Path;

pub fn detect(dir: &Path) -> Option<Project> {
    if !dir.join("Gemfile").is_file() {
        return None;
    }
    let name = dir_name(dir);
    if dir.join("config").join("application.rb").is_file() {
        return Some(make_project(
            dir,
            "ruby",
            name,
            Some("Rails"),
            None,
            "bundle exec rails server".to_string(),
            env_port(dir).or(Some(3000)),
            None,
            Vec::new(),
        ));
    }
    if dir.join("config.ru").is_file() {
        return Some(make_project(
            dir,
            "ruby",
            name,
            Some("Rack"),
            None,
            "bundle exec rackup".to_string(),
            env_port(dir).or(Some(9292)),
            None,
            Vec::new(),
        ));
    }
    if dir.join("app.rb").is_file() {
        return Some(make_project(
            dir,
            "ruby",
            name,
            None,
            None,
            "bundle exec ruby app.rb".to_string(),
            env_port(dir),
            None,
            Vec::new(),
        ));
    }
    None
}
