# Deprecated modules

这里存放已下线的模块代码。它们**不再参与编译**，也不会在侧栏或首页出现。
代码保留原路径结构，方便需要时恢复。

## 频道（Channel）

- 前端：`client/pages/Channel.tsx`
- 后端：`src-tauri/src/mods/channel.rs`
- 截图：`assets/history/cannel.png`
- 数据：本地 `channel.db` 不会被删除或读取；个人媒体 / 录屏仍共用同一数据目录。

### 恢复方式

1. 把两个文件移回原位置：
   - `client/pages/Channel.tsx`
   - `src-tauri/src/mods/channel.rs`
2. 在 `src-tauri/src/mods.rs` 加回 `pub mod channel;`
3. 在 `src-tauri/src/main.rs` 恢复：
   - `let channel_db_state = mods::channel::init_channel_db_state();`
   - `.manage(channel_db_state)`
   - 7 个命令：`get_channels` / `add_channel` / `update_channel` /
     `delete_channel` / `add_channel_video` / `update_channel_video` /
     `delete_channel_video`
4. 在 `client/config/contentMap.config.tsx` 恢复页面映射，
   在 `client/config/sidebar.config.ts` 恢复侧栏项（原 order 为 2）。
5. 从 `REMOVED_MODULE_IDS` 中移除 `'channel'`。

## 磁盘测试（Drives）

- 前端：`client/pages/Drives.tsx`
- 后端：`src-tauri/src/mods/drives.rs`
- 恢复方式：
  1. 把两个文件移回原位置。
  2. 在 `src-tauri/src/mods.rs` 加回 `pub mod drives;`
  3. 在 `src-tauri/src/main.rs` 恢复 `mods::drives::list_drives` 与
     `mods::drives::list_dir` 两个命令。
  4. 在 `client/config/contentMap.config.tsx` 恢复页面映射，
     在 `client/config/sidebar.config.ts` 恢复侧栏项（原 order 为 7，
     source 为 `incomplete`）。
  5. 从 `REMOVED_MODULE_IDS` 中移除 `'drives'`。

## 旧侧栏 / 悬浮球（Sidebar / Circle）

- 前端：`client/layout/sidebar.tsx`、`client/layout/circle.tsx`
- 状态：`client/stores/ui.ts`
- 已由底部任务栏取代，不再渲染；保留代码仅供对照。
