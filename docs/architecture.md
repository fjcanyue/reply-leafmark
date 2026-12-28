# 架构

## 1. 导出管线

```mermaid
flowchart TD
    A["用户选择 AI 回复"] --> B["DOM / 状态校验"]
    B --> C["内容类型分类"]
    C --> D["普通文档流"]
    C --> E["长代码重建"]
    C --> F["图形静态快照"]
    F --> G["可选受限 iframe Bridge"]
    D --> H["清理后预览"]
    E --> H
    F --> H
    G --> H
    H --> I["独立 about:blank 文档"]
    I --> J["浏览器原生打印"]
    J --> K["用户选择本地 PDF"]
    K --> L["链接 / 视觉标记 / 文字匹配"]
    L --> M["pdf-lib 写入 Outline"]
```

普通正文与复杂可视化的捕获路径分离。代码优先识别，并尽可能重建为可分页文本；不把滚动容器当成定高图形。图形通过可读取的 DOM、SVG、图片或 Shadow DOM 快照保留几何关系。复制后的独立打印页不继承原网站的打印 CSS、滚动锁和浮层。

## 2. 源码模块

| 文件 | 职责 |
| --- | --- |
| `src/main.template.js` | 元数据、设置、按钮、DOM 发现、安全校验、图形/代码分类、预览、打印、桥接 |
| `src/navigation.js` | 会话/回复身份、去重、相邻回复查找、分步滚动动态加载、状态 |
| `src/markers.js` | 随机打印标记、位模式、校验码、PDF 渲染像素扫描 |
| `src/outline.js` | 标题层级、PDF.js 分析、页码/位置判定、PDF 原生 Outline 写入 |
| `src/outline-ui.js` | 本地选择文件、匹配结果、手动校正、下载 |
| `scripts/build.cjs` | 内联源模块、递归打包 pdf-lib 内部依赖、封装 PDF.js worker，生成一个 userscript |

由于历史版本（内部代号 v3.7，现发布为 v1.0.0）的模块在同一个闭包共享设置和辅助函数，仓库整理保留原模板插入方式，而不是大规模转 ES Modules 造成行为变化。

## 3. PDF 书签

- 每次独立打印页建立独立标识。对合法标题添加唯一 ID 图形，链接使用保留的 invalid 域名。
- 分析当前打印 PDF 时，优先读取相匹配的链接矩形。如缺失，对页面进行本地高倍率渲染以检测具有校验的二进制标记。
- 文字兜底按实际 PDF 文本及坐标、标题顺序和候选位置进行保守匹配。
- 使用 pdf-lib 写入 PDF Outline 对象与具体页/坐标引用，必要时请求阅读器打开书签侧栏。
- 在可信的独立标记区域覆盖白色矩形并移除当前打印标记链接；这不是重绘正文或从 PDF 内容流彻底删除原图形指令。

## 4. 运行时与依赖

内嵌 PDF.js 5.6.205、pdf-lib 1.17.1 及精确固定的依赖。未调用远程 CDN。PDF.js 本地 loopback worker 包装保留许可并封锁外部 imports / 网络；图形桥接仅传输静态数据。详情参见 [安全说明](../SECURITY.md)。

没有新增后端、服务器、浏览器调试协议、持久化会话索引或真实用户数据样例。

## 5. 关键函数索引

供阅读和修改源码时快速定位；函数均在同一闭包内共享辅助工具，构建时由 `scripts/build.cjs` 按标记注入模板。

| 入口 | 位置 | 职责 |
| --- | --- | --- |
| `scan` / `queueScan` | main.template.js | 发现回复、注入每条回复按钮与悬浮导航 |
| `openPreview` / `prepareSnapshot` | main.template.js | 等待渲染稳定、抓取 iframe、生成预览快照 |
| `copyNode` / `makeContent` | main.template.js | 白名单 DOM 复制、属性/CSS 净化、引用重映射 |
| `copyCode` / `codeBodies` / `codeWrapper` | main.template.js | 代码控件识别与可分页文本重建 |
| `freezeVisual` / `isVisualRoot` | main.template.js | 图形边界判定与布局冻结（Shadow DOM 孤岛） |
| `installFrameBridge` / `requestFrame` / `decodeVisual` | main.template.js | 沙箱 iframe 静态快照的收发与净化 |
| `rasterizeVisual` | main.template.js | 实验性 SVG/foreignObject 栅格重绘（失败保留矢量） |
| `printReply` / `copyPrintTree` | main.template.js | 独立 about:blank 打印文档构建与校验 |
| `navigateReply` / `navRecords` | navigation.js | 回复身份识别、去重、分步滚动动态加载 |
| `prepareOutlineHeadings` | outline.js | 标题层级收集、深度限制、标记注入 |
| `analyzeOutlinePDF` | outline.js | 链接 → 视觉标记 → 文字三级定位 |
| `writeOutlinePDF` | outline.js | PDF Outline 对象写入、标记遮盖与链接清理 |
| `installOutlineControls` | outline-ui.js | 本地文件选择、结果核对、手动校正与下载 |
| `makePrintMarker` / `detectMarkerPixels` | markers.js | 标记绘制与本地高倍率像素扫描 |

## 6. 桥接、标记与输出限制参数

以下数值与实现一一对应，修改时需同步更新本节与相关测试。

**沙箱帧桥接**

- 仅接受 `*.web-sandbox.oaiusercontent.com` 且为直接父窗口的消息；主页面来源限定 `chatgpt.com` / `chat.openai.com`。
- 每次请求使用 32 位十六进制随机 token；响应必须携带同一 token 并发往精确来源。
- 单帧快照节点数 ≤ 4500、深度 ≤ 80、数据 ≤ 24 MB；帧几何 ≤ 12000 × 24000；一次预览最多捕获 12 帧。
- 主页面每 700 ms 重试发送，总超时 4.8 s；帧端对同一请求限流 350 ms，并要求内容尺寸信号稳定后才回传。

**打印定位标记**

- 条带总宽 76 模块：左右各 2 模块白色静区，中间 72 个数据模块。
- 载荷 = 8 位前缀 + 14 个十六进制字符（8 位随机会话标识 + 4 位标题序号 + 2 位 CRC）× 4 位 + 8 位后缀；CRC 为 CRC-8（多项式 0x07、初值 0xA7）。
- 解码仅在精确整串匹配（含 CRC）时接受；按扫描线聚类，同一 ID 出现在相距较远的位置时判为歧义并丢弃。
- 标题右侧预留约 28 mm（标记本体 26 mm × 2.4 mm），正式 PDF 只在已识别标记的矩形上覆盖白色并删除对应临时链接。

**本地 PDF 分析与输出**

- 只处理用户手动选择的文件：≤ 128 MB、≤ 600 页；密码保护文件直接拒绝。
- 视觉扫描以 3 倍渲染页面，单页渲染面积上限 32M 像素，失败计入「视觉扫描失败页数」提示。
- 栅格重绘（实验）：倍率受 8192 px 上限与 28M 像素约束；包含非本地图像或输出近似空白时自动放弃并保留矢量/布局。
