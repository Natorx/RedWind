/* src-tauri/src/mods/hardware_lab.rs
description: 「硬件实验室」模块 —— 部件库、装机单与搭配校验

模块定位：
  1. 部件库：用户录入 CPU / 散热器 / 风扇 / 内存 / 外存 / 显卡 / 电源 / 主板 / 机箱 /
     显示器 / 鼠标 / 键盘，每种类型有各自的「搭配条件」，统一落在 specs JSON 里。
  2. 装机单：先选主板，由主板的「插槽数量和类型」推导各类部件的槽位上限，
     再往各槽位里放部件；同类可以放多个。
  3. 搭配校验：按照主板、CPU、散热器、内存、外存、显卡、电源、机箱、风扇之间的关系
     给出「不兼容」与「提示」两级结论。缺数据只提示，不拦用户。

设计取舍：
  - specs 用 JSON 存，不为一堆可选字段建列：字段随类型变化，且自由输入的值
    无法穷举，JSON 最适合。读取时用 spec_* 系列函数做宽松解析。
  - 搭配条件的固定选项放在前端 client/config/hardware.config.ts；这里只做
    「归一化后比较」，不重复维护选项表（选项值本身是可读文本，提示信息可直接展示）。
  - 槽位上限由主板 + 机箱决定；未声明的上限返回 null，前端显示「上限未声明」，
    校验时给「提示」而不是「不兼容」。
*/

use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::{command, State};

// ==================== 常量 ====================

/// 全部部件类型（顺序即界面展示顺序）
pub const COMPONENT_TYPES: [&str; 12] = [
    "cpu",
    "cooler",
    "fan",
    "ram",
    "storage",
    "gpu",
    "psu",
    "motherboard",
    "case",
    "monitor",
    "mouse",
    "keyboard",
];

fn type_label(kind: &str) -> &'static str {
    match kind {
        "cpu" => "CPU",
        "cooler" => "散热器",
        "fan" => "风扇",
        "ram" => "内存",
        "storage" => "外存",
        "gpu" => "显卡",
        "psu" => "电源",
        "motherboard" => "主板",
        "case" => "机箱",
        "monitor" => "显示器",
        "mouse" => "鼠标",
        "keyboard" => "键盘",
        _ => "部件",
    }
}

fn type_unit(kind: &str) -> &'static str {
    match kind {
        "cpu" => "颗",
        "cooler" => "个",
        "fan" => "个",
        "ram" => "条",
        "storage" => "块",
        "gpu" => "张",
        "psu" => "个",
        "motherboard" => "块",
        "case" => "个",
        "monitor" => "台",
        "mouse" => "个",
        "keyboard" => "把",
        _ => "个",
    }
}

/// 单张装机单里，没有硬件依据可推的槽位用固定上限
fn fixed_slot_limit(kind: &str) -> Option<i64> {
    match kind {
        "cpu" => Some(1),
        "cooler" => Some(1),
        "psu" => Some(1),
        "motherboard" => Some(1),
        "case" => Some(1),
        "monitor" => Some(4),
        "mouse" => Some(1),
        "keyboard" => Some(1),
        _ => None,
    }
}

fn family_label(family: &str) -> &'static str {
    match family {
        "m2" => "M.2",
        "sata" => "SATA",
        "u2" => "U.2",
        "usb" => "USB",
        "ddr4" => "DDR4",
        "ddr5" => "DDR5",
        _ => "接口",
    }
}

// ==================== 数据结构 ====================

/// 一个部件
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Component {
    pub id: i64,
    pub name: String,
    pub brand: String,
    #[serde(rename = "type")]
    pub component_type: String,
    /// 性能评分 0-10
    pub performance: i32,
    /// 价格（元），支持两位小数
    pub price: f64,
    pub note: String,
    /// 各类型专属的搭配条件
    pub specs: Value,
    pub created_at: String,
    pub updated_at: String,
}

/// 新建 / 更新部件的入参
#[derive(Debug, Deserialize)]
pub struct ComponentInput {
    pub id: Option<i64>,
    pub name: String,
    #[serde(default)]
    pub brand: String,
    #[serde(rename = "type")]
    pub component_type: String,
    #[serde(default)]
    pub performance: i32,
    /// 价格（元），支持两位小数
    #[serde(default)]
    pub price: f64,
    #[serde(default)]
    pub note: String,
    #[serde(default = "empty_object")]
    pub specs: Value,
}

fn empty_object() -> Value {
    json!({})
}

/// 一张装机单
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Build {
    pub id: i64,
    pub name: String,
    pub note: String,
    /// 装机单必须先选主板，主板的插槽决定各槽位上限
    pub motherboard_id: i64,
    pub created_at: String,
    pub updated_at: String,
}

/// 新建 / 更新装机单的入参
#[derive(Debug, Deserialize)]
pub struct BuildInput {
    pub id: Option<i64>,
    pub name: String,
    #[serde(default)]
    pub note: String,
    pub motherboard_id: i64,
}

/// 一个槽位的容量信息
#[derive(Debug, Serialize, Clone)]
pub struct SlotInfo {
    #[serde(rename = "type")]
    pub component_type: String,
    pub label: String,
    /// None 表示主板/机箱没有声明这一类上限
    pub limit: Option<i64>,
    pub unit: String,
}

