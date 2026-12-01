PS编辑助手 0.8.2 优化智能超清参考图卡片：点击缩略图或图名切换超清对象，蓝色边框和小勾显示当前选择，卡片不再被文字按钮撑高。高级功能入口改为透明容器内绘制的皇冠，并支持键盘操作。

下载安装 `PS-Edit-Assistant-0.8.2.ccx`，或按 [安装说明](https://github.com/wscn1/ps-edit-assistant/blob/main/INSTALL.md) 使用 Adobe UPIA。更新前请保存 Photoshop 文档，安装后重启 Photoshop，面板底部应显示 `PS编辑助手·AYU·0.8.2`。

本地验证：53 项自动化测试通过；CCX ZIP 校验通过；Windows Adobe UPIA 安装成功。macOS 与实际付费 API 请求尚待实机验证。

SHA-256：`feea5ad72cf4bb739554541a832dd521d4920ad8169b2ec4929f1f37a510406c`


macOS 无 UPIA 的用户可下载 `PS-Edit-Assistant-macos-directory-install-0.8.2.zip`，解压后运行 `sh scripts/install-macos-manual.sh --detect` 查看目标，再运行 `sh scripts/install-macos-manual.sh --install`。脚本会校验 CCX，自动选择唯一的已有 UXP External 目录；遇到多个或找不到目录时停止，可用 `--target` 指定已核实路径。此目录安装属于实验性备用方式，已在模拟目录验证，尚未在 macOS Photoshop 实机验收。完整说明见 [INSTALL.md](https://github.com/wscn1/ps-edit-assistant/blob/main/INSTALL.md)。Mac 安装 ZIP SHA-256：`dfd1eef2882a2d1325f2dfc43b61ee344bb8c7483684ec5a137cd45541c606bc`。
