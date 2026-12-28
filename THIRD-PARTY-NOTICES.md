# Third-party notices

The release bundle includes these runtime libraries and embeds the notices from the license files listed below.

| Package | Version | License notice |
|---|---|---|
| [PDF.js (pdfjs-dist)](https://github.com/mozilla/pdf.js) | 5.6.205 | [Apache-2.0](licenses/pdfjs-dist-5.6.205-Apache-2.0.txt) |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | 1.17.1 | [MIT](licenses/pdf-lib-1.17.1-MIT.txt) |
| @pdf-lib/standard-fonts | 1.0.0 | [MIT](licenses/pdf-lib-standard-fonts-1.0.0-MIT.txt) |
| @pdf-lib/upng | 1.0.1 | [License](licenses/pdf-lib-upng-1.0.1-license.txt) |
| pako | 1.0.11 | [License](licenses/pako-1.0.11-license.txt) |
| tslib | 1.14.1 | [License](licenses/tslib-1.14.1-license.txt), [copyright](licenses/tslib-CopyrightNotice.txt) |

These are fixed versions used by the existing v1.0.x runtime. The build transforms the PDF.js module wrapper to an embedded local loopback worker and blocks external runtime imports/network access. See `scripts/build.cjs`. Do not remove the upstream notices.

Development-only tools (not copied into the userscript) include @napi-rs/canvas, Playwright, PyMuPDF, Pillow and ReportLab. They retain their own licenses when installed. The repository does not redistribute their executable packages.

The sample PDF, SVG-like geometric shapes, bitmap and placeholder fixtures are generated for this repository; no real conversation screenshots or data assets are included.
