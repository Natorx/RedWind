/* src-tauri/src/mods/screen_recording.rs
description: 「个人媒体」模块 —— 屏幕录制

实现：调用系统 ffmpeg 的 gdigrab 采集器录整块屏幕（只录画面，不录系统声）。
  输出  ffmpeg -f gdigrab -framerate 30 -i desktop -c:v libx264 -pix_fmt yuv420p <file>
  文件  <data_dir>/recordings/屏幕录制_<时间戳>.mp4

设计要点：
  - start 拉起 ffmpeg 子进程，把句柄存进 RecordingState；stop 让它正常收尾。
  - 结束不能直接 kill：强杀会让 mp4 缺少 moov 索引而打不开。
    正确做法是往 ffmpeg 的 stdin 写一个 'q'（等价于终端里按 q），
    它会立刻停止采集并写完索引再退出。
    ⚠️ 不要用「关闭 stdin」代替：ffmpeg 在 Windows 上读到 EOF 不会停，
    会一直录到被强杀，产出只有 mdat 没有 moov 的坏文件。
  - ffmpeg 位置按优先级查找：应用自带 bin/ → 环境变量 REDWIND_FFMPEG → PATH → 常见安装目录。
*/

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Child, Stdio};
use std::sync::Mutex;
use std::time::Instant;
use tauri::{AppHandle, Manager, State};

use crate::mods::path_set;

/// 录制状态：保存正在运行的 ffmpeg 句柄及其元信息
#[derive(Default)]
pub struct RecordingState {
    pub inner: Mutex<Option<ActiveRecording>>,
}

pub struct ActiveRecording {
    pub child: Child,
    pub path: PathBuf,
    /// 开始时间，用于计算时长
    pub started: Instant,
}

/// 一块显示器
///
/// gdigrab 本身不支持 `-i display:N` 这类按显示器选择，只认
/// `desktop`（整块桌面）或 `hwnd`。所以要单独录某块屏，只能
/// 用 -offset_x/-offset_y/-video_size 圈出该屏在虚拟桌面中的矩形。
#[derive(Debug, Serialize, Clone)]
pub struct DisplayInfo {
    /// 0 起编号，供前端选择和回传
    pub index: u32,
    /// 显示器名称，如 \\.\DISPLAY1
    pub name: String,
    /// 虚拟桌面左上角坐标（左侧显示器可能是负数）
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    /// 是否为主显示器
    pub primary: bool,
}

/// 一次录制结束后的结果，交回前端展示
#[derive(Debug, Serialize, Clone)]
pub struct StopResult {
    /// 是否有可用文件
    pub ok: bool,
    /// 视频文件绝对路径
    pub path: String,
    /// 文件名（不含目录）
    pub file_name: String,
    /// 所在文件夹，供「打开存储路径」使用
    pub dir: String,
    /// 文件字节数
    pub bytes: u64,
    /// 录制时长（秒）
    pub duration_secs: u64,
    /// ffmpeg 的报错摘要，成功时为空
    pub error: String,
}

/// 录制目录：<data_dir>/recordings
pub fn recordings_dir() -> PathBuf {
    let dir = app_data_dir().join("recordings");
    std::fs::create_dir_all(&dir).ok();
    dir
}

fn app_data_dir() -> PathBuf {
    let dev_mode = std::env::var("dev_mode")
        .map(|v| v.eq_ignore_ascii_case("true"))
        .unwrap_or(false);

    if dev_mode {
        path_set::get_dev_data_dir().unwrap_or_else(|_| std::env::temp_dir())
    } else {
        path_set::get_prod_data_dir_channel()
    }
}

