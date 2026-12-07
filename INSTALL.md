# 安装 PS编辑助手

先确认 Photoshop 为 **2024（25.2）或更新版本**。安装或更新前，先保存正在编辑的文档；完成后重启 Photoshop。Windows 和 Mac 下载同一个 `.ccx` 包。插件不附带 API Key，打开后在「账号设置」填自己的即可。

## 方式一：双击安装，适合大多数人

1. 打开 [最新版下载页](https://github.com/wscn1/ps-edit-assistant/releases/latest)，下载以 `PS-Edit-Assistant-` 开头、以 `.ccx` 结尾的文件（当前版本为 `0.8.10`）。
2. 双击 `.ccx`，按 Creative Cloud 的提示确认并安装。
3. 重启 Photoshop，打开「增效工具」→「PS编辑助手」。

如果系统没有安装 Creative Cloud，或双击后没有反应，可以看下面的终端方式。Adobe 的 [CCX 安装说明](https://developer.adobe.com/uxp/guides/how-to/distribution/install/) 也有图文步骤。

首次打开后，按需在「账号设置」填写自己的密钥：[图像编辑/生成用火山方舟](https://ark.volcengine.com/region:cn-beijing/apiKey)、[智能超清用火山引擎访问密钥](https://console.volcengine.com/iam/keymanage)、[高级功能用 RunningHub](https://www.runninghub.cn/call-api/)。只用标准功能时，不必填写 RunningHub Key。

## 方式二：让本机 agent 帮你安装

把这段话发给能操作你电脑终端的 agent：

> 请从 https://github.com/wscn1/ps-edit-assistant 获取最新版 PS编辑助手，按仓库的 AGENTS.md 和 INSTALL.md 安装。先校验安装包 SHA-256，优先使用 Adobe UPIA；若 Mac 没有 UPIA，再检测是否有可用的 UXP External 目录。不要关闭未保存的 Photoshop 文档，也不要索要我的 API Key。完成后告诉我如何在 Photoshop 打开插件。

agent 会按你电脑上的实际路径处理。如果路径找不到，安装会停下来，不会随便猜一个目录。

## 方式三：自己用终端安装

以下命令需要先安装 Git。正式终端安装依赖 Adobe UPIA，安装脚本会检查它是否存在；有 UPIA 时不用打开 `.ccx` 安装窗口。UPIA 属于 Adobe 的安装工具，仍会执行 Adobe 的安装校验。

**Windows PowerShell**

```powershell
git clone https://github.com/wscn1/ps-edit-assistant.git
Set-Location ps-edit-assistant
& .\scripts\install-windows.ps1 -VerifyOnly
& .\scripts\install-windows.ps1
```

**Mac 终端**

```sh
git clone https://github.com/wscn1/ps-edit-assistant.git
cd ps-edit-assistant
sh scripts/install-macos.sh --verify-only
sh scripts/install-macos.sh
```

如果 PowerShell 不允许运行脚本，可让本机 agent 阅读脚本后直接调用 UPIA；无需修改系统执行策略。

### Mac 没有 UPIA：尝试目录安装

这是备用方法，**不保证每台 Mac 都能识别该目录；Mac 上的插件功能也尚未全面验收**。从 [v0.8.10 下载页](https://github.com/wscn1/ps-edit-assistant/releases/tag/v0.8.10) 下载 `PS-Edit-Assistant-macos-directory-install-0.8.10.zip` 并解压，在解压后的目录打开终端；也可以在上面克隆的仓库目录运行：

```sh
sh scripts/install-macos-manual.sh --detect
sh scripts/install-macos-manual.sh --verify-only
sh scripts/install-macos-manual.sh --install
```

脚本先检查包，再寻找现有的 UXP `External` 目录；如果找到多个位置或一个也找不到，会停下来让你确认。若已经知道正确目录，可使用 `sh scripts/install-macos-manual.sh --target '/完整路径/External' --install`。不要把插件复制到 Photoshop 应用程序包内部。装完重启 Photoshop，再到「增效工具」里找插件。

## 更新与常见问题

- **更新：**面板底部版本号在 3 秒内连续点 5 次，可查询最新正式版；下载新版后按原方式安装，保存文档并重启 Photoshop。终端安装用户先在仓库目录运行 `git pull`，再重复校验和安装命令。
- **装好了却找不到：**确认 Photoshop 版本至少为 25.2，重启 Photoshop，并在「增效工具」菜单寻找「PS编辑助手」。
- **双击安装报错：**在 Creative Cloud 的错误提示中打开「详细信息」，查看具体原因。Mac 目录安装若无法找到唯一目标位置，请先核对本机 UXP 路径。
- **功能提示缺少密钥：**打开面板「账号设置」。方舟、智能超清、RunningHub 是三种不同的 Key，按要使用的功能填写；不要把 Key 发给维护者。

要修改插件源码时，可以用 Adobe UXP Developer Tool 加载 `plugin/manifest.json`；普通使用不需要这一步。开发者加载方法见 [Adobe UDT 指南](https://developer.adobe.com/uxp/guides/how-to/udt-deep-dive/plugin-workflows)。
