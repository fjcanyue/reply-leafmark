# 初始化与发布

ZIP 是准备提交的 Git 工作树，不包含 .git 历史、个人配置或已安装依赖。

```bash
cd reply-leafmark
git init -b main
npm install
npm run build
npm test
git add .
git commit -m "Initial release of ReplyLeafmark v1.0.0"
```

在 GitHub/GitLab 创建空仓库，将下面的 URL 替换为自己的真实仓库 URL：

```bash
git remote add origin <your-repository-url>
git push -u origin main
git tag -a v1.0.0 -m "v1.0.0"
git push origin v1.0.0
```

## 发布清单

- 检查 src/main.template.js 中 `@version` 与运行时 `VERSION`、package.json、README 和 CHANGELOG 一致。
- 发布时随安装脚本提供对应版本的源码和构建文件、`LICENSE` 以及第三方许可声明。保留固定依赖版本。
- 执行构建、逻辑、PDF 文件测试及可用浏览器回归。
- 检查 `git diff`；提交源码、实际构建产物和真实 npm 锁文件。
- 提交 `package-lock.json` 后将 CI 安装命令切换为 `npm ci`；在 CI 通过 `git diff --exit-code -- dist/` 之前，不要在文档中声明构建字节级可复现。当前锁文件解析自 npmmirror 镜像，CI 若需官方源请先重新生成。本机比对时注意：npm 原样解包的内嵌第三方文件（如 tslib）保留 CRLF 属预期，应按 `.gitattributes` 归一化后再比较（详见[测试说明](testing.md)）。
- GitHub Release 可上传 `dist/reply-leafmark.user.js` 作为安装资产，并在同一发布页提供生成它所用的源码。
- 所有示例仅允许合成占位内容；不要提交 `tests/output/`、`examples/.work/`、浏览器数据、真实 PDF 或聊天截图。

脚本现有 metadata 禁用自动远程更新；如未来启用，请在仓库所有者确认可信发布地址后谨慎配置，不应写入假定的仓库 URL。
