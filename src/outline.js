  // Location order: session marker links first, then rendered visual tags,
  // then text lines as a conservative fallback. The original PDF is read and
  // its Outline object is written locally.
  function outlineText(s) {
    return String(s||'').normalize('NFKC').replace(/[\s\u200b-\u200f\u202a-\u202e\u2060\ufeff\u00ad]/gu,'');
  }
  function headingHierarchy(entries, maxDepth=6) {
    const stack=[], out=[];
    for(const entry of entries) {
      const rank=Number(entry.rank);
      if(!Number.isInteger(rank)||rank<1||rank>6||!outlineText(entry.title))continue;
      while(stack.length&&stack.at(-1).rank>=rank)stack.pop();
      const depth=stack.length+1;
      const node={...entry,rank,id:out.length,depth,parent:stack.length?stack.at(-1).id:null};
      // Build stack even for skipped levels, to preserve the input hierarchy.
      if(depth<=maxDepth){out.push(node);stack.push(node);}
      else stack.push({...node,id:null});
    }
    return out;
  }
  function prepareOutlineHeadings(content, maxDepth) {
    const doc=content.ownerDocument, vw=doc.defaultView, token=Array.from(crypto.getRandomValues(new Uint8Array(8)),x=>x.toString(16).padStart(2,'0')).join('');
    const entries=[];
    for(const heading of content.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"][aria-level]')) {
      if(heading.closest('pre,code,table,.cgp-visual-island,.cgp-codebox,figure')||heading.hidden)continue;
      const c=vw.getComputedStyle(heading);
      if(c.display==='none'||c.visibility==='hidden')continue;
      const title=(heading.innerText||heading.textContent||'').replace(/\s+/gu,' ').trim();
      const rank=/^h[1-6]$/.test(heading.localName)?Number(heading.localName[1]):Number(heading.getAttribute('aria-level'));
      if(!title||rank<1||rank>6)continue;
      entries.push({title,rank,heading});
    }
    const result=headingHierarchy(entries,maxDepth);
    for(const node of result) {
      if(node.id<=65535){
        node.markerToken=token.slice(0,8);
        makePrintMarker(doc,node.heading,node.markerToken,node.id);
      }
      delete node.heading;
    }
    content.classList.add('cgp-marker-enabled');
    return result;
  }
  function pdfTextLines(items) {
    const lines=[]; let line=null;
    const finish=()=>{if(line&&outlineText(line.text))lines.push({...line,key:outlineText(line.text)});line=null;};
    for(const item of items) {
      if(typeof item.str!=='string'||!Array.isArray(item.transform))continue;
      const t=item.transform, x=t[4], y=t[5], size=Math.max(Math.hypot(t[2],t[3]),Math.abs(item.height||0),1);
      if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(size))continue;
      // Text extraction emits split glyphs/spans; combine them by baseline.
      // A substantial backwards x movement starts a new line (not a wrap).
      if(line&&(Math.abs(y-line.y)>Math.max(1.8,Math.min(size,line.size)*.35) || (x<line.lastX-4 && line.text.trim())))finish();
      if(!line)line={text:'',y,x,lastX:x,size};
      line.text+=item.str;line.size=Math.max(line.size,size);line.lastX=x;
      if(item.hasEOL)finish();
    }
    finish();return lines;
  }
  function textMatches(headings, lines, page, topLimit) {
    const keys=new Map(), result=new Map();let maxLen=0;
    for(const h of headings){const key=outlineText(h.title);if(!key)continue;if(!keys.has(key))keys.set(key,[]);keys.get(key).push(h.id);maxLen=Math.max(maxLen,key.length);}
    for(let i=0;i<lines.length;i++) {
      let key='', first=lines[i];
      for(let j=i;j<Math.min(i+12,lines.length);j++){
        const line=lines[j];
        if(j>i){const prev=lines[j-1],dy=prev.y-line.y;
          if(dy<1||dy>Math.max(14,Math.max(prev.size,line.size)*2.4))break;
          if(Math.abs(line.size-first.size)>Math.max(2,first.size*.28))break;
        }
        key+=line.key;
        if(key.length>maxLen)break;
        const ids=keys.get(key);
        if(ids)for(const id of ids) {
          if(!result.has(id))result.set(id,[]);
          const entries=result.get(id);
          // Bound candidate memory, while still surfacing ambiguity.
          if(entries.length<100)entries.push({page,top:Math.min(topLimit,first.y+first.size+5),y:first.y,size:first.size,method:'text'});
        }
      }
    }
    return result;
  }
  function targetOrder(a,b){return a.page-b.page || b.y-a.y;}
  function findOutlineTargets(headings, exact, guesses) {
    // Anchors are authoritative if valid. Text must match complete PDF lines
    // (possibly wrapped) and respect heading order. Ambiguous matches are
    // presented for manual review; never manufacture a page from DOM heights.
    let prev=null;
    return headings.map((h,i)=>{
      const anchor=exact.get(h.id);
      const next=headings.slice(i+1).map(x=>exact.get(x.id)).find(Boolean);
      const within=x=>(!prev||targetOrder(prev,x)<0)&&(!next||targetOrder(x,next)<0);
      if(anchor){prev=anchor;return {...h,target:anchor,choices:[anchor]};}
      let options=(guesses.get(h.id)||[]).filter(within).sort(targetOrder);
      // If another later heading is uniquely positioned by its text, use it
      // as an additional boundary (only when not contradicted by anchors).
      for(const later of headings.slice(i+1)){
        if(outlineText(later.title)===outlineText(h.title))continue;
        const other=(guesses.get(later.id)||[]).filter(within);
        if(exact.has(later.id)||other.length===1){const limit=exact.get(later.id)||other[0];const filtered=options.filter(x=>targetOrder(x,limit)<0);if(filtered.length)options=filtered;break;}
      }
      let chosen=null;
      if(options.length===1)chosen=options[0];
      else if(options.length>1){
        const bySize=[...options].sort((a,b)=>b.size-a.size);
        if(bySize[0].size>=bySize[1].size+Math.max(1,bySize[1].size*.12))chosen=bySize[0];
        else {
          // Repeated section titles: only assign by occurrence if the number
          // of equally plausible positions before the next different heading
          // agrees with the repeated heading run.
          let count=1;
          for(let k=i+1;k<headings.length&&outlineText(headings[k].title)===outlineText(h.title)&&!exact.has(headings[k].id);k++)count++;
          if(count>1&&options.length===count)chosen=options[0];
        }
      }
      if(chosen)prev=chosen;
      return {...h,target:chosen,choices:options};
    });
  }
  async function analyzeOutlinePDF(bytes, headings, onProgress=()=>{}, options={}) {
    const pdfjs=cgpPdfJs();
    // Bytes only; network and dynamic imports are blocked by the local bundle.
    // No PDF scripts, attachments or external links are executed.
    const loading=pdfjs.getDocument({
      data:bytes.slice(),isEvalSupported:false,useWasm:false,useWorkerFetch:false,
      disableFontFace:true,useSystemFonts:true,enableXfa:false,isOffscreenCanvasSupported:false,
      isImageDecoderSupported:false,disableAutoFetch:true,disableStream:true,disableRange:true,
      verbosity:0,...(options.CanvasFactory?{CanvasFactory:options.CanvasFactory}:{})
    });
    let rejectPassword;
    const passwordRequired=new Promise((_,reject)=>{rejectPassword=reject;});
    loading.onPassword=()=>rejectPassword(new Error('Password-protected PDF is not supported.'));
    try{
      const pdf=await Promise.race([loading.promise,passwordRequired]);
      if(pdf.numPages>600)throw Error('PDF exceeds the 600-page limit.');
      if(!pdf.numPages)throw Error('Empty PDF.');
      const exact=new Map(), guesses=new Map();
      const token=headings.find(h=>h.markerToken)?.markerToken;
      const markerIds=new Set(headings.filter(h=>h.markerToken===token).map(h=>h.id));
      const verifiedMarkers=new Map();let annotationCount=0,visualCount=0,renderFailures=0,readableChars=0;
      const duplicateIds=new Set();
      function record(id,target){
        if(duplicateIds.has(id))return;
        const prior=verifiedMarkers.get(id);
        if(prior){
          if(prior.page!==target.page||Math.abs(prior.y-target.y)>12){duplicateIds.add(id);verifiedMarkers.delete(id);exact.delete(id);}
          return;
        }
        verifiedMarkers.set(id,target);exact.set(id,target);
      }
      if(token&&markerIds.size){
        const markerURLs=new Map([...markerIds].map(id=>[MARKER_BASE+token+'/'+id,id]));
        for(let i=0;i<pdf.numPages;i++){
          onProgress(i+1,pdf.numPages,'links');
          try{
            const page=await pdf.getPage(i+1), annotations=await page.getAnnotations({intent:'display'});
            for(const a of annotations){
              if(a.subtype!=='Link')continue;
              const id=markerURLs.get(a.unsafeUrl??a.url)??markerURLs.get(a.url);
              if(id===undefined||!Array.isArray(a.rect))continue;
              const target=markerTarget(page,i,a.rect,'link');
              if(target)record(id,target);
            }
          }catch(_){}
        }
        annotationCount=verifiedMarkers.size;
        if(verifiedMarkers.size<markerIds.size){
          for(let i=0;i<pdf.numPages;i++){
            onProgress(i+1,pdf.numPages,'visual');
            try{
              const page=await pdf.getPage(i+1);
              const missing=new Set([...markerIds].filter(id=>!verifiedMarkers.has(id)&&!duplicateIds.has(id)));
              if(!missing.size)break;
              for(const {id,target} of await renderMarkerPage(page,i,token,missing,options.makeCanvas))record(id,target);
              page.cleanup();
            }catch(err){renderFailures++;console.warn('[Reply PDF] Local marker scan failed:',String(err?.message||err).slice(0,160));}
            if(i%2===0)await new Promise(r=>setTimeout(r,0));
          }
        }
        visualCount=[...verifiedMarkers.values()].filter(t=>t.method==='visual').length;
      }
      const unresolved=headings.filter(h=>!exact.has(h.id));
      if(unresolved.length){
        for(let i=0;i<pdf.numPages;i++){
          onProgress(i+1,pdf.numPages,'text');
          try{
            const page=await pdf.getPage(i+1);
            const t=await page.getTextContent(), lines=pdfTextLines(t.items);
            readableChars+=lines.reduce((n,x)=>n+x.key.length,0);
            const map=textMatches(unresolved,lines,i,page.view[3]);
            for(const [id,matches] of map){const current=guesses.get(id)||[];guesses.set(id,[...current,...matches].slice(0,180));}
            page.cleanup();
          }catch(_){}
          if(i%3===0)await new Promise(r=>setTimeout(r,0));
        }
      }
      const rows=findOutlineTargets(headings,exact,guesses);
      let oldOutline=false;try{oldOutline=!!(await pdf.getOutline())?.length;}catch(_){}
      return {rows,pageCount:pdf.numPages,exactCount:exact.size,oldOutline,annotationCount,visualCount,renderFailures,readableChars,markers:[...verifiedMarkers].map(([id,target])=>({id,target})),markerToken:token};
    }finally{try{await loading.destroy();}catch(_){}}
  }
  function retainedOutlineTree(rows,pageCount) {
    const accepted=new Map(), all=new Map(rows.map(r=>[r.id,r])), roots=[];
    for(const row of rows) {
      if(!row.target||!Number.isInteger(row.target.page)||row.target.page<0||row.target.page>=pageCount)continue;
      let p=row.parent;
      while(p!==null&&p!==undefined&&!accepted.has(p))p=all.get(p)?.parent??null;
      const parent=accepted.get(p)||null, node={row,parent,children:[]};
      (parent?parent.children:roots).push(node);accepted.set(row.id,node);
    }
    return roots;
  }
  async function writeOutlinePDF(bytes,rows,showOutline=true,markerInfo=null) {
    const P=cgpPdfLib(), pdf=await P.PDFDocument.load(bytes,{updateMetadata:false,throwOnInvalidObject:true});
    const pages=pdf.getPages(), rootNodes=retainedOutlineTree(rows,pages.length);
    if(!rootNodes.length)throw Error('No verified bookmark targets.');
    const ctx=pdf.context, N=P.PDFName.of, rootRef=ctx.nextRef();
    let count=0;
    function prepare(nodes,parent) {
      for(const node of nodes){node.ref=ctx.nextRef();node.parentRef=parent;count++;}
      for(const node of nodes)prepare(node.children,node.ref);
    }
    prepare(rootNodes,rootRef);
    function total(nodes){return nodes.reduce((n,x)=>n+1+total(x.children),0);}
    function assign(nodes){
      for(const [i,n] of nodes.entries()){
        const {page,top}=n.row.target;
        const num=P.PDFNumber.of(typeof top==='number'&&Number.isFinite(top)?Math.min(pages[page].getHeight(),Math.max(0,top)):pages[page].getHeight());
        const dest=ctx.obj([pages[page].ref,N('XYZ'),P.PDFNull,num,P.PDFNull]);
        const d=ctx.obj({Title:P.PDFHexString.fromText(n.row.title),Parent:n.parentRef,Dest:dest});
        if(i)d.set(N('Prev'),nodes[i-1].ref);
        if(i+1<nodes.length)d.set(N('Next'),nodes[i+1].ref);
        if(n.children.length){d.set(N('First'),n.children[0].ref);d.set(N('Last'),n.children.at(-1).ref);d.set(N('Count'),P.PDFNumber.of(total(n.children)));}
        ctx.assign(n.ref,d);assign(n.children);
      }
    }
    ctx.assign(rootRef,ctx.obj({Type:N('Outlines'),First:rootNodes[0].ref,Last:rootNodes.at(-1).ref,Count:P.PDFNumber.of(count)}));
    assign(rootNodes);
    // Only erase authenticated marker rectangles, in reserved heading space.
    // Preserve existing page contents, text, and all unrelated hyperlinks.
    if(markerInfo?.markerToken){
      const urls=new Set(rows.map(r=>MARKER_BASE+markerInfo.markerToken+'/'+r.id));
      for(const p of pages){
        const annots=p.node.Annots();
        if(annots)for(let i=annots.size()-1;i>=0;i--){
          try{
            const a=annots.lookup(i), action=a.lookup(N('A')), uri=action.lookup(N('URI'));
            if(urls.has(uri.decodeText()))annots.remove(i);
          }catch(_){}
        }
      }
      for(const {target} of markerInfo.markers||[]){
        const p=pages[target.page],r=target.markerRect;
        if(!p||!r||r.length!==4)continue;
        p.drawRectangle({x:r[0],y:r[1],width:r[2]-r[0],height:r[3]-r[1],color:P.rgb(1,1,1),borderWidth:0});
      }
    }
    pdf.catalog.set(N('Outlines'),rootRef);
    if(showOutline)pdf.catalog.set(N('PageMode'),N('UseOutlines'));
    return pdf.save({useObjectStreams:true,addDefaultPage:false,updateFieldAppearances:false});
  }