/// 查找 ffmpeg 可执行文件
///
/// 1. 应用自带：<exe 所在目录>/bin/ffmpeg.exe
///    （开发时即 src-tauri/bin/ffmpeg.exe，打包后随 _up_/bin 一起分发）
/// 2. 环境变量 REDWIND_FFMPEG（可指向任意路径的 ffmpeg.exe）
/// 3. PATH 中的 ffmpeg
/// 4. 几个常见安装位置
///
/// 之所以把自带路径放第一位：多数机器（包括开发机）并没有装 ffmpeg，
/// 依赖 PATH 会让「开始录屏」直接失败。
fn find_ffmpeg() -> Result<String, String> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    // 1) 随应用分发
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("bin").join("ffmpeg.exe"));
            candidates.push(dir.join("ffmpeg.exe"));
        }
    }
    // 开发模式下 current_exe 在 target/debug/，也顺带看一下仓库内的位置
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("bin")
            .join("ffmpeg.exe"),
    );

    for c in &candidates {
        if c.is_file() {
            return Ok(c.to_string_lossy().to_string());
        }
    }

    // 2) 显式指定的路径
    if let Ok(p) = std::env::var("REDWIND_FFMPEG") {
        let p = p.trim().to_string();
        if !p.is_empty() && Path::new(&p).is_file() {
            return Ok(p);
        }
    }

    // 3) PATH 里能直接找到就先试它
    let probe = crate::mods::release::hidden_command("ffmpeg")
        .arg("-version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
    if probe.map(|s| s.success()).unwrap_or(false) {
        return Ok("ffmpeg".to_string());
    }

    // 4) 常见安装位置兜底
    let home = std::env::var("USERPROFILE").unwrap_or_default();
    candidates = vec![
        PathBuf::from(r"C:\ffmpeg\bin\ffmpeg.exe"),
        PathBuf::from(r"C:\Program Files\ffmpeg\bin\ffmpeg.exe"),
    ];
    if !home.is_empty() {
        candidates.push(PathBuf::from(&home).join(r"scoop\shims\ffmpeg.exe"));
        candidates.push(PathBuf::from(&home).join(r"scoop\apps\ffmpeg\current\bin\ffmpeg.exe"));
        candidates
            .push(PathBuf::from(&home).join(r"AppData\Local\Microsoft\WinGet\Links\ffmpeg.exe"));
        // winget 安装的包目录带版本号，扫一遍 Packages
        let pkgs = PathBuf::from(&home).join(r"AppData\Local\Microsoft\WinGet\Packages");
        if let Ok(entries) = std::fs::read_dir(&pkgs) {
            for e in entries.flatten() {
                let name = e.file_name().to_string_lossy().to_ascii_lowercase();
                if name.contains("ffmpeg") || name.contains("gyan") {
                    let exe = e.path().join(r"bin\ffmpeg.exe");
                    if exe.is_file() {
                        candidates.push(exe);
                    }
                }
            }
        }
    }

    for c in candidates {
        if c.is_file() {
            return Ok(c.to_string_lossy().to_string());
        }
    }

    Err("未找到 ffmpeg。请把 ffmpeg.exe 放到应用的 bin 目录，\
或设置环境变量 REDWIND_FFMPEG 指向它"
        .to_string())
}

/* ==================== 显示器枚举 ==================== */

#[cfg(target_os = "windows")]
mod displays {
    use super::DisplayInfo;
    use windows::core::BOOL;
    use windows::Win32::Foundation::{LPARAM, RECT};
    use windows::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO,
    };

    /// 枚举所有显示器，按虚拟桌面内从左到右的顺序编号（前端展示更直观）
    pub fn list() -> Vec<DisplayInfo> {
        unsafe extern "system" fn enum_proc(
            monitor: HMONITOR,
            _hdc: HDC,
            _rect: *mut RECT,
            lparam: LPARAM,
        ) -> BOOL {
            unsafe {
                let list = &mut *(lparam.0 as *mut Vec<DisplayInfo>);

                let mut info = MONITORINFO {
                    cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                    ..Default::default()
                };

                if GetMonitorInfoW(monitor, &mut info).as_bool() {
                    let r = info.rcMonitor;
                    list.push(DisplayInfo {
                        index: 0, // 排序后再统一编号
                        name: format!("显示器 {}", list.len() + 1),
                        x: r.left,
                        y: r.top,
                        width: (r.right - r.left) as u32,
                        height: (r.bottom - r.top) as u32,
                        primary: (info.dwFlags & 1) != 0, // MONITORINFOF_PRIMARY
                    });
                }
                BOOL(1)
            }
        }

        let mut list: Vec<DisplayInfo> = Vec::new();
        unsafe {
            let _ = EnumDisplayMonitors(
                None,
                None,
                Some(enum_proc),
                LPARAM(&mut list as *mut _ as isize),
            );
        }

        // 按左上角坐标从左到右排序，保证编号稳定
        list.sort_by_key(|d| (d.x, d.y));
        for (i, d) in list.iter_mut().enumerate() {
            d.index = i as u32;
            // 主屏额外标注，方便用户认出来
            if d.primary {
                d.name = format!("显示器 {}（主屏）", i + 1);
            }
        }
        list
    }
}

