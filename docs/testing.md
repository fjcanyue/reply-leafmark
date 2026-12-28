# 构建和测试

## 环境

- Node.js 24 推荐（最低 22.13）；使用 npm 安装固定版本依赖。
- Python 3.12 推荐，安装 `requirements-dev.txt`。
- Linux PDF 中文测试依赖 Noto Sans CJK Regular/Bold，Ubuntu 可安装 `fonts-noto-cjk`。其他平台可指定环境变量 `CGP_CJK_FONT_REGULAR`、`CGP_CJK_FONT_BOLD` 为真实本地字体文件路径。
- 浏览器测试依赖 Playwright Chromium；执行 `python -m playwright install chromium`，也可用 `CGP_CHROMIUM_PATH` 指定本机兼容 Chromium 可执行文件。

## 命令

```bash
npm install
npm run build
npm test
python -m pip install -r requirements-dev.txt
npm run test:pdf
npm run example
python -m playwright install chromium
npm run test:browser
```

如使用已有依赖目录，可设置 `CGP_NODE_MODULES` 的**绝对路径**。打包器不在运行时下载模块，重新构建的 dist 应与已提交文件一致。

测试输出保存在被 Git 忽略的 `tests/output/`；示例中间文件位于 `examples/.work/`。只有最终匿名示例和预览图进入 `docs/assets/`。

## 回归覆盖

| 命令/文件 | 测试范围 | 本次整理结果 |
|---|---|---|
| `npm run build` | 固定依赖、完整用户脚本 | 2026-12-23 于 Windows/Node 26 重建通过；可复现性说明见下节 |
| `npm test` | JS 语法、长代码和 DOM 导航模拟 | 通过，当前构建复跑通过 |
| `test_outline.cjs` / `verify_pdf_fixture.py` | 4 页 PDF、中文占位标题、重复/换行标题、精确位置、加密拒绝 | 通过，8 个多级书签、页面像素一致。本次整理移除仅测试可达的锚点定位路径后，原锚点断言改为文字匹配（预期页码不变），本机无 Python 未复跑，以 CI 为准 |
| `test_markers.cjs` / `verify_markers.py` | 28 页、44 个视觉标记、无提取文字/链接、错会话拒绝 | 通过，44/44 正确页码，非标记区域像素一致；当前构建于 Windows/Node 26 复跑通过 |
| `npm run example` | 3 页占位 PDF、11 个实际书签、图片渲染、链接清除 | 通过 |
| `test_offline.py` | 合成页面、shadow/iframe 图形、输入、代码、打印、文件选择、下载 | Python 语法通过；本次无 Chromium 二进制，未运行 |
| 实际 Windows Edge / Tampermonkey / 登录后 ChatGPT | 真实打印和动态 DOM | 待验证 |

逻辑测试使用 DOM 模拟，不是实际站点测试。PDF 文件级测试使用真实 PDF.js 和 pdf-lib 数据路径，由 PyMuPDF 独立读取和渲染验证。以实际浏览器输出作为示例的后续贡献，应重新执行端到端 suite，并保证示例内容是纯占位数据。

## 重建可复现性说明（2026-12-23）

在 Windows 11 / Node 26 / 全新 `npm install`（安装结果与 package.json 精确版本一致）下执行 `npm run build`，产物与当时整理包随附的用户脚本整文件哈希不同。核对结论：

- 将随附 dist 按构建标记拆包后，其模板与四个 `src/` 模块部分和当时源码**逐字节一致**；`npm test` 在随附版与重建版上均通过。
- 差异只出现在内嵌第三方依赖区。npm 按原样解包的 tslib 1.14.1 源文件本身使用 CRLF，构建会原样内嵌（284 个 CR 字节）；历史 v3.7 产物同样包含这些字节，属构建预期行为，不是依赖漂移。
- `.gitattributes` 将 `*.js`（含 dist）统一为 `text eol=lf`，提交与 `git diff` 时 CR 会被换行归一化掩盖；因此 CI 的 `git diff --exit-code -- dist/` 在 Linux 上仍是权威门禁，首次运行前不认定字节级可复现。
- 建议：首次联网安装后提交 `package-lock.json` 并切换 `npm ci`；如需本机比对构建一致性，应先按 `.gitattributes` 归一化换行再比较，或直接比较去除 CR 后的内容。

同日复核（本机无 Python）：`npm test` 与 `tests/test_markers.cjs`（44/44 标记、错误会话拒绝、链接清理、零网络请求）在重建产物上通过；`test:pdf`、`test:browser` 与示例生成未在本机执行，以 CI 为准。

本次代码审查后（同日）：`openPreview` 增加 `printing` 守卫、设置重抓增加打印守卫、构建移除未使用的 pdf.js `version` 导出、清理仅测试可达的锚点定位死路径（`getDestinations` 块、`viewLimits`、锚点 UI 标签与 CSS、`pt` 字段）；`tests/test_outline.cjs` 相应改为纯文字匹配断言。重建后 `npm test`、`test_markers.cjs` 复跑通过；`test_outline.cjs` 仍需 CI 或具备 Python 的环境验证。

## CI

`ci.yml` 自动构建、检查 dist、运行逻辑及 PDF 测试；`browser-regression.yml` 手动触发离线浏览器回归。配置随仓库交付，尚未在 GitHub 执行。package-lock.json 已于 2026-12-23 本地生成（npmmirror 镜像源、与 package.json 精确版本一致）；提交后应将 CI 安装命令切换为 npm ci，若希望 CI 走官方 registry，先删除该锁文件并用 registry.npmjs.org 重新生成。
