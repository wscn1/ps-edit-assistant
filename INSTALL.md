# 安装 PS编辑助手

最新公开分发包为 `dist/PS-Edit-Assistant-0.8.2.ccx`；当前工作分支的 `dist/PS-Edit-Assistant-0.8.5.ccx` 是尚未公开发布的本地测试包。两者均支持 Photoshop 25.2 及以上。

Windows 和 macOS 使用同一个 CCX；两平台的基础安装步骤相同。macOS 的插件功能尚未实机验收。

使用 CCX 或 UPIA 正式安装时，请确认已安装 Adobe Creative Cloud 桌面应用和 Photoshop。使用 macOS 目录安装备用方式时，请先确认 Photoshop 能加载解压后的 UXP 插件。保存正在编辑的 PSD 后再重启 Photoshop。火山方舟、智能超清和可选的 RunningHub API Key 由用户自行在插件内填写；仓库和 CCX 不包含密钥。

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

如果系统限制 PowerShell 脚本执行，可以让 agent 阅读脚本并直接调用文档所示的 UPIA 命令，不需要改变系统执行策略。若 UPIA 不存在，可安装或修复 Creative Cloud；macOS 用户也可尝试下述备用方式。

## macOS 备用方式：自动查找 UXP 目录

从 [v0.8.2 Release](https://github.com/wscn1/ps-edit-assistant/releases/tag/v0.8.2) 下载 `PS-Edit-Assistant-macos-directory-install-0.8.2.zip` 并解压，在解压目录打开终端；也可克隆仓库后运行以下命令。

若 Mac 没有 UPIA，而当前 Photoshop 能加载解压后的 UXP 插件，可尝试目录安装。这个方式有用户实测成功，但不属于 Adobe 文档列出的终端用户安装渠道；不同 Photoshop 安装环境可能不识别该目录。脚本只扫描当前用户和系统 Adobe UXP `Plugins` 下已有的 `External` 目录，优先定位本插件已有位置；若找到多个候选或一个也没有，就停止，不猜测目标。

```sh
sh scripts/install-macos-manual.sh --detect
sh scripts/install-macos-manual.sh --verify-only
sh scripts/install-macos-manual.sh --install
```

三种命令都会先核对 CCX 的 SHA-256 和 ZIP 完整性。`--detect` 与 `--verify-only` 不写入文件；`--install` 才会把包解压到找到的目录。若脚本无法唯一确定位置，可在已确认目标目录后使用 `--target '/完整路径/External' --install`。更新时旧版会备份到 `External` 的同级隐藏目录 `.PS-Edit-Assistant-Backups`，避免旧版仍被插件扫描。安装后保存文档并手动重启 Photoshop，在增效工具中检查面板。不要把解压内容直接复制进 Photoshop 应用包。

## 方法二：Creative Cloud 图形安装

1. 从本仓库的 `dist/` 文件夹或 [v0.8.2 Release](https://github.com/wscn1/ps-edit-assistant/releases/tag/v0.8.2) 下载 `PS-Edit-Assistant-0.8.2.ccx`。
2. 双击 CCX，Creative Cloud 桌面应用会显示来自 Marketplace 外部的插件提示；确认来源是本仓库后选择安装。
3. 查看权限请求并完成安装。安装成功后可在 Creative Cloud 的“管理插件”中确认。
4. 保存文档并重启 Photoshop，在“增效工具”菜单打开“PS编辑助手”。打开“账号设置”，按需填写自己的火山方舟、智能超清或 RunningHub API Key。

这是 Adobe 提供的独立分发插件安装流程。[官方 CCX 安装步骤](https://developer.adobe.com/uxp/guides/how-to/distribution/install/)。

## 方法三：开发者加载源码

需要修改或调试插件时，在 Creative Cloud 中安装 UXP Developer Tool，启用开发者模式，添加本仓库 `plugin/manifest.json`，然后在运行中的 Photoshop 中选择 Load。这个方式只适合开发和排错，不建议作为普通用户的分发安装方式。[Adobe UDT 指南](https://developer.adobe.com/uxp/guides/how-to/udt-deep-dive/plugin-workflows)。

## 验证与更新

安装后在面板底部确认版本。在 3 秒内连续点击版本号 5 次可查询 GitHub 最新正式版；若发现更新，点击「查看更新与安装」可打开对应 Release 下载新版。若使用终端脚本，先 `git pull` 更新仓库，再运行上面的校验和安装命令。更新包应递增清单版本号；UPIA 对同版本包再次安装可能保留旧文件。相同插件 ID 的新版会成为当前版本，保存文档并手动重启 Photoshop 后生效。出现安装错误时在 Creative Cloud 提示中打开“详细信息”查看日志；请勿把 API Key 发给维护者。
