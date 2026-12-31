CodexOshi macOS 实验版

安装和启动

1. 准备好 Node.js 24+、npm 和 Xcode 命令行工具，打开 Codex 桌面版并登录。
2. 在 GitHub Releases 下载 CodexOshi-macOS-Source-*.zip，解压后在该目录打开终端。
3. 依次运行下面两条命令。安装时需要联网下载 Electron。

sh scripts/install-macos.sh
sh scripts/start-macos.sh

切回 Codex 即可看到挂件。第一次显示占位角色，点击齿轮可以上传立绘。
之后也能通过 Start-CodexOshi.command 启动。保持终端打开，按 Control-C 停止。

窗口跟随

在「系统设置 → 隐私与安全性 → 辅助功能」中添加解压目录下的
desktop/macos/window-observer。无需屏幕录制权限。
未授权时，挂件在 Codex 位于前台时按主屏工作区定位，无法获取精确的窗口边界或最小化状态。
切换到其他应用时挂件隐藏，暂停新的额度读取和索引。观察程序退出后会自动尝试重连。

更新和数据

数据保存在 ~/.codex/codexoshi-macos。若设置了 CODEX_HOME，数据位于其下的 codexoshi-macos。
更新时先停止旧版，再到新版本目录重复安装和启动。目录或程序变更后请核对辅助功能授权。
本版为源码包，未签名和公证，不包含 DMG、开机自启或自动更新。

验证范围

自动检查在 Apple 芯片和 Intel 的 macOS 上编译观察程序、启动 Electron，用模拟窗口和示例额度测试交互。
真实 Codex 授权跟随、多显示器、全屏和 Spaces 工作区切换仍需实机验证。
