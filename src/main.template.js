// ==UserScript==
// @name         ReplyLeafmark
// @name:zh-CN   ReplyLeafmark · ChatGPT 回复导航与 PDF 导出
// @name:en      ReplyLeafmark · ChatGPT Reply Navigation & PDF Export
// @namespace    local.chatgpt.reply.pdf
// @version      1.0.0
// @description  Export one reply, add local PDF bookmarks and navigate assistant replies. No remote code.
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @run-at       document-idle
// @match        https://*.web-sandbox.oaiusercontent.com/*
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @downloadURL  none
// @updateURL    none
// @license      GPL-3.0-only
// ==/UserScript==

/* CGP_PROJECT_LICENSE */

/*
 * ReplyLeafmark
 * Copyright (c) ChatGPT Reply PDF Studio contributors
 * SPDX-License-Identifier: GPL-3.0-only
 * Embedded local PDF.js and pdf-lib retain their upstream notices.
 * Design: per-reply controls, native HTML print, local settings.
 * No remote @require, @connect, privileged network access, clipboard reads, or conversation API. The local PDF bundle disables network imports.
 * Only the clicked, currently rendered assistant message is copied.
 * Images are snapshotted when possible; optional fallback uses their existing URL.
 * PDF is produced by the browser's Save as PDF destination.
 */