#[cfg(not(target_os = "windows"))]
mod displays {
    use super::DisplayInfo;
    pub fn list() -> Vec<DisplayInfo> {
        Vec::new()
    }
}

/// 列出所有显示器，供前端「选择屏幕」下拉使用
#[tauri::command]
pub fn list_displays() -> Result<Vec<DisplayInfo>, String> {
    Ok(displays::list())
}

/* ==================== 命令 ==================== */

/// 开始录屏。
///
/// `display_index` 为 None 时录整块桌面（多屏会被拼成一张宽画布）；
/// 传具体编号则只录那一块显示器。
///
/// 已在录制中会直接报错，避免拉起第二个 ffmpeg。
#[tauri::command]
pub fn start_screen_recording(
    state: State<'_, RecordingState>,
    display_index: Option<u32>,
) -> Result<String, String> {
    {
        let guard = state.inner.lock().map_err(|e| e.to_string())?;
        if guard.is_some() {
            return Err("已经在录制中".to_string());
        }
    }

    let ffmpeg = find_ffmpeg()?;

    // 解析目标区域：选屏时必须拿到该屏的坐标，拿不到就报错而不是悄悄录全屏
    let target = match display_index {
        None => None,
        Some(idx) => {
            let list = displays::list();
            let d = list
                .iter()
                .find(|d| d.index == idx)
                .ok_or_else(|| format!("找不到编号为 {} 的显示器", idx))?;
            Some((d.x, d.y, d.width, d.height))
        }
    };

    let dir = recordings_dir();
    let stamp = chrono::Local::now().format("%Y%m%d_%H%M%S");
    // 文件名带上屏幕信息，事后一眼能看出录的哪块屏
    let suffix = match (target, display_index) {
        (Some(_), Some(i)) => format!("_屏幕{}", i + 1),
        _ => String::new(),
    };
    let file = dir.join(format!("屏幕录制{}_{}.mp4", suffix, stamp));

    let mut cmd = crate::mods::release::hidden_command(&ffmpeg);
    cmd.args([
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "gdigrab",
        "-framerate",
        "30",
    ]);

    // 选屏：用偏移 + 尺寸圈出目标显示器（gdigrab 支持负偏移）
    if let Some((x, y, w, h)) = target {
        cmd.args([
            "-offset_x",
            &x.to_string(),
            "-offset_y",
            &y.to_string(),
            "-video_size",
            &format!("{}x{}", w, h),
        ]);
    }

    cmd.args([
        "-i", "desktop", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
    ])
    .arg(&file)
    // stdin 留成管道：stop 时写入 'q' 即可让 ffmpeg 正常收尾
    .stdin(Stdio::piped())
    .stdout(Stdio::null())
    .stderr(Stdio::piped());

    let child = cmd
        .spawn()
        .map_err(|e| format!("启动 ffmpeg 失败：{}", e))?;

    let path_str = file.to_string_lossy().to_string();

    {
        let mut guard = state.inner.lock().map_err(|e| e.to_string())?;
        *guard = Some(ActiveRecording {
            child,
            path: file,
            started: Instant::now(),
        });
    }

    Ok(path_str)
}

/// 结束录屏：通知 ffmpeg 收尾，等待封装完成后返回文件信息
#[tauri::command]
pub async fn stop_screen_recording(app: AppHandle) -> Result<StopResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<RecordingState>();
        stop_screen_recording_blocking(state.inner())
    })
    .await
    .map_err(|e| format!("结束录屏任务失败：{e}"))?
}

