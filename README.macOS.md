# CodexOshi for macOS

This experimental source build runs beside the Codex desktop app. It uses the same portraits, quota panel and local token charts as Windows. It does not modify Codex.

## Install and run

1. Install Node.js 24+ with npm and the Xcode Command Line Tools. Open Codex and sign in.
2. Download **CodexOshi-macOS-Source-*.zip** from [Releases](https://github.com/Chester-chs/CodexOshi/releases/latest), extract it, then open Terminal in the extracted folder.
3. Run these commands. Installation needs internet access to download Electron.

```sh
sh scripts/install-macos.sh
sh scripts/start-macos.sh
```

Switch to Codex to see the widget. Use the gear to replace the placeholder with your character. After installation you can also run `Start-CodexOshi.command`. Keep the terminal open and press Control-C there to stop the widget.

## Window following

- To follow the Codex window, add `desktop/macos/window-observer` under **System Settings → Privacy & Security → Accessibility**. No Screen Recording permission is needed.
- Without that permission the widget uses the primary display while Codex is in front. It cannot detect the exact window bounds or minimization in that mode.
- Switching to another application hides the widget and pauses new quota reads and indexing. If the helper stops, the widget hides while it restarts.

Data lives in `${CODEX_HOME:-$HOME/.codex}/codexoshi-macos`. To update, stop the old copy and repeat installation in the new folder. Recheck the helper's permission if the folder or binary changes. There is no automatic updater, login item, signed DMG or notarization.

## Test scope

[Desktop checks](https://github.com/Chester-chs/CodexOshi/actions/workflows/desktop-checks.yml) build the observer, launch Electron and exercise the renderer with a simulated Codex window and synthetic quota on Apple Silicon and Intel. Following a live Codex window with Accessibility permission, multiple displays, Spaces and fullscreen still need hands-on verification.
