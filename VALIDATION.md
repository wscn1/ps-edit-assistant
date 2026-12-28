## v0.8.33 图像编辑选区贴回 · 2026-12-28

- 仅在开源版图像编辑中处理原选区。近似比例返回图按完整画布贴合，要求宽高比差异不超过 0.25%，等比覆盖时单边溢出不超过 1 像素。明显不同的画幅仍等比居中覆盖。原始结果文件、图层蒙版位置、模型请求与提示词不变。
- 对有边缘过渡的非透明选区，读取快照时从四周提取最多 64 个局部样本，利用生成预览时已解码的结果估计极小的统一缩放和平移。只在四边均有支持且至少 12 处匹配时采用，每边位移上限 2 个文档像素。纯色、重复纹理、构图大改、透明、过渡为 0%、预览不可用等情况跳过内容微调。样本仅在内存使用。
- 中间包 0.8.32 验证发现，Photoshop 27.1 对先缩放再移动的智能对象执行了像素取整。0.8.33 改在置入时传入小数尺寸和偏移。回读四角后，误差达到 0.02 像素时允许按实测初始缩放再置入一次。只移除本次新建的临时对象，保留单步撤销和错误回滚。
- Windows Photoshop 2026 27.1 使用与最终包一致的 7 个模块在独立 UXP 脚本中完成 5 组 RGB 测试，包含原始尺寸、奇数宽度、微放大、微缩小及模拟初始适配比例不符。每组均恢复原选区，保留底图和一个带蒙版的智能对象。回读左、上、宽、高与计划值的差均小于 0.0001 像素。此数值只衡量变换执行精度，生成内容仍可能发生局部变化。
- 语法检查通过，源码与解包后各通过 178 项测试。Adobe UPIA 安装成功，61 个已安装文件与 CCX 一致。此次自动验证没有调用付费模型，macOS 尚未实机验证。
- CCX SHA-256 为 `bf0d8e9f47b9b4c62b3bb16de76faab64a76da7881b9841aa9560798ebde562b`。macOS ZIP 为 `70c466868b5c3824ec64e4d7313105d518eaa2361306ae70f3d4afa6e219794a`。

---

## v0.8.31 本机测试版 · 2026-12-28

- 本地测试版包含此前未发布的 0.8.29 改进。此处记录安装和回归结果，公开版版本号以 GitHub Releases 为准。
- 图像生成支持自动及 12 种固定画幅。用面板控件分别发起模拟请求，检查每个像素尺寸、透明背景、显式参考图及无参考图时不读取画布。编辑与超清的选区路径、原插件 ID、三个自填密钥入口和网络域名不变。
- 运行按钮内显示阶段与计时，面板隐藏后停止动画。结果区保留原提示词和复用入口。测试覆盖单图 4 秒内二次点击删除、取消、全选、部分文件删除失败、批量任务中断续查、按 ID 取回及原选区校验。
- 局部重绘在居中弹窗中操作。测试覆盖 3000 × 2018 输入、橡皮擦、撤销和重做、黑白预览、保存与取消、提交前不上传、选区变化时保留蒙版，以及分块贴回柔边。普通贴回默认 10%，局部重绘独立默认 40%。
- 语法检查通过。源码和解包后的 CCX 分别通过全部 166 项测试。Windows Photoshop 2026 27.1 通过 Adobe 官方安装工具安装后，实机确认 0.8.31 面板正常加载，首次显示过渡为 10%、Seedream 5.5、提示词按钮和结果区。60 个已安装文件与 CCX 逐字节一致。
- CCX 的 SHA-256 为 `58cfcbe46c3e315056b1019ca748da4d7d2392938c0cf0717737915477ccaffb`。macOS 目录安装 ZIP 已检查脚本换行、归档完整性、内嵌 CCX 与校验值，SHA-256 为 `954a7d9ddf6a275ec14e879f88c08cb50034f7e9c3491d520343945cd7b725ad`。
- 未提交真实付费任务。画幅、LoRA、弹窗绘制与结果清理的交互验证使用模拟环境，仍待 Photoshop 实机完整走查。macOS 未实机安装。

---

## v0.8.28 发布验证 · 2026-12-16

