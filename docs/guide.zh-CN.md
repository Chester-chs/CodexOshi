# CodexOshi 使用指南

[English](guide.md) | [中文](guide.zh-CN.md) · [CodexOshi](../README.md)

## 功能

- **额度管理**显示剩余百分比、倒计时和本机时区的重置日期与时刻。最后一分钟按秒倒计时。到点后等待新读数，窄条上的状态圆点可悬停查看。CodexOshi 只显示重置卡次数，不会使用重置卡。
- **按时间查看 token**：24 小时按小时分为 24 柱，7 天和 30 天按每天一柱展示，同时提供所选总量与精确数值。当前小时／当天尚未结束。
- **一张立绘即可使用**：直接上传、切换角色、去除简单背景，并在本机预览中调整取景。旧版多态角色仍可使用。
- **点击互动**时，按下立绘会轻轻压扁，松开回弹。点击人物播放音效并显示第一句，点击气泡切换下一句。拖动或取消时不会播放音效。内置台词随界面语言切换，自定义文字原样保留。
- **立绘尺寸调节**：高度与宽度放在一起，都有滑杆和可输入的数字；「恢复默认」恢复高度 280、自动宽度和居中取景。进度条位于人物下方。
- **跟随窗口**：点击额度条齿轮旁的图钉即可切换固定，亮起表示已固定。固定时人物位于右下角，与窗口右侧和底部保持 24 px 间距。Windows 上只有与输入框重叠时才上移避让，空间足够后回到右下角；缩小 Codex 窗口时，人物与额度条一起等比缩小，仅显示额度条时也会缩小。固定开关只控制位置，切换时不会改变当前大小。宽度调节会实际改变立绘宽度，同时保持人物比例。关闭固定后可拖动，移过窗口中线时人物会朝内翻转。
- **统一设置卡片**：点击进度条旁的齿轮，查看额度管理、token 用量、角色、外观选择。卡片可调节大小，点击空白处关闭；每次重新打开都回到「额度管理」，并自动开启键盘操作。
- **仅显示额度条**：在「CodexOshi 设置 → 角色」中开启，可暂时收起立绘，为较窄的 Codex 窗口腾出空间。额度条和设置齿轮仍可使用，关闭后恢复立绘。
- **配色与语言**：七套双配色、自定义底色和强调色，支持简体中文／English，设置保存在本机。
- **一键更新**：每 6 小时自动检查新版本。发现新版后，在 CodexOshi 设置中点「一键更新」，自动下载、安装并重启 CodexOshi，保留角色与设置。
- **点击音效**：默认使用「星光双音」。在「CodexOshi 设置 → 角色 → 点击音效」可试听、上传自己的声音，音量可调为 0–100%；切回默认音效时会保留上传文件。支持 WAV / MP3 / OGG / M4A / FLAC，最长 30 秒、最大 10 MiB；文件和选择均保存在本机。
- **可见开关**：在设置卡片内关闭挂件后，Codex 窗口内保留小开关，方便再次开启。

## 设置卡片快捷键

每次打开设置卡片都会自动开启键盘操作。标题栏的键盘图标可临时关闭或重新开启本次键盘操作。

| 键位 | 作用 |
| --- | --- |
| `Tab` / `Shift+Tab` | 移动到下一个／上一个控件。 |
| 在顶部页签按 `←` / `→` | 切换「额度管理」「token 用量」「角色」「外观选择」。 |
| 在顶部页签按 `Home` / `End` | 跳到第一个／最后一个页签。 |
| `Enter` / `Space` | 操作当前聚焦的按钮或开关。 |
| 在卡片缩放手柄上按方向键 | 每次调整卡片尺寸 20 px。 |
| `Esc` | 键盘操作开启时收起设置卡片。 |

## 效果预览

以下是 CodexOshi 英文界面的截图，额度和 token 用量为合成示例；原创 Q 版人物**由 GPT 生成**，仅供 README 演示，不会作为默认角色安装。

| 原创透明 Q 版示例 | 桌面挂件 |
| --- | --- |
| <img src="images/demo-chibi.png" width="180" alt="原创透明 Q 版人物示例"> | <img src="images/codi-companion.png" width="230" alt="透明 Q 版人物与额度条"> |

