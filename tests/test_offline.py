from pathlib import Path
from playwright.sync_api import expect, sync_playwright
import json, os
import fitz
W=Path(__file__).parent
script=(W.parent/'dist'/'reply-leafmark.user.js').read_text()
OUT=W/'output';OUT.mkdir(exist_ok=True)
# Test-only: operate on synthetic about:blank DOM. No change to shipped origins.
script=script.replace("  if (IS_FRAME ? !(location.protocol === 'https:' && SANDBOX_HOST.test(location.hostname) && window.parent === window.top) : !MAIN_ORIGINS.has(location.origin)) return;",'  // Offline fixture guard only')
script=script.replace('  if(IS_FRAME) installFrameBridge();', '''  window.__cgpTest={encodeVisual,decodeVisual,freezeVisual,makeContent,settleOriginal,frameOrigin,rasterizeVisual,requestFrame,installFrameBridge, capture:()=>{const ctx={settings:{...DEFAULT,images:false},ids:new Map(),warnings:new Set(),inCode:false,inSvg:false,inMath:false,visualCache:new WeakMap(),summaryCache:new WeakMap()};const r=document.body.getBoundingClientRect();return encodeVisual(freezeVisual(document.body,ctx,{w:Math.ceil(r.width),h:Math.ceil(Math.max(r.height,document.body.scrollHeight))}));},openPreview, settings:()=>settings};
  if(IS_FRAME) installFrameBridge();''')
