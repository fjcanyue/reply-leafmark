# ReplyLeafmark

**定位 ChatGPT 对话中的回复，将单条回复导出为可检索、带书签的 PDF。**

**v1.0.0** · **GPL-3.0-only** · **Chrome / Edge + Tampermonkey**

[English](README.en.md) · [安装脚本](dist/reply-leafmark.user.js) · [示例 PDF](docs/assets/placeholder-output.pdf) · [常见问题](docs/troubleshooting.md) · [更新日志](CHANGELOG.md)

面向 Chrome / Edge 和 Tampermonkey 的本地 Userscript。只导出用户点击的当前 AI 回复，而不是整个对话；通过浏览器原生打印保留可选择文字和矢量内容，针对长代码、复杂表格、Mermaid、图形、表单等富内容做适配，并支持实际 PDF 多级书签和上下条 AI 回复导航。

无需独立服务、API Key 或额外的桌面程序。导出及目录处理在浏览器内完成。

## 输出效果

[![三页占位 PDF 预览](docs/assets/preview-overview.png)](docs/assets/placeholder-output.pdf)

| 示例页面 | 内容 |
| --- | --- |
| 第 1 页 | 多级标题、普通段落、列表、表格、公式 |
| 第 2 页 | 展开的长代码块、卡片 |
| 第 3 页 | 流程图、合成图片、输入框、单选项及附件卡片 |

[打开完整 PDF](docs/assets/placeholder-output.pdf) · [查看第 1 页大图](docs/assets/preview-page-1.png)

### PDF 原生目录树

![从示例 PDF 提取的真实书签树及页面渲染](docs/assets/preview-bookmarks.png)

正式 PDF 中包含可展开、点击跳转的原生 Outline（书签树），不是插入到正文中的目录页。打开示例文件后，可以使用 PDF 阅读器自己的目录/书签侧栏导航。

## 功能特点

| 功能 | 说明 |
| --- | --- |
| **单条回复导出** | 每条 AI 回复旁提供 PDF、排版设置、图形修正按钮；不导出用户问题和其他回复。 |
| **原生 PDF 打印** | 独立打印页面、自动分页，保留普通正文的可选文字、可点击链接及可用矢量元素。 |
| **长代码完整展开** | 识别常见代码块、等宽字体滚动容器及部分 Shadow DOM 编辑器；移除内部滚动视口，保留换行与缩进，长行折行、长块跨页。 |
| **表格、图片和富图形** | HTML 表格分页、图片原始比例、自适应图形尺寸；对可捕获的 Mermaid/SVG、部分交互可视化及沙箱 iframe 保留布局。 |
| **表单与附件** | 将可读取输入值、多选/单选状态、文本域、引用链接和附件卡片转换为静态可打印内容。 |
| **可定制版式** | 正文、标题、代码字体独立设置；字号、行距、纸张、横竖向、边距、彩色/灰度和图形模式可调整。 |
| **PDF 多级书签** | H1–H6 标题转成目录树，优先链接坐标，退化时扫描视觉定位标记或匹配文字；无需将整个 PDF 栅格化。 |
| **对话导航** | 页面右侧的短横线支持悬停预览问题和回复、点击跳转。↑ / ↓ 可尝试加载相邻回复。 |
| **本地处理** | PDF.js 和 pdf-lib 内置在发布脚本中，无远程 JS 依赖，无会话 API 请求。 |

## 安装

