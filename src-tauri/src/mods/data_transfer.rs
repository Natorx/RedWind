// src-tauri/src/mods/data_transfer.rs
// 全局数据导入 / 导出：把数据目录下的 .db 打包为 zip。
//
// 导入不会在应用运行中直接覆盖 SQLite：先解压到 .import-staging，
// 然后重启应用；下次启动、初始化数据库前由 apply_pending_import 替换。

use std::fs::{self, File};
use std::path::{Path, PathBuf};

use tauri::AppHandle;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::mods::path_set;

const STAGING_DIR: &str = ".import-staging";
const PENDING_DIR_PREFIX: &str = "import-backup-";

fn data_dir() -> PathBuf {
    path_set::get_prod_data_dir_typing()
}

fn is_db(path: &Path) -> bool {
    path.is_file()
        && path
            .extension()
            .and_then(|value| value.to_str())
            .map(|value| value.eq_ignore_ascii_case("db"))
            .unwrap_or(false)
}

fn safe_db_name(name: &str) -> bool {
    if !name.to_ascii_lowercase().ends_with(".db") {
        return false;
    }
    !name.contains('/') && !name.contains('\\') && !name.contains("..")
}

/// 导出数据目录下全部 .db 为 zip
#[tauri::command]
pub async fn export_data_zip(dest: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || export_data_zip_blocking(dest))
        .await
        .map_err(|e| format!("导出任务失败：{e}"))?
}

fn export_data_zip_blocking(dest: String) -> Result<String, String> {
    let dest = PathBuf::from(dest.trim());
    if dest.as_os_str().is_empty() {
        return Err("导出路径为空".to_string());
    }

    let dir = data_dir();
    let mut dbs: Vec<PathBuf> = fs::read_dir(&dir)
        .map_err(|e| format!("读取数据目录失败：{e}"))?
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| is_db(path))
        .collect();
    dbs.sort();

    if dbs.is_empty() {
        return Err("数据目录中没有 .db 文件".to_string());
    }

    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建导出目录失败：{e}"))?;
    }
    let file = File::create(&dest).map_err(|e| format!("创建 zip 失败：{e}"))?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    for db in &dbs {
        let name = db
            .file_name()
            .and_then(|value| value.to_str())
            .ok_or_else(|| "数据库文件名无效".to_string())?;
        zip.start_file(name, options)
            .map_err(|e| format!("写入 zip 失败：{e}"))?;
        let mut input = File::open(db).map_err(|e| format!("读取 {name} 失败：{e}"))?;
        std::io::copy(&mut input, &mut zip).map_err(|e| format!("写入 {name} 失败：{e}"))?;
    }

    zip.finish().map_err(|e| format!("完成 zip 失败：{e}"))?;
    Ok(format!("已导出 {} 个数据库：{}", dbs.len(), dest.display()))
}

/// 导入 zip：暂存到 .import-staging，重启应用后替换数据库。
#[tauri::command]
pub async fn import_data_zip(app: AppHandle, src: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || prepare_import(&src))
        .await
        .map_err(|e| format!("导入任务失败：{e}"))??;
    app.restart()
}

fn prepare_import(src: &str) -> Result<(), String> {
    let src = PathBuf::from(src.trim());
    if !src.is_file() {
        return Err(format!("zip 不存在：{}", src.display()));
    }

    let dir = data_dir();
    let staging = dir.join(STAGING_DIR);
    if staging.exists() {
        fs::remove_dir_all(&staging).map_err(|e| format!("清理旧暂存目录失败：{e}"))?;
    }
    fs::create_dir_all(&staging).map_err(|e| format!("创建暂存目录失败：{e}"))?;

    let archive_file = File::open(&src).map_err(|e| format!("打开 zip 失败：{e}"))?;
    let mut archive = ZipArchive::new(archive_file).map_err(|e| format!("读取 zip 失败：{e}"))?;

    let mut count = 0usize;
    for index in 0..archive.len() {
        let mut entry = archive
            .by_index(index)
            .map_err(|e| format!("读取 zip 条目失败：{e}"))?;
        if entry.is_dir() {
            continue;
        }

        let name = entry.name().to_string();
        if !safe_db_name(&name) {
            return Err(format!("zip 中只能包含根目录下的 .db 文件，发现：{name}"));
        }

        let out_path = staging.join(&name);
        let mut out = File::create(&out_path).map_err(|e| format!("写入暂存数据库失败：{e}"))?;
        std::io::copy(&mut entry, &mut out).map_err(|e| format!("解压失败：{e}"))?;
        count += 1;
    }

    if count == 0 {
        let _ = fs::remove_dir_all(&staging);
        return Err("zip 中没有 .db 文件".to_string());
    }

    // 只有完整解压成功后才写标记；中途失败留下的暂存目录不会被应用。
    fs::write(staging.join(".ready"), b"1").map_err(|e| format!("写入导入标记失败：{e}"))?;

    Ok(())
}

/// 应用启动、初始化数据库前调用：把暂存数据库替换进数据目录，并备份旧库。
pub fn apply_pending_import() {
    let dir = data_dir();
    let staging = dir.join(STAGING_DIR);
    if !staging.is_dir() {
        return;
    }

    if !staging.join(".ready").is_file() {
        eprintln!("incomplete data import staging removed");
        let _ = fs::remove_dir_all(&staging);
        return;
    }

    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    let backup = dir.join(format!("{PENDING_DIR_PREFIX}{stamp}"));
    let mut errors: Vec<String> = Vec::new();

    if let Ok(entries) = fs::read_dir(&staging) {
        for entry in entries.flatten() {
            let src = entry.path();
            if !is_db(&src) {
                continue;
            }
            let Some(name) = src.file_name().and_then(|value| value.to_str()) else {
                continue;
            };
            let target = dir.join(name);
            if target.exists() {
                if let Err(e) = fs::create_dir_all(&backup) {
                    errors.push(format!("创建备份目录失败：{e}"));
                    continue;
                }
                if let Err(e) = fs::copy(&target, backup.join(name)) {
                    errors.push(format!("备份 {name} 失败：{e}"));
                    continue;
                }
            }
            if let Err(e) = fs::copy(&src, &target) {
                errors.push(format!("替换 {name} 失败：{e}"));
            }
        }
    }

    if errors.is_empty() {
        let _ = fs::remove_dir_all(&staging);
        println!("data import applied; backup: {}", backup.display());
    } else {
        eprintln!("data import failed: {}", errors.join("; "));
    }
}
