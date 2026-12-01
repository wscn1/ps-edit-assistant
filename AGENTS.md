# Agent 安装指引

用户明确要求安装本仓库插件时：

1. 确认系统为 Windows 或 macOS，Photoshop 版本不低于 `plugin/manifest.json` 中的 `host.minVersion`，并核对 `dist/SHA256SUMS`。
2. Windows 执行 `powershell -NoProfile -File scripts/install-windows.ps1`；macOS 执行 `sh scripts/install-macos.sh`。脚本调用 Adobe 官方 UPIA 命令行安装工具，无需点击 CCX 安装界面。
3. 若 UPIA 不存在，先说明 Creative Cloud 的正式安装方式。Mac 用户明确要求尝试目录安装时，可运行 `sh scripts/install-macos-manual.sh --detect` 核对候选路径，再使用该脚本的 `--install`；路径不唯一时停止并请用户确认。不要直接复制进 Photoshop 应用包，也不要修改安全设置来强行加载。
4. 不读取、索取或上传用户的火山引擎 API Key。用户在插件内自行填写。
5. 安装后提醒用户保存当前 Photoshop 文档再重启；不要擅自关闭 Photoshop。

完整步骤见 [INSTALL.md](INSTALL.md)。
