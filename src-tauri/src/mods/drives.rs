/* src-tauri/src/mods/drives.rs
description: 「磁盘」测试模块 —— 枚举本机逻辑盘与已映射的网络盘

用途：验证 RedWind 能否读取已映射的 Samba 共享。

实现说明：
  - 网络盘映射信息由 Windows 维护，通过 `net use` 读取最直接可靠，
    也能拿到 UNC 远程路径（这是 std::fs 拿不到的）。
  - 同时用 GetLogicalDrives 枚举全部盘符，确保「未映射的本地盘」
    也不会漏掉。
  - 是否网络盘以 drive_type 判定（DRIVE_REMOTE = 4），不靠盘符猜测。
*/

use serde::{Deserialize, Serialize};

// ==================== 数据结构 ====================

/// 一个逻辑盘
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DriveInfo {
    /// 盘符，如 "S:"
    pub letter: String,
    /// 根路径，如 "S:\\"
    pub root: String,
    /// 卷标 / 共享名
    pub label: String,
    /// 类型：removable / fixed / remote / cdrom / ramdisk / unknown
    pub kind: String,
    /// 是否为网络盘
    pub is_network: bool,
    /// 网络盘的 UNC 远程路径，如 \\192.168.101.6\Documents；本地盘为空
    pub remote: String,
    /// 远程主机（从 remote 解析），本地盘为空
    pub host: String,
    /// 共享名（从 remote 解析），本地盘为空
    pub share: String,
    /// 总容量（字节）；读不到为 0
    pub total_bytes: u64,
    /// 可用容量（字节）
    pub free_bytes: u64,
    /// 文件系统，如 NTFS / CIFS
    pub fs: String,
    /// 映射状态：ok / unavailable / disconnected；本地盘为空
    pub status: String,
}

// ==================== Windows 实现 ====================

#[cfg(windows)]
mod imp {
    use super::DriveInfo;
    use std::process::Command;

    /// 隐藏子进程控制台窗口
    fn hidden(program: &str) -> Command {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let mut c = Command::new(program);
        c.creation_flags(CREATE_NO_WINDOW);
        c
    }

    /// 通过 `net use` 取得「已映射网络盘」的 盘符 -> (UNC, 状态)
    ///
    /// 仅靠 std::fs 无法得知某个盘符对应哪台主机的哪个共享，
    /// 因此这里解析 net use 的输出。
    fn mapped_remotes() -> Vec<(String, String, String)> {
        // (盘符 "S:", UNC, 状态)
        let out = hidden("net").arg("use").output();
        let Ok(o) = out else { return Vec::new() };
        // net use 的输出是本地代码页（中文系统 GBK），
        // 但对我们要解析的部分（盘符、UNC、OK）都是 ASCII，故用 lossy 即可。
        let text = String::from_utf8_lossy(&o.stdout).to_string();

        let mut list = Vec::new();
        for line in text.lines() {
            let t = line.trim();
            // 形如： OK           S:        \\192.168.101.6\Documents Microsoft Windows Network
            // 或：  Unavailable  X:        \\host\share  ...
            if !t.contains("\\\\") || !t.contains(':') {
                continue;
            }
            let cols: Vec<&str> = t.split_whitespace().collect();
            if cols.len() < 3 {
                continue;
            }
            // cols[0] = 状态（OK / Unavailable / Disconnected / 中文状态）
            // 找第一个形如 "X:" 的列作为盘符，其后第一个以 \\ 开头的作为 UNC
            let mut letter = String::new();
            let mut unc = String::new();
            for c in &cols {
                if letter.is_empty()
                    && c.len() == 2
                    && c.ends_with(':')
                    && c.chars()
                        .next()
                        .map(|ch| ch.is_ascii_alphabetic())
                        .unwrap_or(false)
                {
                    letter = c.to_string();
                } else if !unc.is_empty() {
                    // 已取到 UNC，后续是网络类型描述
                } else if c.starts_with("\\\\") {
                    unc = c.to_string();
                }
            }
            if letter.is_empty() || unc.is_empty() {
                continue;
            }
            let status = cols[0].to_string();
            list.push((letter, unc, status));
        }
        list
    }

    /// 从 UNC 中拆出主机与共享名：\\host\share → (host, share)
    fn split_unc(unc: &str) -> (String, String) {
        let body = unc.trim_start_matches('\\');
        let mut it = body.splitn(2, '\\');
        let host = it.next().unwrap_or("").to_string();
        let share = it.next().unwrap_or("").to_string();
        // 共享名可能还带子路径，只取第一段
        let share = share.split('\\').next().unwrap_or("").to_string();
        (host, share)
    }

    /// 用 GetDriveTypeW 判断盘符类型，返回 (类型名, 是否网络盘)
    fn drive_type(letter: char) -> (String, bool) {
        use windows::core::PCWSTR;
        use windows::Win32::Storage::FileSystem::GetDriveTypeW;

        // 需要形如 "S:\\" 的根路径
        let root: Vec<u16> = format!("{}:\\\0", letter).encode_utf16().collect();
        let t = unsafe { GetDriveTypeW(PCWSTR(root.as_ptr())) };
        // 0 未知, 1 无效, 2 可移动, 3 固定, 4 网络, 5 光驱, 6 RAM盘
        match t {
            2 => ("removable".into(), false),
            3 => ("fixed".into(), false),
            4 => ("remote".into(), true),
            5 => ("cdrom".into(), false),
            6 => ("ramdisk".into(), false),
            _ => ("unknown".into(), false),
        }
    }