(() => {
  'use strict';
  const MAIN_ORIGINS = new Set(['https://chatgpt.com','https://chat.openai.com']);
  const SANDBOX_HOST = /^(?:[a-z0-9-]+\.)+web-sandbox\.oaiusercontent\.com$/i;
  const FRAME_PROTOCOL = 'cgp-pdf-snapshot-v3';
  const IS_FRAME = window.parent !== window;
  // No UI, settings writes, or observation outside the main ChatGPT page.
  if (IS_FRAME ? !(location.protocol === 'https:' && SANDBOX_HOST.test(location.hostname) && window.parent === window.top) : !MAIN_ORIGINS.has(location.origin)) return;
  const VERSION = '1.0.0';
  const KEY = 'cgp-exporter-v1';
  const ROOT = 'cgp-exporter';
  const ACTIVE = 'cgp-pdf-active';
  const ACTIONS = 'cgp-pdf-actions';
  const ASSISTANT = '[data-message-author-role="assistant"], [data-message-role="assistant"], [data-chatgpt-search-unit-key$=":assistant"]';
  const USER = '[data-message-author-role="user"], [data-message-role="user"], [data-chatgpt-search-unit-key$=":user"]';
  const TURN = 'article[data-turn="assistant"], section[data-turn="assistant"], [data-testid^="conversation-turn"][data-turn="assistant"]';
  const MARKDOWN = '.markdown, .prose, [data-assistant-markdown], [data-message-content]';
  const NS = 'http://www.w3.org/2000/svg';
  const MATH = 'http://www.w3.org/1998/Math/MathML';
  const CJK = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "Segoe UI", sans-serif';
  const MONO = '"Cascadia Code", "JetBrains Mono", Consolas, "DejaVu Sans Mono", "Noto Sans Mono CJK SC", "Microsoft YaHei", monospace';
  const DEFAULT = Object.freeze({
    font: CJK, headingFont: '', codeFont: MONO,
    fontSize: 11, codeSize: 9, tableSize: 10, lineHeight: 1.6,
    paper: 'A4', landscape: false, top: 16, bottom: 16, left: 16, right: 16,
    images: true, color: true, autoPrint: false, preserveVisuals: true, frameBridge: true, visualMode: 'smart', rasterScale: 3, outlineDepth: 6, showOutline: true, replyNavigation: true
  });
  const PAPERS = { A4: [210, 297], A3: [297, 420], Letter: [215.9, 279.4], Legal: [215.9, 355.6] };
  const zh = /^(zh|yue)\b/i.test(navigator.language || '');
  const T = (en, cn) => zh ? cn : en;
  const L = {
    preview: T('Reply PDF preview', '\u56de\u590d PDF \u9884\u89c8'),
    settings: T('PDF settings', 'PDF \u8bbe\u7f6e'),
    print: T('Save as PDF', '\u4fdd\u5b58 PDF'),
    close: T('Close', '\u5173\u95ed'),
    apply: T('Apply', '\u5e94\u7528'),
    reset: T('Reset', '\u6062\u590d\u9ed8\u8ba4'),
    cancel: T('Cancel', '\u53d6\u6d88'),
    filename: T('PDF filename', 'PDF \u6587\u4ef6\u540d'),
    unavailable: T('Interactive content unavailable in static PDF', '\u6b64\u4ea4\u4e92\u5185\u5bb9\u65e0\u6cd5\u9759\u6001\u5bfc\u51fa'),
    noContent: T('No rendered reply content was found. Scroll to the reply and retry.', '\u672a\u627e\u5230\u5df2\u6e32\u67d3\u7684\u56de\u590d\uff0c\u8bf7\u6eda\u52a8\u5230\u56de\u590d\u540e\u91cd\u8bd5\u3002')
  };
  let settings = normalize(IS_FRAME ? {} : readSettings());
  let active = null;
  let scanTimer = 0;
  let printing = false;
  let preparing = false;
  let idCounter = 0;
  const manualVisuals = new WeakMap();
  let picking = null;

  function readSettings() {
    try { return typeof GM_getValue === 'function' ? GM_getValue(KEY, {}) : {}; }
    catch (_) { return {}; }
  }
  function persist(value) {
    try { if (typeof GM_setValue === 'function') GM_setValue(KEY, value); }
    catch (err) { console.warn('[Reply PDF] Settings could not be saved:', err); }
  }
  function bounded(value, fallback, min, max) {
    if (value === '' || value == null) return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }
  function font(value, fallback, optional = false) {
    if (typeof value !== 'string') return fallback;
    const f = value.trim();
    if (!f && optional) return '';
    if (!f || f.length > 350 || /[;{}<>\\\x00-\x1f]|url\s*\(|var\s*\(/i.test(f)) return fallback;
    return CSS.supports('font-family', f) ? f : fallback;
  }
  function normalize(value) {
    const s = value && typeof value === 'object' ? value : {};
    return {
      font: font(s.font, CJK), headingFont: font(s.headingFont, '', true), codeFont: font(s.codeFont, MONO),
      fontSize: bounded(s.fontSize, 11, 8, 18), codeSize: bounded(s.codeSize, 9, 6.5, 15),
      tableSize: bounded(s.tableSize, 10, 7, 16), lineHeight: bounded(s.lineHeight, 1.6, 1.2, 2.2),
      paper: Object.hasOwn(PAPERS, s.paper) ? s.paper : 'A4', landscape: s.landscape === true,
      top: bounded(s.top, 16, 6, 35), bottom: bounded(s.bottom, 16, 6, 35),
      left: bounded(s.left, 16, 6, 35), right: bounded(s.right, 16, 6, 35),
      images: s.images !== false, color: s.color !== false, autoPrint: s.autoPrint === true, preserveVisuals: s.preserveVisuals !== false, frameBridge: s.frameBridge !== false, visualMode: ['smart','vector','raster'].includes(s.visualMode) ? s.visualMode : 'smart', rasterScale: bounded(s.rasterScale,3,2,4), outlineDepth: Math.round(bounded(s.outlineDepth,6,1,6)), showOutline:s.showOutline!==false, replyNavigation:s.replyNavigation!==false
    };
  }
  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function button(text, action, cls = 'cgp-btn') {
    const b = el('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', (event) => {
      event.preventDefault(); event.stopPropagation(); action(event);
    });
    return b;
  }
  function addStyle(css) {
    if (typeof GM_addStyle === 'function') {
      const style = GM_addStyle(css);
      if (style && style.nodeType === 1) return style;
    }
    const style = el('style'); style.textContent = css;
    (document.head || document.documentElement).append(style);
    return style;
  }

  // UI is deliberately independent of ChatGPT's ever-changing utility classes.
  if (!IS_FRAME) addStyle(`
    .${ACTIONS}{display:flex!important;align-items:center!important;gap:6px!important;margin:8px 0 2px!important;padding:0!important;min-height:28px!important;width:100%!important;justify-content:flex-start!important;}
    .${ACTIONS} .cgp-inline{font:500 12px/1.2 system-ui,sans-serif!important;display:inline-flex!important;align-items:center!important;gap:5px!important;min-height:27px!important;padding:4px 9px!important;cursor:pointer!important;border:1px solid var(--border-light,#a0a0a055)!important;background:transparent!important;border-radius:6px!important;color:inherit!important;opacity:.8;}
    .${ACTIONS} .cgp-inline:hover{opacity:1;background:var(--main-surface-secondary,#a0a0a022)!important;}
    .${ACTIONS} .cgp-inline:disabled{opacity:.28!important;cursor:default!important;}
    .${ACTIONS} .cgp-inline[hidden]{display:none!important;}
    .cgp-floating-nav{
      --cgp-nav-inset:8px;--cgp-nav-width:32px;--cgp-nav-gap:12px;
      --cgp-nav-surface:var(--main-surface-primary,Canvas);
      --cgp-nav-text:var(--text-primary,CanvasText);
      --cgp-nav-muted:var(--text-secondary,color-mix(in srgb,var(--cgp-nav-text) 70%,var(--cgp-nav-surface)));
      position:fixed!important;inset-block:0!important;right:var(--cgp-nav-inset)!important;z-index:2147483500!important;
      display:grid!important;width:var(--cgp-nav-width)!important;height:max-content!important;margin-block:auto!important;
      color:var(--cgp-nav-text)!important;font:13px/1.5 system-ui,sans-serif!important;
    }
    .cgp-floating-nav[hidden],html.${ACTIVE} .cgp-floating-nav,body:has([data-cgp-picker]) .cgp-floating-nav{display:none!important;}
    .cgp-floating-nav .cgp-nav-markers{
      position:relative!important;max-height:min(48dvh,24rem)!important;overflow:auto!important;
      overscroll-behavior:contain!important;scrollbar-width:none!important;
    }
    .cgp-floating-nav :is(.cgp-nav-marker,.cgp-nav-button){
      display:grid!important;place-items:center!important;width:100%!important;margin:0!important;padding:0!important;
      border:0!important;border-radius:6px!important;background:transparent!important;color:inherit!important;cursor:pointer!important;
    }
    .cgp-floating-nav .cgp-nav-marker{height:16px!important;}
    .cgp-floating-nav .cgp-nav-marker::before{
      content:"";width:14px;height:2px;border-radius:2px;background:currentColor;opacity:.23;
      transition:transform 140ms ease,opacity 140ms ease;
    }
    .cgp-floating-nav .cgp-nav-marker[aria-current]::before{opacity:1;height:3px;}
    .cgp-floating-nav .cgp-nav-marker:is(:hover,:focus-visible)::before{opacity:1;transform:scaleX(1.35);}
    .cgp-floating-nav :is(.cgp-nav-marker,.cgp-nav-button):focus-visible{outline:2px solid currentColor!important;outline-offset:-2px!important;}
    .cgp-floating-nav .cgp-nav-button{height:28px!important;font:600 15px/1 system-ui,sans-serif!important;opacity:0;transition:opacity 140ms ease;}
    .cgp-floating-nav:is(:hover,:focus-within) .cgp-nav-button,.cgp-floating-nav .cgp-nav-button[aria-busy="true"]{opacity:1;}
    .cgp-floating-nav .cgp-nav-button:hover{background:var(--main-surface-secondary,#9992)!important;}
    .cgp-floating-nav .cgp-nav-preview,.cgp-floating-nav .cgp-nav-status:not(:empty){
      box-sizing:border-box!important;border:1px solid var(--border-light,color-mix(in srgb,currentColor 16%,transparent))!important;
      background:var(--cgp-nav-surface)!important;color:var(--cgp-nav-text)!important;box-shadow:0 4px 18px #0000000d!important;
    }
    .cgp-floating-nav .cgp-nav-preview{
      position:fixed!important;right:calc(var(--cgp-nav-inset) + var(--cgp-nav-width) + var(--cgp-nav-gap))!important;
      width:min(22rem,calc(100vw - var(--cgp-nav-inset) - var(--cgp-nav-width) - var(--cgp-nav-gap) - 12px))!important;
      max-height:calc(100dvh - 24px)!important;border-radius:16px!important;padding:13px 16px!important;
    }
    .cgp-floating-nav .cgp-nav-preview[hidden]{display:none!important;}
    .cgp-floating-nav .cgp-nav-preview::after{content:"";position:absolute;inset:0 calc(-1 * var(--cgp-nav-gap) - 1px) 0 auto;width:calc(var(--cgp-nav-gap) + 1px);}
    .cgp-floating-nav :is(.cgp-nav-question,.cgp-nav-answer){
      display:-webkit-box!important;-webkit-box-orient:vertical!important;overflow:hidden!important;overflow-wrap:anywhere!important;
    }
    .cgp-floating-nav .cgp-nav-question{-webkit-line-clamp:2!important;font-weight:650!important;}
    .cgp-floating-nav .cgp-nav-answer{-webkit-line-clamp:3!important;margin:5px 0 0!important;color:var(--cgp-nav-muted)!important;}
    .cgp-floating-nav .cgp-nav-status{position:absolute!important;right:calc(100% + 8px)!important;bottom:0!important;white-space:nowrap!important;}
    .cgp-floating-nav .cgp-nav-status:not(:empty){border-radius:8px!important;padding:4px 8px!important;font-size:12px!important;}
    @media(max-width:560px){.cgp-floating-nav{--cgp-nav-inset:1px;--cgp-nav-gap:6px;}}
    @media(pointer:coarse){.cgp-floating-nav .cgp-nav-marker{height:28px!important;}.cgp-floating-nav .cgp-nav-button{opacity:1;}}
    @media(prefers-reduced-motion:reduce){.cgp-floating-nav .cgp-nav-button,.cgp-floating-nav .cgp-nav-marker::before{transition:none!important;}}
    .cgp-nav-target{scroll-margin-top:90px!important;}
    [data-cgp-nav-highlight]{outline:2px solid #3b82f688!important;outline-offset:5px!important;border-radius:5px!important;}
    #${ROOT}{position:fixed!important;inset:0!important;z-index:2147483600!important;display:block!important;overflow:auto!important;overscroll-behavior:contain;background:#e6e9ed!important;color:#17202c!important;color-scheme:light!important;font:14px/1.4 system-ui,sans-serif!important;box-sizing:border-box!important;}
    #${ROOT} .cgp-toolbar{position:sticky!important;top:0!important;z-index:2!important;display:flex!important;align-items:center!important;flex-wrap:wrap!important;gap:9px!important;padding:12px 20px!important;background:#fff!important;border-bottom:1px solid #dce1e7!important;box-shadow:0 2px 8px #1823350b!important;}
    #${ROOT} .cgp-toolbar-title{font:650 14px/1.35 system-ui,sans-serif!important;white-space:nowrap;}
    #${ROOT} .cgp-toolbar-name{flex:1 1 200px!important;min-width:120px!important;max-width:700px!important;border:1px solid #d2d8e0!important;border-radius:6px!important;padding:7px 9px!important;background:#fff!important;color:#17202c!important;font:13px/1.35 system-ui,sans-serif!important;}
    #${ROOT} .cgp-btn,.cgp-settings-backdrop .cgp-btn{font:600 13px/1.2 system-ui,sans-serif!important;border:1px solid #cdd4dd!important;border-radius:7px!important;padding:8px 12px!important;background:#fff!important;color:#253449!important;cursor:pointer!important;white-space:nowrap!important;}
    #${ROOT} .cgp-primary,.cgp-settings-backdrop .cgp-primary{background:#263f62!important;color:#fff!important;border-color:#263f62!important;}
    #${ROOT} .cgp-btn:hover,.cgp-settings-backdrop .cgp-btn:hover{filter:brightness(.96);}
    #${ROOT} .cgp-btn:disabled{opacity:.5!important;cursor:wait!important;}
    #${ROOT} .cgp-status{font:12px/1.4 system-ui,sans-serif!important;color:#5a6779!important;padding:7px 20px!important;background:#f3f5f7!important;border-bottom:1px solid #dde2e8!important;}
    #${ROOT} .cgp-stage{display:block!important;min-width:max-content!important;padding:24px 16px 38px!important;box-sizing:border-box!important;}
    #${ROOT} .cgp-sheet{display:block!important;margin:0 auto!important;background:#fff!important;width:var(--cgp-page-w)!important;min-height:var(--cgp-page-h)!important;max-width:none!important;padding:var(--cgp-top) var(--cgp-right) var(--cgp-bottom) var(--cgp-left)!important;box-sizing:border-box!important;box-shadow:0 4px 26px #192b4329!important;}
    .cgp-settings-backdrop{position:fixed!important;inset:0!important;z-index:2147483640!important;display:grid!important;place-items:center!important;padding:16px!important;background:#14203388!important;color-scheme:light!important;}
    .cgp-settings-panel{background:#fff!important;color:#17202c!important;width:min(660px,100%)!important;max-height:92vh!important;overflow:auto!important;border:1px solid #dce1e7!important;border-radius:12px!important;box-shadow:0 12px 60px #0003!important;padding:22px!important;box-sizing:border-box!important;font:14px/1.4 system-ui,sans-serif!important;}
    .cgp-settings-panel h2{font:650 20px/1.25 system-ui,sans-serif!important;margin:0 0 6px!important;color:#17202c!important;}
    .cgp-settings-panel .cgp-help{font:12px/1.5 system-ui,sans-serif!important;color:#5a6779!important;margin:0 0 15px!important;}
    .cgp-settings-panel .cgp-form{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px 14px!important;}
    .cgp-settings-panel .cgp-field{display:flex!important;flex-direction:column!important;gap:4px!important;min-width:0!important;font:500 12px/1.3 system-ui,sans-serif!important;}
    .cgp-settings-panel .cgp-wide{grid-column:1/-1!important;}
    .cgp-settings-panel input:not([type=checkbox]),.cgp-settings-panel select{display:block!important;box-sizing:border-box!important;width:100%!important;min-height:33px!important;padding:6px 8px!important;border:1px solid #ccd3dd!important;border-radius:6px!important;background:#fff!important;color:#17202c!important;font:13px/1.3 system-ui,sans-serif!important;}
    .cgp-settings-panel .cgp-check{display:flex!important;align-items:center!important;gap:8px!important;font:13px/1.4 system-ui,sans-serif!important;}
    .cgp-settings-panel input[type=checkbox]{appearance:auto!important;width:15px!important;height:15px!important;accent-color:#263f62!important;}
    .cgp-settings-panel .cgp-footer{display:flex!important;justify-content:flex-end!important;flex-wrap:wrap!important;gap:8px!important;margin-top:18px!important;}
    @media(max-width:560px){.cgp-settings-panel .cgp-form{grid-template-columns:1fr!important;}}
    @media print{.${ACTIONS},.cgp-settings-backdrop,.cgp-floating-nav{display:none!important;}}
  `);

  // Common document typography. Keep native KaTeX, SVG and widget CSS in the same page.
  const CONTENT_CSS = `
    #${ROOT} .cgp-content{
      --text-primary:#202832;--text-secondary:#53606e;--text-tertiary:#687483;
      --main-surface-primary:#ffffff;--main-surface-secondary:#f5f6f8;--main-surface-tertiary:#eef0f3;
      --border-light:#dce1e7;--border-medium:#c9d0d8;--border-heavy:#9ca5b2;
      --surface-primary:#ffffff;--surface-secondary:#f5f6f8;--surface-tertiary:#eef0f3;
      color:#202832!important;color-scheme:light!important;background:#fff!important;
      font-family:var(--cgp-font)!important;font-size:var(--cgp-font-size)!important;line-height:var(--cgp-line)!important;
      font-weight:400!important;letter-spacing:normal!important;text-align:start!important;
      display:block!important;width:100%!important;max-width:none!important;min-width:0!important;height:auto!important;
      overflow:visible!important;overflow-wrap:break-word!important;word-break:normal!important;
      -webkit-print-color-adjust:exact;print-color-adjust:exact;
    }
    #${ROOT} .cgp-content,#${ROOT} .cgp-content *{box-sizing:border-box;}
    #${ROOT} .cgp-content :is(.markdown,.prose,[data-assistant-markdown],[data-message-content],.cgp-unscroll){
      max-width:100%!important;min-width:0!important;width:auto!important;max-height:none!important;height:auto!important;overflow:visible!important;
      font-family:inherit!important;font-size:inherit!important;line-height:inherit!important;color:inherit!important;
    }
    #${ROOT} .cgp-content :is(.cgp-unscroll){display:block!important;position:static!important;contain:none!important;}
    #${ROOT} .cgp-content > :first-child,#${ROOT} .cgp-content .markdown > :first-child,#${ROOT} .cgp-content [data-assistant-markdown] > :first-child{margin-top:0!important;}
    #${ROOT} .cgp-content :is(h1,h2,h3,h4,h5,h6):not(.katex *){
      color:#18283b!important;font-family:var(--cgp-heading)!important;font-weight:700!important;line-height:1.33!important;
      margin:1.05em 0 .42em!important;padding:0!important;border:0!important;letter-spacing:-.015em!important;
      break-after:avoid-page;page-break-after:avoid;break-inside:avoid;
    }
    #${ROOT} .cgp-content h1{font-size:1.75em!important;}
    #${ROOT} .cgp-content h2{font-size:1.40em!important;}
    #${ROOT} .cgp-content h3{font-size:1.20em!important;}
    #${ROOT} .cgp-content h4{font-size:1.10em!important;}
    #${ROOT} .cgp-content :is(h5,h6){font-size:1em!important;}
    #${ROOT} .cgp-content :is(p,li,dt,dd):not(.katex *):not(pre *){
      font-family:inherit!important;font-size:inherit!important;line-height:inherit!important;color:inherit!important;orphans:3;widows:3;
    }
    #${ROOT} .cgp-content p{margin:0 0 .65em!important;}
    #${ROOT} .cgp-content :is(b,strong){font-weight:700!important;}
    #${ROOT} .cgp-content :is(ul,ol):not(.katex *){display:block!important;margin:.45em 0 .75em!important;padding:0 0 0 1.55em!important;list-style-position:outside!important;}
    #${ROOT} .cgp-content ul{list-style-type:disc!important;}
    #${ROOT} .cgp-content ol{list-style-type:decimal!important;}
    #${ROOT} .cgp-content ul ul{list-style-type:circle!important;}
    #${ROOT} .cgp-content ul ul ul{list-style-type:square!important;}
    #${ROOT} .cgp-content li{display:list-item!important;margin:.25em 0!important;padding:0 0 0 .12em!important;}
    #${ROOT} .cgp-content li > p{margin:0 0 .35em!important;}
    #${ROOT} .cgp-content li > :is(ul,ol){margin:.25em 0 .35em!important;}
    #${ROOT} .cgp-content a{color:#285c93!important;text-decoration:underline!important;text-underline-offset:2px;overflow-wrap:anywhere;}
    #${ROOT} .cgp-content hr{border:0!important;border-top:1px solid #dce1e7!important;margin:1.15em 0!important;height:0!important;}
    #${ROOT} .cgp-content blockquote{border:0!important;border-radius:4px;background:#f4f6f8!important;padding:.65em .85em!important;margin:.8em 0!important;color:#344255!important;}
    #${ROOT} .cgp-content blockquote > :last-child{margin-bottom:0!important;}
    #${ROOT} .cgp-content :is(.cgp-codebox,pre){display:block!important;max-width:100%!important;min-width:0!important;height:auto!important;max-height:none!important;overflow:visible!important;position:static!important;break-inside:auto!important;page-break-inside:auto!important;}
    #${ROOT} .cgp-content .cgp-codebox{margin:.7em 0 1em!important;}
    #${ROOT} .cgp-content .cgp-code-language{font:600 8.5pt/1.3 var(--cgp-font)!important;color:#526070!important;background:#edf0f3!important;border:1px solid #dce2e8!important;border-bottom:0!important;border-radius:5px 5px 0 0!important;padding:5px 10px!important;margin:0!important;break-after:avoid-page;}
    #${ROOT} .cgp-content pre{margin:.7em 0 1em!important;padding:10px 12px!important;background:#f6f8fa!important;border:1px solid #dce2e8!important;border-radius:5px!important;color:#24292f!important;box-shadow:none!important;white-space:pre-wrap!important;overflow-wrap:anywhere!important;word-break:normal!important;tab-size:4!important;font:400 var(--cgp-code-size)/1.48 var(--cgp-mono)!important;-webkit-box-decoration-break:clone;box-decoration-break:clone;orphans:2;widows:2;}
    #${ROOT} .cgp-content .cgp-codebox > pre{margin:0!important;}
    #${ROOT} .cgp-content .cgp-code-language + pre{border-top-left-radius:0!important;border-top-right-radius:0!important;}
    #${ROOT} .cgp-content pre :is(code,span,div){font-family:var(--cgp-mono)!important;font-size:inherit!important;line-height:inherit!important;white-space:pre-wrap!important;overflow-wrap:anywhere!important;word-break:normal!important;max-width:100%!important;}
    #${ROOT} .cgp-content pre *{max-height:none!important;height:auto!important;overflow:visible!important;position:static!important;white-space:pre-wrap!important;}
    #${ROOT} .cgp-content pre code{display:block!important;padding:0!important;border:0!important;background:transparent!important;color:inherit!important;font-weight:400!important;}
    #${ROOT} .cgp-content :not(pre) > code:not(.katex *){font:400 .90em/1.4 var(--cgp-mono)!important;background:#f0f2f5!important;color:#27394f!important;border:0!important;border-radius:3px;padding:.10em .30em!important;white-space:break-spaces!important;overflow-wrap:anywhere!important;}
    #${ROOT} .cgp-content :is(pre,pre *)::selection{background:#dbeafe;}
    #${ROOT} .cgp-content table{display:table!important;width:100%!important;max-width:100%!important;min-width:0!important;table-layout:auto!important;border-collapse:collapse!important;border-spacing:0!important;margin:.8em 0 1em!important;color:#202832!important;background:#fff!important;font:400 var(--cgp-table-size)/1.45 var(--cgp-font)!important;break-inside:auto!important;}
    #${ROOT} .cgp-content thead{display:table-header-group!important;}
    #${ROOT} .cgp-content tbody{display:table-row-group!important;}
    #${ROOT} .cgp-content tfoot{display:table-footer-group!important;}
    #${ROOT} .cgp-content tr{display:table-row!important;break-inside:avoid;page-break-inside:avoid;}
    #${ROOT} .cgp-content :is(th,td){display:table-cell!important;min-width:0!important;max-width:none!important;height:auto!important;white-space:normal!important;overflow-wrap:anywhere!important;word-break:normal!important;padding:6px 8px!important;border:1px solid #dce1e7!important;vertical-align:middle!important;font-size:inherit!important;line-height:inherit!important;color:#202832!important;}
    #${ROOT} .cgp-content th{background:#edf1f5!important;font-weight:650!important;}
    #${ROOT} .cgp-content tbody td{background:#fff!important;}
    #${ROOT} .cgp-content tbody tr:nth-child(even) td{background:#f8fafc!important;}
    #${ROOT} .cgp-content :is(th,td) p{margin:0!important;}
    #${ROOT} .cgp-content caption{caption-side:top!important;text-align:left!important;font-weight:600!important;margin-bottom:6px!important;}
    #${ROOT} .cgp-content img{display:inline-block!important;max-width:100%!important;height:auto!important;object-fit:contain!important;vertical-align:middle!important;break-inside:avoid;}
    #${ROOT} .cgp-content img.cgp-block-img{display:block!important;margin:.55em auto!important;max-height:var(--cgp-image-max)!important;}
    #${ROOT} .cgp-content :is(figure,.cgp-visual){max-width:100%!important;min-width:0!important;overflow:visible!important;break-inside:avoid;page-break-inside:avoid;}
    #${ROOT} .cgp-content figure{margin:.8em 0!important;}
    #${ROOT} .cgp-content figcaption{font-size:.88em!important;color:#53606e!important;margin:.35em 0!important;}
    #${ROOT} .cgp-content svg:not(.katex svg){max-width:100%!important;vertical-align:middle;}
    #${ROOT} .cgp-content :is(.katex-display,[data-assistant-math-rendered="display"]){max-width:100%!important;overflow:visible!important;break-inside:avoid;page-break-inside:avoid;margin:.7em 0!important;}
    #${ROOT} .cgp-content .katex{color:#202832!important;}
    #${ROOT} .cgp-content .katex-mathml{position:absolute!important;clip:rect(1px,1px,1px,1px)!important;width:1px!important;height:1px!important;overflow:hidden!important;white-space:nowrap!important;}
    #${ROOT} .cgp-content .katex-mathml:only-child{position:static!important;clip:auto!important;width:auto!important;height:auto!important;overflow:visible!important;white-space:normal!important;}
    #${ROOT} .cgp-content math{max-width:100%!important;}
    #${ROOT} .cgp-content .cgp-unavailable{display:block!important;padding:8px 10px!important;margin:.5em 0!important;border:1px dashed #b9c1cb!important;border-radius:5px!important;color:#5a6779!important;font-size:.87em!important;}
    #${ROOT} .cgp-content .cgp-citation{display:inline-block!important;vertical-align:baseline!important;color:#52647a!important;font-size:.78em!important;line-height:1.35!important;background:#f1f3f5!important;border:1px solid #e1e5e9!important;border-radius:9px!important;padding:1px 6px!important;margin:0 3px!important;max-width:100%!important;white-space:normal!important;overflow-wrap:anywhere;}
    #${ROOT} .cgp-content .cgp-task{display:inline-block!important;margin-right:.35em!important;}
    #${ROOT} .cgp-content.cgp-gray{filter:grayscale(1);}
    /* v2: regular document flow and frozen visuals have independent formatting. */
    #${ROOT} .cgp-content .cgp-flow{display:block!important;position:static!important;width:auto!important;max-width:100%!important;min-width:0!important;height:auto!important;overflow:visible!important;float:none!important;transform:none!important;border:0!important;background:transparent!important;padding:0!important;margin:0!important;}
    #${ROOT} .cgp-content .cgp-codebox{display:block!important;border:0!important;background:transparent!important;padding:0!important;border-radius:0!important;box-shadow:none!important;}
    #${ROOT} .cgp-content .cgp-code-language{padding:5px 11px!important;font:600 8pt/1.25 var(--cgp-font)!important;background:#f0f3f6!important;color:#4c5968!important;}
    #${ROOT} .cgp-content .cgp-codebox pre{background:#f8fafc!important;border-color:#d8dfe7!important;padding:9px 11px!important;}
    #${ROOT} .cgp-content .cgp-codebox.cgp-short-code{break-inside:avoid!important;page-break-inside:avoid!important;}
    #${ROOT} .cgp-content pre .cgp-code-line{display:block!important;min-height:1em!important;}
    /* v3.5: let code fragment across physical pages; do not print a viewport. */
    #${ROOT} .cgp-content :is(.cgp-codebox,.cgp-codebox pre,.cgp-codebox code,.cgp-code-ancestor){height:auto!important;max-height:none!important;min-height:0!important;block-size:auto!important;max-block-size:none!important;min-block-size:0!important;overflow:visible!important;contain:none!important;content-visibility:visible!important;clip-path:none!important;transform:none!important;scrollbar-width:none!important;}
    #${ROOT} .cgp-content :is(.cgp-codebox pre,.cgp-codebox code,.cgp-codebox code *){white-space:pre-wrap!important;overflow-wrap:anywhere!important;word-break:normal!important;}
    #${ROOT} .cgp-content :is(.cgp-codebox pre,.cgp-codebox code,.cgp-code-ancestor){break-inside:auto!important;page-break-inside:auto!important;}
    #${ROOT} .cgp-content :is(.cgp-codebox,.cgp-codebox pre,.cgp-codebox code,.cgp-code-ancestor)::-webkit-scrollbar{display:none!important;}
    #${ROOT} .cgp-content table{table-layout:fixed!important;}
    #${ROOT} .cgp-content :is(th,td){padding:5px 7px!important;overflow-wrap:anywhere!important;word-break:normal!important;text-align:start;}
    #${ROOT} .cgp-content .cgp-table-compact :is(td,th){padding:4px 5px!important;}
    #${ROOT} .cgp-content .cgp-table-compact{font-size:calc(var(--cgp-table-size) * .92)!important;}
    #${ROOT} .cgp-content .cgp-keep-next{break-after:avoid-page!important;page-break-after:avoid!important;}
    #${ROOT} .cgp-content .cgp-visual-island{display:block!important;width:100%!important;min-width:0!important;max-width:100%!important;margin:.65em 0 .9em!important;padding:0!important;border:0!important;background:transparent!important;break-inside:avoid!important;page-break-inside:avoid!important;overflow:visible!important;}
    #${ROOT} .cgp-content img.cgp-block-img{width:auto!important;max-width:100%!important;height:auto!important;max-height:var(--cgp-image-max)!important;object-fit:contain!important;}
    #${ROOT} .cgp-content .cgp-image-frame{display:block!important;margin:.6em 0 .85em!important;break-inside:avoid!important;page-break-inside:avoid!important;text-align:center!important;}
    @media print{
      html.${ACTIVE},body.${ACTIVE}{display:block!important;position:static!important;inset:auto!important;width:auto!important;max-width:none!important;height:auto!important;min-height:0!important;max-height:none!important;margin:0!important;padding:0!important;overflow:visible!important;background:#fff!important;transform:none!important;contain:none!important;}
      body.${ACTIVE} > :not(#${ROOT}){display:none!important;}
      body.${ACTIVE} > #${ROOT}{display:block!important;position:static!important;inset:auto!important;width:auto!important;height:auto!important;min-height:0!important;max-height:none!important;margin:0!important;padding:0!important;overflow:visible!important;background:#fff!important;z-index:auto!important;transform:none!important;contain:none!important;}
      #${ROOT} :is(.cgp-toolbar,.cgp-status){display:none!important;}
      #${ROOT} :is(.cgp-stage,.cgp-sheet){display:block!important;width:auto!important;min-width:0!important;max-width:none!important;min-height:0!important;height:auto!important;max-height:none!important;overflow:visible!important;padding:0!important;margin:0!important;box-shadow:none!important;border:0!important;transform:none!important;contain:none!important;}
      #${ROOT} .cgp-content{break-inside:auto!important;page-break-inside:auto!important;}
    }
  `;
  addStyle(CONTENT_CSS);

  // Do not copy interactive app code. Clone only a small, inert vocabulary of elements.
  const HTML_TAGS = new Set('a abbr article aside b bdi bdo blockquote br caption cite code col colgroup dd del details div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd li main mark ol p q rp rt ruby s samp section small span strong sub summary sup table tbody td tfoot th thead time tr u ul var wbr'.split(' '));
  const SVG_TAGS = new Set('svg g path rect circle ellipse line polyline polygon text tspan textPath defs clipPath mask pattern marker linearGradient radialGradient stop symbol use image title desc filter feGaussianBlur feOffset feBlend feColorMatrix feComposite feFlood feMerge feMergeNode feDropShadow'.split(' '));
  const SAFE_HTML_ATTR = new Set('title lang dir colspan rowspan scope align start reversed value datetime open width height role aria-label aria-level'.split(' '));
  const SAFE_SVG_ATTR = new Set('id viewBox preserveAspectRatio width height x y x1 x2 y1 y2 cx cy r rx ry d points transform fill fill-opacity fill-rule stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset stroke-opacity opacity clip-path clip-rule mask filter marker-start marker-mid marker-end offset stop-color stop-opacity gradientUnits gradientTransform spreadMethod patternUnits patternContentUnits patternTransform markerWidth markerHeight markerUnits refX refY orient font-family font-size font-weight text-anchor dominant-baseline alignment-baseline dx dy rotate textLength lengthAdjust pathLength xmlns version href xlink:href filterUnits primitiveUnits stdDeviation in in2 result mode type values operator k1 k2 k3 k4 flood-color flood-opacity'.split(' '));
  const SAFE_STYLE = new Set('display flex-direction flex-wrap flex-grow flex-shrink flex-basis align-items align-self justify-content justify-items grid-template-columns grid-template-rows grid-column grid-row gap row-gap column-gap order text-align vertical-align white-space text-decoration text-decoration-line font-weight font-style font-size line-height letter-spacing color background-color border border-color border-width border-style border-radius padding padding-top padding-right padding-bottom padding-left margin margin-top margin-right margin-bottom margin-left width height max-width min-width max-height min-height aspect-ratio position top left right bottom transform transform-origin opacity fill stroke stroke-width stroke-dasharray stroke-dashoffset fill-opacity stroke-opacity text-anchor clip-path mask filter'.split(' '));
  const DROP_SELECTOR = 'script,style,link,meta,base,object,embed,applet,template,noscript,video,audio,source,track,dialog,nav,[data-message-attribution],[data-message-content-controls],[data-testid*="turn-action"],[data-testid*="copy-button"],[data-testid*="copy-code"],[data-testid*="feedback"],[data-testid*="regenerate"],[data-testid*="thinking"],[data-testid*="reasoning"],.sr-only,.screen-reader-only,.'+ACTIONS+',#'+ROOT;
  const ACTION_RE = /^(copy( code| response| message)?|edit|retry|regenerate|like|dislike|good response|bad response|read aloud|stop|share( prompt| response)?|download|more( actions| options)?|report|open menu|\u590d\u5236|\u91cd\u65b0\u751f\u6210|\u5206\u4eab|\u8d5e|\u6717\u8bfb|\u4e0b\u8f7d)$/i;

  function safeUrl(raw, image = false) {
    if (!raw) return '';
    try {
      if (!image && raw[0] === '#') return raw;
      const u = new URL(raw, location.href);
      if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
      if (!image && u.protocol === 'mailto:') return u.href;
      if (image && u.protocol === 'blob:') return u.href;
      if (image && /^data:image\/(?:png|jpeg|jpg|gif|webp|avif|svg\+xml|bmp|ico)(?:;|,)/i.test(raw)) return raw;
    } catch (_) { /* malformed */ }
    return '';
  }
  function safeCssValue(value) {
    // Local SVG fragment references are safe; external CSS URL values are not copied.
    const v = String(value || '');
    if(/(?:image-set|src|paint)\s*\(|@import/i.test(v))return false;
    return !/expression\s*\(|@import|javascript\s*:|behavior\s*:/i.test(v) && !/url\s*\(\s*['"]?(?!#)/i.test(v.replace(/url\(\s*['"]?#[-\w:.]+['"]?\s*\)/gi, ''));
  }
  function styleCopy(source, target, visual) {
    if (!source.style || !target.style) return;
    for (let i = 0; i < source.style.length; i++) {
      const name = source.style[i];
      if (!SAFE_STYLE.has(name)) continue;
      const value = source.style.getPropertyValue(name);
      if (!safeCssValue(value) || (name === 'position' && /fixed|sticky/i.test(value))) continue;
      // Layout clamps from the web UI are not wanted in a printed document.
      if (!visual && /^(width|min-width|max-width|height|max-height|min-height|position|top|right|bottom|left|transform|transform-origin)$/.test(name)) continue;
      if (!visual && name === 'color') continue;
      target.style.setProperty(name, value);
    }
  }
  function colorForPaper(color) {
    const m = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)/.exec(color || '');
    if (!m) return '';
    let rgb = m.slice(1, 4).map(Number);
    const lum = a => a.map(x => x / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4).reduce((s, x, i) => s + x * [.2126, .7152, .0722][i], 0);
    const bg = lum([246, 248, 250]);
    if ((bg + .05) / (lum(rgb) + .05) >= 4.5) return `rgb(${rgb.map(Math.round).join(',')})`;
    // Darken light-theme-incompatible syntax colors without losing their hue.
    while ((bg + .05) / (lum(rgb) + .05) < 4.5 && Math.max(...rgb) > 0) rgb = rgb.map(x => x * .90);
    return `rgb(${rgb.map(Math.round).join(',')})`;
  }
  function hidden(source, ctx) {
    if (source.hidden || source.matches(DROP_SELECTOR)) return true;
    // KaTeX visually hides its accessibility MathML; preserve its markup.
    if (source.closest('.katex-mathml')) return false;
    if (ctx.inSvg || ctx.inMath) return false;
    const cs = getComputedStyle(source);
    return cs.display === 'none' || cs.visibility === 'hidden';
  }
  function placeholder(ctx, label) {
    ctx.warnings.add(label);
    return el('div', 'cgp-unavailable', label);
  }
  function localImageUrl(raw) {
    const v = safeUrl(raw, true);
    return /^(?:data:image\/|blob:)/i.test(v) ? v : '';
  }
  function bestExistingImage(source) {
    // Only use image URLs already supplied by the rendered page. Prefer an explicitly
    // declared higher-resolution variant, never guess URL parameters or call an API.
    const current = safeUrl(source.currentSrc || source.getAttribute('src'), true);
    const raw = source.getAttribute('srcset') || '';
    if (!raw || /data:/i.test(raw)) return current;
    const candidates = raw.split(',').map(item => {
      const m = item.trim().match(/^(\S+)\s+(\d+(?:\.\d+)?)(w|x)$/);
      return m && { url: safeUrl(m[1], true), score: Number(m[2]), unit: m[3] };
    }).filter(x => x && x.url);
    if (candidates.length && candidates.every(x => x.unit === candidates[0].unit)) {
      candidates.sort((a,b)=>b.score-a.score);
      return candidates[0].url || current;
    }
    return current;
  }
  function copyImage(source, ctx, frozen = false) {
    const img = el('img');
    img.alt = source.alt || '';
    img.decoding = 'sync'; img.loading = 'eager'; img.referrerPolicy = 'no-referrer';
    const r = source.getBoundingClientRect();
    const nw = source.naturalWidth, nh = source.naturalHeight;
    const original = source.currentSrc || source.getAttribute('src') || '';
    let data = IS_FRAME ? (rasterData(original) ? original : '') : localImageUrl(original);
    // A vector image must stay vector; a high-res existing source should not be
    // downsampled to screen CSS pixels. Otherwise prefer a local pixel snapshot.
    const preferred = ctx.settings.images ? bestExistingImage(source) : '';
    if (!data && preferred && (preferred !== original || /\.svg(?:[?#]|$)/i.test(preferred))) data = preferred;
    if (!data && source.complete && nw > 0 && nh > 0) {
      try {
        const scale = Math.min(1, 8192 / Math.max(nw, nh), Math.sqrt(32000000 / (nw * nh)));
        const canvas = el('canvas');
        canvas.width = Math.max(1, Math.round(nw * scale)); canvas.height = Math.max(1, Math.round(nh * scale));
        canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
        data = canvas.toDataURL('image/png');
      } catch (_) { /* CORS-protected pixels */ }
    }
    if (!data && ctx.settings.images) data = preferred || safeUrl(original, true);
    if (!data) return placeholder(ctx, T('Image not available: ', '图片无法导出：') + (img.alt || T('unreadable image', '无法读取')));
    const w = r.width || nw, h = r.height || nh;
    if (!frozen) {
      // Large images get their own block. Do not upscale a thumbnail to fill the page.
      if (w > 100 || h > 100) {
        img.classList.add('cgp-block-img');
        if (w) img.style.setProperty('max-width', `min(100%, ${Math.round(w)}px)`, 'important');
      } else if (w) img.style.width = Math.round(w) + 'px';
    }
    img.src = data;
    // If an explicitly advertised higher-resolution variant is inaccessible,
    // retry the image that was already visible, subject to the same setting.
    const fallback = ctx.settings.images ? safeUrl(original, true) : '';
    if (fallback && fallback !== data) img.addEventListener('error', () => { img.src = fallback; }, {once:true});
    return img;
  }
  function copyCanvas(source, ctx) {
    try {
      const data = source.toDataURL('image/png');
      if (!data || data === 'data:,') throw new Error('Empty canvas');
      const img = el('img', 'cgp-block-img');
      img.alt = source.getAttribute('aria-label') || 'Canvas';
      const r = source.getBoundingClientRect();
      if (r.width) img.style.setProperty('max-width', `min(100%, ${Math.round(r.width)}px)`, 'important');
      img.src = data; return img;
    } catch (_) { return placeholder(ctx, L.unavailable + ' (canvas)'); }
  }
  function rememberId(source, target, ctx) {
    const old = source.getAttribute('id');
    if (!old) return;
    if (!ctx.ids.has(old)) ctx.ids.set(old, 'cgp-copy-' + (++idCounter));
    target.setAttribute('id', ctx.ids.get(old));
  }
  // Convert code to normal printable text, not a clone of the web editor.
  // No original height, overflow, flex/grid, transform or scrolling UI survives.
  function copyCode(source, ctx, detectedLanguage = '') {
    const original = source.localName==='pre' && source.children.length===1 && source.firstElementChild.matches('code') ? source.firstElementChild : source;
    const editor = original.closest('.cm-editor,.monaco-editor,.CodeMirror,[contenteditable="true"]');
    const box = el('div', 'cgp-codebox');
    const langClass = [...original.classList, ...source.classList].find(c => /^language-[\w+#.-]+$/i.test(c));
    const language = detectedLanguage || original.getAttribute('data-language') || source.getAttribute('data-language') || (langClass ? langClass.replace(/^language-/i, '') : '');
    if (language && language.length < 50) box.append(el('div', 'cgp-code-language', language));
    const pre = el('pre'); const code = el('code');
    const baseColor = getComputedStyle(original).color;
    const skip = 'button,[role="button"],svg,.cm-gutters,.cm-gutter,.line-numbers-rows,.gutter,[data-testid*="line-number" i]';
    const isGutter = n=>n.matches('.line-number,.linenumber,[class*="lineNumber"],[class*="LineNumber"]') && /^\s*\d*\s*$/.test(n.textContent);
    const isRow = n=>n.nodeType===1&&(n.matches('.cm-line,.view-line,.CodeMirror-line,[data-code-line],[class*="code-line" i]') || /^(block|list-item|flow-root|flex|grid|table-row)$/.test(getComputedStyle(n).display));
    const excluded = n=>n.nodeType===1&&(n.matches(DROP_SELECTOR)||n.matches(skip)||isGutter(n)||n.hidden||/^(none)$/.test(getComputedStyle(n).display)||getComputedStyle(n).visibility==='hidden');
    // Read actual DOM text, including content outside the viewport. Add explicit
    // newlines for block/row-based editors; do not depend on scrollTop/innerText
    // or measure a screenshot. Only text and safe syntax styles are retained.
    function read(n, inherited=null) {
      if(n.nodeType===3)return n.nodeValue?[{value:n.nodeValue.replace(/\r\n?/g,'\n'),style:inherited}]:[];
      if(n.nodeType!==1||excluded(n))return [];
      const c=getComputedStyle(n);
      if(n.localName==='br')return [{value:'\n'}];
      const style={color:c.color!==baseColor?colorForPaper(c.color):'',bold:Number(c.fontWeight)>=600,italic:c.fontStyle==='italic'};
      const children=composedChildren(n).filter(x=>(x.nodeType===1||x.nodeType===3)&&!excluded(x));
      // A standalone placeholder BR in an empty editor line is not an extra
      // newline: the parent's line separator already represents it.
      if(n!==original&&isRow(n)&&children.length===1&&children[0].nodeType===1&&children[0].localName==='br')return [];
      const hasRows=children.some(isRow);
      let out=[], previous=null;
      for(const child of children){
        if(hasRows&&child.nodeType===3&&!child.nodeValue.trim()&&child.nodeValue.includes('\n'))continue;
        const row=isRow(child), parts=read(child,style);
        if(!parts.length&&!row)continue;
        if(previous!==null&&(previous.row||row)){
          const ends=out.at(-1)?.value.endsWith('\n'), starts=parts[0]?.value.startsWith('\n');
          if((previous.row&&row)||(!ends&&!starts&&out.length&&parts.length))out.push({value:'\n'});
        }
        for(const part of parts)out.push(part);previous={row};
      }
      return out;
    }
    let chunks=read(original);
    if(!chunks.length && (original.innerText||'').trim())chunks=[{value:original.innerText}];
    // Merge same-style fragments to keep DOM size manageable for large replies.
    let lastKey=null,lastNode=null;
    for(const {value,style} of chunks){
      const key=style?JSON.stringify(style):'';
      if(lastNode && key===lastKey){lastNode.appendData(value);continue;}
      lastKey=key;lastNode=document.createTextNode(value);
      if(style&&(style.color||style.bold||style.italic)){
        const token=el('span');if(style.color)token.style.setProperty('color',style.color,'important');if(style.bold)token.style.fontWeight='600';if(style.italic)token.style.fontStyle='italic';
        token.append(lastNode);code.append(token);
      }else code.append(lastNode);
    }
    if(editor || source.matches('.cm-content,.view-lines,.CodeMirror-code'))ctx.warnings.add(T('Editor export uses available DOM lines; virtualized lines may be missing','编辑器仅能导出 DOM 中已有的行，虚拟滚动可能遗漏内容'));
    pre.append(code); box.append(pre);
    if (code.textContent.split('\n').length<=14 && code.textContent.length<=1100) box.classList.add('cgp-short-code');
    return box;
  }
  function copySvg(source, ctx) {
    const tag = source.localName;
    if (!SVG_TAGS.has(tag)) return null;
    const target = document.createElementNS(NS, tag);
    for (const attr of source.attributes) {
      if (!SAFE_SVG_ATTR.has(attr.name) || attr.name === 'id') continue;
      if (/href$/i.test(attr.name)) {
        // Only local <use> references. Never load another SVG document.
        if (!attr.value.startsWith('#')) continue;
      }
      if (!safeCssValue(attr.value)) continue;
      if (attr.name === 'xlink:href') target.setAttributeNS('http://www.w3.org/1999/xlink', attr.name, attr.value);
      else target.setAttribute(attr.name, attr.value);
    }
    rememberId(source, target, ctx);
    if (source.getAttribute('class')) target.setAttribute('class', source.getAttribute('class'));
    styleCopy(source, target, true);
    if (tag === 'svg') {
      const r = source.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        if (!target.getAttribute('viewBox')) target.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
        target.setAttribute('width', String(Math.round(r.width)));
        target.setAttribute('height', String(Math.round(r.height)));
        target.style.width = Math.round(r.width) + 'px';
        target.style.height = 'auto';
      }
      if (r.width > 180 || r.height > 120) target.classList.add('cgp-visual');
    }
    const cs = getComputedStyle(source);
    // Keep actual SVG paints, including CSS-defined chart colors. Local url(#id) is remapped later.
    for (const prop of ['fill', 'stroke', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity', 'font-family', 'font-size', 'font-weight']) {
      let v = cs.getPropertyValue(prop);
      // getComputedStyle may expand local references to the document's absolute URL.
      v = v.replace(/url\(["']?[^)#"']*#([^)'"\s]+)["']?\)/g, 'url(#$1)');
      if (prop === 'fill' && /^(text|tspan)$/.test(tag) && /^rgb/.test(v)) v = colorForPaper(v) || v;
      if (v && safeCssValue(v)) target.style.setProperty(prop, v);
    }
    for (const child of source.childNodes) {
      const copied = copyNode(child, { ...ctx, inSvg: true });
      if (copied) target.append(copied);
    }
    return target;
  }
  function copyMath(source, ctx) {
    // MathML has no executable HTML, except annotation-xml: exclude it.
    const tag = source.localName;
    if (/^(annotation-xml|script|style|a|iframe)$/i.test(tag)) return null;
    const target = document.createElementNS(MATH, tag);
    for (const a of source.attributes) {
      if (/^(?:on|href|src|xlink:|xmlns)/i.test(a.name) || !safeCssValue(a.value)) continue;
      if (a.name === 'id') { rememberId(source, target, ctx); continue; }
      if (a.name === 'style') continue;
      target.setAttribute(a.name, a.value);
    }
    for (const child of source.childNodes) {
      const copied = copyNode(child, { ...ctx, inMath: true });
      if (copied) target.append(copied);
    }
    return target;
  }
  // A visual island is copied from the *rendered* screen before preview layout.
  // Its original coordinate space lives in an inert Shadow DOM. Document print
  // CSS cannot change the grid, flex alignment, SVG labels or chart geometry.
  const EXPLICIT_VISUAL = '.mermaid,.mermaid-container,.recharts-wrapper,.plotly,.js-plotly-plot,.vega-embed,[data-mermaid],[data-testid*="mermaid"],[data-testid*="diagram"],[data-testid*="chart"],[data-testid*="visualization"],[data-testid*="widget"],[data-dil],[data-visualization],[role="img"]';
  const STRUCTURAL = 'article,section,div,figure,aside,main';
  const PROSE = 'p,h1,h2,h3,h4,h5,h6,pre,table,ul,ol,blockquote,dl';
  const FROZEN_PROPS = (`display box-sizing width height min-width max-width min-height max-height padding-top padding-right padding-bottom padding-left margin-top margin-right margin-bottom margin-left position top left bottom right z-index float clear overflow-x overflow-y visibility direction writing-mode vertical-align flex-direction flex-wrap flex-grow flex-shrink flex-basis align-items align-self align-content justify-content justify-items justify-self order grid-template-columns grid-template-rows grid-template-areas grid-auto-columns grid-auto-rows grid-auto-flow grid-column-start grid-column-end grid-row-start grid-row-end row-gap column-gap aspect-ratio transform transform-origin perspective perspective-origin object-fit object-position color background-color background-image background-size background-position background-repeat background-clip border-top-width border-top-style border-top-color border-right-width border-right-style border-right-color border-bottom-width border-bottom-style border-bottom-color border-left-width border-left-style border-left-color border-top-left-radius border-top-right-radius border-bottom-right-radius border-bottom-left-radius box-shadow outline-width outline-style outline-color outline-offset opacity font-family font-size font-style font-weight font-variant-numeric font-kerning font-feature-settings line-height letter-spacing word-spacing white-space overflow-wrap word-break hyphens text-align text-indent text-transform text-decoration-line text-decoration-color text-decoration-style text-decoration-thickness text-underline-offset text-shadow text-overflow list-style-type list-style-position table-layout border-collapse border-spacing caption-side clip-path fill fill-rule fill-opacity stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset stroke-miterlimit paint-order vector-effect stop-color stop-opacity marker-start marker-mid marker-end mask filter flood-color flood-opacity text-anchor dominant-baseline alignment-baseline shape-rendering image-rendering color-scheme font-stretch font-variant font-variation-settings text-rendering text-size-adjust min-inline-size max-inline-size min-block-size max-block-size align-tracks justify-tracks isolation mix-blend-mode background-origin background-attachment border-image-source border-image-slice border-image-width border-image-repeat outline-offset stroke-dasharray`).split(' ');
  const SVG_EXT = new Set([...SVG_TAGS, 'foreignObject','switch','feComponentTransfer','feFuncR','feFuncG','feFuncB','feFuncA','feMorphology','feTurbulence','feDisplacementMap','feSpecularLighting','feDiffuseLighting','fePointLight','feDistantLight','feSpotLight','feTile','feConvolveMatrix','feImage']);
  const SAFE_EXTRA_SVG = new Set('class style display visibility color font-style font-variant text-decoration text-rendering shape-rendering image-rendering vector-effect paint-order stroke-miterlimit clipPathUnits maskUnits maskContentUnits patternContentUnits filterRes kernelMatrix kernelUnitLength order targetX targetY edgeMode divisor bias preserveAlpha radius baseFrequency numOctaves seed stitchTiles scale xChannelSelector yChannelSelector surfaceScale diffuseConstant specularConstant specularExponent lighting-color azimuth elevation limitingConeAngle pointsAtX pointsAtY pointsAtZ z slope intercept amplitude exponent tableValues'.split(' '));
  function visibleChildren(source) {
    return [...source.children].flatMap(e=>{ if(e.matches(DROP_SELECTOR)||e.hidden)return []; const c=getComputedStyle(e),r=e.getBoundingClientRect(); if(c.display==='none'||c.visibility==='hidden')return []; if(c.display==='contents')return visibleChildren(e); return r.width>1&&r.height>1?[e]:[]; });
  }
  function isCodeLabel(text) {
    return /^(?:\u7eaf\u6587\u672c|\u6587\u672c|plain\s*text|text|plaintext|shell|bash|sh|zsh|powershell|cmd|batch|sql|mysql|postgresql|python|py|java|javascript|js|typescript|ts|jsx|tsx|json|jsonc|yaml|yml|toml|xml|html|css|scss|c\+\+|cpp|c#|csharp|c|go|golang|rust|ruby|php|kotlin|swift|scala|dockerfile|makefile|nginx|ini|diff|markdown|md|latex|mermaid|log|r|matlab|haskell|lua|perl|groovy|gradle|protobuf|graphql|http|regex|[a-z][a-z0-9_+.#-]{0,16})$/i.test(text);
  }
  // Inspect the composed tree before deciding whether anything is a visual
  // island. ChatGPT has code views rendered as pre/code, editor rows, custom
  // shadow components and ordinary monospace div scrollports.
  const SEMANTIC_CODE = 'pre,.cm-content,.monaco-editor .view-lines,.CodeMirror-code';
  const CODE_SKIP = 'button,[role="button"],svg,math,img,canvas,iframe,fencedframe,input,textarea,select,script,style';
  const CODE_HINT = /(?:code[-_ ]?(?:block|content|body|view|editor)|syntax[-_ ]?highlight|highlighted[-_ ]?code|monaco|codemirror|shiki|plain[-_ ]?text)/i;
  const CODE_FONT = /mono(?:space)?|consolas|courier|cascadia|menlo|monaco|fira code|source code|inconsolata|jetbrains|sfmono|iosevka/i;
  const codeAttributes = n=>[n.getAttribute('class'),n.getAttribute('data-testid'),n.getAttribute('data-component'),n.localName].filter(Boolean).join(' ');
  function codeBodyKind(n) {
    if(n.matches(SEMANTIC_CODE))return true;
    const c=getComputedStyle(n), text=n.textContent||'';
    if(n.localName==='code'||n.getAttribute('role')==='code'){
      return /\r|\n/.test(text)||!/^inline(?:-block)?$/.test(c.display)||(/auto|scroll/.test(c.overflowY)&&n.scrollHeight>n.clientHeight+2);
    }
    if(n.namespaceURI!==document.documentElement.namespaceURI || n.matches('p,h1,h2,h3,h4,h5,h6,li,ul,ol,table,thead,tbody,tr,td,th,blockquote,a,figure,figcaption,form') || n.matches(MARKDOWN) || n.matches(ASSISTANT))return false;
    const hint=CODE_HINT.test(codeAttributes(n))||n.hasAttribute('data-language')||n.hasAttribute('data-code');
    const mono=CODE_FONT.test(c.fontFamily);
    const preformatted=/^(pre|pre-wrap|break-spaces)$/.test(c.whiteSpace);
    const scrolling=/auto|scroll|hidden|clip/.test(c.overflowX+' '+c.overflowY) && (n.scrollHeight>n.clientHeight+2 || n.scrollWidth>n.clientWidth+2 || /scroll/.test(c.overflowX+' '+c.overflowY));
    if(!mono&&!hint&&!preformatted&&!scrolling)return false;
    if(n.querySelector('table,iframe,canvas,svg[viewBox],img,form,input,textarea,select,h1,h2,h3,p,ul,ol'))return false;
    const kids=composedChildren(n).filter(x=>x.nodeType===1&&!x.matches(CODE_SKIP));
    // Monospace line stacks can use ordinary divs/spans with no actual pre.
    const rows=kids.filter(x=>/^(block|flex|grid|table-row|flow-root)$/.test(getComputedStyle(x).display) || x.matches('br,[data-code-line],.cm-line,.view-line'));
    const multiline=/[\r\n]/.test(text.trim()) || rows.length>=2 || n.querySelectorAll('br').length>=1 || (scrolling && n.querySelectorAll('div,[data-code-line],.cm-line,.view-line').length>=3);
    if(!multiline||!text.trim())return false;
    if(mono&&(preformatted||scrolling||rows.length>=2||hint))return true;
    if(hint && (preformatted||scrolling))return true;
    // A scrollport may inherit a proportional font while its actual code
    // content uses a custom monospace descendant. Require text evidence too.
    if(scrolling && (preformatted||hint||kids.some(x=>CODE_FONT.test(getComputedStyle(x).fontFamily) && /pre|break-spaces/.test(getComputedStyle(x).whiteSpace))))return true;
    if(scrolling){
      // Some renderers apply the monospace face only to token spans.
      const samples=[...n.querySelectorAll('span,div,code')].filter(x=>[...x.childNodes].some(y=>y.nodeType===3&&y.nodeValue.trim())).slice(0,24);
      if(samples.length>=2&&samples.filter(x=>CODE_FONT.test(getComputedStyle(x).fontFamily)).length/samples.length>=.8)return true;
    }
    return false;
  }
  function codeBodies(n,ctx) {
    const cache=ctx.codeBodiesCache||(ctx.codeBodiesCache=new WeakMap());
    if(cache.has(n))return cache.get(n);
    let result=[];
    if(n.nodeType===1&&n.namespaceURI==='http://www.w3.org/1999/xhtml'&&!n.hidden&&!n.matches(DROP_SELECTOR)&&!n.matches(CODE_SKIP)&&!hidden(n,ctx)){
      if(n.matches(SEMANTIC_CODE))result=[n];
      else{
        for(const child of composedChildren(n)){
          if(child.nodeType!==1)continue;
          result.push(...codeBodies(child,ctx));
          if(result.length>1)break; // only used to detect zero, one or many
        }
        if(!result.length&&codeBodyKind(n))result=[n];
      }
    }
    cache.set(n,result);return result;
  }
  function codeWrapper(source,ctx) {
    if(source.matches(ASSISTANT)||source.matches('table,td,th,li,blockquote,p,h1,h2,h3,h4,h5,h6'))return null;
    if(source.matches(SEMANTIC_CODE))return {pre:source,language:''};
    if(source.matches(MARKDOWN))return null;
    const bodies=codeBodies(source,ctx);
    if(bodies.length!==1)return null;
    const pre=bodies[0];
    if(pre===source)return {pre,language:''};
    // Only combine a body with its own language/header, never swallow nearby
    // prose or graphics in the same response. Read open shadow/slot contents.
    const labels=[];let companion=false;
    const walk=n=>{
      if(n===pre||companion)return;
      if(n.nodeType===3){const t=n.nodeValue.trim();if(t)labels.push(t);return;}
      if(n.nodeType!==1||n.matches(DROP_SELECTOR)||n.hidden||hidden(n,ctx))return;
      if(n.matches('button,[role="button"]'))return;
      if(n.matches('svg')){const r=n.getBoundingClientRect();if(r.width>40||r.height>40)companion=true;return;}
      if(n.matches('table,figure,canvas,iframe,fencedframe,img,math,input,textarea,select,h1,h2,h3,h4,h5,h6,p,ul,ol,blockquote')&&!codeBodies(n,ctx).includes(pre)){companion=true;return;}
      for(const child of composedChildren(n))walk(child);
    };
    walk(source);
    const names=labels.filter(x=>!ACTION_RE.test(x));
    const joined=names.join(' '), label=joined.replace(/^纯 文本$/,'纯文本');
    if(companion || (names.length && !isCodeLabel(label)) || names.length>2)return null;
    return {pre,language:label||source.getAttribute('data-language')||''};
  }
  // v2.1: identify visual boundaries using actual layout, not whether
  // descendants happen to use semantic prose tags. Native rich UI often uses
  // p/strong inside cards and plain flex-column wrappers around SVG connectors.
  const COMPONENTS = Object.freeze([
    {name:'iframe',selector:'iframe,fencedframe'},
    {name:'native-visual',selector:'[class*="VisualizationBlock"],[class*="AppBlock"],[class*="DiagramBlock"],[class*="FlowchartBlock"],[data-testid*="visualization"],[data-testid*="rich-ui"],[data-testid*="genui"],[data-dil],[data-visualization],[data-component="diagram"],[data-component="chart"]'},
    {name:'svg-chart',selector:'.mermaid,.mermaid-container,[data-mermaid],.recharts-wrapper,.js-plotly-plot,.vega-embed,[data-testid*="mermaid"],[data-testid*="flowchart"]'},
    {name:'figure',selector:'figure,[role="img"]'}
  ]);
  function componentOf(node) { return COMPONENTS.find(x => node.matches(x.selector))?.name || ''; }
  function renderedPieces(node) {
    const pieces=[];
    for(const n of composedChildren(node)) {
      if(n.nodeType!==1||n.hidden||n.matches(DROP_SELECTOR))continue;
      const c=getComputedStyle(n),r=n.getBoundingClientRect();
      if(c.display==='none'||c.visibility==='hidden')continue;
      if(c.display==='contents')pieces.push(...renderedPieces(n));
      else if(r.width>1&&r.height>1)pieces.push({node:n,r});
    }
    return pieces;
  }
  function visualGeometry(node) {
    const r=node.getBoundingClientRect();
    if(r.width>1&&r.height>1)return {r,w:node.offsetWidth||r.width,h:node.offsetHeight||r.height};
    if(getComputedStyle(node).display!=='contents')return {r,w:r.width,h:r.height};
    const pieces=renderedPieces(node);
    if(!pieces.length)return {r,w:0,h:0};
    const left=Math.min(...pieces.map(x=>x.r.left)),top=Math.min(...pieces.map(x=>x.r.top));
    const w=Math.max(...pieces.map(x=>x.r.right))-left,h=Math.max(...pieces.map(x=>x.r.bottom))-top;
    return {r:{left,top,width:w,height:h},w,h,pieces};
  }
  function composedChildren(node) {
    if (node.localName === 'slot' && node.assignedNodes) { const assigned=node.assignedNodes({flatten:true}); if(assigned.length)return assigned; }
    return [...(node.shadowRoot || node).childNodes];
  }
  const VISUAL_HINT = '[data-dil],[data-visualization],[data-component="diagram"],[data-component="chart"],[data-testid*="rich-ui"],[data-testid*="genui"],[data-testid*="dil-render"],[data-testid*="visualization"],[data-testid*="flowchart"],[data-testid*="mermaid"],[data-testid*="diagram"]';
  const TEXT_BLOCK = 'p,h1,h2,h3,h4,h5,h6,ul,ol,dl,blockquote,pre,table';
  const HARD_FLOW = 'pre,table,iframe,fencedframe,blockquote,ul,ol,dl';
  function layoutEvidence(node, ctx) {
    if (ctx.visualCache?.has(node)) return ctx.visualCache.get(node);
    const c = getComputedStyle(node), children = visibleChildren(node);
    const flexGrid = /^(?:inline-)?(?:flex|grid)$/.test(c.display);
    const rects = children.map(n=>n.getBoundingClientRect());
    const horizontal = rects.some((a,i)=>rects.slice(i+1).some(b=>Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>Math.min(a.height,b.height)*.35 && (a.right<=b.left+3 || b.right<=a.left+3)));
    const visibleBorder = ['Top','Right','Bottom','Left'].some(side=>parseFloat(c['border'+side+'Width'])>0 && !/^(none|hidden)$/.test(c['border'+side+'Style']) && !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(c['border'+side+'Color']));
    const fill = !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(c.backgroundColor);
    const rounded = parseFloat(c.borderTopLeftRadius)>2 || parseFloat(c.borderBottomRightRadius)>2;
    const pad = parseFloat(c.paddingTop)+parseFloat(c.paddingBottom)+parseFloat(c.paddingLeft)+parseFloat(c.paddingRight)>10;
    const painted = visibleBorder || (fill && (rounded || pad)) || c.boxShadow!=='none';
    const out={children,flexGrid,horizontal,painted,visibleBorder,rounded,pad}; ctx.visualCache?.set(node,out); return out;
  }
  function connector(node) {
    if(node.namespaceURI===NS && node.localName==='svg') {
      const r=node.getBoundingClientRect();
      return r.width>=32 && r.height>=3 && !!node.querySelector('path,line,polyline,polygon,rect');
    }
    const text=(node.innerText||node.textContent||'').trim();
    if(/^(?:[↓↑↔↕→←↘↙↳↴⇩⇧⇨⇦➜➝➞➔▼▲▶◀]|[-=|+─━│┃┌┐└┘┬┴┼├┤\s]){1,30}$/u.test(text)) return true;
    const children=visibleChildren(node);
    return children.length===1 && (node.textContent||'').trim().length<35 && children[0].namespaceURI===NS && connector(children[0]);
  }
  function visualSummary(node,ctx) {
    if(ctx.summaryCache.has(node))return ctx.summaryCache.get(node);
    const out={cards:0,rows:0,links:0,plots:0,flow:0,headings:0};
    if(hidden(node,ctx)||node.matches('button,input,a,.katex,[data-assistant-math-rendered]'))return out;
    if(node.matches(HARD_FLOW)){out.flow=1;ctx.summaryCache.set(node,out);return out;}
    if(node.matches('h1,h2,h3,h4,h5,h6'))out.headings=1;
    if(node.namespaceURI===NS){if(connector(node))out.links=1;if(node.localName==='svg' && node.getBoundingClientRect().height>=60)out.plots=1;ctx.summaryCache.set(node,out);return out;}
    if(node.matches('img,canvas')){out.plots=1;ctx.summaryCache.set(node,out);return out;}
    if(!node.matches(STRUCTURAL) && !node.matches(VISUAL_HINT))return out;
    const e=layoutEvidence(node,ctx), r=node.getBoundingClientRect();
    if(e.painted && (e.rounded||e.pad) && r.width>=45 && r.height>=22)out.cards=1;
    if(e.horizontal && r.width>=110 && r.height>=22)out.rows=1;
    if(connector(node)){out.links=1;ctx.summaryCache.set(node,out);return out;}
    for(const child of e.children){const d=visualSummary(child,ctx);for(const k of Object.keys(out))out[k]=Math.min(40,out[k]+d[k]);}
    ctx.summaryCache.set(node,out);return out;
  }
  function isVisualRoot(source, ctx) {
    // A selected region takes priority over automatic inference, but do not
    // freeze an ancestor containing that selection or a whole assistant reply.
    if(codeBodies(source,ctx).length || source.matches('.monaco-editor,.cm-editor'))return false;
    if(ctx.manual?.has(source))return !source.querySelector('iframe,fencedframe');
    if(ctx.manualAncestors?.has(source))return false;
    if(!ctx.settings.preserveVisuals || source.matches(ASSISTANT) || source.querySelector(ASSISTANT) || source.closest('.katex,[data-assistant-math-rendered],pre,table,code') || source.matches('img,canvas,iframe,button,input,a,li,span')) return false;
    if(source.querySelector('iframe,fencedframe'))return false;
    const adapter=componentOf(source);
    const r=(adapter||source.shadowRoot)?visualGeometry(source).r:source.getBoundingClientRect();
    if(source.namespaceURI===NS)return source.localName==='svg' && r.width>=32 && r.height>=3 && (r.width>=80 || r.height>=50 || connector(source));
    if(r.width<70 || r.height<22)return false;
    if ((adapter==='native-visual'||adapter==='svg-chart') && !source.matches(MARKDOWN) && (!source.querySelector(MARKDOWN)||source.matches('[class*="VisualizationBlock"],[class*="AppBlock"],[class*="DiagramBlock"],[class*="FlowchartBlock"]'))) {
      // A known component is atomic; internal tables, headings and paragraphs
      // are part of its rendering. Iframes are separately captured by the bridge.
      return !source.querySelector('iframe,fencedframe') && !source.matches('iframe,fencedframe');
    }
    if(source.shadowRoot && !source.querySelector(MARKDOWN) && !source.querySelector(ASSISTANT) && !source.shadowRoot.querySelector('iframe,fencedframe')) return true;
    if((source.matches(EXPLICIT_VISUAL) || source.matches(VISUAL_HINT)) && !source.matches(MARKDOWN) && !source.querySelector(MARKDOWN))return !source.querySelector('iframe,fencedframe,pre,table');
    if(!source.matches(STRUCTURAL) && !source.matches('p'))return false;
    if(source.matches('p'))return !!source.querySelector('svg[viewBox],canvas') && !source.textContent.trim();
    if(source.matches(MARKDOWN)||source.querySelector(MARKDOWN)||source.querySelector(HARD_FLOW)||source.querySelector('.katex,[data-assistant-math-rendered]'))return false;
    const e=layoutEvidence(source,ctx), d=visualSummary(source,ctx);
    const children=e.children;
    const directText=[...source.childNodes].some(n=>n.nodeType===3 && n.nodeValue.trim().length>12);
    const prose=children.filter(n=>n.matches(TEXT_BLOCK) && !connector(n));
    const longProse=prose.some(n=>(n.innerText||n.textContent||'').trim().length>160);
    const directHeading=prose.some(n=>n.matches('h1,h2,h3,h4,h5,h6'));
    const rich=children.filter(n=>{const x=visualSummary(n,ctx);return x.cards||x.rows||x.links||x.plots;});
    // A card can contain real p/strong tags. An outer card or a connector
    // sequence must be captured as a unit, including its labels and spacing.
    if(e.painted && (e.rounded||e.pad) && (d.cards>=2 || d.rows || d.links || d.plots) && !longProse)return true;
    if(e.horizontal && children.length>=2 && !longProse && !directHeading && (d.cards>=1 || d.plots || d.links || e.flexGrid))return true;
    if(d.links>=1 && (d.cards>=1 || d.rows>=1 || d.links>=2) && children.length>=2 && !directHeading && !longProse && !directText && prose.length<=1)return true;
    if(d.cards>=2 && (d.rows || e.flexGrid) && rich.length>=2 && !directHeading && !longProse && !directText && prose.length===0)return true;
    if(source.matches('figure') && d.plots)return true;
    // Unstyled single-child wrappers do not destroy the visual's boundary;
    // recursion will reach the actual visual. Do not capture prose + a figure.
    return false;
  }
  function snapshotValue(v) {
    // Computed SVG paint references can become absolute same-document URLs.
    // Normalize only actual same-document fragments, never external resources.
    const base=location.href.split('#')[0];
    v=String(v||'').replace(/url\(\s*["']?([^)'"\s]+)["']?\s*\)/gi,(all,url)=>{
      if(url.startsWith('#')) return `url(${url})`;
      if(url.startsWith(base+'#')) return `url(#${url.slice(base.length+1)})`;
      return all;
    });
    return safeCssValue(v) ? v : '';
  }
  function freezeStyle(source,target,pseudo='') {
    const c=getComputedStyle(source,pseudo||null);
    for(const prop of FROZEN_PROPS) {
      let v=snapshotValue(c.getPropertyValue(prop));
      if (!v || (prop==='position' && /fixed|sticky/.test(v))) continue;
      // Setting used CSS dimensions on native SVG descendants can override x/y
      // geometry and auto text sizing. Keep their original SVG attributes.
      if(source.namespaceURI===NS && source.localName!=='svg' && /^(width|height|min-width|max-width|min-height|max-height|top|left|bottom|right|position|display|overflow-x|overflow-y)$/.test(prop)) continue;
      if (/^transform(?:-origin)?$/.test(prop) && source.namespaceURI===NS && source.localName!=='svg' && source.hasAttribute('transform') && !source.style?.getPropertyValue('transform')) continue;
      target.style.setProperty(prop,v,'important');
    }
    target.style.setProperty('animation','none','important'); target.style.setProperty('transition','none','important');
  }
  // Capture live control state before cloning or crossing the frame bridge.
  function choiceMark(n, frozen=false) {
    const role=n.getAttribute('role'), type=n.type;
    const radio=role==='radio'||type==='radio';
    const state=n.getAttribute('aria-checked') ?? n.getAttribute('data-state');
    const checked=state!==null ? /^(true|checked|on)$/.test(state) : !!n.checked;
    const out=el('span','cgp-choice');
    if(frozen)freezeStyle(n,out);
    const r=n.getBoundingClientRect();
    const size=Math.max(14,Math.min(24,r.width||18,r.height||18));
    const svg=document.createElementNS(NS,'svg');svg.setAttribute('viewBox','0 0 20 20');svg.setAttribute('width',String(size));svg.setAttribute('height',String(size));
    const shape=document.createElementNS(NS,radio?'circle':'rect');
    for(const [k,v] of Object.entries(radio?{cx:10,cy:10,r:8.5}:{x:2,y:2,width:16,height:16,rx:3}))shape.setAttribute(k,v);
    shape.setAttribute('fill',checked?'#202832':'#ffffff');shape.setAttribute('stroke',checked?'#202832':'#a0a6ae');svg.append(shape);
    if(checked){const dot=document.createElementNS(NS,radio?'circle':'path');for(const [k,v] of Object.entries(radio?{cx:10,cy:10,r:3,fill:'#ffffff'}:{d:'M5 10 L8 13 L15 6',fill:'none',stroke:'#ffffff','stroke-width':2}))dot.setAttribute(k,v);svg.append(dot);}
    out.style.cssText+=';display:inline-flex!important;align-items:center!important;justify-content:center!important;gap:6px!important;vertical-align:middle!important;opacity:1!important;visibility:visible!important;background:transparent!important;border:0!important;overflow:visible!important;min-width:'+size+'px!important;min-height:'+size+'px!important;';
    svg.style.cssText='display:block!important;flex:none!important;width:'+size+'px!important;height:'+size+'px!important;';out.append(svg);
    if(role){const label=(n.innerText||n.textContent||'').trim();if(label)out.append(document.createTextNode(label));}
    out.setAttribute('aria-label',checked?'Selected':'Not selected');return out;
  }
  function attachmentInfo(n){
    if(!n.matches('div,button,a,[role="button"]'))return null;
    const text=(n.innerText||n.textContent||'').trim();if(!text||text.length>300)return null;
    const m=text.match(/^\s*([^\n]+?\.(pdf|docx?|xlsx?|pptx?|zip|csv|txt|md|json|png|jpe?g|webp|svg|js|py|html))\s*(?:\n|\s)*(?:PDF|DOCX?|XLSX?|PPTX?|ZIP|CSV|TXT|MD|JSON|PNG|JPEG|WEBP|SVG|JS|PY|HTML)?\s*$/i);
    if(!m)return null;
    if(!n.matches('[data-testid*="file" i],[data-testid*="attachment" i],[class*="attachment" i],[download]')&&!n.querySelector('svg,img,button,[role="button"]'))return null;
    if(n.querySelector('p,pre,table,h1,h2,h3'))return null;
    return {name:m[1],type:m[2].toUpperCase()};
  }
  function copyAttachment(n,info){
    const link=n.matches('a[href]')?n:n.querySelector('a[href]');const href=link?safeUrl(link.getAttribute('href')):'';
    const out=el(href?'a':'div','cgp-attachment');if(href)out.setAttribute('href',href);
    out.style.cssText='display:flex!important;align-items:center!important;gap:12px!important;border:1px solid #d8dde3!important;border-radius:12px!important;padding:12px 15px!important;margin:8px 0!important;box-sizing:border-box!important;width:100%!important;max-width:100%!important;background:#fff!important;color:#202832!important;text-decoration:none!important;break-inside:avoid!important;';
    const icon=el('span','',info.type);icon.style.cssText='flex:none!important;border:1px solid #d65b58!important;border-radius:4px!important;color:#b42318!important;padding:5px!important;font-size:10px!important;font-weight:600!important;';
    const body=el('span');body.style.cssText='display:block!important;min-width:0!important;overflow-wrap:anywhere!important;';const name=el('span','',info.name);name.style.cssText='display:block!important;font-weight:600!important;';const type=el('span','',info.type);type.style.cssText='display:block!important;color:#64748b!important;font-size:.85em!important;';body.append(name,type);out.append(icon,body);return out;
  }
  function staticControl(n, frozen=false) {
    const tag=n.localName, type=(n.type||'').toLowerCase();
    if(!['input','select','textarea'].includes(tag))return null;
    if(['hidden','password','file','submit','reset','button','image'].includes(type))return null;
    const choice=['radio','checkbox'].includes(type);
    if(choice)return choiceMark(n,frozen);
    const value=choice?(n.checked?(type==='radio'?'●':'☑'):(type==='radio'?'○':'☐')):tag==='select'?[...n.selectedOptions].map(o=>o.textContent).join(', '):String(n.value??'');
    const out=el('span','cgp-static-control',value);
    if(frozen)freezeStyle(n,out);
    const r=n.getBoundingClientRect(), c=getComputedStyle(n);
    const props={display:'inline-flex','align-items':'center','box-sizing':'border-box','vertical-align':'middle','white-space':tag==='textarea'?'pre-wrap':'pre-wrap','overflow-wrap':'anywhere',color:c.color,'-webkit-text-fill-color':c.color,opacity:'1',overflow:'hidden','font-family':c.fontFamily,'font-size':c.fontSize,'font-weight':c.fontWeight};
    if(r.width>0)props.width=r.width+'px';if(r.height>0)props['min-height']=r.height+'px';
    if(choice)Object.assign(props,{'justify-content':'center',background:'transparent',border:'0',padding:'0','font-size':Math.max(12,Math.min(r.width,r.height))+'px'});
    else if(!frozen)Object.assign(props,{border:'1px solid #d1d5db','border-radius':'6px',padding:'3px 8px',background:'#fff',color:'#202832','-webkit-text-fill-color':'#202832','max-width':'100%'});
    for(const [k,v] of Object.entries(props))out.style.setProperty(k,v,'important');
    return out;
  }
  function isCitation(n) {
    return n.matches('[data-testid*="citation" i],[data-testid*="source-pill" i],[class*="citation" i],[class*="source-pill" i]') || (n.matches('button,[role="button"]') && /(?:\+\s*\d+|来源|source)/i.test((n.innerText||'').trim()) && !!n.closest('p'));
  }
  function copyCitation(n) {
    const label=(n.innerText||n.textContent||n.getAttribute('aria-label')||'').trim().replace(/\s+/g,' ');
    if(!label)return null;
    const link=n.matches('a[href]')?n:n.querySelector('a[href]');
    const href=link?safeUrl(link.getAttribute('href')):'';
    const out=el(href?'a':'span','cgp-citation',label);
    if(href)out.setAttribute('href',href);
    return out;
  }
  function freezeVisual(source, ctx, geometry=null) {
    const geo=visualGeometry(source);
    const w=geometry?.w || geo.w, h=geometry?.h || geo.h;
    if(!(w>1&&h>1) || source.querySelectorAll('*').length>4500) {
      ctx.warnings.add(T('Complex graphic could not be isolated','复杂图形未能隔离')); return null;
    }
    const host=el('div','cgp-visual-island');
    const shadow=host.attachShadow({mode:'open'});
    const frame=el('div'), inner=el('div');
    frame.style.cssText='display:block;position:relative;margin:0 auto;padding:0;border:0;overflow:visible;';
    inner.style.cssText=`display:block;position:relative;box-sizing:border-box;width:${w}px;height:${h}px;margin:0;padding:0;border:0;overflow:visible;transform-origin:top left;`;
    const css=el('style'); const rules=[], pseudoRecords=[];
    css.textContent=':host{display:block;box-sizing:border-box}*,*::before,*::after{-webkit-print-color-adjust:exact;print-color-adjust:exact}';
    const ids=new Map(); let counter=0, clonedNodes=0;
    function clone(n, inSvg=false) {
      if(++clonedNodes>9000)throw Error('visual node limit');
      if(n.nodeType===3) return document.createTextNode(n.nodeValue||'');
      if(n.nodeType!==1 || n.matches(DROP_SELECTOR) || n.hidden || n.matches(USER)) return null;
      const tag=n.localName, svg=n.namespaceURI===NS;
      const c=getComputedStyle(n);
      if(c.display==='none' || c.visibility==='hidden') return null;
      if(n.matches('[role="radio"],[role="checkbox"]'))return choiceMark(n,true);
      const attachment=attachmentInfo(n);if(attachment)return copyAttachment(n,attachment);
      if(n.matches('button,[role="button"]')) {
        const label=(n.getAttribute('aria-label')||n.getAttribute('title')||n.textContent||'').trim();
        if(ACTION_RE.test(label) || (!label && !n.querySelector('img,canvas'))) return null;
      }
      if(['input','select','textarea'].includes(tag))return staticControl(n,true);
      let out;
      if(tag==='img') out=copyImage(n,ctx,true);
      else if(tag==='canvas') out=copyCanvas(n,ctx);
      else if(tag==='iframe'||tag==='fencedframe'||tag==='object'||tag==='embed') return placeholder(ctx,L.unavailable+' (iframe)');
      else if(svg) {
        if(!SVG_EXT.has(tag) || tag==='feImage') return null;
        out=document.createElementNS(NS,tag);
        for(const a of n.attributes) {
          if(a.name==='id'||a.name==='class'||a.name==='style'||/^on/i.test(a.name)) continue;
          if(!SAFE_SVG_ATTR.has(a.name)&&!SAFE_EXTRA_SVG.has(a.name)) continue;
          if(/href$/i.test(a.name)) {
            if(!a.value.startsWith('#') && !(tag==='image' && (localImageUrl(a.value) || (ctx.settings.images && safeUrl(a.value,true))))) continue;
          } else if(!safeCssValue(a.value)) continue;
          if(a.name==='xlink:href') out.setAttributeNS('http://www.w3.org/1999/xlink',a.name,a.value); else out.setAttribute(a.name,a.value);
        }
      } else if(n.namespaceURI===MATH) {
        return copyMath(n,ctx);
      } else {
        // No custom elements or executable HTML, even inside SVG foreignObject.
        out=el(HTML_TAGS.has(tag) && !/^(a|details|summary)$/.test(tag)?tag:(/^(span|a|button)$/.test(tag)?'span':'div'));
        for(const a of n.attributes) if(SAFE_HTML_ATTR.has(a.name)) out.setAttribute(a.name,a.value);
      }
      const id=n.getAttribute('id'); if(id){if(!ids.has(id))ids.set(id,'cgp-v-'+(++idCounter));out.id=ids.get(id);}
      freezeStyle(n,out);
      if (c.backgroundImage && c.backgroundImage!=='none' && !snapshotValue(c.backgroundImage)) ctx.warnings.add(T('A remote background image could not be copied','部分远程背景图片无法复制'));
      if(svg && tag==='svg') {
        const b=n.getBoundingClientRect();
        if(!out.hasAttribute('viewBox') && b.width&&b.height)out.setAttribute('viewBox',`0 0 ${b.width} ${b.height}`);
      }
      if(tag==='img'||tag==='canvas') {
        out.className=''; out.style.setProperty('object-fit', c.objectFit||'contain','important');
        return out;
      }
      // Include simple generated decorations (arrows, labels, connector lines).
      if(!svg){
        for(const pseudo of ['::before','::after']) {
          const p=getComputedStyle(n,pseudo),content=p.content;
          if(!content||/^(none|normal)$/.test(content)||!safeCssValue(content))continue;
          const temp=el('span');freezeStyle(n,temp,pseudo);temp.style.setProperty('content',content,'important');
          const key='v'+(++counter);out.setAttribute('data-cgp-'+pseudo.slice(2),key);
          rules.push(`[data-cgp-${pseudo.slice(2)}="${key}"]${pseudo}{${temp.style.cssText}}`);
          pseudoRecords.push({kind:pseudo.slice(2),key,style:styleRecord(temp)});
        }
      }
      for(const child of composedChildren(n)){const copy=clone(child,svg);if(copy)out.append(copy);}
      return out;
    }
    let copied;
    try{
      if(geo.pieces?.length){
        copied=el('div');freezeStyle(source,copied);copied.style.setProperty('display','block','important');
        for(const piece of geo.pieces){const child=clone(piece.node);if(!child)continue;
          for(const [k,v] of Object.entries({position:'absolute',left:(piece.r.left-geo.r.left)+'px',top:(piece.r.top-geo.r.top)+'px',width:piece.r.width+'px',height:piece.r.height+'px',right:'auto',bottom:'auto',margin:'0',transform:'none','box-sizing':'border-box'}))child.style.setProperty(k,v,'important');
          copied.append(child);
        }
      }else copied=clone(source);
    }catch(e){console.warn('[Reply PDF] Visual snapshot failed',e);ctx.warnings.add(T('Complex graphic snapshot failed','复杂图形快照失败'));return null;}
    if(!copied)return null;
    // Keep geometry in CSS pixels, detached from the surrounding page.
    for(const [prop,v] of Object.entries({'width':w+'px','height':h+'px','min-width':'0','max-width':'none','min-height':'0','max-height':'none','margin':'0','box-sizing':'border-box','position':'relative','top':'auto','right':'auto','bottom':'auto','left':'auto','transform':'none','float':'none','flex-shrink':'0'}))copied.style.setProperty(prop,v,'important');
    inner.append(copied); frame.append(inner); css.textContent+='\n'+rules.join('\n'); shadow.append(css,frame);
    // Use references local to this frozen tree. Repeated SVG identifiers in
    // different replies must not bind to a different chart's gradient/marker.
    for(const node of [copied,...copied.querySelectorAll('*')])for(const a of [...node.attributes]){
      if(a.name==='id')continue;
      let v=a.value.replace(/url\(\s*["']?#([^)'"\s]+)["']?\s*\)/g,(m,id)=>ids.has(id)?`url(#${ids.get(id)})`:m);
      if(/href$/i.test(a.name)&&v.startsWith('#')&&ids.has(v.slice(1)))v='#'+ids.get(v.slice(1));
      if(v!==a.value){if(a.name==='xlink:href')node.setAttributeNS('http://www.w3.org/1999/xlink',a.name,v);else node.setAttribute(a.name,v);}
    }
    host._cgpVisual={frame,inner,w,h,adapter:componentOf(source)||'layout',pseudoRules:rules,pseudoRecords};
    if(!IS_FRAME && source.scrollWidth>w+12 && /auto|scroll/.test(getComputedStyle(source).overflowX))ctx.warnings.add(T('A graphic has horizontal scroll content; check its preview','图形包含横向滚动内容，请检查预览是否完整'));
    host.dataset.cgpAdapter=host._cgpVisual.adapter;
    return host;
  }
  function fitVisuals(root,warnings) {
    if(!root)return;
    const dim=PAPERS[settings.paper];
    const pageH=(dim[settings.landscape?0:1]-settings.top-settings.bottom)*96/25.4;
    root.querySelectorAll('.cgp-keep-next').forEach(n=>n.classList.remove('cgp-keep-next'));
    for(const host of root.querySelectorAll('.cgp-visual-island')) {
      const v=host._cgpVisual;if(!v)continue;
      const available=host.clientWidth||root.clientWidth;
      const scale=Math.min(1,Math.max(1,available-1)/v.w,Math.max(1,pageH-12)/v.h);
      v.inner.style.zoom=String(scale);
      v.frame.style.width=(v.w*scale)+'px';v.frame.style.height=(v.h*scale)+'px';
      const lead=host.previousElementSibling;
      if(lead?.matches('p') && lead.textContent.trim().length<180 && v.h*scale+lead.getBoundingClientRect().height+85<pageH)lead.classList.add('cgp-keep-next');
      if(scale<.55)warnings?.add(T('A very large graphic was scaled to fit; consider landscape/A3','超大图形已缩小以适应纸张，建议使用横向或 A3'));
    }
  }
  function formatTable(table) {
    const rows=[...table.rows]; if(!rows.length)return;
    const n=Math.max(...rows.map(r=>[...r.cells].reduce((a,c)=>a+c.colSpan,0)));
    if(n<1||n>24)return;
    if(n>=6)table.classList.add('cgp-table-compact');
    // Use text demand, not screen column pixel widths. Small status columns stay
    // compact while explanatory columns receive more of the printable width.
    const scores=Array(n).fill(4);
    const count=t=>[...t].reduce((a,c)=>a+(/[^\x00-\x7f]/.test(c)?1.7:1),0);
    for(const r of rows.slice(0,80)){
      let j=0;for(const c of r.cells){const len=count(c.textContent.trim());const w=Math.max(4,Math.min(42,Math.sqrt(len)*4));for(let k=0;k<c.colSpan&&j+k<n;k++)scores[j+k]=Math.max(scores[j+k],w/c.colSpan);j+=c.colSpan;}
    }
    const total=scores.reduce((a,b)=>a+b,0);const cols=el('colgroup');
    for(const x of scores){const c=el('col');c.style.width=(100*x/total).toFixed(3)+'%';cols.append(c);}
    for(const old of table.querySelectorAll(':scope > colgroup'))old.remove();
    const first=[...table.children].find(x=>x.localName!=='caption');table.insertBefore(cols,first||null);
  }
  function copyNode(source, ctx) {
    if (source.nodeType === Node.TEXT_NODE) return document.createTextNode(source.nodeValue || '');
    if (source.nodeType !== Node.ELEMENT_NODE || hidden(source, ctx)) return null;
    if (!ctx.inCode && !ctx.inMath && !ctx.inSvg) {
      if(source.matches('[role="radio"],[role="checkbox"]'))return choiceMark(source);
      const attachment=attachmentInfo(source);if(attachment)return copyAttachment(source,attachment);
    }
    if (!ctx.inCode && !ctx.inMath && !ctx.inSvg && isCitation(source)) return copyCitation(source);
    if (!ctx.inCode && !ctx.inMath && !ctx.inSvg && source.namespaceURI !== NS) {
      const wrapper=codeWrapper(source,ctx);
      if(wrapper)return copyCode(wrapper.pre,ctx,wrapper.language);
    }
    if (!ctx.inCode && !ctx.inMath && !ctx.inSvg && isVisualRoot(source, ctx)) {
      const frozen = freezeVisual(source, ctx); if (frozen) return frozen;
    }
    if (source.namespaceURI === NS) return copySvg(source, ctx);
    if (source.namespaceURI === MATH) return copyMath(source, ctx);
    const tag = source.localName;
    if (source.matches(USER)) return null;
    if (tag === 'iframe' || tag === 'fencedframe') { const result=ctx.frameSnapshots?.get(source); if(result?.host)return result.host; return placeholder(ctx,result?.error || L.unavailable+' (iframe)'); }
    if (tag === 'canvas') return copyCanvas(source, ctx);
    if (tag === 'img') {
      const image = copyImage(source, ctx);
      if (image.classList.contains('cgp-block-img') && !source.parentElement?.matches('p,span,a,td,th,figcaption')) { const frame = el('div','cgp-image-frame'); frame.append(image); return frame; }
      return image;
    }
    if (['input','select','textarea'].includes(tag)) return staticControl(source);
    if (tag === 'button' || source.getAttribute('role') === 'button') {
      const text = (source.innerText || source.textContent || '').trim();
      const label = (source.getAttribute('aria-label') || source.getAttribute('title') || '').trim();
      const hasVisual = !!source.querySelector('img,canvas,svg');
      if (ACTION_RE.test(text) || ACTION_RE.test(label) || (!text && !hasVisual)) return null;
      if (!text && hasVisual && !source.querySelector('img,canvas') && !source.querySelector('svg[viewBox]')) return null;
      if(text) return copyCitation(source);
      const b = el('span', 'cgp-citation');
      for (const child of source.childNodes) { const c = copyNode(child, ctx); if (c) b.append(c); }
      return b;
    }
    if (ctx.inSvg || ctx.inMath) return null; // Do not copy foreign HTML inside a vector/math tree.
    // Unknown/custom tags become inert divs; never instantiate a custom element.
    const target = el(HTML_TAGS.has(tag) ? tag : 'div');
    const cls = source.getAttribute('class');
    const mathContent = !!source.closest('.katex,[data-assistant-math-rendered]');
    if (mathContent && cls) target.className = cls;
    else if (!ctx.inCode && /^(div|section|article|main|aside|header|footer)$/.test(target.localName)) target.classList.add('cgp-flow');
    if (source.hasAttribute('data-assistant-markdown')) target.setAttribute('data-assistant-markdown', '');
    if (source.hasAttribute('data-assistant-math-rendered')) target.setAttribute('data-assistant-math-rendered', source.getAttribute('data-assistant-math-rendered'));
    for (const attr of source.attributes) {
      if (SAFE_HTML_ATTR.has(attr.name) && !/^on/i.test(attr.name)) target.setAttribute(attr.name, attr.value);
    }
    rememberId(source, target, ctx);
    if (tag === 'a') {
      const href = safeUrl(source.getAttribute('href'));
      if (href) { target.setAttribute('href', href); target.setAttribute('rel', 'noopener noreferrer'); }
    }
    if (tag === 'details') target.open = true;
    const inMath = !!source.closest('.katex,[data-assistant-math-rendered]');
    if (inMath) styleCopy(source, target, true);
    const cs = getComputedStyle(source);
    if (ctx.inCode && tag !== 'pre' && tag !== 'code') {
      if (cs.color !== ctx.codeColor) {
        const col = colorForPaper(cs.color);
        if (col) target.style.setProperty('color', col, 'important');
      }
      if (cs.fontWeight === '700' || cs.fontWeight === 'bold') target.style.fontWeight = '700';
      if (cs.fontStyle === 'italic') target.style.fontStyle = 'italic';
      // Some editors emit separate line divs instead of newline text.
      if (tag === 'div' && /(?:^|\s)(?:line|code-line|view-line)(?:\s|$)/.test(cls || '')) target.classList.add('cgp-code-line');
    } else if (!inMath && tag === 'span' && [...source.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.nodeValue.trim())) {
      const parentColor = source.parentElement ? getComputedStyle(source.parentElement).color : '';
      const parentStyle=source.parentElement?getComputedStyle(source.parentElement):null;
      if (parentStyle && cs.fontWeight!==parentStyle.fontWeight && Number(cs.fontWeight)>=600) target.style.fontWeight=cs.fontWeight;
      if (parentStyle && cs.fontStyle!==parentStyle.fontStyle && cs.fontStyle==='italic') target.style.fontStyle='italic';
      if (parentStyle && cs.textDecorationLine!==parentStyle.textDecorationLine && /underline|line-through/.test(cs.textDecorationLine)) target.style.textDecorationLine=cs.textDecorationLine;
      if (cs.color !== parentColor) {
        const col = colorForPaper(cs.color);
        if (col) target.style.setProperty('color', col, 'important');
      }
    }
    if (!inMath && !ctx.inCode && /^(th|td)$/.test(tag) && /^(center|right|end)$/.test(cs.textAlign)) target.style.textAlign = cs.textAlign;
    const composedCode=!ctx.inCode&&!inMath&&codeBodies(source,ctx).length>0;
    for (const child of composedCode?composedChildren(source):source.childNodes) {
      const copied = copyNode(child, ctx);
      if (copied) target.append(copied);
    }
    // Keep readable open shadow trees; closed/remote widgets cannot be faithfully serialized.
    if (!composedCode && source.shadowRoot && !target.textContent.trim() && !target.querySelector('img,svg')) {
      for (const child of source.shadowRoot.childNodes) { const c = copyNode(child, ctx); if (c) target.append(c); }
    }
    if (tag === 'table') formatTable(target);
    if (!inMath && !ctx.inCode && target.classList.contains('cgp-flow') && !target.textContent.trim() && !target.querySelector('img,svg,math,hr,pre,table,.cgp-visual-island,.cgp-unavailable')) return null;
    return target;
  }
  function remapRefs(root, ctx) {
    for (const node of root.querySelectorAll('*')) {
      for (const attr of [...node.attributes]) {
        if (attr.name === 'id') continue;
        let value = attr.value;
        value = value.replace(/url\(\s*['"]?#([^)'"\s]+)['"]?\s*\)/g, (whole, id) => ctx.ids.has(id) ? `url(#${ctx.ids.get(id)})` : whole);
        if ((attr.name === 'href' || attr.name === 'xlink:href') && value.startsWith('#') && ctx.ids.has(value.slice(1))) value = '#' + ctx.ids.get(value.slice(1));
        if (value !== attr.value) {
          if (attr.name === 'xlink:href') node.setAttributeNS('http://www.w3.org/1999/xlink', attr.name, value);
          else node.setAttribute(attr.name, value);
        }
      }
    }
  }
  function makeContent(source, frameSnapshots=new Map(), preWarnings=[]) {
    const manual=new Set([...(manualVisuals.get(source)||[])].filter(n=>n.isConnected && source.contains(n)));
    const manualAncestors=new Set();for(const n of manual)for(let p=n.parentElement;p&&p!==source;p=p.parentElement)manualAncestors.add(p);
    const ctx = { settings, ids: new Map(), warnings: new Set(preWarnings), frameSnapshots, inCode: false, inSvg: false, inMath: false, visualCache: new WeakMap(), summaryCache:new WeakMap(), manual, manualAncestors };
    const root = el('article', 'cgp-content');
    if (source.matches(MARKDOWN)) {
      const n = copyNode(source, ctx); if (n) root.append(n);
    } else {
      for (const child of source.childNodes) { const n = copyNode(child, ctx); if (n) root.append(n); }
    }
    remapRefs(root, ctx);
    enforceCodeFlow(root);
    return { root, warnings: ctx.warnings };
  }

  function replyCandidates() {
    const primary = [...document.querySelectorAll(ASSISTANT)].filter(n => !n.closest('#'+ROOT) && !n.closest('.'+ACTIONS));
    // Prefer the innermost role-marked message when a layout nests role wrappers.
    const leaf = primary.filter(n => !n.querySelector(ASSISTANT) && !n.querySelector(USER));
    const fallbacks = [...document.querySelectorAll(TURN)].filter(n => !n.closest('#'+ROOT) && !n.querySelector(ASSISTANT) && !n.querySelector(USER));
    return [...new Set([...leaf, ...fallbacks])].sort((a,b)=>a===b?0:(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1));
  }
  function hasReply(source) {
    if (!source.isConnected || source.hidden || !source.getClientRects().length || source.closest('[hidden],[aria-hidden="true"]') || getComputedStyle(source).visibility==='hidden') return false;
    return hasReplyContent(source);
  }
  function hasReplyContent(source, readText = node => node.innerText) {
    const body = source.querySelector(MARKDOWN);
    if (body && (body.textContent.trim() || body.querySelector('img,svg,canvas,iframe'))) return true;
    return [...source.childNodes].some(n => {
      if (n.nodeType === Node.TEXT_NODE) return !!n.nodeValue.trim();
      return n.nodeType === Node.ELEMENT_NODE && !n.matches(DROP_SELECTOR) && ((readText(n) || '').trim() || n.querySelector('img,canvas,iframe,svg') || n.matches('img,canvas,iframe,svg'));
    });
  }
  // A local manual escape hatch for future rich UI structures. No data is
  // transmitted. Mark the complete diagram on the original reply, not its PDF clone.
  function pickVisual(source) {
    if(picking || active || !source.isConnected)return;
    const marks=new Set([...(manualVisuals.get(source)||[])].filter(n=>n.isConnected&&source.contains(n)));
    let selected=null, leaf=null, hovered=null;
    const layer=el('div'); layer.setAttribute('data-cgp-picker','');
    const bar=el('div');
    bar.style.cssText='position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483644;background:#fff;color:#17202c;border:1px solid #cbd5e1;border-radius:9px;padding:12px;max-width:min(760px,94vw);box-shadow:0 5px 24px #0003;font:13px/1.5 system-ui,sans-serif;display:flex;flex-wrap:wrap;gap:8px;align-items:center;';
    const info=el('span','',T('Click the graphic, then expand to its outer boundary.','点击原图内部，再用“扩大范围”选中完整图形。'));info.style.cssText='flex:1 0 100%;';
    const outline=el('div');outline.style.cssText='position:fixed;pointer-events:none;z-index:2147483643;border:2px solid #2563eb;background:#2563eb12;border-radius:4px;display:none;box-sizing:border-box;';
    const buttons=[];
    function control(en,cn,fn){const b=button(T(en,cn),fn);b.style.cssText='padding:6px 10px;border:1px solid #cbd5e1;border-radius:6px;background:#f8fafc;color:#17202c;cursor:pointer;font:13px system-ui;';buttons.push(b);bar.append(b);return b;}
    bar.append(info);
    const allowed=n=>n instanceof Element && source.contains(n) && n!==source && !n.matches(DROP_SELECTOR+','+MARKDOWN+','+ASSISTANT) && !n.querySelector(MARKDOWN+','+ASSISTANT) && !n.closest('pre,table,.katex,[data-assistant-math-rendered]') && n.getBoundingClientRect().width>10 && n.getBoundingClientRect().height>3;
    const upper=n=>{for(let p=n?.parentElement;p&&p!==source;p=p.parentElement){if(p.matches(MARKDOWN+','+ASSISTANT)||p.querySelector(MARKDOWN+','+ASSISTANT))break;if(allowed(p))return p;}return null;};
    function candidate(n){if(n?.namespaceURI===NS)n=n.closest('svg');for(let p=n;p&&p!==source;p=p.parentElement)if(allowed(p) && (p.matches(STRUCTURAL)||p.namespaceURI===NS||p.matches('img,canvas,p')))return p;return null;}
    function draw(){const n=selected||hovered;if(!n?.isConnected){outline.style.display='none';return;}const r=n.getBoundingClientRect();Object.assign(outline.style,{display:'block',left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});info.textContent=(selected?T('Selected: ','已选范围：'):T('Hover: ','当前范围：'))+Math.round(r.width)+' × '+Math.round(r.height)+' px · '+T('Saved: ','已标记：')+marks.size;}
    control('Expand','扩大范围',()=>{const p=upper(selected);if(p){selected=p;draw();}});
    control('Shrink','缩小范围',()=>{if(!selected||!leaf||selected===leaf)return;let p=leaf;while(p&&p.parentElement!==selected)p=p.parentElement;if(allowed(p)){selected=p;draw();}});
    control('Keep region','保留此区域',()=>{if(!selected)return;for(const n of [...marks]){if(n.contains(selected))marks.delete(n);else if(selected.contains(n))marks.delete(n);}marks.add(selected);selected=null;leaf=null;hovered=null;outline.style.display='none';info.textContent=T('Region saved. Select another, or preview. ','已标记，可继续选择其他图形或预览。')+'('+marks.size+')';});
    control('Clear marks','清除标记',()=>{marks.clear();selected=null;leaf=null;hovered=null;outline.style.display='none';info.textContent=T('Marks cleared.','已清除标记。');});
    const cleanup=()=>{document.removeEventListener('pointermove',move,true);document.removeEventListener('click',click,true);document.removeEventListener('keydown',key,true);window.removeEventListener('scroll',draw,true);window.removeEventListener('resize',draw);layer.remove();picking=null;};
    control('Preview PDF','预览 PDF',()=>{if(selected){for(const n of [...marks])if(n.contains(selected)||selected.contains(n))marks.delete(n);marks.add(selected);}manualVisuals.set(source,marks);cleanup();openPreview(source);});
    control('Cancel','取消',cleanup);
    function move(e){if(selected||layer.contains(e.target))return;hovered=candidate(e.target);draw();}
    function click(e){if(layer.contains(e.target))return;const n=candidate(e.target);if(!n)return;e.preventDefault();e.stopImmediatePropagation();selected=n;leaf=n;draw();}
    function key(e){if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();cleanup();}}
    layer.append(outline,bar);document.body.append(layer);picking=layer;
    document.addEventListener('pointermove',move,true);document.addEventListener('click',click,true);document.addEventListener('keydown',key,true);window.addEventListener('scroll',draw,true);window.addEventListener('resize',draw);
  }
  /* CGP_NAVIGATION_MODULE */
  let navConversationPath = location.pathname, navConversationSearch = location.search;
  function updateConversationRoute() {
    const {pathname, search} = location;
    if (pathname === navConversationPath && search === navConversationSearch) return false;
    if (pathname !== navConversationPath) resetNavHistory(navConversationPath);
    navConversationPath = pathname;
    navConversationSearch = search;
    cancelNavigation();
    return true;
  }
  function scan() {
    updateConversationRoute();
    if (!document.body || active || printing || picking) return;
    const candidates=replyCandidates();
    for(const source of renderedReplies(candidates)){
      let row=[...source.children].find(c=>c.classList.contains(ACTIONS));
      if(!row){
        row=el('div',ACTIONS);row.setAttribute('data-cgp-ui','');
        const pdf=button('PDF',()=>openPreview(source),'cgp-inline');
        pdf.title=T('Export only this answer to PDF','仅导出当前 AI 回复为 PDF');
        const config=button(T('PDF settings','排版设置'),()=>openSettings(),'cgp-inline');config.title=L.settings;
        const repair=button(T('Fix graphic','图形修正'),()=>pickVisual(source),'cgp-inline');
        repair.title=T('Manually preserve a missed graphic at its original size','手动选中识别失败的完整图形，保留原始布局');
        row.append(pdf,config,repair,navButton(-1,source),navButton(1,source));source.append(row);
      }
      for(const [offset,key] of [[-1,'prev'],[1,'next']]){
        const b=row.querySelector('[data-cgp-nav="'+key+'"]');
        if(b){b.hidden=!settings.replyNavigation;b.disabled=false;}
      }
    }
    refreshNavigation(candidates);
  }
  function queueScan() {
    if (scanTimer || active || printing) return;
    scanTimer = window.setTimeout(() => { scanTimer = 0; scan(); }, 200);
  }
  function fileTitle(source) {
    const heading = source.querySelector('h1,h2,h3');
    const first = heading?.textContent?.trim() || source.querySelector(MARKDOWN)?.innerText?.trim()?.split('\n')[0] || document.title;
    return String(first || 'ChatGPT reply').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) || 'ChatGPT reply';
  }
  function applyLayout() {
    if (!active) return;
    const s = settings;
    const root = active.root;
    const dim = PAPERS[s.paper];
    const w = dim[s.landscape ? 1 : 0], h = dim[s.landscape ? 0 : 1];
    const vars = {
      '--cgp-font': s.font, '--cgp-heading': s.headingFont || s.font, '--cgp-mono': s.codeFont,
      '--cgp-font-size': s.fontSize+'pt', '--cgp-code-size': s.codeSize+'pt', '--cgp-table-size': s.tableSize+'pt', '--cgp-line': String(s.lineHeight),
      '--cgp-page-w': w+'mm', '--cgp-page-h': h+'mm', '--cgp-top': s.top+'mm', '--cgp-right': s.right+'mm', '--cgp-bottom': s.bottom+'mm', '--cgp-left': s.left+'mm',
      '--cgp-image-max': Math.max(30, h - s.top - s.bottom - 8)+'mm'
    };
    for (const [k,v] of Object.entries(vars)) root.style.setProperty(k,v);
    active.content.classList.toggle('cgp-gray', !s.color);
    active.pageStyle?.remove();
    // All interpolated values are validated numeric values or a known paper enum.
    active.pageStyle = addStyle(`@page{size:${s.paper} ${s.landscape?'landscape':'portrait'};margin:${s.top}mm ${s.right}mm ${s.bottom}mm ${s.left}mm;}`);
    requestAnimationFrame(() => { fitMath(active?.content); fitVisuals(active?.content, active?.warnings); });
  }
  function enforceCodeFlow(root) {
    if(!root)return 0;
    const blocks=[...root.querySelectorAll('.cgp-codebox')];
    const props={'height':'auto','max-height':'none','min-height':'0','block-size':'auto','max-block-size':'none','min-block-size':'0','overflow':'visible','contain':'none','content-visibility':'visible','clip-path':'none','clip':'auto','transform':'none','position':'static','scrollbar-width':'none','max-width':'100%','min-width':'0'};
    function unlock(n,display=true) {
      for(const [k,v] of Object.entries(props))n.style.setProperty(k,v,'important');
      if(display)n.style.setProperty('display','block','important');
      n.style.setProperty('break-inside','auto','important');
      n.style.setProperty('page-break-inside','auto','important');
    }
    for(const block of blocks){
      unlock(block);
      if(block.classList.contains('cgp-short-code'))block.style.setProperty('break-inside','avoid','important');
      for(const n of block.querySelectorAll('pre,code')){
        unlock(n);
        n.style.setProperty('white-space','pre-wrap','important');
        n.style.setProperty('overflow-wrap','anywhere','important');
        n.style.setProperty('word-break','normal','important');
      }
      for(let a=block.parentElement;a&&a!==root;a=a.parentElement){
        if(a.matches('table,thead,tbody,tfoot,tr,td,th'))break;
        a.classList.add('cgp-code-ancestor');
        unlock(a,!a.matches('li'));
      }
    }
    return blocks.length;
  }
  // Optional local troubleshooting for a new, unrecognized site renderer.
  // The report contains structure and dimensions only, never reply text/URLs.
  function codeDiagnostics(source, output) {
    const ctx={inCode:false,inSvg:false,inMath:false,codeBodiesCache:new WeakMap()};
    const scrollports=[], queue=[source];let visited=0;
    while(queue.length&&visited++<12000&&scrollports.length<20){
      const n=queue.pop();
      if(!n||n.nodeType!==1||n.matches(DROP_SELECTOR)||n.hidden||n.namespaceURI!=='http://www.w3.org/1999/xhtml')continue;
      const c=getComputedStyle(n);
      if(c.display==='none'||c.visibility==='hidden')continue;
      if(/auto|scroll|hidden|clip/.test(c.overflowX+' '+c.overflowY)&&(n.scrollHeight>n.clientHeight+3||n.scrollWidth>n.clientWidth+3))scrollports.push({
        tag:n.localName, classes:(n.getAttribute('class')||'').split(/\s+/).filter(t=>/^[a-zA-Z0-9_:-]{1,64}$/.test(t)).join(' ').slice(0,180), testId:/^[a-zA-Z0-9_:-]{1,80}$/.test(n.getAttribute('data-testid')||'')?n.getAttribute('data-testid'):undefined,
        viewport:[n.clientWidth,n.clientHeight],scroll:[n.scrollWidth,n.scrollHeight],overflow:[c.overflowX,c.overflowY],mono:CODE_FONT.test(c.fontFamily),whiteSpace:c.whiteSpace,recognizedCode:!!codeBodies(n,ctx).length
      });
      for(const child of composedChildren(n))if(child.nodeType===1)queue.push(child);
    }
    return JSON.stringify({version:VERSION,expandedBlocks:output.querySelectorAll('.cgp-codebox').length,clippedElements:clippedCode(output).length,sourceScrollports:scrollports},null,2);
  }
  function clippedCode(root) {
    return [...root.querySelectorAll('.cgp-codebox pre,.cgp-codebox code')].filter(n=>{
      const c=n.ownerDocument.defaultView.getComputedStyle(n);
      return /auto|scroll|hidden|clip/.test(c.overflowX+' '+c.overflowY) || n.scrollHeight>n.clientHeight+2 || n.scrollWidth>n.clientWidth+2;
    });
  }
  function fitMath(root) {
    if (!root) return;
    for (const eq of root.querySelectorAll('.katex-display,[data-assistant-math-rendered="display"]')) {
      if (eq.parentElement?.closest('.katex-display,[data-assistant-math-rendered="display"]')) continue;
      const math = eq.querySelector('.katex') || eq.querySelector('math');
      if (!math) continue;
      math.style.removeProperty('zoom');
      const available = eq.clientWidth || root.clientWidth;
      const actual = Math.max(math.scrollWidth, math.getBoundingClientRect().width);
      if (available > 0 && actual > available) math.style.zoom = String(Math.max(.55, (available - 2) / actual));
    }
  }
  function statusText(warnings, pending) {
    const base = pending ? T('Preparing fonts and images...', '\u6b63\u5728\u51c6\u5907\u5b57\u4f53\u548c\u56fe\u7247...') : T('Only the selected answer will be printed. Choose Save as PDF; disable Headers and footers.', '\u4ec5\u6253\u5370\u5f53\u524d\u56de\u590d\u3002\u8bf7\u9009\u62e9\u53e6\u5b58\u4e3a PDF\uff0c\u53d6\u6d88\u9875\u7709\u548c\u9875\u811a\u3002');
    return warnings.size ? base + '  |  ' + T('Some visual content may be incomplete: ', '\u90e8\u5206\u53ef\u89c6\u5316\u5185\u5bb9\u53ef\u80fd\u4e0d\u5b8c\u6574\uff1a') + [...warnings].slice(0, 4).join('; ') : base;
  }
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  // The bridge transfers an inert, bounded data tree, never executable HTML,
  // scripts, raw stylesheets, tokens, conversation URLs, or network requests.
  const MAX_FRAME_NODES=4500, MAX_FRAME_BYTES=24*1024*1024;
  const BRIDGE_STYLES=new Set([...FROZEN_PROPS,'animation','transition','object-fit','content','margin','padding','border','max-width','max-height']);
  const rasterData = v => typeof v==='string' && v.length<=MAX_FRAME_BYTES && /^data:image\/(?:png|jpeg|jpg|webp|gif|bmp|avif);base64,[a-z0-9+/=]+$/i.test(v);
  const validFragment=v=>typeof v==='string' && /^#[-\w:.]+$/.test(v);
  function bridgeCSS(v) {
    return typeof v==='string' && v.length<=8192 && !/[\\@{}<>\x00-\x1f]/.test(v) && !/(?:https?:|data:|blob:|image-set\s*\(|src\s*\(|paint\s*\(|attr\s*\(|var\s*\()/i.test(v) && safeCssValue(v);
  }
  function bridgeStyle(from, to) {
    for(const [prop,val] of Object.entries(from||{})) {
      if(!BRIDGE_STYLES.has(prop)||!bridgeCSS(val)|| (prop==='position'&&/fixed|sticky/i.test(val))) continue;
      to.style.setProperty(prop,val,'important');
    }
  }
  function styleRecord(node){return Object.fromEntries([...node.style].map(p=>[p,node.style.getPropertyValue(p)]));}
  function encodeVisual(host) {
    const v=host?._cgpVisual;if(!v)throw Error('missing snapshot');
    let count=0;
    function encode(n,depth=0){
      if(++count>MAX_FRAME_NODES||depth>80)throw Error('snapshot limit');
      if(n.nodeType===3)return n.nodeValue||'';
      if(n.nodeType!==1)return null;
      return {tag:n.localName,ns:n.namespaceURI===NS?'svg':n.namespaceURI===MATH?'math':'html',a:Object.fromEntries([...n.attributes].filter(x=>x.name!=='style'&&x.name!=='class').map(a=>[a.name,a.value])),s:styleRecord(n),c:[...n.childNodes].map(x=>encode(x,depth+1)).filter(x=>x!==null)};
    }
    return {w:v.w,h:v.h,tree:encode(v.inner.firstElementChild),pseudo:v.pseudoRecords||[]};
  }
  function decodeVisual(data) {
    if(!data||!Number.isFinite(data.w)||!Number.isFinite(data.h)||data.w<2||data.h<2||data.w>12000||data.h>24000)throw Error('invalid geometry');
    if(JSON.stringify(data).length>MAX_FRAME_BYTES)throw Error('snapshot too large');
    const host=el('div','cgp-visual-island'); host.dataset.cgpAdapter='iframe';
    const shadow=host.attachShadow({mode:'open'}), frame=el('div'), inner=el('div');
    frame.style.cssText='display:block;position:relative;margin:0 auto;padding:0;border:0;overflow:hidden;contain:paint;';
    inner.style.cssText=`display:block;position:relative;box-sizing:border-box;width:${data.w}px;height:${data.h}px;margin:0;padding:0;border:0;overflow:visible;transform-origin:top left;`;
    let count=0;const ids=new Map(); const mathTags=new Set('math mrow mi mn mo mtext mspace ms mfrac msqrt mroot msub msup msubsup munder mover munderover mtable mtr mtd mstyle menclose mpadded mphantom mmultiscripts mprescripts none'.split(' '));
    function decode(n,depth=0){
      if(++count>MAX_FRAME_NODES||depth>80)throw Error('snapshot limit');
      if(typeof n==='string')return document.createTextNode(n);
      if(!n||typeof n.tag!=='string'||!Array.isArray(n.c)||!n.a||typeof n.a!=='object'||!n.s||typeof n.s!=='object')throw Error('invalid node');
      const svg=n.ns==='svg',math=n.ns==='math',tag=n.tag;
      if(svg?(!SVG_EXT.has(tag)||tag==='feImage'):math?!mathTags.has(tag):!HTML_TAGS.has(tag))throw Error('unsupported tag');
      const out=svg?document.createElementNS(NS,tag):math?document.createElementNS(MATH,tag):el(tag);
      for(const [k,v] of Object.entries(n.a)){
        if(typeof v!=='string'||v.length>MAX_FRAME_BYTES||/^on/i.test(k)||['style','class','srcset','srcdoc','formaction'].includes(k))continue;
        if(k==='id'&&/^[-\w:.]{1,160}$/.test(v)){if(!ids.has(v))ids.set(v,'cgp-bridge-'+(++idCounter));out.id=ids.get(v);continue;}
        if(k==='src'&&tag==='img'){if(rasterData(v))out.src=v;continue;}
        if(k==='alt'&&tag==='img'){out.alt=v.slice(0,500);continue;}
        if(k==='href'||k==='xlink:href'){
          if((svg&&validFragment(v))||(svg&&tag==='image'&&rasterData(v))){if(k==='xlink:href')out.setAttributeNS('http://www.w3.org/1999/xlink',k,v);else out.setAttribute(k,v);}continue;
        }
        if(/^data-cgp-(before|after)$/.test(k)&&/^v\d{1,6}$/.test(v)){out.setAttribute(k,v);continue;}
        if(svg&&(SAFE_SVG_ATTR.has(k)||SAFE_EXTRA_SVG.has(k))&&bridgeCSS(v))out.setAttribute(k,v);
        else if(!svg&&!math&&SAFE_HTML_ATTR.has(k)&&v.length<8192)out.setAttribute(k,v);
        else if(math&&/^(display|mathvariant|mathsize|mathcolor|rowspan|columnspan|rowalign|columnalign|linethickness|stretchy|fence|separator|accent|accentunder|lspace|rspace|width|height|depth|notation)$/.test(k)&&bridgeCSS(v))out.setAttribute(k,v);
      }
      bridgeStyle(n.s,out);
      for(const child of n.c)out.append(decode(child,depth+1));
      return out;
    }
    const copied=decode(data.tree); if(copied.nodeType!==1)throw Error('invalid root');
    host._cgpMissingAssets=0;
    for(const img of [...copied.querySelectorAll('img,svg image')].filter(n=>n.localName==='img'?!n.hasAttribute('src'):!(n.hasAttribute('href')||n.hasAttribute('xlink:href')))){host._cgpMissingAssets++;if(img.localName==='img'){const replacement=el('span','',T('[Image unavailable]','[图片不可用]'));replacement.style.cssText='font:12px sans-serif;color:#555;';img.replaceWith(replacement);}else img.remove();}
    for(const node of [copied,...copied.querySelectorAll('*')])for(const a of [...node.attributes]){
      if(a.name==='id')continue;
      let v=a.value.replace(/url\(\s*["']?#([^)'"\s]+)["']?\s*\)/g,(m,id)=>ids.has(id)?`url(#${ids.get(id)})`:'none');
      if(/href$/i.test(a.name)&&v.startsWith('#'))v=ids.has(v.slice(1))?'#'+ids.get(v.slice(1)):'';
      if(v!==a.value){if(a.name==='xlink:href')node.setAttributeNS('http://www.w3.org/1999/xlink',a.name,v);else node.setAttribute(a.name,v);}
    }
    const css=el('style'),rules=[];
    if(Array.isArray(data.pseudo))for(const item of data.pseudo.slice(0,MAX_FRAME_NODES*2)){
      if(!item||!['before','after'].includes(item.kind)||!/^v\d{1,6}$/.test(item.key)||!item.style||typeof item.style!=='object')continue;
      const temp=el('span');bridgeStyle(item.style,temp);rules.push(`[data-cgp-${item.kind}="${item.key}"]::${item.kind}{${temp.style.cssText}}`);
    }
    css.textContent=':host{display:block;box-sizing:border-box}*,*::before,*::after{print-color-adjust:exact;-webkit-print-color-adjust:exact}'+rules.join('\n');
    inner.append(copied);frame.append(inner);shadow.append(css,frame);
    host._cgpVisual={frame,inner,w:data.w,h:data.h,adapter:'iframe',pseudoRules:rules};return host;
  }
  function frameOrigin(frame){
    try{const u=new URL(frame.getAttribute('src')||'',location.href);return u.protocol==='https:'&&SANDBOX_HOST.test(u.hostname)&&!u.username&&!u.password?u.origin:'';}catch(_){return '';}
  }
  async function settleOriginal(root,timeout=4000){
    const start=performance.now();let last='',stable=0;
    // Observe a bounded sample of actual rendered component sizes, not merely
    // the text length. Wait for images, fonts, and asynchronous graph layout.
    while(root.isConnected&&performance.now()-start<timeout){
      const nodes=[...root.querySelectorAll('img,canvas,svg,iframe,[class*="VisualizationBlock"],[class*="AppBlock"],[data-dil],[data-visualization]')].slice(0,120);
      const sig=[root.scrollWidth,root.scrollHeight,root.textContent.length,...nodes.map(n=>{const r=n.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height),n.localName==='img'?`${n.complete}:${n.naturalWidth}`:''].join(':');})].join('|');
      const busy=root.matches('[aria-busy="true"],[data-message-complete="false"]')||!!root.querySelector('[aria-busy="true"],[data-message-complete="false"]')||nodes.some(n=>n.localName==='img'&&!n.complete&&n.getClientRects().length)||document.fonts?.status==='loading';
      stable=!busy&&sig===last?stable+1:0;last=sig;
      if(stable>=3 && performance.now()-start>=450)return true;
      await delay(150);
    }
    return false;
  }
  function installFrameBridge(){
    let busy=false,lastRequest=0;
    window.addEventListener('message',async e=>{
      if(e.source!==window.parent||!MAIN_ORIGINS.has(e.origin)||window.parent!==window.top)return;
      const d=e.data;if(!d||d.protocol!==FRAME_PROTOCOL||d.type!=='capture'||typeof d.token!=='string'||!/^[a-f0-9]{32}$/.test(d.token)||busy||Date.now()-lastRequest<350)return;
      busy=true;lastRequest=Date.now();
      const origin=e.origin,requester=e.source,token=d.token;
      const send=(result)=>requester.postMessage({protocol:FRAME_PROTOCOL,type:'snapshot',token,...result},origin);
      try{
        if(!document.body)throw Error('frame body unavailable');
        const stable=await settleOriginal(document.body,2500);
        const warnings=new Set(); if(!stable)warnings.add('Frame content may still be loading');
        const r=document.body.getBoundingClientRect();
        const w=Math.ceil(Math.max(r.width,document.body.scrollWidth)),h=Math.ceil(Math.max(r.height,document.body.scrollHeight));
        if(w>12000||h>24000)throw Error('frame exceeds capture limit');
        const ctx={settings:{...DEFAULT,images:false},ids:new Map(),warnings,inCode:false,inSvg:false,inMath:false,visualCache:new WeakMap(),summaryCache:new WeakMap()};
        const frozen=freezeVisual(document.body,ctx,{w,h});
        const data=encodeVisual(frozen);
        if(JSON.stringify(data).length>MAX_FRAME_BYTES)throw Error('frame exceeds transfer limit');
        send({ok:true,data,warnings:[...warnings].slice(0,8)});
      }catch(err){send({ok:false,error:'Frame snapshot could not be captured'});}
      finally{busy=false;}
    });
  }
  function requestFrame(frame){
    const origin=frameOrigin(frame),target=frame.contentWindow;
    const unavailable=message=>({error:message});
    if(!origin||!target)return Promise.resolve(unavailable(T('Unsupported iframe origin','不支持的 iframe 来源')));
    // Opaque-origin sandbox frames cannot be authenticated with an exact origin.
    if(frame.hasAttribute('sandbox')&&!frame.sandbox.contains('allow-same-origin'))return Promise.resolve(unavailable(T('Opaque sandbox iframe: capture blocked','匿名沙箱 iframe：安全策略阻止抓取')));
    const token=[...crypto.getRandomValues(new Uint8Array(16))].map(n=>n.toString(16).padStart(2,'0')).join('');
    return new Promise(resolve=>{
      let done=false,timer=0,retry=0;
      const finish=value=>{if(done)return;done=true;clearTimeout(timer);clearInterval(retry);window.removeEventListener('message',receive);resolve(value);};
      function receive(e){
        if(e.source!==target||e.origin!==origin||frameOrigin(frame)!==origin||frame.contentWindow!==target)return;
        const d=e.data;if(!d||d.protocol!==FRAME_PROTOCOL||d.type!=='snapshot'||d.token!==token)return;
        if(!d.ok){finish(unavailable(T('Sandbox graphic capture failed','沙箱图形抓取失败')));return;}
        try{const host=decodeVisual(d.data);const warnings=Array.isArray(d.warnings)?d.warnings.filter(x=>typeof x==='string').slice(0,8).map(x=>x.slice(0,150)):[];if(host._cgpMissingAssets)warnings.push(T('Some sandbox images could not be copied','部分沙箱图片无法本地复制'));finish({host,warnings});}
        catch(err){finish(unavailable(T('Sandbox snapshot rejected by safety checks','沙箱图形数据未通过安全检查')));}
      }
      const send=()=>{try{target.postMessage({protocol:FRAME_PROTOCOL,type:'capture',token},origin);}catch(_){finish(unavailable(T('Iframe not accessible','无法访问 iframe')));}};
      window.addEventListener('message',receive);timer=setTimeout(()=>finish(unavailable(T('Sandbox bridge timed out; verify script access to the sandbox domain','沙箱通信超时，请检查脚本是否允许在沙箱域名运行'))),4800);
      retry=setInterval(send,700);send();
    });
  }
  async function rasterizeVisual(host,scale,warnings){
    const v=host._cgpVisual;if(!v)return;
    // This is a local SVG/foreignObject redraw, not a browser screenshot.
    // It can fail (fonts, security policy, external images), so retain the
    // vector snapshot until a readable, non-blank bitmap has been produced.
    const clone=v.inner.firstElementChild?.cloneNode(true);if(!clone)return;
    if([...clone.querySelectorAll('img,svg image')].some(n=>!rasterData(n.getAttribute('src')||n.getAttribute('href')||n.getAttribute('xlink:href')||''))){warnings.add(T('Raster skipped: graphic contains nonlocal images','栅格化跳过：图形包含非本地图像'));return;}
    const pixels=Math.min(scale,8192/Math.max(v.w,v.h),Math.sqrt(28000000/(v.w*v.h)));
    if(pixels<1){warnings.add(T('Raster skipped: graphic too large','栅格化跳过：图形尺寸过大'));return;}
    const svg=document.createElementNS(NS,'svg');svg.setAttribute('width',String(Math.round(v.w*pixels)));svg.setAttribute('height',String(Math.round(v.h*pixels)));svg.setAttribute('viewBox',`0 0 ${v.w} ${v.h}`);
    const foreign=document.createElementNS(NS,'foreignObject');foreign.setAttribute('width',String(v.w));foreign.setAttribute('height',String(v.h));
    const wrapper=document.createElementNS('http://www.w3.org/1999/xhtml','div');wrapper.style.cssText=`width:${v.w}px;height:${v.h}px;`;
    if(v.pseudoRules?.length){const style=el('style');style.textContent=v.pseudoRules.join('\n');wrapper.append(style);}wrapper.append(clone);foreign.append(wrapper);svg.append(foreign);
    try{
      const raw=new XMLSerializer().serializeToString(svg);
      if(raw.length>MAX_FRAME_BYTES)throw Error('too large');
      const image=new Image(); image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(raw);
      await Promise.race([image.decode(),delay(2500).then(()=>{throw Error('timeout');})]);
      const canvas=el('canvas');canvas.width=Math.round(v.w*pixels);canvas.height=Math.round(v.h*pixels);
      const c=canvas.getContext('2d',{willReadFrequently:true});c.drawImage(image,0,0);
      // Reject blank/transparent/uniform output instead of replacing a valid graphic.
      const sample=el('canvas');sample.width=sample.height=32;const sc=sample.getContext('2d',{willReadFrequently:true});sc.drawImage(canvas,0,0,32,32);
      const a=sc.getImageData(0,0,32,32).data;let changes=0;for(let i=4;i<a.length;i+=4)if(a[i]!==a[0]||a[i+1]!==a[1]||a[i+2]!==a[2]||a[i+3]!==a[3])changes++;
      if(changes<4)throw Error('blank bitmap');
      const img=el('img');img.alt=T('Graphic snapshot','图形快照');img.src=canvas.toDataURL('image/png');img.style.cssText=`display:block;width:${v.w}px;height:${v.h}px;object-fit:contain;`;
      v.inner.replaceChildren(img);host.dataset.cgpRaster='true';
    }catch(_){warnings.add(T('Raster redraw unavailable; original vector/layout retained','栅格重绘不可用，已保留原布局/矢量'));}
  }
  function recoverFrozenCode(snap) {
    const hosts=[...snap.root.querySelectorAll('.cgp-visual-island')];
    if(!hosts.length)return;
    // A rare code component may be delivered by the frame bridge as a frozen
    // island. Inspect a sanitized snapshot, not the conversation or remote DOM.
    // Mount only in an offscreen temporary container for computed style.
    const staging=el('div');staging.style.cssText='position:absolute!important;left:-30000px!important;top:0!important;width:1000px!important;height:auto!important;pointer-events:none!important;visibility:visible!important;';
    document.body.append(staging);
    const ctx={settings,ids:new Map(),warnings:snap.warnings,inCode:false,inMath:false,inSvg:false};
    try{
      for(const host of hosts){
        const root=host._cgpVisual?.inner.firstElementChild;
        if(!root)continue;
        // Keep the original position and never mutate a live conversation node.
        const marker=document.createComment('cgp-island');
        host.replaceWith(marker);
        staging.append(host);
        try {
          const bodies=codeBodies(root,ctx);
          if(!bodies.length)continue;
          const wrapper=codeWrapper(root,ctx);
          if(wrapper){
            const replacement=copyCode(wrapper.pre,ctx,wrapper.language);
            marker.replaceWith(replacement);
            host.dataset.cgpPromotedCode='true';
            host.remove();
          }else{
            // Mixed diagrams/widgets are deliberately not flattened destructively.
            snap.warnings.add(T('A mixed graphic contains code; some embedded editor content may be clipped','混合图形内含代码编辑器，内嵌代码可能仍被裁切'));
          }
        }finally{
          if(marker.parentNode)marker.replaceWith(host);
        }
      }
    }finally{staging.remove();}
    enforceCodeFlow(snap.root);
  }
  async function prepareSnapshot(source){
    const warnings=[]; if(!await settleOriginal(source,4000))warnings.push(T('Original content may still be rendering','原始回复可能尚未渲染完成'));
    const frames=[...source.querySelectorAll('iframe,fencedframe')].filter(f=>!f.closest(DROP_SELECTOR)&&!f.hidden&&f.getClientRects().length);
    const frameSnapshots=new Map();
    if(settings.frameBridge){
      await Promise.all(frames.slice(0,12).map(async f=>{const r=f.localName==='iframe'?await requestFrame(f):{error:T('Fenced frame unsupported','不支持 fenced frame')};frameSnapshots.set(f,r);warnings.push(...(r.warnings||[]));}));
      for(const f of frames.slice(12))frameSnapshots.set(f,{error:T('Frame count limit reached','超出 iframe 抓取数量限制')});
    }else for(const f of frames)frameSnapshots.set(f,{error:T('Sandbox capture disabled in settings','设置中已关闭沙箱图形抓取')});
    const snap=makeContent(source,frameSnapshots,warnings);
    // Code promotion must precede rasterization so no scrollbars become pixels.
    recoverFrozenCode(snap);
    if(settings.visualMode==='raster')for(const host of snap.root.querySelectorAll('.cgp-visual-island'))await rasterizeVisual(host,settings.rasterScale,snap.warnings);
    // Check that every eligible frame was actually represented in the result.
    for(const [f,r] of frameSnapshots)if(r.host&&!snap.root.contains(r.host)&&r.host.dataset.cgpPromotedCode!=='true')snap.warnings.add(T('A captured iframe was not included in the output','已抓取的 iframe 未进入导出结果'));
    return snap;
  }

  async function waitForContent(state) {
    state.print.disabled = true;
    state.status.textContent = statusText(state.warnings, true);
    const imgs = [...state.content.querySelectorAll('img'), ...[...state.content.querySelectorAll('.cgp-visual-island')].flatMap(x=>[...(x.shadowRoot?.querySelectorAll('img') || [])])];
    await Promise.race([
      Promise.allSettled([document.fonts?.ready || Promise.resolve(), ...imgs.map(img => img.decode ? img.decode().catch(() => {}) : Promise.resolve())]),
      delay(5500)
    ]);
    if (active !== state) return;
    for (const img of imgs) {
      if (!img.complete || img.naturalWidth === 0) state.warnings.add(T('Image not fully loaded', '\u56fe\u7247\u672a\u5b8c\u5168\u52a0\u8f7d'));
    }
    state.codeCount=enforceCodeFlow(state.content);
    fitMath(state.content); fitVisuals(state.content, state.warnings);
    if(clippedCode(state.content).length)state.warnings.add(T('A code block may still be clipped; check the print page','部分代码仍可能被裁切，请检查独立打印页'));
    const count=state.content.querySelectorAll('.cgp-visual-island').length;
    state.visualCount=count;
    state.print.disabled = false;
    state.status.textContent = statusText(state.warnings, false) + ` | v${VERSION} | ${T('Expanded code blocks','已展开代码块')}: ${state.codeCount} | ${T('Preserved graphics','已保留图形')}: ${state.visualCount}`;
  }
  async function openPreview(source) {
    if (picking || preparing || printing) return;
    if (!source.isConnected || !hasReply(source)) { alert(L.noContent); return; }
    if (active) closePreview();
    preparing=true;
    let snapshot;
    const actions=source.closest(TURN)?.querySelector('.'+ACTIONS) || source.parentElement?.querySelector('.'+ACTIONS);
    const trigger=actions?.querySelector('button');
    if(trigger)trigger.disabled=true;
    try { snapshot=await prepareSnapshot(source); }
    catch(err){console.warn('[Reply PDF] Capture failed',err);alert(T('Capture failed. Please retry.','抓取失败，请重试。'));return;}
    finally { preparing=false; if(trigger)trigger.disabled=false; }
    if(!source.isConnected)return;
    if (!snapshot.root.textContent.trim() && !snapshot.root.querySelector('img,svg,math,.cgp-visual-island')) { alert(L.noContent); return; }
    const overlay = el('div'); overlay.id = ROOT;
    const bar = el('div', 'cgp-toolbar');
    const title = el('strong', 'cgp-toolbar-title', L.preview+' v'+VERSION);
    const name = el('input', 'cgp-toolbar-name'); name.type = 'text'; name.value = fileTitle(source); name.setAttribute('aria-label', L.filename); name.title = L.filename;
    const print = button(L.print, () => printReply(), 'cgp-btn cgp-primary');
    print.title=T('Open a standalone print tab','打开独立打印标签页');
    const config = button(L.settings, () => openSettings());
    const close = button(L.close, () => closePreview());
    bar.append(title, name, config, print, close);
    const status = el('div', 'cgp-status'); status.setAttribute('role', 'status');
    const stage = el('div', 'cgp-stage'); const sheet = el('div', 'cgp-sheet');
    sheet.append(snapshot.root); stage.append(sheet); overlay.append(bar, status, stage);
    active = { root: overlay, content: snapshot.root, source, sheet, name, print, status, warnings: snapshot.warnings, pageStyle: null };
    const state = active;
    document.body.append(overlay);
    document.documentElement.classList.add(ACTIVE); document.body.classList.add(ACTIVE);
    applyLayout();
    await waitForContent(state);
    if (active === state && settings.autoPrint) printReply();
  }
  // V3.1: printing is performed in a separate same-origin about:blank document.
  // The original app's @media print, scroll locks, containment, visibility,
  // fixed overlays and SPA transitions must not participate in PDF rendering.
  function copyPrintTree(node, dest) {
    if (node.nodeType === 3) return dest.createTextNode(node.nodeValue || '');
    if (node.nodeType !== 1) return null;
    // KaTeX's visual HTML depends on app stylesheets and downloaded font faces.
    // Prefer its already-captured semantic MathML in the standalone document.
    if (node.matches('.katex')) {
      const math = node.querySelector('.katex-mathml math, math');
      if (math) {
        const span = dest.createElement('span'); span.className = 'cgp-native-math';
        span.append(dest.importNode(math, true));
        return span;
      }
    }
    // Only clone the sanitized preview, not the original conversation DOM.
    const out = dest.importNode(node, false);
    if (node.matches('img')) {
      out.loading = 'eager';
      if (node.currentSrc) out.src = node.currentSrc;
      out.removeAttribute('srcset'); out.removeAttribute('sizes');
    }
    // Ordinary importNode()/cloneNode() omit non-clonable shadow roots.
    // Recreate the visual island with its frozen layout and generated CSS.
    for (const child of node.childNodes) {
      const c = copyPrintTree(child, dest); if (c) out.append(c);
    }
    if (node.shadowRoot) {
      const shadow = out.shadowRoot || out.attachShadow({mode:'open'});
      shadow.replaceChildren();
      for (const child of node.shadowRoot.childNodes) {
        const c = copyPrintTree(child, dest); if (c) shadow.append(c);
      }
    }
    return out;
  }
  function deepPrintImages(root) {
    const images = [...root.querySelectorAll('img')];
    for (const n of root.querySelectorAll('*')) if(n.shadowRoot) images.push(...deepPrintImages(n.shadowRoot));
    return images;
  }
  function standalonePrintCSS(s) {
    return CONTENT_CSS + `
      @page{size:${s.paper} ${s.landscape?'landscape':'portrait'};margin:${s.top}mm ${s.right}mm ${s.bottom}mm ${s.left}mm;}
      html,body{margin:0;padding:0;display:block;position:static;min-height:0;height:auto;overflow:visible;background:#fff;color:#202832;color-scheme:light;}
      #${ROOT}{display:block;position:static;box-sizing:border-box;overflow:visible;contain:none;visibility:visible;transform:none;}
      #${ROOT} .cgp-native-math{font-size:inherit;line-height:inherit;}
      #${ROOT} .katex-display .cgp-native-math{display:block;text-align:center;}
      #${ROOT} .katex-display .cgp-native-math math{display:math;max-width:100%;}
      #cgp-print-controls{position:sticky;top:0;display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px 18px;background:#fff;border-bottom:1px solid #dce1e7;color:#253449;font:13px/1.4 system-ui,sans-serif;z-index:5;}
      #cgp-print-controls button{font:600 13px/1.3 system-ui,sans-serif;padding:8px 12px;border-radius:6px;border:1px solid #cdd4dd;background:#fff;color:#253449;cursor:pointer;}
      #cgp-print-controls .primary{background:#263f62;color:#fff;border-color:#263f62;}
      #cgp-print-controls button:disabled{opacity:.5;cursor:default;}
      #${ROOT} .cgp-content.cgp-marker-enabled .cgp-marker-heading{position:relative!important;padding-right:28mm!important;break-inside:avoid!important;}
      #${ROOT} .cgp-content .cgp-print-marker{display:none!important;}
      #${ROOT} .cgp-content.cgp-marker-enabled a.cgp-print-marker{display:block!important;position:absolute!important;right:0!important;top:.28em!important;width:26mm!important;height:2.4mm!important;margin:0!important;padding:0!important;border:0!important;background:none!important;line-height:0!important;}
      #${ROOT} .cgp-content .cgp-print-marker svg{display:block!important;width:100%!important;height:100%!important;max-height:none!important;margin:0!important;padding:0!important;filter:none!important;transform:none!important;}
      #cgp-print-controls .cgp-marker-option{display:flex;align-items:center;gap:4px;white-space:normal;}
      #cgp-print-controls [hidden]{display:none!important;}
      .cgp-outline-panel{position:fixed;inset:70px max(12px,calc((100vw - 780px)/2)) auto;max-height:calc(100vh - 95px);overflow:auto;box-sizing:border-box;padding:18px;background:#fff;color:#253449;border:1px solid #cdd4dd;border-radius:12px;box-shadow:0 15px 60px #17202c35;z-index:20;font:13px/1.5 system-ui,sans-serif;}
      .cgp-outline-head,.cgp-outline-footer{display:flex;gap:10px;align-items:center;flex-wrap:wrap;}
      .cgp-outline-head{justify-content:space-between;margin-bottom:8px;font-size:17px;}
      .cgp-outline-note{color:#64748b;margin:8px 0;}
      .cgp-outline-summary{padding:8px 0;white-space:pre-line;font-weight:550;}
      .cgp-outline-list{border:1px solid #e2e8f0;border-radius:7px;max-height:46vh;overflow:auto;margin:8px 0 14px;}
      .cgp-outline-list:empty{display:none;}
      .cgp-outline-row{display:flex;gap:9px;align-items:center;padding:7px 9px;border-bottom:1px solid #edf1f5;}
      .cgp-outline-row:last-child{border:0;}
      .cgp-outline-title{flex:1;min-width:100px;overflow-wrap:anywhere;}
      .cgp-outline-method{color:#64748b;font-size:11px;white-space:nowrap;}
      .cgp-outline-row[data-missing="true"] .cgp-outline-method{color:#b45309;}
      .cgp-outline-row input{width:58px;padding:4px 5px;border:1px solid #ccd4dd;border-radius:4px;font:13px system-ui;}
      .cgp-outline-row select{max-width:140px;padding:4px;border:1px solid #ccd4dd;border-radius:4px;}
      .cgp-outline-option{flex:1 0 100%;display:flex;gap:6px;align-items:center;}
      .cgp-outline-download{color:#285c93;text-decoration:underline;}
      @media(max-width:500px){.cgp-outline-row{flex-wrap:wrap}.cgp-outline-title{flex:1 0 70%;}.cgp-outline-panel{inset:65px 8px auto;}}
      @media screen{
        body{background:#e6e9ed;}
        #${ROOT}{background:#fff;width:var(--cgp-page-w);min-height:var(--cgp-page-h);padding:var(--cgp-top) var(--cgp-right) var(--cgp-bottom) var(--cgp-left);margin:20px auto;box-shadow:0 4px 26px #192b4329;}
      }
      @media print{
        html,body{background:#fff!important;margin:0!important;padding:0!important;overflow:visible!important;visibility:visible!important;}
        #cgp-print-controls{display:none!important;}
        #${ROOT}{width:100%!important;min-width:0!important;max-width:none!important;height:auto!important;min-height:0!important;padding:0!important;margin:0!important;box-shadow:none!important;}
        /* Never composite the entire multipage article as a single filter layer. */
        #${ROOT} .cgp-content.cgp-gray{filter:none!important;}
        #${ROOT} .cgp-content.cgp-gray :is(.cgp-visual-island,img,svg){filter:grayscale(1);}
        #${ROOT} .cgp-content.cgp-gray :is(p,li,span,pre,code,th,td,a,h1,h2,h3,h4,h5,h6){color:#222!important;}
        *{-webkit-print-color-adjust:exact;print-color-adjust:exact;}
      }
    `;
  }
  async function printReply() {
    if (!active || printing || active.print.disabled) return;
    const state = active;
    // Open synchronously on the Save button's user gesture, before any await.
    // If auto-print is blocked, retain the original preview for a manual retry.
    let win;
    try { win = window.open('about:blank', '_blank'); } catch (_) {}
    if (!win || win.closed) {
      state.status.textContent = T('Print tab blocked. Allow pop-ups for ChatGPT and click Save as PDF again.','独立打印页被浏览器拦截。请允许 ChatGPT 弹出式窗口，再点击保存 PDF。');
      return;
    }
    printing = true; state.print.disabled = true;
    const title = state.name.value.replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').trim().replace(/\.pdf$/i, '').slice(0, 120) || 'ChatGPT reply';
    let message, printButton;
    try {
      const doc = win.document;
      // A new blank document has its own stylesheet and normal page flow.
      // No app stylesheet, script, iframe, conversation API or external service.
      doc.documentElement.lang = document.documentElement.lang || navigator.language || 'en';
      doc.head.replaceChildren(); doc.body.replaceChildren();
      doc.title = title;
      const charset = doc.createElement('meta'); charset.setAttribute('charset','utf-8');
      const css = doc.createElement('style'); css.textContent = standalonePrintCSS({...settings});
      doc.head.append(charset,css);
      const controls = doc.createElement('div'); controls.id = 'cgp-print-controls';
      printButton = doc.createElement('button'); printButton.type='button'; printButton.className='primary'; printButton.textContent=L.print; printButton.disabled=true;
      const close = doc.createElement('button'); close.type='button'; close.textContent=L.close;
      message = doc.createElement('span'); message.textContent=T('Preparing the standalone print page...','正在准备独立打印页…');
      const diagnostic=doc.createElement('button');diagnostic.type='button';diagnostic.textContent=T('Code diagnostics','代码诊断');
      // This button is useful only when a site update introduces a new code
      // widget. Nothing is uploaded or copied automatically.
      diagnostic.addEventListener('click',()=>{try{win.prompt(T('Copy the local code-layout report (no reply text):','如代码仍被裁切，请复制此诊断信息（不含回复正文）：'),codeDiagnostics(state.source,content));}catch(_){}});
      controls.append(printButton,close,diagnostic,message);
      close.addEventListener('click',()=>win.close());
      printButton.addEventListener('click',()=>{try{win.focus();win.print();}catch(err){message.textContent=T('Print failed. Press Ctrl+P in this tab.','打印失败，请在本标签页按 Ctrl+P。');}});
      const root = doc.createElement('main'); root.id = ROOT;
      // Preserve the exact paper and font configuration of the current preview.
      root.style.cssText = state.root.style.cssText;
      const content = copyPrintTree(state.content,doc);
      if (!content) throw Error('Empty snapshot');
      root.append(content); doc.body.append(controls,root);
      let outlineCount=0,outlineError=false;
      try{outlineCount=installOutlineControls(win,controls,content,title,{...settings});}catch(err){outlineError=true;console.warn('[Reply PDF] Outline controls unavailable; continuing native print.',err);}
      // The document contains inert snapshots only; isolate its opener reference.
      try { win.opener = null; } catch (_) {}
      const images=deepPrintImages(content);
      await Promise.race([
        Promise.allSettled([doc.fonts?.ready || Promise.resolve(),...images.map(i=>i.decode?i.decode():Promise.resolve())]),
        delay(6500)
      ]);
      if(win.closed) return;
      // Wait for a committed layout/paint, even if a background tab throttles RAF.
      win.focus();
      await Promise.race([new Promise(resolve=>win.requestAnimationFrame(()=>win.requestAnimationFrame(resolve))),delay(400)]);
      if(win.closed) return;
      const r=content.getBoundingClientRect();
      const expected=state.content.querySelectorAll('.cgp-visual-island').length;
      const copied=[...content.querySelectorAll('.cgp-visual-island')];
      if(!css.sheet || r.width<2 || r.height<2 || win.getComputedStyle(content).visibility!=='visible' || copied.length!==expected || copied.some(n=>!n.shadowRoot?.childNodes.length))throw Error('Standalone print layout incomplete');
      const codeCount=enforceCodeFlow(content);
      fitMath(content);
      const verifyCode=()=>{
        enforceCodeFlow(content);
        const remaining=clippedCode(content).length;
        if(remaining)console.warn('[Reply PDF v'+VERSION+'] Code layout still clipped:',remaining);
        return remaining;
      };
      const remaining=verifyCode();
      win.addEventListener('beforeprint',verifyCode);
      doc.documentElement.dataset.cgpVersion=VERSION;
      doc.documentElement.dataset.cgpCodeCount=String(codeCount);
      // Keep the standalone tab available after cancel/save; native dialog and
      // Ctrl+P both operate on this same document, never the ChatGPT SPA.
      doc.documentElement.dataset.cgpPrintReady='true';
      printButton.disabled=false;
      const missing=images.filter(i=>!i.complete||!i.naturalWidth).length;
      message.textContent=T('If the print dialog does not open, click Save as PDF here or press Ctrl+P.','若打印窗口未自动出现，请在本页点击保存 PDF 或按 Ctrl+P。')+` | v${VERSION} | ${T('Expanded code blocks','已展开代码块')}: ${codeCount} | ${T('Outline headings','目录标题')}: ${outlineCount}`+(outlineError?' | '+T('Bookmark controls unavailable; native print retained','目录控件初始化失败，仍可正常打印'):'')+(remaining?` | ${T('Potentially clipped code elements','可能仍裁切的代码元素')}: ${remaining}`:'')+(missing?` | ${T('Images still loading or unavailable','未加载或不可用的图片')}: ${missing}`:'');
      try { win.print(); } catch(err) { console.warn('[Reply PDF] Automatic print failed:',err); }
    } catch(err) {
      console.warn('[Reply PDF] Standalone print failed:',err);
      const error=T('Standalone print page could not be prepared. Close it and retry.','独立打印页准备失败，请关闭该页后重试。');
      if(message)message.textContent=error;
      state.status.textContent=error;
    } finally {
      printing=false;
      if(active===state)state.print.disabled=false;
    }
  }
  function closePreview() {
    if (!active || printing) return;
    active.pageStyle?.remove(); active.root.remove(); active = null;
    document.documentElement.classList.remove(ACTIVE); document.body.classList.remove(ACTIVE);
    queueScan();
  }
  function openSettings() {
    if (document.querySelector('.cgp-settings-backdrop')) return;
    const backdrop = el('div', 'cgp-settings-backdrop');
    const panel = el('section', 'cgp-settings-panel'); panel.setAttribute('role','dialog'); panel.setAttribute('aria-modal','true'); panel.setAttribute('aria-label',L.settings);
    panel.append(el('h2', '', L.settings), el('p', 'cgp-help', T('Use locally installed font family names, separated by commas. No font is downloaded by this script.', '\u4f7f\u7528\u672c\u673a\u5df2\u5b89\u88c5\u7684\u5b57\u4f53\u540d\uff0c\u591a\u4e2a\u5b57\u4f53\u7528\u9017\u53f7\u5206\u9694\u3002\u811a\u672c\u4e0d\u4e0b\u8f7d\u5b57\u4f53\u3002')));
    const grid = el('div','cgp-form'); const fields = {};
    function field(key, label, type = 'text', options = {}) {
      const wrap = el('label','cgp-field' + (options.wide ? ' cgp-wide' : ''));
      wrap.append(el('span','',label));
      const input = el(type === 'select' ? 'select' : 'input');
      if (type === 'select') {
        for (const v of options.items) { const o = el('option','',v); o.value = v; input.append(o); }
      } else {
        input.type = type;
        if (options.min != null) input.min = options.min;
        if (options.max != null) input.max = options.max;
        if (options.step != null) input.step = options.step;
        if (options.placeholder) input.placeholder = options.placeholder;
      }
      input.value = settings[key]; fields[key] = input; wrap.append(input); grid.append(wrap);
    }
    function check(key, label) {
      const wrap = el('label','cgp-check cgp-wide'); const input = el('input'); input.type='checkbox'; input.checked=!!settings[key]; fields[key]=input; wrap.append(input, document.createTextNode(label)); grid.append(wrap);
    }
    field('font',T('Body font family','\u6b63\u6587\u5b57\u4f53'),'text',{wide:true});
    field('headingFont',T('Heading font family (optional)','\u6807\u9898\u5b57\u4f53\uff08\u53ef\u7559\u7a7a\uff09'),'text',{wide:true,placeholder:T('Same as body','\u540c\u6b63\u6587')});
    field('codeFont',T('Code font family','\u4ee3\u7801\u5b57\u4f53'),'text',{wide:true});
    field('fontSize',T('Body size (pt)','\u6b63\u6587\u5b57\u53f7 (pt)'),'number',{min:8,max:18,step:.5});
    field('codeSize',T('Code size (pt)','\u4ee3\u7801\u5b57\u53f7 (pt)'),'number',{min:6.5,max:15,step:.5});
    field('tableSize',T('Table size (pt)','\u8868\u683c\u5b57\u53f7 (pt)'),'number',{min:7,max:16,step:.5});
    field('lineHeight',T('Line height','\u884c\u8ddd'),'number',{min:1.2,max:2.2,step:.05});
    field('paper',T('Paper','\u7eb8\u5f20'),'select',{items:Object.keys(PAPERS)});
    field('top',T('Top margin (mm)','\u4e0a\u8fb9\u8ddd (mm)'),'number',{min:6,max:35,step:1});
    field('bottom',T('Bottom margin (mm)','\u4e0b\u8fb9\u8ddd (mm)'),'number',{min:6,max:35,step:1});
    field('left',T('Left margin (mm)','\u5de6\u8fb9\u8ddd (mm)'),'number',{min:6,max:35,step:1});
    field('right',T('Right margin (mm)','\u53f3\u8fb9\u8ddd (mm)'),'number',{min:6,max:35,step:1});
    field('visualMode',T('Graphics mode: smart / vector / raster (experimental)','图形模式：smart 智能 / vector 矢量 / raster 栅格实验'),'select',{items:['smart','vector','raster'],wide:true});
    field('rasterScale',T('Raster resolution multiplier (2-4)','栅格分辨率倍率 (2-4)'),'number',{min:2,max:4,step:1});
    field('outlineDepth',T('Maximum PDF bookmark depth (1-6)','PDF 目录树最大层级 (1–6)'),'number',{min:1,max:6,step:1});
    check('showOutline',T('Request PDF reader to open the bookmark sidebar','打开 PDF 时建议显示目录树侧栏'));
    check('replyNavigation',T('Conversation navigation','显示对话导航'));
    check('frameBridge',T('Capture trusted ChatGPT sandbox iframes (local only)','抓取受信任的 ChatGPT 沙箱图形（本地通信）'));
    check('preserveVisuals',T('Preserve visual layouts at original proportions (recommended)','保留复杂图形的原始布局与比例（推荐）'));
    check('landscape',T('Landscape orientation','\u6a2a\u5411\u6392\u7248'));
    check('color',T('Keep colors (uncheck for grayscale)','\u4fdd\u7559\u989c\u8272\uff08\u53d6\u6d88\u5219\u4e3a\u7070\u5ea6\uff09'));
    check('images',T('Allow existing image URLs if a local snapshot is unavailable','\u65e0\u6cd5\u672c\u5730\u590d\u5236\u65f6\uff0c\u5141\u8bb8\u52a0\u8f7d\u539f\u56fe\u7247 URL'));
    check('autoPrint',T('Open print dialog automatically after preview is ready','\u9884\u89c8\u5c31\u7eea\u540e\u81ea\u52a8\u6253\u5f00\u6253\u5370\u5bf9\u8bdd\u6846'));
    const footer = el('div','cgp-footer');
    const dismiss = () => { backdrop.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = event => { if (event.key==='Escape') { event.preventDefault(); event.stopPropagation(); dismiss(); } };
    const reset = button(L.reset, () => { for (const [key,input] of Object.entries(fields)) { if (input.type==='checkbox') input.checked=!!DEFAULT[key]; else input.value=DEFAULT[key]; } });
    const cancel = button(L.cancel, dismiss);
    const apply = button(L.apply, async () => {
      const previous = settings;
      const v = {}; for (const [key,input] of Object.entries(fields)) v[key] = input.type==='checkbox' ? input.checked : input.value;
      settings = normalize(v); persist(settings); dismiss();
      queueScan(); scheduleNavigation();
      if (active) {
        const state = active;
        if (!printing && ['images','preserveVisuals','frameBridge','visualMode','rasterScale'].some(k=>previous[k]!==settings[k]) && state.source.isConnected) {
          state.print.disabled=true; state.status.textContent=T('Recapturing original reply...','重新抓取原始回复…');
          try { const snap=await prepareSnapshot(state.source); if(active!==state)return; state.content.replaceWith(snap.root); state.content=snap.root; state.warnings=snap.warnings; } catch(err){state.warnings.add(T('Recapture failed; previous snapshot retained','重新抓取失败，保留旧快照'));}
        }
        applyLayout(); await waitForContent(state);
      }
    },'cgp-btn cgp-primary');
    footer.append(reset,cancel,apply); panel.append(grid,footer); backdrop.append(panel); document.body.append(backdrop);
    backdrop.addEventListener('click',e=>{if(e.target===backdrop)dismiss();}); document.addEventListener('keydown',onKey); fields.font.focus();
  }

  function init() {
    scan();
    const onRouteChange = () => { if (updateConversationRoute()) queueScan(); };
    if (window.navigation) window.navigation.addEventListener('currententrychange', onRouteChange);
    else window.addEventListener('popstate', onRouteChange);
    window.addEventListener('scroll',scheduleNavigation,{capture:true,passive:true});
    window.addEventListener('resize',scheduleNavigation,{passive:true});
    for(const event of ['wheel','touchstart','keydown','pointerdown'])document.addEventListener(event,e=>{
      if(e.target instanceof Element&&e.target.closest('[data-cgp-ui]'))return;
      if(event==='keydown'&&!['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(e.key))return;
      if(event==='wheel'&&e.deltaY)navDirection=Math.sign(e.deltaY);
      if(event==='keydown')navDirection=['ArrowUp','PageUp','Home'].includes(e.key)||(e.key===' '&&e.shiftKey)?-1:1;
      cancelNavigation();
    },{capture:true,passive:true});
    const observer = new MutationObserver(records => {
      if (active || printing) return;
      if (records.some(({target}) => {
        const node = target instanceof Element ? target : target.parentElement;
        return !node?.closest(`.${ACTIONS},[data-cgp-ui],#${ROOT}`);
      })) queueScan();
    });
    observer.observe(document.body,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['data-message-author-role','data-message-role','data-message-id','data-turn-key','data-turn-id','data-testid','data-turn','data-chatgpt-search-unit-key','data-message-complete','hidden','aria-hidden']});
    document.addEventListener('keydown',event=>{if(event.key==='Escape' && active && !document.querySelector('.cgp-settings-backdrop')){event.preventDefault();closePreview();}});
    if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand(L.settings,()=>openSettings());
  }
  /* CGP_MARKERS_MODULE */
  /* CGP_OUTLINE_MODULE */
  /* CGP_OUTLINE_UI_MODULE */
  /* CGP_PDF_LIBS_MODULE */
  if(IS_FRAME) installFrameBridge();
  else if (document.body) init(); else document.addEventListener('DOMContentLoaded',init,{once:true});
})();