# Test injection isolates the transport only. All decoding, tree sanitization,
# layout, rasterization, wait, and print paths run the shipped implementation.
script=script.replace("    const origin=frameOrigin(frame),target=frame.contentWindow;", "    if(window.__cgpFixtureFrameData && frame.title==='图形 B')return Promise.resolve({host:decodeVisual(window.__cgpFixtureFrameData),warnings:[]});\n    const origin=frameOrigin(frame),target=frame.contentWindow;")
main=(W/'fixtures'/'fixture-main.html').read_text();frame=(W/'fixtures'/'fixture-frame.html').read_text()
# No real web requests: offline frame as srcdoc, the transport above is simulated.
import html
main=main.replace('src="http://127.0.0.1:8766/diagram"','srcdoc="'+html.escape(frame,quote=True)+'"')
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CGP_CHROMIUM_PATH') or None,args=['--no-sandbox'])
    c=b.new_context(viewport={'width':1200,'height':900},locale='zh-CN')
    page=c.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('console',lambda m: print('CONSOLE',m.type,m.text[:200]) if m.type=='error' else None)
    page.set_content(main,wait_until='load')
    page.evaluate("""()=>{
      const markdown=document.querySelector('[data-message-author-role="assistant"] .markdown');
      const create=(tag,style,text)=>{const n=document.createElement(tag);n.style.cssText=style||'';if(text!==undefined)n.textContent=text;return n;};
      const shell=create('div','background:#e5e5e5;border-radius:20px;overflow:hidden');
      shell.className='VisualizationBlock-Unknown';
      shell.append(create('div','padding:10px','纯文本'));
      const div=create('div','font-family:monospace;white-space:pre;height:170px;overflow:scroll;width:100%;max-block-size:170px;padding:8px');
      div.textContent=Array.from({length:96},(_,i)=>'    DIV_CODE_'+String(i).padStart(3,'0')).join('\\n')+'\\n'+'LONG_TOKEN_'.repeat(75)+'DIV_LONG_END';
      shell.append(div);markdown.append(shell);div.scrollTop=250;
      const shadowHost=create('div','display:block');shadowHost.className='VisualizationBlock-ShadowCode';markdown.append(shadowHost);
      const shadow=shadowHost.attachShadow({mode:'open'});
      const body=create('div','font-family:monospace;height:140px;overflow:auto;white-space:pre');
      for(let i=0;i<82;i++){const row=create('div','display:block;white-space:pre','  SHADOW_CODE_'+String(i).padStart(3,'0'));row.setAttribute('data-line-number',String(i));body.append(row);if(i===14)body.append(create('div','display:block',''));}
      shadow.append(create('div','','纯文本'),body);body.scrollTop=200;
      const after=create('p','','AFTER_CODE_SENTINEL');markdown.append(after);
      if(div.scrollHeight<=div.clientHeight||body.scrollHeight<=body.clientHeight)throw Error('bad scroll fixture');
    }""")
    page.add_script_tag(content=script)
    f=page.frames[1];f.add_script_tag(content=script)
    data=f.evaluate('window.__cgpTest.capture()')
    print('FRAME CAPTURE',data['w'],data['h'],len(json.dumps(data)))
    page.evaluate('(d)=>window.__cgpFixtureFrameData=d',data)
    # Untrusted payload checks: executable elements rejected, event handlers & URLs filtered.
    result=page.evaluate('''d=>{const x=JSON.parse(JSON.stringify(d));x.tree.c.push({tag:'script',ns:'html',a:{},s:{},c:['alert(1)']});let reject=false;try{window.__cgpTest.decodeVisual(x)}catch(e){reject=true}const y=JSON.parse(JSON.stringify(d));y.tree.a.onclick='alert(1)';y.tree.s['background-image']='url(https://example.com/secret)';y.tree.c.push({tag:'img',ns:'html',a:{src:'https://example.com/secret',onerror:'alert(1)'},s:{},c:[]});const r=window.__cgpTest.decodeVisual(y);const root=r.shadowRoot;return {reject,unsafeAttrs:root.querySelector('[onclick],[onerror],img[src^="https:"]')!==null,unsafeStyle:root.querySelector('[style*="example.com"]')!==null}}''',data)
    print('SECURITY',result);assert result=={'reject':True,'unsafeAttrs':False,'unsafeStyle':False}
    navrows=page.locator('.cgp-pdf-actions')
    assert navrows.count()==2
    markers=page.locator('.cgp-nav-marker')
    preview=page.locator('.cgp-nav-preview')
    expect(markers).to_have_count(2)
    expect(preview).to_be_hidden()
    markers.first.hover()
    expect(preview.locator('.cgp-nav-question')).to_have_text('USER_PLACEHOLDER_DO_NOT_EXPORT')
    expect(preview.locator('.cgp-nav-answer')).to_contain_text('图形导出回归测试')
    preview.hover()
    expect(preview).to_be_visible()
    page.keyboard.press('Escape')
    expect(preview).to_be_hidden()
    markers.last.hover()
    expect(preview.locator('.cgp-nav-question')).to_have_text('暂无问题预览')
    expect(preview.locator('.cgp-nav-answer')).to_have_text('OTHER_ANSWER_DO_NOT_EXPORT')
    markers.last.click()
    expect(markers.last).to_have_attribute('aria-current','location')
    expect(page.locator('[data-cgp-nav-highlight]')).to_contain_text('OTHER_ANSWER_DO_NOT_EXPORT')
    page.mouse.move(0,0)
    page.locator('.cgp-floating-nav [data-cgp-nav="prev"]').focus()
    page.keyboard.press('Tab')
    expect(markers.first).to_be_focused()
    expect(preview.locator('.cgp-nav-question')).to_have_text('USER_PLACEHOLDER_DO_NOT_EXPORT')
    page.keyboard.press('Enter')
    expect(markers.first).to_have_attribute('aria-current','location')
    expect(preview).to_be_hidden()
    print('CONVERSATION NAVIGATION: hover, missing prompt, click, keyboard focus and jump')
    assert navrows.first.locator('[data-cgp-nav="prev"]').is_enabled()
    assert navrows.first.locator('[data-cgp-nav="next"]').is_enabled()
    assert navrows.last.locator('[data-cgp-nav="prev"]').is_enabled()
    assert navrows.last.locator('[data-cgp-nav="next"]').is_enabled()
    navrows.first.locator('[data-cgp-nav="next"]').click()
    page.wait_for_function("""()=>document.querySelector('[data-cgp-nav-highlight]')?.innerText.includes('OTHER_ANSWER_DO_NOT_EXPORT')""")
    page.wait_for_timeout(350)
    navrows.last.locator('[data-cgp-nav="prev"]').click()
    page.wait_for_timeout(800)
    page.locator('.cgp-pdf-actions button').first.click()
    page.wait_for_selector('#cgp-exporter .cgp-primary:not([disabled])',timeout=15000)
    content=page.locator('#cgp-exporter .cgp-content')
    print('status:',page.locator('.cgp-status').inner_text());print('errors',errors)
    result=content.evaluate('''r=>({text:r.innerText,visuals:[...r.querySelectorAll('.cgp-visual-island')].map(x=>({adapter:x.dataset.cgpAdapter,text:x.shadowRoot?.textContent?.slice(-450),w:x._cgpVisual.w,h:x._cgpVisual.h})),unavailable:[...r.querySelectorAll('.cgp-unavailable')].map(x=>x.textContent)})''')
    print(json.dumps(result['visuals'],ensure_ascii=False,indent=1)[:6000]);print('unavailable:',result['unavailable']);assert not errors,errors
    assert any(v['adapter']=='iframe' and 'T_C' in v['text'] for v in result['visuals']),result['unavailable']
    assert any(v['adapter']=='native-visual' and '状态 A' in v['text'] for v in result['visuals'])
    assert any('Shadow A' in v['text'] for v in result['visuals'])
    assert any('节点 A' in v['text'] and '节点 B' in v['text'] for v in result['visuals'])
    assert page.evaluate('''()=>{const n=document.querySelector('.VisualizationBlock-Contents');const ctx={settings:{images:false},ids:new Map(),warnings:new Set(),inCode:false,inSvg:false,inMath:false,visualCache:new WeakMap(),summaryCache:new WeakMap()};const h=window.__cgpTest.freezeVisual(n,ctx);const kids=h._cgpVisual.inner.firstElementChild.children;return kids.length===2&&kids[0].style.position==='absolute'&&parseFloat(kids[1].style.left)>parseFloat(kids[0].style.left)}''')
    origin_check=page.evaluate('''()=>{const f=document.createElement('iframe');f.src='https://abc.web-sandbox.oaiusercontent.com/path';const ok=window.__cgpTest.frameOrigin(f);f.src='https://abc.web-sandbox.oaiusercontent.com.attacker.invalid/';const bad=window.__cgpTest.frameOrigin(f);f.src='http://abc.web-sandbox.oaiusercontent.com/';return [ok,bad,window.__cgpTest.frameOrigin(f)]}''');print('ORIGIN CHECK',origin_check);assert origin_check==['https://abc.web-sandbox.oaiusercontent.com','','']
    assert 'OTHER_ANSWER_DO_NOT_EXPORT' not in result['text'] and 'USER_PLACEHOLDER_DO_NOT_EXPORT' not in result['text']
    assert 'SQL' in result['text'] and not result['unavailable']
    assert 'TREE_LINE_099' in result['text']
    for token,n in [('DIV_CODE_',96),('SHADOW_CODE_',82)]:
        for i in range(n):assert f'{token}{i:03d}' in result['text'],(token,i)
    assert 'DIV_LONG_END' in result['text'] and 'AFTER_CODE_SENTINEL' in result['text']
    assert content.evaluate('''r=>[...r.querySelectorAll('.cgp-codebox pre')].every(p=>getComputedStyle(p).overflowX==='visible'&&getComputedStyle(p).overflowY==='visible'&&p.clientHeight>=p.scrollHeight-2&&p.clientWidth>=p.scrollWidth-2)''')
    assert content.evaluate('''r=>[...r.querySelectorAll('.cgp-codebox code')].find(p=>p.textContent.includes('SHADOW_CODE_081')).textContent.includes('SHADOW_CODE_014\\n\\n  SHADOW_CODE_015')''')
    assert content.evaluate('''r=>[...r.querySelectorAll('pre')].filter(p=>p.textContent.includes('TREE_LINE_099')).every(p=>getComputedStyle(p).overflowY==='visible' && p.clientHeight>=p.scrollHeight-1)''')
    page.pdf(path=str(OUT/'baseline-overlay.pdf'),prefer_css_page_size=True,print_background=True)
    page.screenshot(path=str(OUT/'preview-screen.png'))
    # Reproduce a host-app print visibility conflict. The screen preview stays intact.
    page.add_style_tag(content='@media print { html, body { opacity:0 !important; } }')
    page.pdf(path=str(OUT/'simulated-host-blank.pdf'),prefer_css_page_size=True,print_background=True)
    with fitz.open(OUT/'simulated-host-blank.pdf') as f:
        for p in f:
            px=p.get_pixmap(matrix=fitz.Matrix(.5,.5),alpha=False)
            assert min(px.samples)>248, 'simulated host is not blank'
    print('HOST PRINT CONFLICT: confirmed blank output on original app document')
    # Actual button click and actual separate browser tab. Stub the native dialog
    # only (headless Chromium cannot expose its GUI); render that exact new tab.
    page.evaluate('''()=>{const original=window.open.bind(window);window.__cgpHostPrintCalls=0;window.print=()=>window.__cgpHostPrintCalls++;window.open=(...args)=>{const w=original(...args);if(w){w.__cgpPrintCalls=0;w.print=()=>{w.__cgpPrintCalls++}}return w};}''')
    def save_from_button(name,mode):
        with page.expect_popup(timeout=15000) as ev:
            page.locator('#cgp-exporter .cgp-toolbar .cgp-primary').click()
        tab=ev.value
        tab.wait_for_selector('html[data-cgp-print-ready="true"]',state='attached',timeout=20000)
        tab.wait_for_function('window.__cgpPrintCalls === 1',timeout=15000)
        count=tab.locator('.cgp-visual-island').count()
        assert count==content.locator('.cgp-visual-island').count(),(count,mode)
        assert tab.evaluate('''()=>[...document.querySelectorAll('.cgp-visual-island')].every(x=>x.shadowRoot?.querySelector('div'))''')
        assert tab.evaluate("window.opener === null")
        assert page.evaluate('window.__cgpHostPrintCalls')==0
        assert tab.locator('iframe,script').count()==0
        assert tab.evaluate("()=>[...document.querySelectorAll('img'),...Array.from(document.querySelectorAll('.cgp-visual-island')).flatMap(x=>Array.from(x.shadowRoot.querySelectorAll('img')))].every(i=>i.complete&&i.naturalWidth>0)")
        assert tab.locator('#cgp-print-controls > .primary').is_enabled()
        tab.locator('#cgp-print-controls > .primary').click()
        assert tab.evaluate('window.__cgpPrintCalls')==2
        for media in ['screen','print']:
            tab.emulate_media(media=media)
            assert tab.evaluate('''()=>[...document.querySelectorAll('.cgp-codebox pre')].every(p=>getComputedStyle(p).overflowY==='visible'&&getComputedStyle(p).overflowX==='visible'&&p.clientHeight>=p.scrollHeight-2&&p.clientWidth>=p.scrollWidth-2)'''),media
        tab.emulate_media(media=None)
        tab.pdf(path=str(OUT/name),prefer_css_page_size=True,print_background=True)
        with fitz.open(OUT/name) as f:
            text='\n'.join(p.get_text() for p in f)
            for token in ['SQL','INSERT INTO','OTHER_ANSWER_DO_NOT_EXPORT','USER_PLACEHOLDER_DO_NOT_EXPORT']:
                if token.endswith('DO_NOT_EXPORT'):assert token not in text,token
                else:assert token in text,(mode,token)
            for token,n in [('TREE_LINE_',100),('DIV_CODE_',96),('SHADOW_CODE_',82)]:
                for i in range(n):assert f'{token}{i:03d}' in text,(mode,token,i)
            assert 'DIV_LONG_END' in text and 'AFTER_CODE_SENTINEL' in text
            assert 'Ctrl+P' not in text
            assert any(l.get('uri')=='https://example.com/' for p in f for l in p.get_links())
            assert 'Example +1' in text
            assert 'placeholder.pdf' in text
            if mode=='smart':
                assert tab.evaluate('''()=>[...document.querySelectorAll('.cgp-visual-island')].some(h=>h.shadowRoot.querySelector('[aria-label="Selected"] svg circle[fill="#ffffff"]'))''')
                assert tab.locator('.cgp-attachment').count()>=1
            if mode=='smart':
                for token in ['BLOCK-A','T_A','T_B','T_C','Shadow A','Shadow B','173','Incremental','Live note','Example +1','TREE_LINE_099','TREE_LINE_000']:
                    assert token in text,token
            if mode=='raster':assert sum(len(p.get_images()) for p in f)>=10
            for i,p in enumerate(f):
                pix=p.get_pixmap(matrix=fitz.Matrix(.65,.65),alpha=False)
                n=sum(v<240 for v in pix.samples)
                assert n>500,(mode,i,n)
                assert abs(p.rect.width-595.3)<3 and abs(p.rect.height-841.9)<3
            print('STANDALONE PDF:',mode,'pages',len(f),'visuals',count,'text length',len(text))
        if mode=='smart':
            with tab.expect_file_chooser() as fc:
                tab.get_by_role('button',name='添加目录树').click()
            fc.value.set_files(str(OUT/name))
            tab.wait_for_selector('.cgp-outline-row',timeout=60000)
            assert tab.locator('.cgp-outline-row').count()>=5
            assert tab.locator('.cgp-outline-row[data-missing="true"]').count()==0
            with tab.expect_download(timeout=60000) as event:
                tab.get_by_role('button',name='生成带目录树的 PDF').click()
            result=OUT/'standalone-smart-with-outline.pdf';event.value.save_as(str(result))
            with fitz.open(result) as after, fitz.open(OUT/name) as before:
                assert len(after.get_toc())>=5
                assert len(after)==len(before)
                assert [p.get_text() for p in after]==[p.get_text() for p in before]
                # Temporary location links must not survive; existing normal links do.
                assert not any('cgp-outline.invalid' in (l.get('uri') or '') for p in after for l in p.get_links())
                assert any(l.get('uri')=='https://example.com/' for p in after for l in p.get_links())
        tab.close()
    save_from_button('standalone-smart.pdf','smart')
    # Blocked pop-up must retain the source preview, report failure, and never
    # fall back to printing the host document.
    page.evaluate('()=>{window.__cgpRealOpen=window.open;window.open=()=>null}')
    page.locator('#cgp-exporter .cgp-toolbar .cgp-primary').click()
    assert '拦截' in page.locator('.cgp-status').inner_text()
    assert page.locator('#cgp-exporter .cgp-toolbar .cgp-primary').is_enabled()
    assert page.evaluate('window.__cgpHostPrintCalls')==0
    page.evaluate('()=>{window.open=window.__cgpRealOpen}')
    print('BLOCKED POPUP: explicit recovery message; preview retained')
    page.locator('#cgp-exporter .cgp-toolbar button').first.click()
    selects=page.locator('.cgp-settings-panel select');selects.last.select_option('raster')
    page.locator('.cgp-settings-panel .cgp-primary').click()
    page.wait_for_selector('#cgp-exporter .cgp-primary:not([disabled])',timeout=40000)
    print('raster count',content.locator('[data-cgp-raster="true"]').count());print('raster status',page.locator('.cgp-status').inner_text());assert content.locator('.cgp-visual-island').count()>=4
    save_from_button('standalone-raster.pdf','raster')
    print('RESULT: PASS');b.close()
