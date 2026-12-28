# ReplyLeafmark

**Navigate ChatGPT replies and export one reply as a searchable PDF with bookmarks.**

v1.0.0 · GPL-3.0-only · Chrome / Edge + Tampermonkey

[中文文档](README.md) · [Install script](dist/reply-leafmark.user.js) · [Sample PDF](docs/assets/placeholder-output.pdf)

![Synthetic PDF output preview](docs/assets/preview-overview.png)

## Features

- Export the selected assistant reply only, with a dedicated native print page.
- Configurable body, heading and code fonts, paper layout and print colors.
- Expand supported scrolling code blocks and preserve indentation, line breaks and syntax colors.
- Capture supported tables, images, SVG/Mermaid diagrams, sandbox graphics, form states and attachment cards.
- Add genuine hierarchical PDF bookmarks by matching local print links, visual tags or title text.
- Floating navigation on the right. Hover over a marker or focus it with Tab to preview the question and answer. Click a marker or press Enter to jump. The arrows can load adjacent replies on demand.
- Local PDF processing; no remote script dependency, conversation API, or API key.

## Install and use

Install Tampermonkey, open [the generated userscript](dist/reply-leafmark.user.js), select **Raw** on GitHub, and install it. Alternatively, paste the entire file into Tampermonkey. When upgrading from ChatGPT Reply PDF Studio, you can replace the source in the existing entry. If both entries appear, disable the old one, then refresh ChatGPT.

Click **PDF** under the desired reply. Review layout, then **Save PDF**. Prefer the browser's native **Save as PDF** destination.

For bookmarks, keep the temporary print-tag checkbox enabled. Save the intermediate PDF, return to the same print tab, click **Add PDF bookmarks**, select that local PDF, verify destinations and generate the final `-with-outline.pdf`. Recognized tags are covered in reserved heading space and temporary links removed. Unrecognized tags may remain; the UI warns. For an ordinary PDF, disable the tags before printing.

![Actual bookmark structure and PDF page render](docs/assets/preview-bookmarks.png)

## Settings and shortcuts

The **PDF settings** dialog covers body / heading / code fonts, sizes (11 / 9 / 10 pt), line height 1.6, paper (A4 / A3 / Letter / Legal), orientation, margins (16 mm), color or grayscale, image URL fallback, visual preservation and sandbox capture toggles, graphics mode `smart` / `vector` / `raster`, raster scale 2–4×, bookmark depth 1–6, suggesting the bookmark sidebar when opening the PDF (on), auto-opening the print dialog after preview (off), and reply navigation (on).

The standalone print tab offers **Save PDF** (disabled until ready), **Close**, a **Code diagnostics** button (copies a local structure-only report, no reply text), **Add PDF bookmarks**, the **temporary print-tag checkbox**, and a status line. If the print dialog does not open automatically, click **Save PDF** again or press Ctrl+P in that tab. `Esc` closes the preview or the settings dialog and cancels region picking.

## Privacy

- Only the clicked assistant reply is copied. No conversation API, cookies, tokens, or clipboard access.
- No `@require`, `@connect`, or remote code; PDF.js and pdf-lib are embedded at pinned versions.
- Sandbox-iframe capture uses exact-origin parent-window messaging with per-request random tokens and re-validates the decoded tree; it can be disabled in settings.
- Bookmark analysis reads only the local PDF you select (≤ 128 MB, ≤ 600 pages; encrypted or password-protected files are rejected).

## Known limitations

- Content that the page never rendered (virtualized editor lines, closed shadow roots, cross-origin-protected pixels) cannot be recovered.
- ChatGPT's DOM changes over time; capture fidelity of rich graphics is best-effort. Use the per-reply **Fix graphic** picker, another graphics mode, or A3/landscape when needed.
- Some print drivers (e.g. Windows "Microsoft Print to PDF") can drop text, links, or the temporary tags. Prefer the browser's built-in **Save as PDF** destination.
- Navigation can only reach what the site itself loads; it never shows a total reply count.
- Real-browser (Chrome/Edge + Tampermonkey) end-to-end regression is still pending; see [testing notes](docs/testing.md).

## Documentation

[Architecture (zh)](docs/architecture.md) · [Testing (zh)](docs/testing.md) · [Troubleshooting (zh)](docs/troubleshooting.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Releasing (zh)](docs/releasing.md) · [Third-party notices](THIRD-PARTY-NOTICES.md) · [Changelog](CHANGELOG.md)

## Development

```bash
npm install
npm run build
npm test
python -m pip install -r requirements-dev.txt
npm run test:pdf
```

Node 24 and Python 3.12 recommended.

See [architecture](docs/architecture.md), [tests](docs/testing.md), [contributing](CONTRIBUTING.md) and [security](SECURITY.md). Some documentation is in Chinese.

The project's original code is licensed under the GNU General Public License version 3 only (`GPL-3.0-only`). The bundled components carry their upstream notices. See the [license text](LICENSE) and [third-party notices](THIRD-PARTY-NOTICES.md).

The project is independently maintained and not affiliated with OpenAI or Tampermonkey.
