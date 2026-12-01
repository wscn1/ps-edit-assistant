# 安装 PS编辑助手

当前分发包为 `dist/PS-Edit-Assistant-0.8.1.ccx`，支持 Photoshop 25.2 及以上。

Windows 和 macOS 使用同一个 CCX；两平台的基础安装步骤相同。macOS 的插件功能尚未实机验收。

安装之前，请确认已安装 Adobe Creative Cloud 桌面应用和 Photoshop。保存正在编辑的 PSD 后再重启 Photoshop。火山方舟、智能超清和可选的 RunningHub API Key 由用户自行在插件内填写；仓库和 CCX 不包含密钥。

## 方法一：让 agent 命令行安装

把本仓库地址交给可以操作本机终端的 agent，并要求：“请按照 `AGENTS.md` 安装 PS编辑助手，先验证 SHA-256，再调用 Adobe UPIA；不要关闭未保存的 Photoshop 文档。” agent 可克隆仓库后运行：

**Windows（PowerShell）：**

```powershell
git clone https://github.com/wscn1/ps-edit-assistant.git
Set-Location ps-edit-assistant
& .\scripts\install-windows.ps1 -VerifyOnly
& .\scripts\install-windows.ps1
```

**macOS（终端）：**

```sh
git clone https://github.com/wscn1/ps-edit-assistant.git
cd ps-edit-assistant
sh scripts/install-macos.sh --verify-only
sh scripts/install-macos.sh
```

脚本只使用 Adobe 官方 Unified Plugin Installer Agent（UPIA）命令行工具，因此无需打开 CCX 的图形安装界面。**它并非绕过 Adobe 的安装校验或权限机制。** Adobe 对终端用户的正式渠道是 CCX/Creative Cloud 或 UPIA；直接复制文件到 Photoshop 内部目录不是本项目提供的安装方式。[Adobe UXP 安装文档](https://developer.adobe.com/uxp/guides/how-to/distribution/install/)。

如果系统限制 PowerShell 脚本执行，可以让 agent 阅读脚本并直接调用文档所示的 UPIA 命令，不需要改变系统执行策略。若 UPIA 不存在，请先安装或修复 Creative Cloud。

## 方法二：Creative Cloud 图形安装

1. 从本仓库的 `dist/` 文件夹或 [v0.8.1 Release](https://github.com/wscn1/ps-edit-assistant/releases/tag/v0.8.1) 下载 `PS-Edit-Assistant-0.8.1.ccx`。
2. 双击 CCX，Creative Cloud 桌面应用会显示来自 Marketplace 外部的插件提示；确认来源是本仓库后选择安装。
3. 查看权限请求并完成安装。安装成功后可在 Creative Cloud 的“管理插件”中确认。
4. 保存文档并重启 Photoshop，在“增效工具”菜单打开“PS编辑助手”。打开“账号设置”，按需填写自己的火山方舟、智能超清或 RunningHub API Key。

这是 Adobe 提供的独立分发插件安装流程。[官方 CCX 安装步骤](https://developer.adobe.com/uxp/guides/how-to/distribution/install/)。

## 方法三：开发者加载源码

需要修改或调试插件时，在 Creative Cloud 中安装 UXP Developer Tool，启用开发者模式，添加本仓库 `plugin/manifest.json`，然后在运行中的 Photoshop 中选择 Load。这个方式只适合开发和排错，不建议作为普通用户的分发安装方式。[Adobe UDT 指南](https://developer.adobe.com/uxp/guides/how-to/udt-deep-dive/plugin-workflows)。

## 验证与更新

安装后在面板底部确认版本为 `PS编辑助手·AYU·0.8.1`。如果仍显示旧版，先保存文档并重启 Photoshop。更新时使用新版 CCX 或新版仓库脚本安装，相同插件 ID 会覆盖先前版本。出现安装错误时在 Creative Cloud 提示中打开“详细信息”查看日志；请勿把 API Key 发给维护者。
