# PS编辑助手

在 Photoshop 里选一块区域、写一句话，就能生成或修改图片，并把结果贴回画布。也可以上传参考图，让模型照着你提供的内容工作。

**支持 Photoshop 2024（25.2）及以上版本。Windows 与 macOS 使用同一个插件包。** [下载最新版](https://github.com/wscn1/ps-edit-assistant/releases/latest) · [查看安装方法](INSTALL.md)

![PS编辑助手在 Photoshop 中编辑选区并贴回结果](docs/ps-edit-assistant-photoshop.png)

## 能做什么

| 功能 | 用法 |
| --- | --- |
| 图像编辑 | 选中画布区域，描述要修改的内容；可再添加参考图，生成后贴回原位。 |
| 图像生成 | 输入提示词生成图片，也可以用选区、上传或粘贴的图片作参考。 |
| 智能超清 | 对选区或已有结果做 4K / 8K 超清，细节程度可调。 |
| 高级功能 | Kandinsky 放大降噪、Z-Image 去伪存真、FLUX 提质增速高清放大、FLUX 图生图、FLUX 局部重绘。 |

智能编辑与图像生成均可选择透明背景。结果会临时记录；选区编辑的结果可以作为**智能对象**贴回，并用可调羽化蒙版处理边缘。每次生成会记录提示词和耗时，方便复用或保存。

FLUX 图生图可调整降噪强度，一次任务生成 1–4 张图；第一张自动贴回，其他结果留在面板里供选择。局部重绘支持画笔蒙版与 LoRA 文件名选择。已添加的选区参考若在提交前发生变化，插件会读取当前选区，避免使用旧快照。

### 参考图上传

- 点「使用选区参考」，读取当前画布的矩形选区。
- 点「上传图片」，选择本机图片；也可在提示词框按 **Ctrl+V**（Mac 为 **Cmd+V**），或点「粘贴图片」。
- 可以同时使用选区和其他参考图，拖动手柄调整图像顺序。提示词中的“图1、图2”按面板里的顺序来写。

例如：选区是图1，上传的车辆照片是图2，可以写“保持图1背景不变，参考图2修复图1车身细节”。

## 安装

最推荐：到 [Releases 页面](https://github.com/wscn1/ps-edit-assistant/releases/latest) 下载 `.ccx`，双击后按 Creative Cloud 的提示安装。重启 Photoshop，在「增效工具」中打开「PS编辑助手」。

想让本机 agent 代装、使用 Windows PowerShell 或 Mac 终端，或 Mac 上没有 UPIA？[安装说明](INSTALL.md) 把这些方式分开写好了。更新时下载新版重新安装；面板底部的版本号连续点击 5 次，也可以查询是否有新版本。

## API Key

插件包**不包含任何密钥**。打开面板右上角「账号设置」，填入自己的 Key：

| 功能API | 需要填写 |
| --- | --- |
| 图像编辑、图像生成 | [火山方舟 API Key](https://ark.volcengine.com/region:cn-beijing/apiKey) |
| 智能超清 | [火山引擎访问密钥](https://console.volcengine.com/iam/keymanage)（还需开通智能超清服务） |
| 高级功能 | [RunningHub API Key](https://www.runninghub.cn/call-api/)（可选） |

这三类 Key 对应不同服务；只填自己要用的功能即可。密钥保存在本机的 Adobe SecureStorage 中。调用相应功能时，图片和相关输入会发送到对应服务，费用由你的服务账户承担。

## 给开发者

基于 Photoshop UXP 面板开发：`plugin/` 是插件源码，`scripts/` 放安装与打包脚本。面板直接调用API，生成结果下载到本机临时目录，再按需作为智能对象放进 Photoshop；没有中转服务器。

本机检查可运行 `npm test` 和 `npm run check`。用 UXP Developer Tool 加载 `plugin/manifest.json` 即可调试。需要更细的验证记录可看 [VALIDATION.md](VALIDATION.md)。

开发者：[阿屿同学](https://www.liblib.art/userpage/3182e97388e94f0b8fbd0234ac38e892/publish)。