| 额度管理 | 30 天 token 图 | 外观配色 |
| --- | --- | --- |
| <img src="images/codi-quota.png" width="300" alt="灰蓝配色的额度管理页面"> | <img src="images/codi-token-30-days.png" width="300" alt="每天一柱的 30 天 token 图"> | <img src="images/codi-appearance.png" width="300" alt="外观主题与清晰的选中状态"> |

## 运行要求

- Windows x64，系统自带 Windows PowerShell 5.1 与 .NET Framework C# 编译器。
- 已安装并登录 Codex 桌面应用，安装程序可找到其 CLI。
- 初次安装需要联网：安装包自带一份 Node.js 24，并下载 Electron。不会修改系统级 Node 安装或 PATH。
- 账户额度读取和版本检查需要联网，无需另外填写 API Key。

Windows 安装包无需 MSVC 或额外的 C# SDK。[实验性 macOS 版本](../README.macOS.zh-CN.txt) 需手动安装和更新。暂不支持 Linux。

**使用完整 Windows 安装包不必单独安装 Git 或 Node.js。** 如果电脑已有带 npm 的 Node.js 24+ 和 Git，也可以选择更小的 ZIP 安装包，直接复用现有工具。

## 安装

### 方法一：下载安装包（推荐）

1. 安装并登录 Codex 桌面版。
2. 到 [最新版本发布页](https://github.com/Chester-chs/CodexOshi/releases/latest) 下载 **CodexOshi-Setup-*-win-x64.exe**，双击运行。安装包目前没有代码签名，Windows 可能要求你确认信任下载文件；首次安装会下载 Electron，可能需要几分钟。
3. 完全退出并重新打开 Codex，再新建一个聊天。CodexOshi 会显示在右下方，点进度条旁的齿轮即可设置。

安装包会把自带的 Node.js 放在 CodexOshi 数据目录，注册 Codex 插件、启动挂件，并默认设置为登录 Windows 后自动运行。如果已经装过 CodexOshi，请在 **CodexOshi 设置 → 额度管理 → 检查更新 → 一键更新**，安装包不会覆盖已有源码文件。

### 方法二：已有 Node.js 24 和 Git，使用轻量安装包

1. 从[最新版本发布页](https://github.com/Chester-chs/CodexOshi/releases/latest)下载 **CodexOshi-Node24-Git-*.zip**，先解压。
2. 双击 **Install-CodexOshi.cmd**。脚本会检查工具、克隆指定发布版本、校验对应提交，然后运行 CodexOshi 安装脚本。过程中仍需联网下载 Electron。
3. 完全退出并重新打开 Codex，新建聊天。

请将 ZIP 中的全部文件解压到同一目录。下载中断或卸载后，可重新运行最新版 EXE 或 ZIP 安装包。安装器会核对已有安装，保留角色、设置和本地源码改动。若目录无法识别或另一次更新尚在运行，安装器会停止。若提示文件被占用，请完全退出 Codex 后重试。

### 方法三：让 Codex 帮你安装

在 Codex 桌面版新建一个本机聊天，把下面这段话发给它：

```text
请帮我在这台 Windows 电脑上安装 CodexOshi：https://github.com/Chester-chs/CodexOshi。
从 GitHub Releases 下载最新的 CodexOshi-Setup-*-win-x64.exe，并用 SHA256SUMS.txt 校验 SHA-256。
运行安装包。如果 CodexOshi 已安装，请改用设置中的「一键更新」，保留我的本地修改、角色和设置。
安装后确认 CodexOshi 能在 Codex 中显示，并告诉我如何使用可见开关。如果需要重启 Codex，请提醒我自行重启。
```

### 方法四：开发者从源码安装

1. 安装并登录 Codex 桌面版。没有 **Node.js 24+** 和 **Git** 的话，先安装这两个工具。
2. 打开 Windows 开始菜单，搜索 **PowerShell** 并打开，复制运行下面几行：

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\plugins" | Out-Null
git clone https://github.com/Chester-chs/CodexOshi.git "$env:USERPROFILE\plugins\codex-quota-widget"
Set-Location "$env:USERPROFILE\plugins\codex-quota-widget"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\install.ps1
```

3. 等安装完成后，完全退出并重新打开 Codex，再新建一个聊天。CodexOshi 应出现在右下角。

请使用上面的目录，源码安装脚本会检查路径。Git 只负责克隆源码；也可以用 GitHub 的 **Code → Download ZIP**，解压到同一个目录。已安装 CodexOshi 时请从设置页更新，不要在现有目录上重复克隆。

安装后默认随 Windows 登录启动。不需要自启，可在安装命令末尾加 `-NoStartup`；加 `-NoStart` 则不立即启动。之后更新 MCP 服务，也需要重新打开 Codex 并新建聊天。

## 更新

打开 **CodexOshi 设置 → 额度管理**，向下找到 **更新**。可以手动「检查更新」，也可以用「自动检查」开关控制后台版本检查。CodexOshi 开启且 Codex 窗口可见时，每 6 小时自动检查；发现新版时可显示静默通知和齿轮旁的小圆点。

![CodexOshi 设置中的一键更新（版本号为测试示例）](images/updates-0.3.8-zh.png)

- **版本**：点「检查更新」，发现新版后点「一键更新」即可。CodexOshi 会先下载并准备好新版本，再自动重启。准备失败时继续运行当前版本；安装失败时尝试恢复原版。立绘、对话、配色和位置都会保留。公开仓库更新无需 Git 或 GitHub 登录。不会重启 Codex；MCP 服务的更新在下次重启 Codex 后生效。
- **更新存储**：新版本和恢复备份保存在本机 CodexOshi 数据目录，源码文件夹保持原样。维护者发布新版时需提高 `package.json` 和 `package-lock.json` 中的应用版本号；插件注册版本单独管理。
- **提醒**：每个新版本只提醒一次，去重记录在重启后保留。

## 在 Codex 中开启与关闭

1. 点击进度条旁的齿轮打开设置。
2. 点击**设置卡片顶部的 CodexOshi 开关**关闭挂件。立绘、进度条、对话和设置卡片隐藏，同时暂停新的额度读取与 token 索引；已经发出的额度请求可能仍会完成。
3. Codex 窗口右下角保留一个**小 CodexOshi 开关**，点击即可重新开启，恢复原尺寸和位置。

开关状态会保存，重启后仍沿用。这是 CodexOshi 在 Codex 窗口内提供的控件，不是在 Codex 原生设置页添加控件。× 只关闭设置卡片；Codex 插件列表的开关单独控制 MCP 服务。

![关闭挂件后保留的小开关](images/codi-switch-off.png)

## Windows 停止、启动与卸载

一键更新后，原源码目录可能仍保留旧脚本。请从[最新发布页](https://github.com/Chester-chs/CodexOshi/releases/latest)下载 **Source code (zip)**，解压后在含有 `package.json` 的目录打开 PowerShell。请使用安装时的 Windows 账号和 `CODEX_HOME`，只运行所需的命令。

```powershell
# 停止监控，保留角色和设置
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\stop.ps1
```

重新启动时，调用原安装目录中的启动脚本。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\plugins\codex-quota-widget\scripts\start.ps1"
```

如需卸载，请完全退出 Codex，在刚解压的新版目录中运行以下命令。脚本核验安装信息后移除插件注册和登录任务，保留本地角色、设置与源码。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1
```

## 使用方法

1. 打开 Codex，CodexOshi 跟随其客户区；宿主不可用或最小化时隐藏。
2. 点击立绘显示对话，点击齿轮打开设置卡片。
3. 在「角色」中点击「上传立绘」，无需先新建。高度与宽度可直接输入数字，无效值不会替换最后有效设置。
4. 拖动处理后的预览可调整显示位置；调整立绘尺寸时，打开的设置卡片保持稳定。
5. 在同一页编辑两段对话。`{重置时间}` 只替换为时长，例如 `3天21小时`，前后的语句由你填写。预设仍可编辑，保存后生效。
6. 在「外观选择」中选择主题，或自定义底色与强调色。文字与选中态采用调整后的对比色，保持可读。

额度阈值保持不变：大于 20% 为正常色，大于 10% 且不超过 20% 为橙色，不超过 10% 为红色。立绘不随额度变化。

## 数据与隐私

- **不启动模型任务**：额度读取限制为固定额度 HTTP GET、本机 `auth.json` 与 `sessions/**/*.jsonl`，以及 app-server 的 `initialize`／`account/rateLimits/read`。不生成补全、不启动 agent turn，因此不会因挂件读取而消耗模型额度。
- **更新联网**：读取固定的公开 GitHub 仓库；点击「一键更新」后下载仓库更新包，依赖变化时下载所需运行环境。不会向这些地址发送 Codex 令牌、对话或立绘，也无需 GitHub 登录。
- **图片仅在本机**：按内容校验 PNG、JPEG、WebP、GIF、BMP，单文件最多 10 MiB、单边最多 4096 像素；不支持 HEIC。上传入口只复制本机原图，替换保留此前副本，没有图片上传到网络的入口。
- **旧角色兼容**：明确选择的单张立绘优先；否则按 `ready > tired > low > exhausted` 选择第一张可用图。读取不删除旧图、不改写旧设置。
- **Token 统计**覆盖本机现存的 `.jsonl` 和 `.jsonl.zst` 会话。同名的原始文件和压缩副本只计算一次。首次重建索引可能需要一些时间。文件无法读取、损坏或超过处理上限时，会显示“部分覆盖”。统计不含已删除会话和其他电脑上的数据。
- **后台活动**在 Windows 上会随 Codex 切换。最小化或切到其他应用时暂停新额度请求和索引，返回后继续。在途请求可能完成。
- **额度时效**：读取失败保留可用数据，并标出更新年龄或状态。重置时间到达不会自行伪造已恢复额度；重置卡数据不可用时保持未知。
- **本机存储**：数据位于 `<CODEX_HOME>\codex-quota-widget`；未设置 `CODEX_HOME` 时为 `%USERPROFILE%\.codex\codex-quota-widget`。源码、插件缓存和用户数据分离；认证令牌不写入挂件诊断文件。

请只上传你有权使用的素材。README 的[GPT 生成 Q 版示例图](images/demo-chibi.png)仅供介绍，不会作为默认角色安装；仓库和安装包都不分发用户的立绘。

## 验证与技术说明

```powershell
Set-Location "$env:USERPROFILE\plugins\codex-quota-widget"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\verify.ps1 -Native
```

自动检查覆盖形状上限、异常形状 1×1 回退、持久化、迁移和额度／token 读取策略。隐藏 Electron 测试验证渲染与控件。真实桌面输入、点击后的焦点恢复时序及跨 DPI 行为需要另做现场检查，自动测试通过不代表这些项目已完成。

挂件只为可见区域设置窗口形状，形状外输入交给 Codex。普通点击延后恢复宿主焦点，编辑输入框时临时保留焦点。自由拖动的事件处理不写盘：松手保存，拖动超过三秒后通过计时器保存检查点。设置卡片和固定的人物都与窗口右侧保留 24 px 间距。不自动定位各内部栏的滚动条。

详细记录：[固定开关状态](pin-switch-verification.md)、[默认音效与尺寸修复](default-sound-and-dimensions-verification.md)、[右下角固定与尺寸控件](resident-docking-width-verification.md)、[可见开关](codi-switch-verification.md)、[拖动性能](drag-performance-verification.md)、[界面与 token 图表](ui-redesign-verification.md)、[图片格式](character-formats-verification.md)。较早的阶段记录描述的是当时实现。

安装与数据目录请使用上面列出的路径。`v1.0` 标签是早期回退快照，不是插件清单中的版本号。

## 贡献者

- [@dennis940](https://github.com/dennis940) — 贡献了实验性 macOS 源码移植，包括启动脚本、原生窗口观察程序和平台兼容调整（[PR #1](https://github.com/Chester-chs/CodexOshi/pull/1)）。安装方式与验收范围见 [macOS 使用说明](../README.macOS.zh-CN.txt)；原生交互仍待真机验证。

## 许可证

[MIT](../LICENSE)。第三方代码及内置字体许可见 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。