- 已在 Windows Photoshop 2026 实测确认 RunningHub 下载问题解决。macOS 尚未实机验证。
- 语法检查与 122 项自动化测试通过。测试覆盖新增图片域名、签名参数保留、相似域名拒绝、按 ID 查询及下载时不转发 API Key。
- CCX 的 35 个文件与本机实测版本逐字节一致，SHA-256 为 `76d25576f908844ead5059b599be7f907396e4764e175053089a694945970738`。

---

## v0.8.26 发布验证 · 2026-12-16

- 包含 0.8.25 的 Windows 多格式图片筛选，以及提示词图标和输入联想。语法检查和 119 项自动化测试通过。
- Windows Photoshop 2026 窄面板已验证两个图标和中文候选列表。输入「保留构图，车漆」后点选「车漆质感提升」，前文保留，填入后没有全选整段。可继续输入「锁定轮毂」。
- 本机原生输入框中方向键加回车仍会换行，建议用鼠标点选。macOS 尚未实机验证。
- 已核对 CCX 的 CRC、35 个文件与源码和安装目录的一致性。SHA-256 为 `9e262ac3ade5a544be756571e393b85dfb0be72eb301cd0d14541fbe5612f439`。

---

## v0.8.24 发布验证 · 2026-12-15

提示词库从 0.8.22 的面板内展开、0.8.23 的独立浮窗改为 Photoshop 原生居中弹窗。保留一个插件面板，移除 IPC 权限、星标和导入导出入口。编辑、生成、局部重绘入口均只显示「保存」「词库」。预设共 76 条，包含 44 条汽车相关内容。

- `npm run check` 通过，`npm test` 110/110 通过。覆盖模板必填参数、取消保留草稿、收藏和编辑、跨分类搜索、结果复用、局部重绘目标、弹窗打开失败后的重试与本地数据恢复。
- Windows 目录安装完成。CCX 压缩包 CRC、SHA-256 和 31 个文件与源码、安装目录的一致性已核验。SHA-256 为 `3dbc83173eef9202349865582d17d7113ce00c68c1c6c7679dc4cbf76f1aef59`。
- Photoshop 2026 实机检查因桌面访问受限未完成。待验收窄侧栏按钮、弹窗居中与滚动、长提示词、重启后原有收藏和个人内容。macOS 尚未实测。

---

## v0.8.10 发布验证

用户的 0.8.9 本机截图把贴回错误定位在“恢复原选区”。对 Photoshop 的 Bounds 宿主对象改为显式读取 left/top/right/bottom，避免对象展开未复制非枚举属性。恢复选区仍失败时，保留已置入的智能对象并提示重新框选，不再撤销整次贴回。`npm run check` 与 `npm test` 通过（76 项），包含非枚举 Bounds 与恢复选区失败的回归用例。本地 CCX SHA-256：`2324a2db1c60f810c56b9bbddc6dcf86d470bdf333e70cc1e1ba49ee82a35653`。Adobe UPIA 返回 `Installation Successful ... for all users`，并确认系统插件目录内的 0.8.10 清单与修复。运行中的 Photoshop 需保存文档后重启；实际贴回仍待用户实测。

---

## v0.8.9 本地测试候选（尚未发布）

针对局部重绘结果已显示而贴回仍报“Photoshop 未提供错误详情”，让贴回先于预览的临时文档操作，避免连续模态操作竞争；模态入口等待上限改为 10 秒，并把入口/退出错误归入贴回阶段。贴回提交后清理图像数据或恢复活动文档即使失败，也不会错误提示用户重试并造成重复贴入。新增提交后清理、模态占用和贴回/预览顺序测试。`npm run check` 与 `npm test` 通过（75 项）。本地 CCX SHA-256：`43af908c486577f173af8fcb4245c0ab9cda78f685daf62e5f84e9d75fee4bb0`。Adobe UPIA 返回 `Installation Successful ... for all users`，并确认系统插件目录内的 0.8.9 清单与贴回模块。运行中的 Photoshop 需保存文档后重启；实际贴回仍待用户实测。未公开发布。

---

## v0.8.8 本地测试候选（尚未发布）

局部重绘提交时的黑白蒙版现在由插件直接编码为灰度 PNG，不再打开输入图或新建临时 Photoshop 蒙版文档。选区快照和结果贴回仍需使用 Photoshop 文档 API；提交阶段本身不应再引起工作区切换。PNG 与 JPEG 输入尺寸解析、蒙版内容和 PNG 解码已纳入测试。`npm run check` 与 `npm test` 通过（72 项）。本地 CCX SHA-256：`3407eb7ce419c3f61a6ca33a14f779d27e8d27a5e4eb1ca9a00f0f83a71a6da2`。Adobe UPIA 返回 `Installation Successful ... for all users`，并确认系统插件目录内的 0.8.8 编码模块。运行中的 Photoshop 需保存文档后重启；实际提交流程仍待用户实测。未公开发布。

