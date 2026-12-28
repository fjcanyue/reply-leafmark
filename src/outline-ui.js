  function installOutlineControls(win, controls, content, title, s) {
    const doc=win.document;
    const headings=prepareOutlineHeadings(content,s.outlineDepth);
    function node(tag,text,cls){const n=doc.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;}
    const launch=node('button',T('Add PDF bookmarks','添加目录树'));
    launch.type='button';launch.disabled=!headings.length;
    launch.title=headings.length?T('After printing, select the saved PDF and add bookmarks locally','先使用浏览器“另存为 PDF”，再选择刚才保存的文件，生成目录树'):T('No printable headings found','当前回复未找到可导出的标题');
    const markerToggle=node('input');markerToggle.type='checkbox';markerToggle.checked=!!headings.length;
    const markerLabel=node('label',null,'cgp-marker-option');markerLabel.append(markerToggle,doc.createTextNode(T('Print temporary bookmark tags (removed in final PDF)','打印目录定位标记（生成目录树时清除）')));
    markerLabel.hidden=!headings.length;
    markerToggle.addEventListener('change',()=>{content.classList.toggle('cgp-marker-enabled',markerToggle.checked);});
    const picker=node('input');picker.type='file';picker.accept='.pdf,application/pdf';picker.hidden=true;
    const panel=node('section',null,'cgp-outline-panel');panel.hidden=true;
    const header=node('div',null,'cgp-outline-head'), label=node('strong',T('PDF bookmark tree','PDF 目录树'));
    const close=node('button',L.close);close.type='button';header.append(label,close);
    const summary=node('div',null,'cgp-outline-summary');summary.setAttribute('role','status');
    const list=node('div',null,'cgp-outline-list'), footer=node('div',null,'cgp-outline-footer');
    const allowPartial=node('input');allowPartial.type='checkbox';
    const partialLabel=node('label',null,'cgp-outline-option');partialLabel.hidden=true;
    partialLabel.append(allowPartial,doc.createTextNode(T('Write located bookmarks only','仅写入已定位的书签（允许跳过未定位项）')));
    const save=node('button',T('Generate PDF with bookmarks','生成带目录树的 PDF'),'primary');save.type='button';save.disabled=true;
    const download=node('a',T('Download again','重新下载'),'cgp-outline-download');download.hidden=true;
    const choose=node('button',T('Select another PDF','重新选择 PDF'));choose.type='button';
    const hint=node('p',T('Print with temporary bookmark tags enabled, then select that PDF. The final PDF removes recognized tags without redrawing the pages or overwriting the original file. Existing bookmarks will be replaced.','请先勾选打印目录定位标记，再保存本次 PDF 并选中该文件。正式 PDF 清除已识别的标记，不重新绘制正文，不覆盖原文件。原有目录树将被替换。'),'cgp-outline-note');
    footer.append(partialLabel,choose,save,download);panel.append(header,hint,summary,list,footer);
    controls.insertBefore(launch,controls.lastElementChild);controls.insertBefore(markerLabel,controls.lastElementChild);controls.append(picker,panel);
    let bytes=null, result=null, url='', filename='', busy=false;
    function revoke(){if(url){try{win.URL.revokeObjectURL(url);}catch(_){}url='';}download.hidden=true;download.removeAttribute('href');}
    function release(){revoke();bytes=null;result=null;list.replaceChildren();allowPartial.checked=false;partialLabel.hidden=true;save.disabled=true;}
    function setBusy(v){busy=v;launch.disabled=v||!headings.length;close.disabled=v;choose.disabled=v;save.disabled=v||!result;}
    function chooseFile(){if(busy||!headings.length)return;picker.value='';picker.click();}
    function refresh(){
      if(!result)return;
      const found=result.rows.filter(r=>r.target).length, missing=result.rows.length-found;
      const tags=result.markers?.length||0;
      summary.textContent=T('Pages: ','页数：')+result.pageCount+'  ·  '+T('Located: ','已定位：')+found+'/'+result.rows.length+'  ·  '+T('Verified tags: ','定位标记：')+tags+'/'+result.rows.length+' ('+T('Links ','链接 ')+result.annotationCount+' / '+T('Visual ','视觉 ')+result.visualCount+')'+
        (result.oldOutline?'  ·  '+T('Existing bookmarks will be replaced','将替换已有书签'):'')+
        (result.renderFailures?'\n'+T('Visual scan failed on ','视觉扫描失败页数：')+result.renderFailures:'')+
        (tags<result.rows.length?'\n'+T('Recognized tags only are removed. If tags are missing, print again with the temporary-tag checkbox enabled. PDF text characters extracted: ','仅清除已识别的标记。若标记缺失，请确认已勾选打印目录定位标记，并重新打印本次文件。PDF 提取字符数：')+result.readableChars:'')+
        (missing?'\n'+T('Some headings are not located. Reprint with tags, or set page numbers manually / allow a partial outline.','部分标题未定位：建议重新打印带定位标记的中间稿，或手动填写页码/允许部分目录。'):'');
      partialLabel.hidden=!missing;save.disabled=busy||found===0||(missing>0&&!allowPartial.checked);
    }
    function render(){
      list.replaceChildren();
      for(const row of result.rows){
        const line=node('div',null,'cgp-outline-row');
        const text=node('span',row.title,'cgp-outline-title');text.style.paddingInlineStart=((row.depth-1)*14)+'px';text.title=row.title;
        const method=node('span',null,'cgp-outline-method');
        const input=node('input');input.type='number';input.min='1';input.max=String(result.pageCount);input.step='1';input.placeholder='—';input.setAttribute('aria-label',T('Page for ','章节页码：')+row.title);
        const update=()=>{input.value=row.target?String(row.target.page+1):'';method.textContent=row.target?.method==='link'?T('Link tag','链接标记'):row.target?.method==='visual'?T('Visual tag','视觉标记'):row.target?.method==='text'?T('Text','标题'):row.target?.method==='manual'?T('Manual','手动'):T('Unlocated','未定位');line.dataset.missing=String(!row.target);};
        input.addEventListener('change',()=>{
          const v=Number(input.value);row.target=input.value&&Number.isInteger(v)&&v>0&&v<=result.pageCount?{page:v-1,top:null,y:null,method:'manual'}:null;
          revoke();update();refresh();
        });
        if(row.choices.length>1&&!row.target){
          const choices=node('select');choices.setAttribute('aria-label',T('Candidate locations for ','候选位置：')+row.title);
          const empty=node('option',T('Choose location','选择候选位置'));empty.value='';choices.append(empty);
          row.choices.forEach((candidate,i)=>{const opt=node('option',T('Page ','第 ')+(candidate.page+1)+T(' · Y ',' 页 · 高度位置 ')+Math.round(candidate.y));opt.value=String(i);choices.append(opt);});
          choices.addEventListener('change',()=>{if(choices.value!==''){row.target=row.choices[Number(choices.value)];revoke();update();refresh();}});
          line.append(text,method,input,choices);
        }else line.append(text,method,input);
        update();list.append(line);
      }
      refresh();
    }
    launch.addEventListener('click',chooseFile);choose.addEventListener('click',chooseFile);
    close.addEventListener('click',()=>{if(!busy){panel.hidden=true;release();}});
    allowPartial.addEventListener('change',refresh);
    picker.addEventListener('change',async()=>{
      const file=picker.files?.[0];if(!file||busy)return;
      release();panel.hidden=false;setBusy(true);summary.textContent=T('Reading local PDF…','正在读取本地 PDF…');
      filename=file.name.replace(/\.pdf$/i,'')||title;
      try{
        if(file.size>128*1024*1024)throw Error(T('PDF exceeds 128 MB.','PDF 超过 128 MB 限制。'));
        bytes=new Uint8Array(await file.arrayBuffer());
        if(!new TextDecoder('ascii').decode(bytes.subarray(0,1024)).includes('%PDF-'))throw Error(T('Not a valid PDF file.','所选文件不是有效 PDF。'));
        result=await analyzeOutlinePDF(bytes,headings,(i,n,phase)=>{summary.textContent=(phase==='visual'?T('Scanning printed tags… ','正在扫描视觉定位标记… '):phase==='links'?T('Reading link tags… ','正在读取 PDF 链接标记… '):T('Matching headings… ','正在匹配章节文字… '))+i+'/'+n;}, {makeCanvas:()=>doc.createElement('canvas')});
        render();
      }catch(err){bytes=null;result=null;summary.textContent=T('Unable to read PDF: ','无法读取 PDF：')+String(err?.message||err).slice(0,180);}
      finally{setBusy(false);refresh();}
    });
    save.addEventListener('click',async()=>{
      if(busy||!bytes||!result||save.disabled)return;setBusy(true);revoke();
      summary.textContent=T('Writing PDF bookmarks without redrawing pages…','正在写入目录树（不重新渲染正文）…');
      try{
        const output=await writeOutlinePDF(bytes,result.rows,s.showOutline,result);
        const blob=new Blob([output],{type:'application/pdf'});
        url=win.URL.createObjectURL(blob);download.href=url;download.download=filename+'-with-outline.pdf';download.hidden=false;
        const found=result.rows.filter(r=>r.target).length;
        summary.textContent=T('Created bookmarks: ','已生成书签：')+found+'/'+result.rows.length+' · '+T('Removed verified tags: ','清除定位标记：')+(result.markers?.length||0)+' · '+T('Click Download again if your browser did not start downloading.','如浏览器未自动下载，请点击“重新下载”。');
        if(result.markers?.length<result.rows.length)summary.textContent+='\n'+T('If the input contained tags, unrecognized tags may remain.','若中间稿含有定位标记，未识别的标记可能仍在 PDF 中。');
        download.click();
      }catch(err){summary.textContent=T('Could not write PDF bookmarks: ','写入目录树失败：')+String(err?.message||err).slice(0,180);}
      finally{setBusy(false);const found=result.rows.filter(r=>r.target).length;save.disabled=!found||(found!==result.rows.length&&!allowPartial.checked);}
    });
    win.addEventListener('pagehide',release,{once:true});
    return headings.length;
  }