1. 在 Chrome 或 Edge 中安装 [Tampermonkey](https://www.tampermonkey.net/)（篡改猴）。
2. 打开 [dist/reply-leafmark.user.js](dist/reply-leafmark.user.js)，在 GitHub 页面点击 **Raw**，按扩展提示安装。
3. 如果浏览器只显示源码：进入 Tampermonkey 管理面板，新建脚本，粘贴完整文件内容并保存。
4. 刷新 `chatgpt.com`，在 AI 回复下方找到 **PDF** 等按钮。

从 ChatGPT Reply PDF Studio 升级时，可在 Tampermonkey 编辑器中打开原条目并替换整段源码。若安装后出现两条脚本，请停用旧条目，再刷新 ChatGPT。旧版的自动远程更新已关闭。安装包已包含浏览器端所需依赖。

## 快速开始

### 1. 普通 PDF

1. 点击所需回复旁的 **PDF**。
2. 在排版预览中检查内容，可点击 **排版设置** 修改字体及尺寸。
3. 点击 **保存 PDF**，进入独立打印页（`about:blank`）。
4. 如不需要目录树，取消勾选 **打印目录定位标记**，再点击该页的保存 PDF。
5. 在浏览器打印对话框选择 **另存为 PDF**，建议关闭页眉页脚、开启背景图形，并与设置中的纸张保持一致。

> 脚本会尝试打开系统打印对话框。如自动打开且需要修改目录标记设置，先取消此次打印，再在独立页修改后重新打印。不要在原始 ChatGPT 页直接 Ctrl+P。

独立打印页工具栏依次为：**保存 PDF**（页面就绪前禁用）、**关闭**、**代码诊断**、**添加目录树**，以及「打印目录定位标记」复选框和状态提示。**代码诊断** 复制一份仅含代码块数量、裁切元素与滚动容器结构、尺寸的本地报告，不含回复正文、URL 或其他内容，用于反馈新版未识别的代码控件。打印对话框未自动弹出时，可在该页再次点击 **保存 PDF** 或按 Ctrl+P。在 ChatGPT 原页面，按 Esc 可关闭排版预览或排版设置；图形修正选区模式中按 Esc 取消。

### 2. 带目录树的 PDF

```mermaid
flowchart LR
    A["选择单条回复"] --> B["独立打印页"]
    B --> C["保存带标记的中间稿"]
    C --> D["添加目录树"]
    D --> E["核对标题定位"]
    E --> F["正式 PDF"]
```

- 独立打印页默认勾选 **打印目录定位标记（生成目录树时清除）**；保存 PDF 中间稿。
- 保持独立打印页及原对话页打开，点击 **添加目录树**，选择刚保存的中间 PDF。文件只在本地读取。
- 核对显示的标题数、定位数、页码及扫描状态。
- 点击 **生成带目录树的 PDF**，下载 `*-with-outline.pdf`。不会覆盖中间稿。
- 在 PDF 阅读器中打开目录树侧栏。如果未自动打开，可手动点击书签面板。

定位机制为当前打印会话的唯一链接标记 → 实际 PDF 页面中的二进制图形标记 → PDF 标题文字匹配。未定位时不会凭 HTML 高度猜测页码，允许手动校正或明确生成部分目录。

临时定位标记约占标题右侧 28 mm；较长标题可能折行。正式文件只在已识别的预留区域遮盖图形标记并移除临时链接，不重绘整页。无法识别的标记可能残留，界面会提示。旧版 v3.6 PDF 不含新版标记，建议重新打印。

### 3. 回复导航

页面右侧的每条短横线对应一条已加载的 AI 回复，当前阅读的回复会加深显示。向上滚动加载历史时，已出现的条目会保留在当前会话的导航中。将鼠标移到短横线上，或用 Tab 键聚焦，即可预览对应问题和回答的开头。点击短横线或按 Enter 跳转，网页暂时移出的回复会尝试重新加载。

在回复底部或悬浮导航的上下端点击 ↑ / ↓，可以尝试加载并定位相邻的 AI 回复。切换会话、手动滚动或再次点击上下箭头可以取消搜索。

导航仅使用网页可加载的现有内容，不调用私人会话接口；单次搜索最长约 25 秒/140 步。无法继续加载时提示重试，而不是将当前 DOM 数量当作总回复数。

## 排版设置

| 设置项 | 默认值 / 选项 |
| --- | --- |
| 正文、标题、代码字体 | 使用本机 CJK 及等宽字体回退链；可自行配置 CSS 字体族 |
| 正文字号 / 代码字号 / 表格字号 | 11 / 9 / 10 pt |
| 正文行距 | 1.6 |
| 纸张 | A4（另支持 A3、Letter、Legal） |
| 方向与边距 | 纵向，四边 16 mm |
| 图片 / 彩色 | 开启 |
| 保留原始图形 / 沙箱抓取 | 开启，可独立关闭 |
| 图形模式 | smart（默认）、vector、raster（实验） |
| 栅格倍率 | 3×，可选 2–4× |
| PDF 目录最大层级 | 6，可选 1–6 |
| 打开 PDF 时建议显示目录树侧栏 | 开启，可关闭 |
| 预览就绪后自动打开打印对话框 | 关闭，可开启 |
| 回复导航 | 开启，可关闭 |

- **smart**：优先原生元素或冻结可读取布局，适合大多数回复。
- **vector**：优先保留 DOM/SVG 的打印能力；当前与 smart 共享主要渲染路径。
- **raster**：仅尝试对隔离的图形进行 SVG/foreignObject 栅格重绘；失败时保留原布局并提示，不是浏览器全页面截图。

## 隐私和权限

- 只复制当前选择回复；不调用 ChatGPT 会话 API，不读取 Cookie、Token 或剪贴板。
- 无 `@require`、`@connect` 或特权跨域请求；PDF.js 和 pdf-lib 以固定版本内嵌。
- 可选图形捕获可能重新加载原页面已有图片 URL。受限沙箱图形通过精确来源、直接父子窗口和随机请求标识的静态快照通信，接收端再次校验。不需要沙箱时可关闭。
- PDF 目录分析使用用户手动选择的本地文件，限制 128 MB / 600 页，不支持密码保护或加密 PDF。临时标记链接使用保留的 `.invalid` 域名、随机标识和标题编号，不包含正文或身份信息。
- 现有 PDF 书签可能被替换；不覆盖原文件。请只选择本次打印的中间稿。

完整说明见 [SECURITY.md](SECURITY.md) 与 [架构](docs/architecture.md)。

## 已知限制

- 源页面虚拟化、封闭 Shadow DOM、受跨域保护的图片、不可读 Canvas 或沙箱可能导致内容无法完全捕获；脚本不会凭空恢复未渲染的代码行。
- ChatGPT 的 DOM 和可视化组件会变化。软件不保证每种图形的像素级一致；必要时使用图形修正、调整纸张或图形模式。
- Windows Microsoft Print to PDF 等驱动可能丢弃文字、链接甚至图形标记。优先使用浏览器内置另存为 PDF。视觉标记可提高兼容性，但不能保证所有打印驱动。
- 导航受网站当前会话实际加载范围限制，不读取隐藏历史。
- 当前 v1.0.0 已包含打印准备期间的交互守卫：独立打印页准备中不接受新的预览或图形设置重抓，避免旧预览层残留及打印与预览不一致；真实 Chrome/Edge/Tampermonkey 端到端回归仍待验证。测试情况见 [测试说明](docs/testing.md)。

## 文档导航

| 文档 | 内容 |
| --- | --- |
| [架构说明](docs/architecture.md) | 导出管线、模块与关键函数、书签定位、内嵌依赖与限制参数 |
| [构建和测试](docs/testing.md) | 环境要求、测试命令、回归覆盖、重建可复现性说明与 CI 状态 |
| [常见问题](docs/troubleshooting.md) | 按钮、打印、图形、代码与目录定位问题排查 |
| [安全与隐私](SECURITY.md) | 权限边界、本地处理范围、风险提示与漏洞报告方式 |
| [贡献指南](CONTRIBUTING.md) | 提交流程、设计原则与报告要求 |
| [发布指南](docs/releasing.md) | 仓库初始化、发布清单与自动更新策略 |
| [第三方声明](THIRD-PARTY-NOTICES.md) | 内嵌运行库及其许可文件 |
| [更新日志](CHANGELOG.md) | 版本历史 |

## 开发

普通使用者**不需要**本节步骤。建议 Node.js 24（最低 22.13）、Python 3.12。

```bash
npm install
npm run build
npm test
```

构建可在依赖安装后离线执行，生成同一个发布脚本。所有直接依赖使用精确版本；package-lock.json 已于 2026-12-23 通过 npm 安装生成（解析自 npmmirror 镜像，与 package.json 精确版本一致），建议将它提交到仓库并将 CI 安装命令改为 npm ci；如需以官方 registry 为准，可删除后用 registry.npmjs.org 重新生成。在 CI 门禁通过前，不同环境的重建产物可能出现字节级差异（模板与自研模块部分保持一致，差异位于内嵌第三方依赖区的换行符；详见[测试说明](docs/testing.md)的重建可复现性一节）。

如要运行 PDF 文件级测试、生成占位示例：

```bash
python -m pip install -r requirements-dev.txt
npm run test:pdf
npm run example
```

Linux PDF 测试需要 Noto Sans CJK Regular/Bold 字体；其它平台可用环境变量指定对应字体文件。浏览器集成测试额外运行：

```bash
python -m playwright install chromium
npm run test:browser
```

详细环境、断言、测试命令和已验证结果见 [测试说明](docs/testing.md)。

## 仓库结构

```text
reply-leafmark/
├── .github/              # CI、Issue/PR 模板
├── src/                  # 原创用户脚本源码
│   ├── main.template.js  # 捕获、布局、预览、独立打印、沙箱 bridge
│   ├── markers.js        # 打印定位标记编码和视觉扫描
│   ├── outline.js        # PDF 标题定位和书签写入
│   ├── outline-ui.js     # 本地 PDF 选择与目录交互
│   └── navigation.js     # 动态回复导航
├── scripts/build.cjs     # 离线单文件构建
├── dist/                 # 可直接安装的发布脚本（生成文件）
├── tests/                # 逻辑、PDF 文件、浏览器集成测试
│   └── fixtures/         # 合成 HTML 测试页面
├── examples/             # 可复现的占位 PDF/预览生成程序
├── docs/                 # 架构、问题排查、测试、发布说明
│   └── assets/           # 合成示例 PDF 及图片
├── licenses/             # 运行时第三方许可
├── package.json
├── requirements-dev.txt
├── CHANGELOG.md
├── CONTRIBUTING.md
├── SECURITY.md
└── LICENSE
```

请修改 `src/` 而不是手工编辑 `dist/`，再运行构建并提交源码和生成脚本。详见 [架构](docs/architecture.md)、[贡献指南](CONTRIBUTING.md) 与 [发布指南](docs/releasing.md)。

## 许可证

项目原创代码采用 GNU 通用公共许可证第 3 版（`GPL-3.0-only`）。完整许可文本见 [LICENSE](LICENSE)。内置开源组件的许可和版权声明列于 [第三方声明](THIRD-PARTY-NOTICES.md) 和 [licenses/](licenses/)。

本项目独立开发，与 OpenAI、ChatGPT、Tampermonkey 官方无隶属关系。