/// 一条搭配结论
#[derive(Debug, Serialize, Clone)]
pub struct BuildWarning {
    /// incompatible：明确冲突；notice：缺数据 / 无法判断
    pub level: String,
    pub message: String,
    /// 相关部件类型，前端用来定位
    pub category: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct BuildTotals {
    /// 部件价格之和（元）
    pub price: f64,
    pub performance: i32,
    /// 已填写功耗的部件之和（W）
    pub power: i64,
}

/// 装机单里的一条部件记录。同一个部件可以重复加入，所以必须用条目 id 区分。
#[derive(Debug, Serialize, Clone)]
pub struct BuildItem {
    /// hardware_build_items.id
    pub id: i64,
    pub component: Component,
}

/// 装机单详情：列表展示与校验所需的全部数据
#[derive(Debug, Serialize, Clone)]
pub struct BuildDetail {
    pub build: Build,
    pub motherboard: Component,
    /// 除主板外的部件（同一部件可以出现多次）
    pub items: Vec<BuildItem>,
    pub slots: Vec<SlotInfo>,
    pub warnings: Vec<BuildWarning>,
    pub totals: BuildTotals,
}

/// 装机单列表项（含汇总，避免前端逐张再查）
#[derive(Debug, Serialize, Clone)]
pub struct BuildSummary {
    pub id: i64,
    pub name: String,
    pub note: String,
    pub motherboard_id: i64,
    pub motherboard_name: String,
    pub item_count: i64,
    /// 部件价格之和（元）
    pub total_price: f64,
    pub total_performance: i32,
    pub total_power: i64,
    pub warning_count: i64,
    pub incompatible_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

// ==================== 数据库 ====================

pub struct HardwareLabDbState {
    pub conn: Mutex<Connection>,
}

impl HardwareLabDbState {
    pub fn new(conn: Connection) -> Self {
        HardwareLabDbState {
            conn: Mutex::new(conn),
        }
    }
}

pub fn init_tables(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute(
        "CREATE TABLE IF NOT EXISTS hardware_components (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            brand TEXT NOT NULL DEFAULT '',
            type TEXT NOT NULL,
            performance INTEGER NOT NULL DEFAULT 0,
            price REAL NOT NULL DEFAULT 0,
            note TEXT NOT NULL DEFAULT '',
            specs TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )",
        [],
    )?;
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_hardware_components_type
         ON hardware_components(type)",
        [],
    )?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS hardware_builds (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            note TEXT NOT NULL DEFAULT '',
            motherboard_id INTEGER NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )",
        [],
    )?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS hardware_build_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            build_id INTEGER NOT NULL,
            component_id INTEGER NOT NULL,
            created_at TEXT NOT NULL
        )",
        [],
    )?;
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_hardware_build_items_build
         ON hardware_build_items(build_id)",
        [],
    )?;
    Ok(())
}

/// 早期版本把价格存成 0-10 的评分（INTEGER 列）。这里把列类型迁到 REAL，
/// 让金额可以带小数；数值本身保持原样（历史评分会变成 0-10 元的金额）。
///
/// 只在列类型仍是 INTEGER 时执行一次；新建的库直接就是 REAL。
fn migrate_price_to_real(conn: &mut Connection) -> rusqlite::Result<()> {
    let is_integer = {
        let mut stmt = conn.prepare("PRAGMA table_info(hardware_components)")?;
        let mut rows = stmt.query([])?;
        let mut integer = false;
        while let Some(row) = rows.next()? {
            let name: String = row.get(1)?;
            let column_type: String = row.get(2)?;
            if name == "price" {
                integer = column_type.eq_ignore_ascii_case("INTEGER");
                break;
            }
        }
        integer
    };
    if !is_integer {
        return Ok(());
    }

    let tx = conn.transaction()?;
    tx.execute_batch(
        "DROP INDEX IF EXISTS idx_hardware_components_type;
         CREATE TABLE hardware_components_new (
             id INTEGER PRIMARY KEY AUTOINCREMENT,
             name TEXT NOT NULL,
             brand TEXT NOT NULL DEFAULT '',
             type TEXT NOT NULL,
             performance INTEGER NOT NULL DEFAULT 0,
             price REAL NOT NULL DEFAULT 0,
             note TEXT NOT NULL DEFAULT '',
             specs TEXT NOT NULL DEFAULT '{}',
             created_at TEXT NOT NULL,
             updated_at TEXT NOT NULL
         );
         INSERT INTO hardware_components_new
             (id, name, brand, type, performance, price, note, specs, created_at, updated_at)
         SELECT id, name, brand, type, performance, CAST(price AS REAL), note, specs, created_at, updated_at
         FROM hardware_components;
         DROP TABLE hardware_components;
         ALTER TABLE hardware_components_new RENAME TO hardware_components;
         CREATE INDEX IF NOT EXISTS idx_hardware_components_type ON hardware_components(type);",
    )?;
    tx.commit()?;
    println!("hardware lab: price column migrated to REAL");
    Ok(())
}

/// 旧版 hardware_build_items 有 UNIQUE(build_id, component_id)，不允许同一部件重复加入。
/// 这里检测唯一索引并重建表；已有条目和 id 原样保留。
fn migrate_build_items_allow_duplicates(conn: &mut Connection) -> rusqlite::Result<()> {
    let has_unique = {
        let mut stmt = conn.prepare("PRAGMA index_list(hardware_build_items)")?;
        let mut rows = stmt.query([])?;
        let mut unique = false;
        while let Some(row) = rows.next()? {
            let is_unique: i64 = row.get(2)?;
            if is_unique != 0 {
                unique = true;
                break;
            }
        }
        unique
    };
    if !has_unique {
        return Ok(());
    }

    let tx = conn.transaction()?;
    tx.execute_batch(
        "DROP INDEX IF EXISTS idx_hardware_build_items_build;
         ALTER TABLE hardware_build_items RENAME TO hardware_build_items_old;
         CREATE TABLE hardware_build_items (
             id INTEGER PRIMARY KEY AUTOINCREMENT,
             build_id INTEGER NOT NULL,
             component_id INTEGER NOT NULL,
             created_at TEXT NOT NULL
         );
         INSERT INTO hardware_build_items (id, build_id, component_id, created_at)
             SELECT id, build_id, component_id, created_at FROM hardware_build_items_old;
         DROP TABLE hardware_build_items_old;
         CREATE INDEX IF NOT EXISTS idx_hardware_build_items_build
             ON hardware_build_items(build_id);",
    )?;
    tx.commit()?;
    println!("hardware lab: build items allow duplicate components");
    Ok(())
}

pub fn init_hardware_lab_database() -> Result<HardwareLabDbState, String> {
    let dev_mode = std::env::var("dev_mode")
        .map(|v| v.eq_ignore_ascii_case("true"))
        .unwrap_or(false);

    let dir = if dev_mode {
        crate::mods::path_set::get_dev_data_dir().map_err(|e| e.to_string())?
    } else {
        crate::mods::path_set::get_prod_data_dir_hardware()
    };
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let db_path = dir.join("hardware_lab.db");
    println!("hardware lab database path: {}", db_path.display());

    let mut conn = Connection::open(db_path).map_err(|e| e.to_string())?;
    init_tables(&conn).map_err(|e| e.to_string())?;
    // 迁移失败不阻塞启动：旧列仍能通过 SQLite 的类型亲和性存取小数
    if let Err(e) = migrate_price_to_real(&mut conn) {
        eprintln!("hardware lab: price migration skipped: {e}");
    }
    // 允许同一部件重复加入（旧表有唯一约束，需要重建）
    if let Err(e) = migrate_build_items_allow_duplicates(&mut conn) {
        eprintln!("hardware lab: duplicate-items migration skipped: {e}");
    }
    Ok(HardwareLabDbState::new(conn))
}

