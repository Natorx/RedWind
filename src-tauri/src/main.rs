// src-tauri/src/main.rs
// 在非调试构建时，隐藏 Windows 控制台窗口
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod mods;
use std::sync::Mutex;
use sysinfo::System;

fn main() {
    dotenv::dotenv().ok();
    let db_state = mods::sidebar::init_db_state();
    let typing_db_state = mods::typing::init_typing_db_state();
    let image_db_state = mods::clipboard_image::init_image_db_state();
    let p2p_state = mods::p2p_chat::P2PState::new();
    let serial_state = mods::serial::SerialState::new();
    let release_state = mods::release::ReleaseState::default();
    let release_db_state = mods::release::init_release_db_state();
    let hardware_lab_db_state = mods::hardware_lab::init_hardware_lab_db_state();
    let recording_state = mods::screen_recording::RecordingState::default();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(mods::hardinfo::AppState {
            sys: Mutex::new(System::new_all()),
        })
        .manage(mods::node_server::ServerState::default())
        .manage(db_state)
        .manage(p2p_state)
        .manage(typing_db_state)
        .manage(image_db_state)
        .manage(serial_state)
        .manage(release_state)
        .manage(release_db_state)
        .manage(hardware_lab_db_state)
        .manage(recording_state)
        .invoke_handler(tauri::generate_handler![
            // Open模块
            mods::open::open_path,
            mods::open::open_url,
            // 硬件信息
            mods::hardinfo::get_hardware_info,
            mods::hardinfo::get_process,
            mods::hardinfo::kill_process,
            // 侧边栏相关
            mods::sidebar::get_sidebar_items,
            mods::sidebar::update_sidebar_item,
            mods::sidebar::add_sidebar_item,
            mods::sidebar::delete_sidebar_item,
            mods::sidebar::update_sidebar_items_order,
            // 打字练习 - Quotes
            mods::typing::get_all_quotes,
            mods::typing::add_quote,
            mods::typing::update_quote,
            mods::typing::delete_quote,
            // 百度翻译（划词翻译）
            mods::translate::translate_text,
            mods::translate::translate_config_status,
            // Node子进程
            mods::node_server::get_server_status,
            mods::node_server::start_server,
            mods::node_server::stop_server,
            // Windows Audio
            mods::win_audio_control::get_all_audio_sessions_cmd,
            mods::win_audio_control::get_system_volume_cmd,
            mods::win_audio_control::set_system_volume_cmd,
            mods::win_audio_control::get_system_mute_cmd,
            mods::win_audio_control::set_system_mute_cmd,
            mods::win_audio_control::set_app_volume_cmd,
            mods::win_audio_control::set_app_mute_cmd,
            mods::win_audio_control::start_system_volume_listener_cmd,
            mods::win_audio_control::stop_system_volume_listener_cmd,
            // printer
            mods::printer::print_text,
            mods::printer::test_connection,
            mods::printer::health_check,
            // p2p_chat
            mods::p2p_chat::p2p_status,
            mods::p2p_chat::send_p2p,
            mods::p2p_chat::stop_p2p,
            mods::p2p_chat::start_p2p,
            // 单片机调试 - ESP32 串口
            mods::serial::serial_list_ports,
            mods::serial::serial_connect,
            mods::serial::serial_disconnect,
            mods::serial::serial_status,
            mods::serial::serial_write,
            mods::serial::serial_read_logs,
            mods::serial::serial_clear_logs,
            mods::serial::serial_reset,
            mods::serial::serial_set_signals,
            // 个人媒体
            mods::clipboard_image::capture_clipboard_image,
            mods::clipboard_image::list_images,
            mods::clipboard_image::update_image_title,
            mods::clipboard_image::delete_image,
            mods::clipboard_image::delete_images,
            mods::clipboard_image::clear_images,
            mods::clipboard_image::image_stats,
            mods::clipboard_image::images_directory,
            // 个人媒体 - 传输目标
            mods::clipboard_image::list_ssh_hosts,
            mods::clipboard_image::save_ssh_host,
            mods::clipboard_image::delete_ssh_host,
            mods::clipboard_image::test_ssh_host,
            mods::clipboard_image::ensure_remote_dir,
            mods::clipboard_image::transfer_images,
            // 个人媒体 - 屏幕录制
            mods::screen_recording::list_displays,
            mods::screen_recording::start_screen_recording,
            mods::screen_recording::stop_screen_recording,
            mods::screen_recording::recording_status,
            mods::screen_recording::recording_directory,
            // 版本发布
            mods::release::scan_project,
            mods::release::apply_version,
            mods::release::run_build,
            mods::release::cancel_build,
            mods::release::extract_artifacts,
            mods::release::git_commit,
            mods::release::git_push,
            mods::release::git_status,
            mods::release::list_subdirs,
            // 版本发布 - 配置保存与导入
            mods::release::save_release_config,
            mods::release::list_release_configs,
            mods::release::delete_release_config,
            // 磁盘测试
            mods::drives::list_drives,
            mods::drives::list_dir,
            // 硬件实验室 - 部件库
            mods::hardware_lab::list_hardware_components,
            mods::hardware_lab::create_hardware_component,
            mods::hardware_lab::update_hardware_component,
            mods::hardware_lab::delete_hardware_component,
            // 硬件实验室 - 装机单
            mods::hardware_lab::list_hardware_builds,
            mods::hardware_lab::get_hardware_build,
            mods::hardware_lab::create_hardware_build,
            mods::hardware_lab::update_hardware_build,
            mods::hardware_lab::delete_hardware_build,
            mods::hardware_lab::add_hardware_build_item,
            mods::hardware_lab::remove_hardware_build_item,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