---

## v0.8.7 本地测试候选（尚未发布）

局部重绘贴回的画笔蒙版改为始终分块写入，避免在 Photoshop Imaging API 中构造整幅蒙版。贴回失败提示会标明失败阶段和可用的 Photoshop 错误码；回滚失败也会显示提醒，生成结果仍保留以供重试。插件内预览涂抹不会改变原 Photoshop 文档的历史状态。`npm run check` 与 `npm test` 通过（71 项）。本地 CCX SHA-256：`2f47fa806dac1ff807f10dfd8f3b40d22d9852988f5f2376d9e467a7f24b18d9`。Adobe UPIA 返回 `Installation Successful ... for all users`，并确认系统插件目录含 0.8.7。运行中的 Photoshop 需保存文档后重启；实际贴回结果仍待用户实测。未公开发布。

---

## v0.8.6 本地测试候选（尚未发布）

新增 FLUX 局部重绘工作流：选区/上传/粘贴输入、画笔黑白蒙版、提示词、降噪强度、可关闭的默认 LoRA 和本机保存的自定义 LoRA 文件名。选区贴回使用与画笔对应的 Photoshop 图层蒙版。节点映射为源图 `36.image`、蒙版 `22.image`、提示词 `13.text`、降噪 `34.value`、LoRA `12.lora_name`、开关 `26.select`、输出 `5`。未读取用户 API Key，未进行付费 API 调用；工作流黑白蒙版方向和 Photoshop 宿主画笔交互仍待用户本机实测。

`npm run check` 与 `npm test` 通过（70 项）。本地 CCX SHA-256：`f9209cef943f0c016c3ce5ef3f094488e7465d34662e843fdc735d663b393106`。Photoshop 2026 可执行文件版本为 27.1。Adobe UPIA 在受限环境首次运行时报告临时目录异常但退出码为 0；随后以正常权限重新安装，输出 `Installation Successful ... for all users`，并核对系统插件目录内的 0.8.6 清单、LoRA 与蒙版模块。安装脚本已改为要求明确的成功输出，避免此类误报。运行中的 Photoshop 尚需保存文档后重启才能加载新版。未公开发布。

---

## v0.8.5 本地测试候选（尚未发布）

用户在已安装的 0.8.4 面板中仍看到更新按钮。核对 `C:\Program Files\Common Files\Adobe\UXP\Plugins\External\ark-canvas-7e942a61_0.8.4\index.html`，确认 UPIA 同版本再次安装没有替换原文件。改为递增版本 0.8.5 后，UPIA `/list all` 显示 Photoshop 2026 当前启用 `PS编辑助手 0.8.5`；0.8.5 安装目录的 HTML 含 `versionTrigger` 且不含 `checkUpdate`。仍需保存 Photoshop 文档并重启，才能让运行中的面板加载新版代码。

`npm run check` 与 `npm test` 通过（65 项）；CCX SHA-256 为 `a00eea3fa77e0e34c68127a4d8e274bccc57976aa02d54d93e6385b87cfdcb98`。当前未发布到 GitHub。

---

## v0.8.4 本地测试候选（尚未发布）

面板底部版本号成为隐藏的更新入口：在 3 秒内连续点击 5 次才读取本项目 GitHub 最新正式 Release，按数字比较版本，仅有新版时显示对应发布页入口。版本号支持键盘聚焦和 Enter/空格操作。打开浏览器由 Adobe UXP 显示用户同意对话框；插件不会在 Photoshop 内执行安装器。清单只新增 `api.github.com` 网络域名及 `https` 外部打开权限。正式安装仍使用 CCX 或现有 UPIA/目录脚本，安装后需手动重启 Photoshop。

`npm run check` 与 `npm test` 通过（65 项）；本地 CCX 经 SHA-256 与 ZIP 内容核对，SHA-256 为 `9ce9298969d25ba10af5fceeb3169f36be6b63ea33a9662f1f2391896f1383ce`。Adobe UPIA 返回 `Installation Successful ... for all users`，退出码 0。尚未重启 Photoshop 验证面板内 GitHub 网络检查与浏览器打开，也未发布到 GitHub。当前公开版仍为 v0.8.2，本地 v0.8.4 检查时应显示「当前版本不低于最新公开版」。