fn stop_screen_recording_blocking(state: &RecordingState) -> Result<StopResult, String> {
    // 先把句柄摘出来，释放锁，避免等待期间一直占着锁
    let active = {
        let mut guard = state.inner.lock().map_err(|e| e.to_string())?;
        guard.take()
    };

    let mut active = match active {
        Some(a) => a,
        None => return Err("当前没有在录制".to_string()),
    };

    let duration_secs = active.started.elapsed().as_secs();

    // 关键：向 ffmpeg 的 stdin 写入 'q'，等价于在交互终端里按 q。
    // 它会立刻停止采集并把 moov 索引写完再退出（实测约 400ms）。
    // 注意不能用「关闭 stdin」来收尾：ffmpeg 在 Windows 上读到 EOF 并不会停止，
    // 而是一直录到你强杀它，结果就是只有 mdat 没有 moov —— 文件完全打不开。
    if let Some(mut stdin) = active.child.stdin.take() {
        use std::io::Write;
        let _ = stdin.write_all(b"q");
        let _ = stdin.flush();
    }

    // 等它自己写完文件尾；正常 ~0.4s，给 8 秒余量
    let exited = wait_exit(&mut active.child, 8_000);

    if !exited {
        // 兜底强杀；此时文件可能不完整，下面会检查 moov
        let _ = active.child.kill();
        let _ = active.child.wait();
    }

    // 读取 ffmpeg 的错误输出，成功时一般是空的
    let mut error = String::new();
    if let Some(mut stderr) = active.child.stderr.take() {
        use std::io::Read;
        let mut buf = String::new();
        let _ = stderr.read_to_string(&mut buf);
        error = buf.trim().to_string();
    }

    let exists = active.path.exists();
    let bytes = std::fs::metadata(&active.path)
        .map(|m| m.len())
        .unwrap_or(0);

    // 文件存在、有内容，且确实写入了 moov 索引才算成功。
    // 只看大小会漏掉「有数据但没索引」这种打不开的半成品。
    let has_moov = exists && file_has_moov(&active.path);
    let ok = exists && bytes > 1024 && has_moov;

    let file_name = active
        .path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    let dir = recordings_dir().to_string_lossy().to_string();

    if !ok {
        // 没有产出就清理空文件，避免出现打不开的 0 字节视频
        if exists {
            let _ = std::fs::remove_file(&active.path);
        }
        if error.is_empty() {
            error = if !exists || bytes <= 1024 {
                "录制时间太短或未捕获到画面".to_string()
            } else {
                "视频未正常收尾（缺少索引），已删除该文件".to_string()
            };
        }
    }

    Ok(StopResult {
        ok,
        path: active.path.to_string_lossy().to_string(),
        file_name,
        dir,
        bytes,
        duration_secs,
        error,
    })
}

/// 检查 mp4 是否包含 moov 索引（有索引才能被播放器识别时长并拖动）
///
/// 只扫描文件头部一小段：ffmpeg 收尾时会把 moov 放在末尾（除非用了 faststart），
/// 所以末尾也要看。这里读头尾各 64KB 做关键字判断，足够可靠且很快。
fn file_has_moov(path: &Path) -> bool {
    use std::io::{Read, Seek, SeekFrom};

    let mut file = match std::fs::File::open(path) {
        Ok(f) => f,
        Err(_) => return false,
    };
    let len = match file.metadata() {
        Ok(m) => m.len(),
        Err(_) => return false,
    };

    const CHUNK: u64 = 64 * 1024;
    let mut buf = Vec::new();

    // 文件头
    let head_len = len.min(CHUNK);
    if file.read(&mut buf).unwrap_or(0) > 0 && buf.windows(4).any(|w| w == b"moov") {
        return true;
    }

    // 文件尾（ffmpeg 默认把 moov 写在这里）
    if len > head_len {
        buf.clear();
        let tail_start = len.saturating_sub(CHUNK);
        if file.seek(SeekFrom::Start(tail_start)).is_ok()
            && file.read_to_end(&mut buf).is_ok()
            && buf.windows(4).any(|w| w == b"moov")
        {
            return true;
        }
    }

    false
}

/// 轮询等待子进程退出，返回是否在超时内退出
fn wait_exit(child: &mut Child, timeout_ms: u64) -> bool {
    let step = std::time::Duration::from_millis(50);
    let deadline = std::time::Duration::from_millis(timeout_ms);
    let start = Instant::now();

    loop {
        match child.try_wait() {
            Ok(Some(_)) => return true,
            // 查不到状态时不再等，交给调用方兜底
            Err(_) => return true,
            Ok(None) => {}
        }
        if start.elapsed() >= deadline {
            return false;
        }
        std::thread::sleep(step);
    }
}

/// 返回当前是否在录制，以及（在录制时）已进行多少秒
#[tauri::command]
pub fn recording_status(state: State<'_, RecordingState>) -> Result<(bool, u64), String> {
    let guard = state.inner.lock().map_err(|e| e.to_string())?;
    match guard.as_ref() {
        Some(a) => Ok((true, a.started.elapsed().as_secs())),
        None => Ok((false, 0)),
    }
}

/// 录屏文件存放目录
#[tauri::command]
pub fn recording_directory() -> Result<String, String> {
    Ok(recordings_dir().to_string_lossy().to_string())
}
