PS编辑助手 0.8.14 改进了选区参考和结果贴回的画布切换体验。选区快照优先直接读取 Photoshop 合成像素；贴回时优先用智能对象的完整画布边界定位透明图像，结果预览直接显示已下载的图片数据，不再为预览另开文档。旧版 Photoshop 若不提供智能对象画布边界，仍会使用兼容路径。

本版也加强了贴回失败后的重试保护：结果留在面板中，可重新贴回而不重复调用生成 API；已完成的贴回会识别原图层，避免重复置入。大选区快照最长边限制为 3000 像素。

下载 `PS-Edit-Assistant-0.8.14.ccx` 安装；具体步骤见 [安装说明](https://github.com/wscn1/ps-edit-assistant/blob/main/INSTALL.md)。没有 UPIA 的 Mac 用户可下载 `PS-Edit-Assistant-macos-directory-install-0.8.14.zip` 使用实验性目录安装方式。安装或更新后，请保存文档并重启 Photoshop。

验证：84 项自动化测试通过；Windows `.ccx` 已通过 Adobe UPIA 安装。Mac 端尚未实机验收；贴回闪动的改善仍需在 Photoshop 中复测。

CCX SHA-256：`cd9aec69d27daf5a7aa0157ed72800f8e18ea43661bfc9a101b891ff8b31bf0c`

Mac 安装 ZIP SHA-256：`132f065ef388298d785ea34e33a5d74b53624d50033f20268be69ba536fc2b2c`