---

## v0.8.3 本地测试候选（尚未发布）

本版加入 JPG/JPEG 直接导入，以及 WebP、BMP、GIF、TIFF、HEIC/HEIF 经 Photoshop 转为 PNG 后导入。透明结果按完整源画布等比置入选区；大选区蒙版分块生成，保留原来的过渡曲线。智能超清和 RunningHub 任务可暂停查询并继续使用原任务 ID；清空单个密钥后保存会删除对应安全存储项。多文件上传先验证整批，失败时不留下部分参考图；插件初始化时清理上次会话遗留的结果临时文件。

`npm run check` 通过，`npm test` 61 项通过。CCX ZIP 与清单版本校验通过，SHA-256 为 `6c6580bfd8f5b523b8e0d28d2e5415d908f4ea286d920b578cf1d4338b47ccde`。Windows Adobe UPIA 返回 `Installation Successful ... for all users`，退出码 0，未关闭正在运行的 Photoshop。仍需在 Photoshop 重启后重点实测透明 PNG 贴回、不同图片格式、超大选区与暂停后继续查询。未发起付费 API 请求。

---

## macOS 目录安装脚本验证

`scripts/install-macos-manual.sh` 会核验当前 CCX 的 SHA-256 与 ZIP 完整性，优先识别本插件已有目录，再查找用户或系统 UXP `Plugins` 下唯一的 `External` 目录；多候选及无候选会停止。更新旧版前检查其清单 ID，并将旧版移到 `External` 同级的隐藏备份目录。已在模拟的 Mac 目录结构中验证首次安装、更新备份、无候选停止及多候选停止。尚未在 macOS 与 Photoshop 实机验证。

---

## v0.8.2 本机验证记录

智能超清对象改为单行参考图选择：点击缩略图或图名切换，选中态以细蓝框和缩略图小勾表示；一张图时自动选择。高级入口改为透明的非原生按钮容器，使用 UXP 2D Canvas 绘制皇冠路径，无法获取绘图上下文时显示文字回退。键盘可用 Enter/空格打开高级应用、选择超清对象。

`npm run check` 通过，`npm test` 53 项通过。CCX ZIP 校验通过，SHA-256 为 `feea5ad72cf4bb739554541a832dd521d4920ad8169b2ec4929f1f37a510406c`。Adobe UPIA 返回 `Installation Successful ... for all users`，退出码 0。需保存 Photoshop 文档并手动重启后确认面板底部为 0.8.2，再实机查看皇冠与卡片布局。本次本机验证未发起付费 API 请求。

---

## v0.8.1 本机验证记录

图像编辑与图像生成共用“透明背景”开关。图像编辑使用选区时，Seedream 5.5 请求发送 `background: transparent` 与 `output_format: png`，提示词引导保留主体和半透明边缘；仅上传参考图的编辑也使用相同参数。关闭开关时编辑请求明确发送 `background: opaque`。原有智能对象贴回和羽化流程不变；透明区域贴在原图上时会露出底层图像，结果卡中的 PNG 仍可保存或置入。

`npm run check` 通过，`npm test` 51 项通过。CCX ZIP 校验通过，SHA-256 为 `ff20a6f8037ba7b8a195e5e96ed9ace20b252cd90f69bb852b1af1f12f4ce880`。Adobe UPIA 返回 `Installation Successful ... for all users`，退出码 0。Photoshop 仍在运行，需保存文档并手动重启后确认面板底部为 0.8.1。尚未发起付费模型调用；透明背景、截图粘贴及 RunningHub 工作流仍需在 Photoshop 中实机验证。

---

## v0.8.0 本机验证记录

高级入口改用透明背景的本地 SVG 皇冠（仅简单矢量路径），底部文字为 `PS编辑助手·AYU·0.8.0`。新增 RunningHub 工作流 Z-Image 去伪存真（工作流 `2090648367851466753`，上传节点 `51`，最终保存节点 `310`）和 FLUX 提质增速高清放大（工作流 `2068164749141037057`，上传节点 `136`，最终保存节点 `101`）。三项高级应用共享选区、上传、粘贴及贴回羽化界面，标准智能超清仍是独立服务。成功任务只读取对应最终保存节点，避免取中途预览图。

