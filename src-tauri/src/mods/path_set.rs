/* @Edit time: 2025.5.25
@Desc: edit save path for database
*/

use crate::mods::typing;
use std::path::PathBuf;

pub fn get_dev_data_dir() -> Result<PathBuf, Box<dyn std::error::Error>> {
    let mut dir = std::env::current_exe()?;
    dir.pop(); // 移除可执行文件名，得到上级目录（通常是 target/debug/）
    dir.push("data");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

pub fn get_prod_data_dir_typing() -> PathBuf {
    let dir = typing::get_app_data_dir();
    std::fs::create_dir_all(&dir).expect("Failed to create app data dir");
    dir
}

pub fn get_prod_data_dir_sidebar() -> PathBuf {
    std::env::temp_dir()
}

/// 频道模块遗留的目录函数；个人媒体与录屏仍在使用（与引用名句共用应用数据目录）
pub fn get_prod_data_dir_channel() -> PathBuf {
    let dir = typing::get_app_data_dir();
    std::fs::create_dir_all(&dir).expect("Failed to create app data dir");
    dir
}

/// 个人媒体模块的数据目录（图片文件与索引库都放这里）
#[allow(dead_code)]
pub fn get_prod_data_dir_image() -> PathBuf {
    let dir = typing::get_app_data_dir();
    std::fs::create_dir_all(&dir).expect("Failed to create app data dir");
    dir
}

/// 硬件实验室的数据目录（部件库与装机单共用一个库）
pub fn get_prod_data_dir_hardware() -> PathBuf {
    let dir = typing::get_app_data_dir();
    std::fs::create_dir_all(&dir).expect("Failed to create app data dir");
    dir
}
