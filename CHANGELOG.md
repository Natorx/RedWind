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