`npm run check` 通过，`npm test` 50 项通过；CCX ZIP 校验通过，SHA-256 为 `d25ca1013aded394f4536842d26d2eb03a1dca8dc4127369bbc39169038856bd`。Adobe UPIA 报告 `Installation Successful ... for all users`，退出码 0。Photoshop 仍在运行，需保存文档并手动重启后确认面板底部为 0.8.0。SVG 在 UXP 内的实际显示、真实 RunningHub 付费任务与截图粘贴仍待本机验证；未发布到 GitHub。

---

## v0.7.1 本机验证记录

高级功能入口使用随包 PNG 皇冠图标，避免 UXP 内联 SVG 显示为方框；Kandinsky 工作面板新增独立的 0–70%、每档 5% 的贴回边缘过渡设置，并在捕获选区及最终贴回时使用。参考图排序把手固定为 22px 宽。截图粘贴回退改为在 Photoshop 临时文档中粘贴后直接“显示全部”并保存 PNG，不依赖 `Document.paste()` 的返回值；失败提示包含具体步骤，不再出现无上下文的 `undefined`。

`npm run check` 通过，`npm test` 47 项通过，包括 Kandinsky 独立羽化值、原生剪贴板回退和异常信息处理。`dist/PS-Edit-Assistant-0.7.1.ccx` ZIP 校验通过，包含皇冠 PNG 与 0.7.1 清单，SHA-256 为 `67c42464d3fe4e286d98350dccac0683dc2312fb6038fb0cc3311d3cdd9847f9`。Adobe UPIA 返回 `Installation Successful ... for all users`，退出码 0。当前 Photoshop 仍在运行；保存文档并手动重启后，面板底部应显示 0.7.1。真实截图剪贴板和 RunningHub 网络调用仍需在 Photoshop 内测试；本版尚未发布到 GitHub。

---

## v0.7.0 本机验证记录

本机源码增加独立的 RunningHub 高级应用入口和 Kandinsky 放大降噪工作面板；现有智能超清接口、尺寸档位和 Key 保持独立。局部重绘未接入。提示词 Ctrl+V 在 Clipboard API 报错时改走 Photoshop 临时文档粘贴，并保留具体错误供实机排查。

`npm test`：46 项离线测试通过，包含 RunningHub 图片上传、固定 AI 应用节点映射、任务续查、结果下载不附带 Key、选区贴回和剪贴板异常回退。`npm run check`：插件 JavaScript 语法检查通过。

尚未在 Photoshop 内验证网络、剪贴板来源或执行付费 RunningHub 任务；未推送 GitHub。已生成 `dist/PS-Edit-Assistant-0.7.0.ccx`，SHA-256 为 `338588ee2e4549ffa64f0331f9e4388461f7dd42a05451ca92e90dc91d63122c`，Adobe UPIA 报告 `Installation Successful ... for all users`。当前 Photoshop 仍在运行，须先保存文档并手动重启，再确认面板底部显示 0.7.0。本机依次验证选区、上传、粘贴三种输入，以及输出置入和“继续查询”。

---

## v0.6.1 验证记录

本版修正账号面板展开时误用横向 flex 布局造成的字段挤压，并将账号操作、参考图操作和结果操作按钮改为稳定的等宽双列 flex 排列。参考图清空操作移至标题行。布局未使用 UXP 不支持的 CSS Grid。

`npm test`：41 项离线测试通过。覆盖结果删除、耗时与提示词复用、无水印请求、选区参考排序后编号与 API 图片顺序、长按拖动、Ctrl+V 与粘贴事件图片导入、文字粘贴保持原生行为，以及 6000×4000 选区在 Photoshop 临时文档中缩至 3000×2000 并以 JPEG 质量 12 导出。智能对象贴回、蒙版、超清异步查询与错误回滚继续通过。

`npm run check`：全部插件 JavaScript 语法检查通过。Adobe UDT 打包成功，生成 `outputs/PS-Edit-Assistant-0.6.1.ccx`。Adobe UnifiedPluginInstallerAgent 返回 `Installation Successful ... for all users`。

尚未重启 Photoshop 或执行付费 API 请求。请在保存当前 PSD 后重启 Photoshop，确认增效工具中的版本为 0.6.1。安装器成功并不等于运行中的旧插件已热更新。
