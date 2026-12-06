/* src-tauri/src/mods/typing.rs
description: 打字练习（Quotes）—— 收藏 Quote、自动翻译并保存

模块定位：
  1. 用户输入一句 Quote，前端调用百度翻译得到译文；
  2. 译文可编辑，确认后与原文一起保存到 SQLite；
  3. 列表展示所有已保存的 Quote。

与旧版的关系：
  - 旧版是「段落」结构（passages 表），本版改用 quotes 表。
  - 首次启动时会把 passages 里的正文迁移成 Quote（译文留空），
    迁移用 typing_migrations 表做标记，只执行一次。
  - 旧 passages 表保留不删，避免误删历史数据。
*/

use rusqlite::{params, Connection, Result as SqliteResult};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::command;

use crate::mods::path_set;

/// 一条 Quote：原文 + 用户可编辑的译文
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Quote {
    pub id: i32,
    pub content: String,
    pub translation: String,
    pub created_at: String,
    pub updated_at: String,
}

/// 数据库状态
pub struct TypingDbState {
    pub conn: Mutex<Connection>,
}

impl TypingDbState {
    pub fn new(conn: Connection) -> Self {
        TypingDbState {
            conn: Mutex::new(conn),
        }
    }
}

/// 获取应用数据目录的辅助函数（path_set 也依赖它）
pub(crate) fn get_app_data_dir() -> PathBuf {
    if let Ok(current_exe) = std::env::current_exe() {
        if let Some(parent) = current_exe.parent() {
            return parent.join("data");
        }
    }
    PathBuf::from(".")
}

fn now_str() -> String {
    chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string()
}

fn table_exists(conn: &Connection, table: &str) -> bool {
    conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
        params![table],
        |row| row.get::<_, i64>(0),
    )
    .map(|count| count > 0)
    .unwrap_or(false)
}

// ------------------------------------------------------------
// 建表
// ------------------------------------------------------------
pub fn init_typing_table(conn: &Connection) -> SqliteResult<()> {
    conn.execute(
        "CREATE TABLE IF NOT EXISTS quotes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            content TEXT NOT NULL,
            translation TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )",
        [],
    )?;

    // 迁移标记表（旧版本也用过同名表，结构一致）
    conn.execute(
        "CREATE TABLE IF NOT EXISTS typing_migrations (
            name TEXT PRIMARY KEY,
            applied_at TEXT NOT NULL
        )",
        [],
    )?;

    Ok(())
}

/// 把旧版 passages 的正文迁移成 Quote，译文留空。
///
/// 只执行一次：以 typing_migrations 里的标记为准；同时用「quotes 已有内容」兜底，
/// 防止上次迁移写完数据但没来得及写标记时重复导入。
pub fn migrate_passages_to_quotes(conn: &Connection) -> SqliteResult<()> {
    let applied: i64 = conn.query_row(
        "SELECT COUNT(*) FROM typing_migrations WHERE name = 'passages_to_quotes'",
        [],
        |row| row.get(0),
    )?;
    if applied > 0 {
        return Ok(());
    }

    let quote_count: i64 = conn.query_row("SELECT COUNT(*) FROM quotes", [], |row| row.get(0))?;
    if quote_count == 0 && table_exists(conn, "passages") {
        let inserted = conn.execute(
            "INSERT INTO quotes (content, translation, created_at, updated_at)
             SELECT TRIM(content), '', created_at, created_at
             FROM passages
             WHERE TRIM(content) <> ''",
            [],
        )?;
        if inserted > 0 {
            println!("旧段落已迁移为 {} 条 Quote。", inserted);
        }
    }

    conn.execute(
        "INSERT OR IGNORE INTO typing_migrations (name, applied_at) VALUES ('passages_to_quotes', ?1)",
        params![now_str()],
    )?;
    Ok(())
}

// ------------------------------------------------------------
// 数据库初始化
// ------------------------------------------------------------
pub fn init_typing_database() -> Result<TypingDbState, String> {
    let dev_mode = std::env::var("dev_mode")
        .map(|val| val.eq_ignore_ascii_case("true"))
        .unwrap_or(false);
    let app_dir = if dev_mode {
        path_set::get_dev_data_dir().map_err(|e| e.to_string())?
    } else {
        path_set::get_prod_data_dir_typing()
    };
    let db_path = app_dir.join("typing.db");
    println!("typing database path: {}", db_path.display());

    let conn = Connection::open(db_path).map_err(|e| e.to_string())?;

    init_typing_table(&conn).map_err(|e| e.to_string())?;
    migrate_passages_to_quotes(&conn).map_err(|e| e.to_string())?;

    Ok(TypingDbState::new(conn))
}