    /// 取卷标与文件系统
    fn volume_info(root: &str) -> (String, String) {
        use windows::core::PCWSTR;
        use windows::Win32::Storage::FileSystem::GetVolumeInformationW;

        let mut name_buf = [0u16; 261];
        let mut fs_buf = [0u16; 261];
        let root_w: Vec<u16> = format!("{}\0", root).encode_utf16().collect();

        let ok = unsafe {
            GetVolumeInformationW(
                PCWSTR(root_w.as_ptr()),
                Some(&mut name_buf),
                None,
                None,
                None,
                Some(&mut fs_buf),
            )
        };
        if ok.is_err() {
            return (String::new(), String::new());
        }
        let trim = |b: &[u16]| {
            let end = b.iter().position(|&c| c == 0).unwrap_or(b.len());
            String::from_utf16_lossy(&b[..end])
        };
        (trim(&name_buf), trim(&fs_buf))
    }

    /// 用 sysinfo 取容量（项目已依赖，无需新增 fs2）
    ///
    /// 按挂载点匹配。网络盘不可达时 sysinfo 可能拿不到条目，
    /// 此时返回 0 而不是报错——磁盘列表本身仍应展示出来。
    fn capacity(mount: &str) -> (u64, u64, String) {
        let disks = sysinfo::Disks::new_with_refreshed_list();
        for d in disks.list() {
            let mp = d.mount_point().to_string_lossy().to_string();
            // sysinfo 的挂载点写法可能是 "S:\\" 或 "S:"，两种都比对
            let norm = |s: &str| s.trim_end_matches('\\').to_uppercase();
            if norm(&mp) == norm(mount) {
                let fs = d.file_system().to_string_lossy().to_string();
                return (d.total_space(), d.available_space(), fs);
            }
        }
        (0, 0, String::new())
    }

    pub fn list_drives() -> Result<Vec<DriveInfo>, String> {
        use windows::Win32::Storage::FileSystem::GetLogicalDrives;

        let mask = unsafe { GetLogicalDrives() };
        if mask == 0 {
            return Err("无法枚举逻辑驱动器".to_string());
        }

        // 先拿已映射的网络盘（盘符 -> UNC/状态）
        let remotes = mapped_remotes();

        let mut out = Vec::new();
        for i in 0..26u32 {
            if mask & (1 << i) == 0 {
                continue;
            }
            let letter_ch = (b'A' + i as u8) as char;
            let letter = format!("{}:", letter_ch);
            let root = format!("{}:\\", letter_ch);

            let (kind, is_network) = drive_type(letter_ch);
            let (label, mut fs) = volume_info(&root);

            // 容量与文件系统：以 sysinfo 为准（它对 CIFS 的识别更准）
            let (total, free, sys_fs) = capacity(&root);
            if fs.is_empty() {
                fs = sys_fs;
            }

            // 匹配 net use 的记录
            let mut remote = String::new();
            let mut status = String::new();
            let mut share = String::new();
            let mut host = String::new();
            if is_network {
                if let Some((_, unc, st)) = remotes.iter().find(|(l, _, _)| l == &letter) {
                    remote = unc.clone();
                    status = st.clone();
                    let (h, s) = split_unc(unc);
                    host = h;
                    share = s;
                } else {
                    // 是网络盘但 net use 里没有记录（如通过其他方式挂载）
                    status = "unknown".to_string();
                }
            }

            out.push(DriveInfo {
                letter,
                root,
                label,
                kind,
                is_network,
                remote,
                host,
                share,
                total_bytes: total,
                free_bytes: free,
                fs,
                status,
            });
        }

        // 网络盘排前面，其余按盘符
        out.sort_by(|a, b| {
            b.is_network
                .cmp(&a.is_network)
                .then_with(|| a.letter.cmp(&b.letter))
        });
        Ok(out)
    }
}

#[cfg(not(windows))]
mod imp {
    use super::DriveInfo;
    pub fn list_drives() -> Result<Vec<DriveInfo>, String> {
        Err("当前仅支持 Windows 平台枚举磁盘".to_string())
    }
}

/// 列出全部逻辑盘（网络盘在前）
#[tauri::command]
pub fn list_drives() -> Result<Vec<DriveInfo>, String> {
    imp::list_drives()
}

/// 读取指定目录下的条目（用于验证网络盘是否真的可读）
#[derive(Debug, Serialize, Clone)]
pub struct DirEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: String,
}

#[tauri::command]
pub fn list_dir(path: String) -> Result<Vec<DirEntry>, String> {
    let p = std::path::PathBuf::from(&path);
    if !p.is_dir() {
        return Err(format!("目录不存在或不可访问：{}", path));
    }
    let mut out = Vec::new();
    let rd = std::fs::read_dir(&p).map_err(|e| format!("读取失败：{}", e))?;
    for e in rd.flatten() {
        let meta = e.metadata().ok();
        let modified = meta
            .as_ref()
            .and_then(|m| m.modified().ok())
            .map(|t| {
                let d: chrono::DateTime<chrono::Local> = t.into();
                d.format("%Y-%m-%d %H:%M").to_string()
            })
            .unwrap_or_default();
        out.push(DirEntry {
            name: e.file_name().to_string_lossy().to_string(),
            path: e.path().to_string_lossy().to_string(),
            is_dir: meta.as_ref().map(|m| m.is_dir()).unwrap_or(false),
            size: meta.as_ref().map(|m| m.len()).unwrap_or(0),
            modified,
        });
    }
    // 目录在前，各自按名称排序
    out.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.cmp(&b.name)));
    Ok(out)
}
