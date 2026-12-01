# v0.6.1 验证记录

本版修正账号面板展开时误用横向 flex 布局造成的字段挤压，并将账号操作、参考图操作和结果操作按钮改为稳定的等宽双列 flex 排列。参考图清空操作移至标题行。布局未使用 UXP 不支持的 CSS Grid。

`npm test`：41 项离线测试通过。覆盖结果删除、耗时与提示词复用、无水印请求、选区参考排序后编号与 API 图片顺序、长按拖动、Ctrl+V 与粘贴事件图片导入、文字粘贴保持原生行为，以及 6000×4000 选区在 Photoshop 临时文档中缩至 3000×2000 并以 JPEG 质量 12 导出。智能对象贴回、蒙版、超清异步查询与错误回滚继续通过。

`npm run check`：全部插件 JavaScript 语法检查通过。Adobe UDT 打包成功，生成 `outputs/PS-Edit-Assistant-0.6.1.ccx`。Adobe UnifiedPluginInstallerAgent 返回 `Installation Successful ... for all users`。

尚未重启 Photoshop 或执行付费 API 请求。请在保存当前 PSD 后重启 Photoshop，确认增效工具中的版本为 0.6.1。安装器成功并不等于运行中的旧插件已热更新。
