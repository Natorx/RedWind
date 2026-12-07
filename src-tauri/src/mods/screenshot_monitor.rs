// src-tauri/src/mods/screenshot_monitor.rs
// 全局 PrintScreen 检测。
//
// 用 GetAsyncKeyState 轮询 VK_SNAPSHOT，不依赖页面生命周期：
// 无论当前在哪个模块、窗口是否在前台，都能检测到 PrintScreen。
// - 开启检测 + 自动保存：等待系统把截图放进剪贴板后直接存图
// - 开启检测 + 非自动：聚焦主窗口并通知前端弹窗询问

use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};

use crate::mods::clipboard_image::{
    capture_clipboard_to_db, load_screenshot_settings, ImageDbState,
};

#[derive(Clone, serde::Serialize)]
struct AutoSaveEvent {
    state: &'static str,
    ok: bool,
}

#[cfg(target_os = "windows")]
pub fn start(app: AppHandle) {
    thread::spawn(move || {
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_SNAPSHOT};

        let mut was_down = false;
        loop {
            let down = unsafe { GetAsyncKeyState(VK_SNAPSHOT.0 as i32) } < 0;
            if down && !was_down {
                on_print_screen(app.clone());
            }
            was_down = down;
            thread::sleep(Duration::from_millis(40));
        }
    });
}

#[cfg(not(target_os = "windows"))]
pub fn start(_app: AppHandle) {}

fn on_print_screen(app: AppHandle) {
    let settings = {
        let state = app.state::<ImageDbState>();
        let Ok(conn) = state.conn.lock() else {
            return;
        };
        load_screenshot_settings(&conn).unwrap_or_default()
    };

    if !settings.enabled {
        return;
    }

    if settings.auto_save {
        // PrintScreen 触发后系统才把截图写入剪贴板，稍等再读。
        let _ = app.emit(
            "screenshot://auto-save",
            AutoSaveEvent {
                state: "saving",
                ok: true,
            },
        );
        thread::sleep(Duration::from_millis(350));
        let state = app.state::<ImageDbState>();
        let saved = capture_clipboard_to_db(state.inner());
        let ok = saved.is_ok();
        if ok {
            let _ = app.emit("images://changed", ());
        } else {
            eprintln!(
                "screenshot auto save failed: {}",
                saved.err().unwrap_or_default()
            );
        }
        let _ = app.emit(
            "screenshot://auto-save",
            AutoSaveEvent { state: "done", ok },
        );
        return;
    }

    // 非自动保存：把 Redwind 带到前台，由全局弹窗询问是否保存。
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    let _ = app.emit("screenshot://detected", ());
}
