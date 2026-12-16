# PS编辑助手 0.8.28

修复 RunningHub 已成功生成图片，插件却提示下载域名未获允许的问题。新增下载域名仅限 `rh-images-tos.xiaoyaoyou.com`，保留原有 HTTPS 校验。

**找回已生成的图片**

1. 在 RunningHub「任务与账单」复制原任务 ID。
2. 在 Photoshop 的高级应用中打开生成时使用的同一应用。
3. 点击「按任务 ID 取回结果」，粘贴编号，选择「仅查询并下载」。取回后可手动置入当前文档。

取回操作不会重新提交生成任务。请在云端文件过期前下载。

Windows 和 macOS 均可下载 `PS-Edit-Assistant-0.8.28.ccx`。macOS 另提供带安装脚本的 ZIP。安装后重启 Photoshop。[安装说明](https://github.com/wscn1/ps-edit-assistant/blob/v0.8.28/INSTALL.md)

122 项自动化测试通过。已在 Windows Photoshop 2026 实测，macOS 尚未实机验证。