pub fn init_typing_db_state() -> TypingDbState {
    match init_typing_database() {
        Ok(state) => state,
        Err(e) => {
            eprintln!("Failed to initialize typing database: {}", e);
            // 使用内存数据库作为后备
            let conn = Connection::open_in_memory().unwrap();
            let _ = init_typing_table(&conn);
            let _ = migrate_passages_to_quotes(&conn);
            TypingDbState::new(conn)
        }
    }
}

fn quote_from_row(row: &rusqlite::Row<'_>) -> SqliteResult<Quote> {
    Ok(Quote {
        id: row.get(0)?,
        content: row.get(1)?,
        translation: row.get(2)?,
        created_at: row.get(3)?,
        updated_at: row.get(4)?,
    })
}

fn get_quote(conn: &Connection, id: i32) -> Result<Quote, String> {
    conn.query_row(
        "SELECT id, content, translation, created_at, updated_at FROM quotes WHERE id = ?1",
        params![id],
        quote_from_row,
    )
    .map_err(|e| format!("读取 Quote 失败: {e}"))
}

// ------------------------------------------------------------
// Commands
// ------------------------------------------------------------

/// 获取全部 Quote（新保存的在前）
#[command]
pub async fn get_all_quotes(state: tauri::State<'_, TypingDbState>) -> Result<Vec<Quote>, String> {
    let conn = state
        .conn
        .lock()
        .map_err(|e| format!("Failed to lock mutex: {}", e))?;

    let mut stmt = conn
        .prepare(
            "SELECT id, content, translation, created_at, updated_at
             FROM quotes ORDER BY id DESC",
        )
        .map_err(|e| format!("Failed to prepare statement: {}", e))?;

    let rows = stmt
        .query_map([], quote_from_row)
        .map_err(|e| format!("Failed to query: {}", e))?;

    let mut result = Vec::new();
    for row in rows {
        result.push(row.map_err(|e| format!("Failed to get row: {}", e))?);
    }
    Ok(result)
}

/// 保存一条 Quote
#[command]
pub async fn add_quote(
    state: tauri::State<'_, TypingDbState>,
    content: String,
    translation: String,
) -> Result<Quote, String> {
    let content = content.trim().to_string();
    if content.is_empty() {
        return Err("Quote 内容不能为空".to_string());
    }
    let translation = translation.trim().to_string();
    let now = now_str();

    let conn = state
        .conn
        .lock()
        .map_err(|e| format!("Failed to lock mutex: {}", e))?;

    conn.execute(
        "INSERT INTO quotes (content, translation, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4)",
        params![content, translation, now, now],
    )
    .map_err(|e| format!("保存 Quote 失败: {}", e))?;

    get_quote(&conn, conn.last_insert_rowid() as i32)
}

/// 更新一条 Quote（原文与译文）
#[command]
pub async fn update_quote(
    state: tauri::State<'_, TypingDbState>,
    id: i32,
    content: String,
    translation: String,
) -> Result<Quote, String> {
    let content = content.trim().to_string();
    if content.is_empty() {
        return Err("Quote 内容不能为空".to_string());
    }
    let translation = translation.trim().to_string();

    let conn = state
        .conn
        .lock()
        .map_err(|e| format!("Failed to lock mutex: {}", e))?;

    let affected = conn
        .execute(
            "UPDATE quotes SET content = ?1, translation = ?2, updated_at = ?3 WHERE id = ?4",
            params![content, translation, now_str(), id],
        )
        .map_err(|e| format!("更新 Quote 失败: {}", e))?;

    if affected == 0 {
        return Err("未找到指定的 Quote".to_string());
    }

    get_quote(&conn, id)
}

/// 删除一条 Quote
#[command]
pub async fn delete_quote(state: tauri::State<'_, TypingDbState>, id: i32) -> Result<(), String> {
    let conn = state
        .conn
        .lock()
        .map_err(|e| format!("Failed to lock mutex: {}", e))?;

    let affected = conn
        .execute("DELETE FROM quotes WHERE id = ?1", params![id])
        .map_err(|e| format!("删除 Quote 失败: {}", e))?;

    if affected == 0 {
        return Err("未找到指定的 Quote".to_string());
    }
    Ok(())
}