/// 启动时初始化；失败退回内存库，保证应用仍可运行
pub fn init_hardware_lab_db_state() -> HardwareLabDbState {
    match init_hardware_lab_database() {
        Ok(state) => state,
        Err(e) => {
            eprintln!("Failed to initialize hardware lab database: {}", e);
            let conn = Connection::open_in_memory().unwrap();
            let _ = init_tables(&conn);
            HardwareLabDbState::new(conn)
        }
    }
}

// ==================== 通用工具 ====================

fn now_str() -> String {
    chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string()
}

/// 归一化字符串：只保留字母数字并转小写。
/// 这样「LGA 1700」「lga-1700」和选项值「LGA1700」可以按同一口径比较。
fn norm(value: &str) -> String {
    value
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect::<String>()
        .to_lowercase()
}

/// 取 specs 里的原始字段
fn spec<'a>(component: &'a Component, key: &str) -> Option<&'a Value> {
    component.specs.get(key).filter(|v| !v.is_null())
}

fn spec_str(component: &Component, key: &str) -> Option<String> {
    spec(component, key)
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn spec_i64(component: &Component, key: &str) -> Option<i64> {
    match spec(component, key)? {
        Value::Number(n) => n.as_i64().or_else(|| n.as_f64().map(|f| f as i64)),
        Value::String(s) => s.trim().parse::<f64>().ok().map(|f| f as i64),
        _ => None,
    }
}

fn spec_list(component: &Component, key: &str) -> Vec<String> {
    spec(component, key)
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

/// 主板的插槽行：[{ "type": "M.2 插槽", "count": 2 }]
fn spec_slots(component: &Component) -> Vec<(String, i64)> {
    spec(component, "slots")
        .and_then(|v| v.as_array())
        .map(|rows| {
            rows.iter()
                .filter_map(|row| {
                    let name = row.get("type")?.as_str()?.trim().to_string();
                    if name.is_empty() {
                        return None;
                    }
                    let count = row
                        .get("count")
                        .and_then(|c| c.as_i64().or_else(|| c.as_f64().map(|f| f as i64)))
                        .unwrap_or(0);
                    Some((name, count))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn overlaps(left: &[String], right: &[String]) -> bool {
    let right_set: std::collections::HashSet<String> = right
        .iter()
        .map(|s| norm(s))
        .filter(|s| !s.is_empty())
        .collect();
    left.iter()
        .map(|s| norm(s))
        .filter(|s| !s.is_empty())
        .any(|s| right_set.contains(&s))
}

/// 主板尺寸层级：ITX < M-ATX < ATX < E-ATX（小尺寸可以装进大机箱）
fn board_tier(value: &str) -> Option<i32> {
    let n = norm(value);
    if n.contains("eatx") {
        return Some(4);
    }
    if n.contains("matx") || n.contains("microatx") {
        return Some(2);
    }
    if n.contains("itx") {
        return Some(1);
    }
    if n.contains("atx") {
        return Some(3);
    }
    None
}

/// 外存 / 主板接口所属的接口族
fn storage_family(interface: &str) -> Option<&'static str> {
    let n = norm(interface);
    if n.contains("m2") {
        Some("m2")
    } else if n.contains("sata") {
        Some("sata")
    } else if n.contains("u2") {
        Some("u2")
    } else if n.contains("usb") {
        Some("usb")
    } else {
        None
    }
}

/// 插槽行所属的接口族（内存按代数单独处理）
fn slot_family(slot_type: &str) -> Option<&'static str> {
    let n = norm(slot_type);
    if n.contains("ddr4") {
        Some("ddr4")
    } else if n.contains("ddr5") {
        Some("ddr5")
    } else if n.contains("m2") {
        Some("m2")
    } else if n.contains("sata") {
        Some("sata")
    } else if n.contains("u2") {
        Some("u2")
    } else {
        None
    }
}

fn is_pcie_x16(slot_type: &str) -> bool {
    let n = norm(slot_type);
    n.contains("pcie") && n.contains("x16")
}

/// 主板声明的某一类插槽总数量；没有对应行 = 未声明（None）
fn slot_sum<F>(rows: &[(String, i64)], predicate: F) -> Option<i64>
where
    F: Fn(&str) -> bool,
{
    let matched: Vec<i64> = rows
        .iter()
        .filter(|(name, _)| predicate(name))
        .map(|(_, count)| (*count).max(0))
        .collect();
    if matched.is_empty() {
        None
    } else {
        Some(matched.iter().sum())
    }
}

/// 主板支持的内存代数（从内存插槽行推导，数量为 0 的行不算支持）
fn memory_generations(motherboard: &Component) -> Vec<String> {
    let mut gens: Vec<String> = spec_slots(motherboard)
        .iter()
        .filter(|(_, count)| *count > 0)
        .filter_map(|(name, _)| slot_family(name))
        .filter(|f| *f == "ddr4" || *f == "ddr5")
        .map(|f| f.to_string())
        .collect();
    gens.sort();
    gens.dedup();
    gens
}

fn slot_allows_memory_generation(rows: &[(String, i64)], generation: &str) -> bool {
    let target = norm(generation);
    rows.iter().any(|(name, count)| {
        *count > 0
            && slot_family(name)
                .map(|f| f == target.as_str())
                .unwrap_or(false)
    })
}

fn component_from_row(row: &Row<'_>) -> rusqlite::Result<Component> {
    let raw_specs: String = row.get(7)?;
    Ok(Component {
        id: row.get(0)?,
        name: row.get(1)?,
        brand: row.get(2)?,
        component_type: row.get(3)?,
        performance: row.get(4)?,
        price: row.get(5)?,
        note: row.get(6)?,
        specs: serde_json::from_str(&raw_specs).unwrap_or_else(|_| json!({})),
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
    })
}

const COMPONENT_COLUMNS: &str =
    "id, name, brand, type, performance, price, note, specs, created_at, updated_at";

const COMPONENT_COLUMNS_QUALIFIED: &str =
    "c.id, c.name, c.brand, c.type, c.performance, c.price, c.note, c.specs, c.created_at, c.updated_at";

fn get_component(conn: &Connection, id: i64) -> Result<Option<Component>, String> {
    conn.query_row(
        &format!(
            "SELECT {} FROM hardware_components WHERE id = ?1",
            COMPONENT_COLUMNS
        ),
        params![id],
        component_from_row,
    )
    .optional()
    .map_err(|e| format!("读取部件失败: {e}"))
}

fn get_build(conn: &Connection, id: i64) -> Result<Option<Build>, String> {
    conn.query_row(
        "SELECT id, name, note, motherboard_id, created_at, updated_at
         FROM hardware_builds WHERE id = ?1",
        params![id],
        |row| {
            Ok(Build {
                id: row.get(0)?,
                name: row.get(1)?,
                note: row.get(2)?,
                motherboard_id: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        },
    )
    .optional()
    .map_err(|e| format!("读取装机单失败: {e}"))
}

fn load_build_items(conn: &Connection, build_id: i64) -> Result<Vec<BuildItem>, String> {
    let mut stmt = conn
        .prepare(&format!(
            "SELECT {}, i.id
             FROM hardware_build_items i
             JOIN hardware_components c ON c.id = i.component_id
             WHERE i.build_id = ?1
             ORDER BY i.id ASC",
            COMPONENT_COLUMNS_QUALIFIED
        ))
        .map_err(|e| format!("读取装机单部件失败: {e}"))?;
    let rows = stmt
        .query_map(params![build_id], |row| {
            let component = component_from_row(row)?;
            let item_id: i64 = row.get(10)?;
            Ok(BuildItem {
                id: item_id,
                component,
            })
        })
        .map_err(|e| format!("读取装机单部件失败: {e}"))?;
    let mut items = Vec::new();
    for row in rows {
        items.push(row.map_err(|e| format!("读取装机单部件失败: {e}"))?);
    }
    Ok(items)
}

// ==================== 槽位与搭配校验 ====================

fn build_slots(motherboard: &Component, items: &[Component]) -> Vec<SlotInfo> {
    let rows = spec_slots(motherboard);
    let case = items.iter().find(|c| c.component_type == "case");

    let dimm_limit = slot_sum(&rows, |name| {
        matches!(slot_family(name), Some("ddr4") | Some("ddr5"))
    });
    let storage_limit = slot_sum(&rows, |name| {
        matches!(slot_family(name), Some("m2") | Some("sata") | Some("u2"))
    });
    let pcie16_limit = slot_sum(&rows, is_pcie_x16);
    // 风扇位为 0 是明确的「没有风扇位」，与「未声明」区分开
    let fan_limit = case.and_then(|c| spec_i64(c, "fan_slots"));

    let derived: HashMap<&str, Option<i64>> = HashMap::from([
        ("fan", fan_limit),
        ("ram", dimm_limit),
        ("storage", storage_limit),
        ("gpu", pcie16_limit),
    ]);

    COMPONENT_TYPES
        .iter()
        .map(|kind| {
            let limit = derived
                .get(kind)
                .copied()
                .flatten()
                .or_else(|| fixed_slot_limit(kind));
            SlotInfo {
                component_type: (*kind).to_string(),
                label: type_label(kind).to_string(),
                limit,
                unit: type_unit(kind).to_string(),
            }
        })
        .collect()
}

fn build_totals(motherboard: &Component, items: &[Component]) -> BuildTotals {
    let mut totals = BuildTotals {
        price: motherboard.price,
        performance: motherboard.performance,
        power: spec_i64(motherboard, "power").unwrap_or(0),
    };
    for item in items {
        totals.price += item.price;
        totals.performance += item.performance;
        totals.power += spec_i64(item, "power").unwrap_or(0);
    }
    // 避免浮点累加出现 1299.9900000000002 这样的尾数
    totals.price = (totals.price * 100.0).round() / 100.0;
    totals
}

fn push_warning(warnings: &mut Vec<BuildWarning>, level: &str, message: String, category: &str) {
    if warnings.iter().any(|w| w.message == message) {
        return;
    }
    warnings.push(BuildWarning {
        level: level.to_string(),
        message,
        category: category.to_string(),
    });
}

fn notice(warnings: &mut Vec<BuildWarning>, message: String, category: &str) {
    push_warning(warnings, "notice", message, category);
}

fn incompatible(warnings: &mut Vec<BuildWarning>, message: String, category: &str) {
    push_warning(warnings, "incompatible", message, category);
}

fn evaluate(motherboard: &Component, items: &[Component]) -> Vec<BuildWarning> {
    let mut warnings: Vec<BuildWarning> = Vec::new();
    let rows = spec_slots(motherboard);

    let cpus: Vec<&Component> = items.iter().filter(|c| c.component_type == "cpu").collect();
    let coolers: Vec<&Component> = items
        .iter()
        .filter(|c| c.component_type == "cooler")
        .collect();
    let rams: Vec<&Component> = items.iter().filter(|c| c.component_type == "ram").collect();
    let storages: Vec<&Component> = items
        .iter()
        .filter(|c| c.component_type == "storage")
        .collect();
    let gpus: Vec<&Component> = items.iter().filter(|c| c.component_type == "gpu").collect();
    let fans: Vec<&Component> = items.iter().filter(|c| c.component_type == "fan").collect();
    let case = items.iter().find(|c| c.component_type == "case");

    let board_chipset = spec_str(motherboard, "chipset");
    let board_interfaces = spec_list(motherboard, "interfaces");
    let board_gens = memory_generations(motherboard);

    // ---------- CPU ↔ 主板 ----------
    for cpu in &cpus {
        let chipsets = spec_list(cpu, "chipsets");
        match (&board_chipset, chipsets.is_empty()) {
            (None, _) => notice(
                &mut warnings,
                "主板未填写芯片组，无法校验与 CPU 的兼容性".to_string(),
                "motherboard",
            ),
            (Some(_), true) => notice(
                &mut warnings,
                format!("CPU「{}」未填写兼容芯片组，已跳过芯片组校验", cpu.name),
                "cpu",
            ),
            (Some(board_chipset), false) => {
                if !overlaps(&chipsets, &[board_chipset.clone()]) {
                    incompatible(
                        &mut warnings,
                        format!(
                            "CPU「{}」的芯片组（{}）不包含主板芯片组「{}」",
                            cpu.name,
                            chipsets.join(" / "),
                            board_chipset
                        ),
                        "cpu",
                    );
                }
            }
        }

        let cpu_gens = spec_list(cpu, "memory_gen");
        if board_gens.is_empty() {
            notice(
                &mut warnings,
                "主板未声明内存插槽代数（DDR4 / DDR5），无法校验内存代数".to_string(),
                "motherboard",
            );
        } else if cpu_gens.is_empty() {
            notice(
                &mut warnings,
                format!("CPU「{}」未填写内存代数，已跳过校验", cpu.name),
                "cpu",
            );
        } else if !overlaps(&cpu_gens, &board_gens) {
            incompatible(
                &mut warnings,
                format!(
                    "CPU「{}」支持的内存代数（{}）与主板内存插槽（{}）不匹配",
                    cpu.name,
                    cpu_gens.join(" / "),
                    board_gens.join(" / ")
                ),
                "cpu",
            );
        }
    }

    // ---------- 散热器 ↔ CPU ----------
    for cooler in &coolers {
        let mounts = spec_list(cooler, "mounts");
        for cpu in &cpus {
            let sockets = spec_list(cpu, "socket");
            if mounts.is_empty() {
                notice(
                    &mut warnings,
                    format!("散热器「{}」未填写卡扣类型，已跳过插槽匹配", cooler.name),
                    "cooler",
                );
            } else if sockets.is_empty() {
                notice(
                    &mut warnings,
                    format!("CPU「{}」未填写插槽，无法校验散热器扣具", cpu.name),
                    "cpu",
                );
            } else if !overlaps(&mounts, &sockets) {
                incompatible(
                    &mut warnings,
                    format!(
                        "散热器「{}」的扣具（{}）不支持 CPU 插槽（{}）",
                        cooler.name,
                        mounts.join(" / "),
                        sockets.join(" / ")
                    ),
                    "cooler",
                );
            }

            let required = spec_i64(cpu, "min_fan_power");
            let provided = spec_i64(cooler, "fan_power");
            match (required, provided) {
                (None, _) => notice(
                    &mut warnings,
                    format!("CPU「{}」未填写所需最低风力，已跳过风力校验", cpu.name),
                    "cpu",
                ),
                (Some(_), None) => notice(
                    &mut warnings,
                    format!("散热器「{}」未填写风力，已跳过风力校验", cooler.name),
                    "cooler",
                ),
                (Some(required), Some(provided)) if provided < required => incompatible(
                    &mut warnings,
                    format!(
                        "散热器「{}」风力 {} 级，低于 CPU「{}」要求的 {} 级",
                        cooler.name, provided, cpu.name, required
                    ),
                    "cooler",
                ),
                _ => {}
            }
        }
    }

    // ---------- 内存 ↔ 主板 ----------
    let has_dimm_rows = rows.iter().any(|(name, count)| {
        *count > 0 && matches!(slot_family(name), Some("ddr4") | Some("ddr5"))
    });
    for ram in &rams {
        let generation = spec_str(ram, "ram_gen");
        match (&generation, board_gens.is_empty()) {
            (Some(generation), true) => notice(
                &mut warnings,
                format!(
                    "内存「{}」为 {}，但主板未声明内存插槽代数，无法确认兼容性",
                    ram.name, generation
                ),
                "ram",
            ),
            (Some(generation), false) => {
                if !slot_allows_memory_generation(&rows, generation) {
                    incompatible(
                        &mut warnings,
                        format!(
                            "内存「{}」为 {}，与主板内存插槽（{}）不匹配",
                            ram.name,
                            generation,
                            board_gens.join(" / ")
                        ),
                        "ram",
                    );
                }
            }
            (None, _) => notice(
                &mut warnings,
                format!("内存「{}」未填写代数，已跳过校验", ram.name),
                "ram",
            ),
        }
    }
    if !rams.is_empty() {
        match slot_sum(&rows, |name| {
            matches!(slot_family(name), Some("ddr4") | Some("ddr5"))
        }) {
            Some(limit) if rams.len() as i64 > limit => incompatible(
                &mut warnings,
                format!(
                    "内存条数量（{}）超过主板内存插槽数量（{}）",
                    rams.len(),
                    limit
                ),
                "ram",
            ),
            None if has_dimm_rows => {}
            None => notice(
                &mut warnings,
                "主板未声明内存插槽数量，无法校验内存条数".to_string(),
                "motherboard",
            ),
            _ => {}
        }
    }

    // ---------- 外存 ↔ 主板 ----------
    if !storages.is_empty() {
        if board_interfaces.is_empty() {
            notice(
                &mut warnings,
                "主板未填写接口类型，无法校验外存接口".to_string(),
                "motherboard",
            );
        }
        let board_families: Vec<&'static str> = board_interfaces
            .iter()
            .filter_map(|i| storage_family(i))
            .collect();

        let mut counts: HashMap<&'static str, i64> = HashMap::new();
        for storage in &storages {
            let interface = spec_str(storage, "storage_interface");
            let Some(interface) = interface else {
                notice(
                    &mut warnings,
                    format!("外存「{}」未填写接口类型，已跳过校验", storage.name),
                    "storage",
                );
                continue;
            };
            let Some(family) = storage_family(&interface) else {
                notice(
                    &mut warnings,
                    format!(
                        "外存「{}」的接口「{}」无法识别，已跳过校验",
                        storage.name, interface
                    ),
                    "storage",
                );
                continue;
            };
            if !board_interfaces.is_empty() && !board_families.contains(&family) {
                incompatible(
                    &mut warnings,
                    format!(
                        "外存「{}」使用 {}，主板未提供对应接口",
                        storage.name,
                        family_label(family)
                    ),
                    "storage",
                );
            }
            // USB 外接盘不占用主板插槽
            if family != "usb" {
                *counts.entry(family).or_insert(0) += 1;
            }
        }

        for (family, count) in counts {
            let limit = slot_sum(&rows, |name| slot_family(name) == Some(family));
            match limit {
                Some(limit) if count > limit => incompatible(
                    &mut warnings,
                    format!(
                        "{} 外存数量（{}）超过主板 {} 插槽数量（{}）",
                        family_label(family),
                        count,
                        family_label(family),
                        limit
                    ),
                    "storage",
                ),
                None => notice(
                    &mut warnings,
                    format!(
                        "主板未声明 {} 插槽数量，无法校验外存数量",
                        family_label(family)
                    ),
                    "motherboard",
                ),
                _ => {}
            }
        }
    }

    // ---------- 显卡 ↔ 主板 ----------
    if !gpus.is_empty() {
        match slot_sum(&rows, is_pcie_x16) {
            Some(limit) if gpus.len() as i64 > limit => incompatible(
                &mut warnings,
                format!(
                    "显卡数量（{}）超过主板 PCIe x16 插槽数量（{}）",
                    gpus.len(),
                    limit
                ),
                "gpu",
            ),
            None => notice(
                &mut warnings,
                "主板未声明 PCIe x16 插槽数量，无法校验显卡数量".to_string(),
                "motherboard",
            ),
            _ => {}
        }
    }

    // ---------- 电源 ↔ 整机功耗 ----------
    if let Some(psu) = items.iter().find(|c| c.component_type == "psu") {
        match spec_i64(psu, "wattage") {
            None => notice(
                &mut warnings,
                format!("电源「{}」未填写瓦数，无法校验整机功耗", psu.name),
                "psu",
            ),
            Some(wattage) => {
                let total_power = build_totals(motherboard, items).power;
                if total_power > wattage {
                    incompatible(
                        &mut warnings,
                        format!(
                            "整机估算功耗 {} W，超过电源「{}」额定 {} W",
                            total_power, psu.name, wattage
                        ),
                        "psu",
                    );
                }
            }
        }
    }

    // ---------- 主板 ↔ 机箱 ----------
    if let Some(case) = case {
        let board_size = spec_str(motherboard, "form_factor");
        let supported = spec_list(case, "case_form_factors");
        let case_max = supported.iter().filter_map(|s| board_tier(s)).max();
        match (board_size.as_deref().and_then(board_tier), case_max) {
            (None, _) => notice(
                &mut warnings,
                "主板未填写尺寸，无法校验与机箱的兼容性".to_string(),
                "motherboard",
            ),
            (_, None) => notice(
                &mut warnings,
                format!("机箱「{}」未填写可容纳尺寸，无法校验主板尺寸", case.name),
                "case",
            ),
            (Some(board_tier), Some(case_max)) if board_tier > case_max => incompatible(
                &mut warnings,
                format!(
                    "主板尺寸「{}」无法装入机箱「{}」（最高支持 {}）",
                    board_size.clone().unwrap_or_default(),
                    case.name,
                    supported.join(" / ")
                ),
                "case",
            ),
            _ => {}
        }

        if !fans.is_empty() {
            match spec_i64(case, "fan_slots") {
                Some(limit) if fans.len() as i64 > limit => incompatible(
                    &mut warnings,
                    format!("机箱风扇数量（{}）超过机箱风扇位（{}）", fans.len(), limit),
                    "fan",
                ),
                None => notice(
                    &mut warnings,
                    format!("机箱「{}」未填写风扇位数量，无法校验风扇数量", case.name),
                    "case",
                ),
                _ => {}
            }
        }
    } else if !fans.is_empty() {
        notice(
            &mut warnings,
            "装机单尚未添加机箱，无法确定风扇位上限".to_string(),
            "case",
        );
    }

    warnings
}

fn get_detail(conn: &Connection, id: i64) -> Result<BuildDetail, String> {
    let build = get_build(conn, id)?.ok_or_else(|| "未找到该装机单".to_string())?;
    let motherboard = get_component(conn, build.motherboard_id)?
        .ok_or_else(|| "装机单的主板已被删除，请更换主板".to_string())?;
    let items = load_build_items(conn, id)?;
    let components: Vec<Component> = items.iter().map(|item| item.component.clone()).collect();
    let slots = build_slots(&motherboard, &components);
    let warnings = evaluate(&motherboard, &components);
    let totals = build_totals(&motherboard, &components);

    Ok(BuildDetail {
        build,
        motherboard,
        items,
        slots,
        warnings,
        totals,
    })
}

fn summarize(conn: &Connection, build: &Build) -> Result<BuildSummary, String> {
    let detail = get_detail(conn, build.id)?;
    let warning_count = detail.warnings.len() as i64;
    let incompatible_count = detail
        .warnings
        .iter()
        .filter(|w| w.level == "incompatible")
        .count() as i64;

    Ok(BuildSummary {
        id: detail.build.id,
        name: detail.build.name.clone(),
        note: detail.build.note.clone(),
        motherboard_id: detail.build.motherboard_id,
        motherboard_name: detail.motherboard.name.clone(),
        item_count: detail.items.len() as i64,
        total_price: detail.totals.price,
        total_performance: detail.totals.performance,
        total_power: detail.totals.power,
        warning_count,
        incompatible_count,
        created_at: detail.build.created_at.clone(),
        updated_at: detail.build.updated_at.clone(),
    })
}

// ==================== 入参校验 ====================

fn normalize_component_input(mut input: ComponentInput) -> Result<ComponentInput, String> {
    input.name = input.name.trim().to_string();
    if input.name.is_empty() {
        return Err("部件名称不能为空".to_string());
    }
    if !COMPONENT_TYPES.contains(&input.component_type.as_str()) {
        return Err("未知的部件类型".to_string());
    }
    if !(0..=10).contains(&input.performance) {
        return Err("性能评分需要在 0-10 之间".to_string());
    }
    if !input.price.is_finite() || input.price < 0.0 {
        return Err("价格需要是不小于 0 的数字".to_string());
    }
    // 金额保留两位小数，避免浮点误差越积越多
    input.price = (input.price * 100.0).round() / 100.0;
    input.brand = input.brand.trim().to_string();
    input.note = input.note.trim().to_string();
    if !input.specs.is_object() {
        input.specs = json!({});
    }
    Ok(input)
}

fn normalize_build_input(conn: &Connection, mut input: BuildInput) -> Result<BuildInput, String> {
    input.name = input.name.trim().to_string();
    if input.name.is_empty() {
        return Err("装机单名称不能为空".to_string());
    }
    input.note = input.note.trim().to_string();
    let motherboard =
        get_component(conn, input.motherboard_id)?.ok_or_else(|| "所选主板不存在".to_string())?;
    if motherboard.component_type != "motherboard" {
        return Err("装机单的第一项必须是主板".to_string());
    }
    Ok(input)
}

// ==================== 命令：部件库 ====================

/// 列出部件；可按类型与关键字过滤（关键字匹配名称 / 品牌 / 备注）
#[command]
pub async fn list_hardware_components(
    state: State<'_, HardwareLabDbState>,
    type_filter: Option<String>,
    keyword: Option<String>,
) -> Result<Vec<Component>, String> {
    let conn = state
        .conn
        .lock()
        .map_err(|e| format!("数据库加锁失败: {e}"))?;

    let mut stmt = conn
        .prepare(&format!(
            "SELECT {} FROM hardware_components
             ORDER BY type ASC, updated_at DESC, id DESC",
            COMPONENT_COLUMNS
        ))
        .map_err(|e| format!("读取部件失败: {e}"))?;
    let rows = stmt
        .query_map([], component_from_row)
        .map_err(|e| format!("读取部件失败: {e}"))?;

    let mut components = Vec::new();
    for row in rows {
        components.push(row.map_err(|e| format!("读取部件失败: {e}"))?);
    }

    if let Some(kind) = type_filter
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        components.retain(|c| c.component_type == kind);
    }
    if let Some(keyword) = keyword.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let keyword = keyword.to_lowercase();
        components.retain(|c| {
            c.name.to_lowercase().contains(&keyword)
                || c.brand.to_lowercase().contains(&keyword)
                || c.note.to_lowercase().contains(&keyword)
        });
    }

    Ok(components)
}

/// 新建部件
#[command]
pub async fn create_hardware_component(
    state: State<'_, HardwareLabDbState>,
    input: ComponentInput,
) -> Result<Component, String> {
    let input = normalize_component_input(input)?;
    let specs = serde_json::to_string(&input.specs).map_err(|e| format!("条件格式错误: {e}"))?;
    let now = now_str();

    let conn = state
        .conn
        .lock()
        .map_err(|e| format!("数据库加锁失败: {e}"))?;

    conn.execute(
        "INSERT INTO hardware_components
            (name, brand, type, performance, price, note, specs, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            input.name,
            input.brand,
            input.component_type,
            input.performance,
            input.price,
            input.note,
            specs,
            now,
            now
        ],
    )
    .map_err(|e| format!("保存部件失败: {e}"))?;

    let id = conn.last_insert_rowid();
    get_component(&conn, id)?.ok_or_else(|| "保存后读取部件失败".to_string())
}

/// 更新部件
#[command]
pub async fn update_hardware_component(
    state: State<'_, HardwareLabDbState>,
    input: ComponentInput,
) -> Result<Component, String> {
    let id = input.id.ok_or_else(|| "缺少部件 ID".to_string())?;
    let input = normalize_component_input(input)?;
    let specs = serde_json::to_string(&input.specs).map_err(|e| format!("条件格式错误: {e}"))?;
    let now = now_str();

    let conn = state
        .conn
        .lock()
        .map_err(|e| format!("数据库加锁失败: {e}"))?;

    // 被装机单当作主板使用的部件不能改成其他类型，否则装机单会失去主板
    let used_as_board: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM hardware_builds WHERE motherboard_id = ?1",
            params![id],
            |row| row.get(0),
        )
        .map_err(|e| format!("检查主板引用失败: {e}"))?;
    if used_as_board > 0 && input.component_type != "motherboard" {
        return Err("该部件正被装机单作为主板使用，不能改为其他类型".to_string());
    }

    let affected = conn
        .execute(
            "UPDATE hardware_components
             SET name = ?1, brand = ?2, type = ?3, performance = ?4, price = ?5,
                 note = ?6, specs = ?7, updated_at = ?8
             WHERE id = ?9",
            params![
                input.name,
                input.brand,
                input.component_type,
                input.performance,
                input.price,
                input.note,
                specs,
                now,
                id
            ],
        )
        .map_err(|e| format!("更新部件失败: {e}"))?;

    if affected == 0 {
        return Err("未找到该部件".to_string());
    }

    get_component(&conn, id)?.ok_or_else(|| "更新后读取部件失败".to_string())
}

/// 删除部件；被装机单使用时拒绝删除，避免装机单出现空洞
#[command]
pub async fn delete_hardware_component(
    state: State<'_, HardwareLabDbState>,
    id: i64,
) -> Result<(), String> {
    let conn = state
        .conn
        .lock()
        .map_err(|e| format!("数据库加锁失败: {e}"))?;

    let used_as_item: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM hardware_build_items WHERE component_id = ?1",
            params![id],
            |row| row.get(0),
        )
        .map_err(|e| format!("检查部件引用失败: {e}"))?;
    let used_as_board: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM hardware_builds WHERE motherboard_id = ?1",
            params![id],
            |row| row.get(0),
        )
        .map_err(|e| format!("检查主板引用失败: {e}"))?;

    let used = used_as_item + used_as_board;
    if used > 0 {
        return Err(format!(
            "该部件正被 {} 张装机单使用，请先在装机单中移除或更换",
            used
        ));
    }

    let affected = conn
        .execute("DELETE FROM hardware_components WHERE id = ?1", params![id])
        .map_err(|e| format!("删除部件失败: {e}"))?;
    if affected == 0 {
        return Err("未找到该部件".to_string());
    }
    Ok(())
}

// ==================== 命令：装机单 ====================

#[command]
pub async fn list_hardware_builds(
    state: State<'_, HardwareLabDbState>,
) -> Result<Vec<BuildSummary>, String> {
    let conn = state
        .conn
        .lock()
        .map_err(|e| format!("数据库加锁失败: {e}"))?;

    let mut stmt = conn
        .prepare(
            "SELECT id, name, note, motherboard_id, created_at, updated_at
             FROM hardware_builds ORDER BY updated_at DESC, id DESC",
        )
        .map_err(|e| format!("读取装机单失败: {e}"))?;
    let rows = stmt
        .query_map([], |row| {
            Ok(Build {
                id: row.get(0)?,
                name: row.get(1)?,
                note: row.get(2)?,
                motherboard_id: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })
        .map_err(|e| format!("读取装机单失败: {e}"))?;

    let mut builds = Vec::new();
    for row in rows {
        builds.push(row.map_err(|e| format!("读取装机单失败: {e}"))?);
    }

    let mut summaries = Vec::new();
    for build in &builds {
        summaries.push(summarize(&conn, build)?);
    }
    Ok(summaries)
}

#[command]
pub async fn get_hardware_build(
    state: State<'_, HardwareLabDbState>,
    id: i64,
) -> Result<BuildDetail, String> {
    let conn = state
        .conn
        .lock()
        .map_err(|e| format!("数据库加锁失败: {e}"))?;
    get_detail(&conn, id)
}

#[command]
pub async fn create_hardware_build(
    state: State<'_, HardwareLabDbState>,
    input: BuildInput,
) -> Result<BuildDetail, String> {
    let conn = state
        .conn
        .lock()
        .map_err(|e| format!("数据库加锁失败: {e}"))?;
    let input = normalize_build_input(&conn, input)?;
    let now = now_str();

    conn.execute(
        "INSERT INTO hardware_builds (name, note, motherboard_id, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![input.name, input.note, input.motherboard_id, now, now],
    )
    .map_err(|e| format!("创建装机单失败: {e}"))?;

    let id = conn.last_insert_rowid();
    get_detail(&conn, id)
}

#[command]
pub async fn update_hardware_build(
    state: State<'_, HardwareLabDbState>,
    input: BuildInput,
) -> Result<BuildDetail, String> {
    let id = input.id.ok_or_else(|| "缺少装机单 ID".to_string())?;
    let conn = state
        .conn
        .lock()
        .map_err(|e| format!("数据库加锁失败: {e}"))?;
    let input = normalize_build_input(&conn, input)?;

    let affected = conn
        .execute(
            "UPDATE hardware_builds
             SET name = ?1, note = ?2, motherboard_id = ?3, updated_at = ?4
             WHERE id = ?5",
            params![input.name, input.note, input.motherboard_id, now_str(), id],
        )
        .map_err(|e| format!("更新装机单失败: {e}"))?;
    if affected == 0 {
        return Err("未找到该装机单".to_string());
    }
    get_detail(&conn, id)
}

#[command]
pub async fn delete_hardware_build(
    state: State<'_, HardwareLabDbState>,
    id: i64,
) -> Result<(), String> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|e| format!("数据库加锁失败: {e}"))?;

    let tx = conn
        .transaction()
        .map_err(|e| format!("删除装机单失败: {e}"))?;
    tx.execute(
        "DELETE FROM hardware_build_items WHERE build_id = ?1",
        params![id],
    )
    .map_err(|e| format!("删除装机单部件失败: {e}"))?;
    let affected = tx
        .execute("DELETE FROM hardware_builds WHERE id = ?1", params![id])
        .map_err(|e| format!("删除装机单失败: {e}"))?;
    if affected == 0 {
        return Err("未找到该装机单".to_string());
    }
    tx.commit().map_err(|e| format!("删除装机单失败: {e}"))?;
    Ok(())
}

/// 向装机单添加一个部件；同一部件可以重复添加，只受槽位上限约束
#[command]
pub async fn add_hardware_build_item(
    state: State<'_, HardwareLabDbState>,
    build_id: i64,
    component_id: i64,
) -> Result<BuildDetail, String> {
    let conn = state
        .conn
        .lock()
        .map_err(|e| format!("数据库加锁失败: {e}"))?;

    let detail = get_detail(&conn, build_id)?;
    let component =
        get_component(&conn, component_id)?.ok_or_else(|| "所选部件不存在".to_string())?;

    if component.component_type == "motherboard" {
        return Err("主板请在「编辑装机单」中更换".to_string());
    }

    let slot = detail
        .slots
        .iter()
        .find(|s| s.component_type == component.component_type)
        .ok_or_else(|| "未知的部件类型".to_string())?;
    let used = detail
        .items
        .iter()
        .filter(|item| item.component.component_type == component.component_type)
        .count() as i64;
    if let Some(limit) = slot.limit {
        if used >= limit {
            return Err(format!("「{}」槽位已满（{}/{}）", slot.label, used, limit));
        }
    }

    // 外存还要按接口细分校验：M.2 与外存条数、SATA 与 SATA 口数
    if component.component_type == "storage" {
        if let Some(interface) = spec_str(&component, "storage_interface") {
            if let Some(family) = storage_family(&interface) {
                if family != "usb" {
                    let rows = spec_slots(&detail.motherboard);
                    let family_limit = slot_sum(&rows, |name| slot_family(name) == Some(family));
                    if let Some(limit) = family_limit {
                        let family_used = detail
                            .items
                            .iter()
                            .filter(|item| item.component.component_type == "storage")
                            .filter(|item| {
                                spec_str(&item.component, "storage_interface")
                                    .as_deref()
                                    .and_then(storage_family)
                                    == Some(family)
                            })
                            .count() as i64;
                        if family_used >= limit {
                            return Err(format!(
                                "主板 {} 插槽已满（{}/{}）",
                                family_label(family),
                                family_used,
                                limit
                            ));
                        }
                    }
                }
            }
        }
    }

    conn.execute(
        "INSERT INTO hardware_build_items (build_id, component_id, created_at)
         VALUES (?1, ?2, ?3)",
        params![build_id, component_id, now_str()],
    )
    .map_err(|e| format!("添加部件失败: {e}"))?;

    conn.execute(
        "UPDATE hardware_builds SET updated_at = ?1 WHERE id = ?2",
        params![now_str(), build_id],
    )
    .map_err(|e| format!("更新装机单失败: {e}"))?;

    get_detail(&conn, build_id)
}

#[command]
pub async fn remove_hardware_build_item(
    state: State<'_, HardwareLabDbState>,
    build_id: i64,
    item_id: i64,
) -> Result<BuildDetail, String> {
    let conn = state
        .conn
        .lock()
        .map_err(|e| format!("数据库加锁失败: {e}"))?;

    let affected = conn
        .execute(
            "DELETE FROM hardware_build_items WHERE build_id = ?1 AND id = ?2",
            params![build_id, item_id],
        )
        .map_err(|e| format!("移除部件失败: {e}"))?;
    if affected == 0 {
        return Err("装机单中没有该部件".to_string());
    }

    conn.execute(
        "UPDATE hardware_builds SET updated_at = ?1 WHERE id = ?2",
        params![now_str(), build_id],
    )
    .map_err(|e| format!("更新装机单失败: {e}"))?;

    get_detail(&conn, build_id)
}
