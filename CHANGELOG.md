### 0.7.15（2026-12-07）
1. new: 用户设置新增数据导入 / 导出，将数据目录全部 `.db` 打包为 zip；导入自动备份并在重启后替换
2. new: 个人媒体新增全局 PrintScreen 截图检测，支持检测开关与自动保存
3. new: 检测到截图且未自动保存时，Redwind 自动带到前台并弹窗询问是否保存
4. new: 自动保存时右上角显示「截图自动保存中」，失败时提示保存失败
5. new: 已保存图片卡片新增复制到剪贴板按钮
6. fix: 图片复制改为后台线程解码与写剪贴板，修复点击后界面不跟手
7. perf: 截图保存、数据 zip、录屏停止、硬件信息刷新、项目扫描 / git / 产物提取等重任务移出主线程
8. new: 截图保存后自动刷新个人媒体图库

### 0.7.14（2026-12-06）
1. change: 「升级构建」四个主步骤的启用勾选框移到左侧步骤卡片右侧
2. change: 删除右侧步骤卡片的大标题、编号、图标和勾选框，右侧只保留具体内容
3. new: 新增可选步骤「执行新版本安装」，默认关闭，排在 github 推送之后
4. new: 安装包路径可留空，自动使用提取目录中最新的 exe / msi；也可手动选择
5. new: 未启用「构建项目 + 提取产物」时，安装步骤要求手动选择安装包，避免误装旧版本
6. new: 安装程序以独立进程启动，不阻塞升级构建流程

### 0.7.13（2026-12-06）
1. change: 「开发调试」更名为「升级构建」，侧栏、README、页面文案同步
2. new: 构建子进程结束后发送 Windows 系统通知：成功为「升级构建已完成」，失败为「升级构建失败」
3. change: 引入 tauri-plugin-notification 2.4.0，保持与 Tauri 2.10 兼容

### 0.7.12（2026-12-06）
1. new: 用户设置新增「壁纸设置」，支持图片 / 视频壁纸并持久化
2. change: 全局壁纸层与页面透明背景，壁纸可见且保留暗色遮罩保证可读性
3. new: 已选择壁纸时，设置抽屉和壁纸预览右上角的 ✕ 可恢复默认背景
4. new: 任务栏已打开的模块持久化，重启后保留
5. new: 右键任务栏 Item 可置顶 / 取消置顶，置顶项排在最前并显示置顶图标
6. new: 右键任务栏 Item 可关闭；关闭当前模块时自动切换到剩余任务或首页

### 0.7.9（2026-12-06）
1. new: 「开发调试」新增独立构建进度窗口，实时显示构建状态、命令、耗时与日志，可取消构建
2. change: 构建改为 Rust 后台持久任务，切换页面不再中断；回到开发调试页自动恢复运行状态与日志
3. change: 「版本发布」模块更名为「开发调试」
4. change: 任务栏改为左侧「所有模块」气泡（4 列、滚轮）与系统设置按钮，首页收进气泡
5. change: 硬件实验室模块改为左侧导航 + 右侧内容
6. change: 磁盘测试模块下线，代码归档至 deprecated/
7. change: 打字练习更名为「引用名句」
8. new: 硬件实验室装机单支持同一部件重复加入（如多条内存），每条独立移除
9. new: 装机单新增「预览」，重复部件按「内存1 / 内存2」分卡展示型号与单价，底部显示总价
10. change: 装机单详情改为左侧配置、右侧搭配校验与评分
11. fix: 未选中按钮透出 WebView 默认白底的问题，统一按钮透明背景
12. change: 清理未使用的 Rust 模块（p2p_chat / node_server / sidebar）及依赖，Cargo.lock 显著缩小
13. change: 旧侧栏 / 悬浮球代码归档至 deprecated/

### 0.7.5
1. new: 「硬件实验室」模块：部件库 + 装机单 + 搭配校验，数据存入本地 SQLite（hardware_lab.db）
2. add: 部件库支持 12 类部件（CPU / 散热器 / 风扇 / 内存 / 外存 / 显卡 / 电源 / 主板 / 机箱 / 显示器 / 鼠标 / 键盘），提供名称、品牌、性能、价格、备注及按类型的搭配条件
3. add: 装机单先选主板，按主板的「插槽数量和类型」推导内存 / 外存 / 显卡 / 风扇的槽位上限，同类部件可放多个
4. add: 搭配校验分「不兼容」「提示」两级，覆盖 CPU-主板、散热器-CPU、内存-主板、外存-主板、显卡数量、电源瓦数与整机功耗、主板-机箱、风扇-机箱
5. add: 电源部件参数（瓦数、80 PLUS 认证、尺寸 ATX / SFX / SFX-L、全模组 / 非全模组）
6. add: 显卡补充显存容量、显存类型与外接供电接口
7. change: 部件价格由 0-10 评分改为具体金额（元，支持两位小数），装机单汇总显示总价
8. add: 常用搭配条件提供固定选项（主板尺寸、插槽、芯片组、接口、80 PLUS 等），并支持自由输入
9. fix: 适配 pnpm 12 的安装脚本审批，避免 pnpm install 因 @swc/core / bcrypt / esbuild 报错
10. change: 打字练习重构为 Quotes：去掉段落与跟打，输入 Quote 回车调用百度翻译，译文可编辑后保存，列表管理已保存的 Quotes（旧段落自动迁移）
11. change: 取消「频道」模块，代码移至 deprecated/，截图移至 assets/history/，UI 不再展示
12. change: Quotes 交互调整：移除翻译按钮，输入后按 Enter 打开右侧译文抽屉，译文框内 Enter 直接保存；已保存列表改为右上角按钮 + 右侧抽屉

### 0.7.4
1. rename: 「图片暂存」模块改名为「个人媒体」
2. 「文件传输」面板改为手风琴，可展开 / 收起，标题栏显示主机数量
3. new: 屏幕录制面板（开始 / 结束录屏，结束后显示保存位置，可一键打开存储路径）
4. new: 多显示器支持，可选择只录某一块屏幕，或将全部屏幕合并录制
5. fix: 结束录屏时 ffmpeg 无法正常收尾，导致 mp4 缺少 moov 索引而无法播放
6. fix: 结束录屏需等待 15 秒超时，现改为向 ffmpeg 发送 q 正常退出（约 0.3 秒）
7. add: 录屏成功后校验 moov 索引，未正常收尾的残缺文件自动清理
8. add: 内置 ffmpeg 并随安装包分发，无需用户自行安装

### 0.4.6
1. design and add Task module into server
2. Task page
3. fix: the save function in API page
4. delete todo list
5. better chat page
6. global chat page
7. better QRCode page
8. more subscribe component

### 0.4.5
1. dialog component
2. "server subscribe page"
3. use zustand to replace context
4. try to use pipe between agent and rust/ts, but failed

### 0.4.4
1. better module config page
2. better docs page
3. start to "task page"

### 0.4.3
1. feature: Account(include server and client)
2. Auth
3. Post page and Dashboard welcome words
4. delete AI chat(use Deepseek Agent)
5. unused: chart page
6. better sidebar style
7. better module config
8. personalization page

### 0.4.2
1. delete "Process manager" module
2. develop dashboard module
3. add CHANGELOG.md
4. delete "WASM" page
5. "README.md" in English version
6. Better API Request page
7. more comprehensive README and TODO
