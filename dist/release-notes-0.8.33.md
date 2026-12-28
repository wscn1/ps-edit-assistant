# PS编辑助手 0.8.33

这次更新改进了选区贴回，还能在独立窗口画蒙版、为新图选择画幅，或从已有结果中复用提示词。

## 从 0.8.28 更新后

- **选区贴回更准。** 当返回图与选区的宽高比很接近时，智能对象会贴合原选区。开启边缘过渡后，插件会在本机比对四周细节，必要时微调位置和大小，每侧最多校正 2 像素。原图文件和蒙版位置保持不变。透明背景、过渡为 0%、画幅差异明显或细节不足时跳过细节校正。
- **在弹窗里画蒙版。** FLUX 局部重绘支持画笔、橡皮擦、撤销、重做和黑白预览。保存蒙版后仍可修改，启动任务时才上传。普通贴回默认过渡 10%，局部重绘默认柔边 40%。
- **文生图支持自动和 12 种画幅。** 可直接切换横图、竖图和方图。纯文字生成不会自动读取画布选区，需要时可主动添加参考图。
- **结果更好管理。** 运行按钮显示进度和计时。结果下方能查看耗时、复用原提示词，支持单张二次点击删除和批量清理。图生图同批结果可以选择贴回原位。

## 安装

适用于 Photoshop 2024（25.2）及以上。更新前先另存需要的临时结果并保存文档，安装完成后重启 Photoshop。

- Windows 和 macOS 通用 [CCX 安装包](https://github.com/wscn1/ps-edit-assistant/releases/download/v0.8.33/PS-Edit-Assistant-0.8.33.ccx)
- macOS 备用 [目录安装包](https://github.com/wscn1/ps-edit-assistant/releases/download/v0.8.33/PS-Edit-Assistant-macos-directory-install-0.8.33.zip)
- [完整安装说明](https://github.com/wscn1/ps-edit-assistant/blob/v0.8.33/INSTALL.md) · [文件校验值](https://github.com/wscn1/ps-edit-assistant/releases/download/v0.8.33/SHA256SUMS)

开源版需自行配置所用服务的 API Key，调用费用由服务商收取。源码和安装包分别通过 178 项自动化测试，已在 Windows 版 Photoshop 2026 验证安装和智能对象贴回。macOS 尚未实机验证。
