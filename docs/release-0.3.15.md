# CodexOshi 0.3.15

Press the portrait and it squishes immediately. Release to see it spring back, play your selected sound and show the first line. The quota bar stays put. Click the bubble for the next line. Quick drags now land where you release without triggering dialogue or sound.

- Local token charts now include compressed `.jsonl.zst` sessions and count matching copies once. The first rebuild can take a little longer. Unreadable or over-limit files show partial coverage.
- The quota panel and dialogue share a countdown. The panel shows the reset time in your time zone, including seconds in the final minute. Built-in dialogue follows the interface language.
- Transparent margins no longer push the portrait away from the input box. Unpinning preserves the current size. Switching away pauses new quota reads and indexing.
- Retry an interrupted installation or reinstall without overwriting your checkout. Windows setup and updates handle short paths and npm production mode. A stale update record no longer hides an available update.

**Windows x64** users can update in **Settings → Quota → Check for updates → Update now**. For a new installation or repair, choose the EXE with Node.js included or extract the entire lightweight ZIP if you have Node.js 24+, npm and Git. Both require internet access. The EXE is unsigned. See the [Windows maintenance guide](https://github.com/Chester-chs/CodexOshi/blob/v0.3.15/docs/guide.md#stop-start-or-uninstall-on-windows) before uninstalling an upgraded copy. The experimental macOS port uses manual updates.

**macOS** users can extract `CodexOshi-macOS-Source-0.3.15.zip` and follow the [Mac guide](https://github.com/Chester-chs/CodexOshi/blob/v0.3.15/README.macOS.md). The widget now waits for the first window observation before placing a saved portrait and hides when you switch apps. This experimental build needs Node.js 24+, npm and Xcode Command Line Tools. It is unsigned.

## 中文

按下立绘会立刻轻轻压扁，松开后回弹、播放选定的音效并显示第一句对话。额度条保持原位。点击气泡切换下一句。快速拖动时按松手位置落点，不触发对话或音效。

- 本机 Token 图表纳入压缩会话，同名副本只计一次。首次重建索引可能稍慢，无法读取或超限时会提示“部分覆盖”。
- 设置和气泡共用倒计时，设置页显示本地重置时刻，最后一分钟按秒显示。内置对话跟随界面语言。
- 透明留白不再导致多余避让，取消固定后保持当前大小。切换到其他应用会暂停新的额度读取和索引。
- 安装中断、卸载后可重试，保留已有源码。修复 Windows 短路径和 npm 生产模式下的安装与更新问题，旧更新记录不再隐藏可用的更新。

**Windows x64** 已安装用户可在 **设置 → 额度管理 → 检查更新 → 一键更新** 升级。首次安装或修复可选自带 Node.js 的 EXE，已有 Node.js 24+、npm 和 Git 可选轻量 ZIP，完整解压后运行 `Install-CodexOshi.cmd`。两种安装均需联网，EXE 暂未签名。升级后如需卸载，请使用[新版维护指南](https://github.com/Chester-chs/CodexOshi/blob/v0.3.15/docs/guide.zh-CN.md#windows-停止启动与卸载)中的脚本。

**macOS** 请下载 `CodexOshi-macOS-Source-0.3.15.zip`，解压后按包内的 `README.macOS.zh-CN.txt` 操作。修复启动时副屏位置偏移，切到其他应用时隐藏挂件。实验性源码版需要 Node.js 24+、npm 和 Xcode 命令行工具，未签名，需手动更新。
