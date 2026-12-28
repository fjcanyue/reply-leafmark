  // Printed location tags: session-scoped binary vector pattern + optional
  // PDF link annotation. All decoding happens locally, from actual PDF positions.
  const MARKER_PREFIX='11101011', MARKER_SUFFIX='11010111', MARKER_MODULES=76;
  const MARKER_BASE='https://cgp-outline.invalid/v37/';
  function markerBits(token,id){
    const raw=token+id.toString(16).padStart(4,'0');
    let crc=0xa7;for(let i=0;i<raw.length;i+=2){crc^=parseInt(raw.slice(i,i+2),16);for(let j=0;j<8;j++)crc=((crc<<1)^((crc&128)?0x07:0))&255;}
    return MARKER_PREFIX+[...raw+crc.toString(16).padStart(2,'0')].map(c=>parseInt(c,16).toString(2).padStart(4,'0')).join('')+MARKER_SUFFIX;
  }
  function makePrintMarker(doc,heading,token,id){
    const anchor=doc.createElement('a');anchor.className='cgp-print-marker';anchor.href=MARKER_BASE+token+'/'+id;
    anchor.setAttribute('aria-hidden','true');anchor.tabIndex=-1;
    anchor.addEventListener('click',e=>e.preventDefault());
    const svg=doc.createElementNS(NS,'svg');svg.setAttribute('viewBox','0 0 '+MARKER_MODULES+' 7');svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('shape-rendering','crispEdges');
    function rect(x,w,fill){const r=doc.createElementNS(NS,'rect');r.setAttribute('x',x);r.setAttribute('y','0');r.setAttribute('width',w);r.setAttribute('height','7');r.setAttribute('fill',fill);svg.append(r);}
    rect(0,MARKER_MODULES,'#ffffff');
    const bits=markerBits(token,id);
    for(let i=0;i<bits.length;i++){if(bits[i]==='1'){let j=i+1;while(bits[j]==='1')j++;rect(i+2,j-i,'#000000');i=j-1;}}
    anchor.append(svg);heading.classList.add('cgp-marker-heading');heading.append(anchor);
  }
  function decodeMarker(bits,token,ids){
    if(!bits.startsWith(MARKER_PREFIX)||!bits.endsWith(MARKER_SUFFIX))return null;
    const data=bits.slice(8,-8);let hex='';
    for(let i=0;i<data.length;i+=4)hex+=parseInt(data.slice(i,i+4),2).toString(16);
    if(hex.slice(0,8)!==token)return null;
    const id=parseInt(hex.slice(8,12),16);
    return ids.has(id)&&bits===markerBits(token,id)?id:null;
  }
  function detectMarkerPixels(image,token,ids){
    const {data,width:w,height:h}=image, marks=new Map();
    const bit=(x,y)=>{const p=(y*w+x)*4;return data[p+3]>128&&data[p]+data[p+1]+data[p+2]<384;};
    const run=(x,y,black)=>{while(x<w&&bit(x,y)===black)x++;return x;};
    const length=MARKER_MODULES-4;
    for(let y=1;y<h;y+=2){
      let x=0;
      while(x<w-30){
        x=run(x,y,false);if(x>=w-30)break;
        const a=x,b=run(a,y,true);x=b;
        const first=b-a;if(first<3||first>35)continue;
        const c=run(b,y,false),d=run(c,y,true),e=run(d,y,false);
        const unit=(e-a)/6;
        if(unit<1.35||unit>11||Math.abs(first/unit-3)>.66||[c-b,d-c,e-d].some(n=>Math.abs(n/unit-1)>.7)||e>=w||a+unit*length>w)continue;
        // Quantization at small scale can shift the estimated pitch slightly.
        // Try a few near pitches; exact session and CRC reject accidental matches.
        for(const delta of [0,-.035,.035,-.07,.07,-.105,.105,-.14,.14]){
          const u=unit+delta;if(u<1.3||a+u*length>=w)continue;
          let bits='';for(let i=0;i<length;i++)bits+=bit(Math.floor(a+(i+.5)*u),y)?'1':'0';
          const id=decodeMarker(bits,token,ids);if(id===null)continue;
          const end=a+u*length,old=marks.get(id);
          if(!old)marks.set(id,{id,left:a,right:end,top:y,bottom:y,unit:u,hits:1});
          else if(Math.abs(old.left-a)<4&&Math.abs(old.top-y)<45){old.left=Math.min(old.left,a);old.right=Math.max(old.right,end);old.bottom=y;old.hits++;}
          else old.ambiguous=true;
          x=Math.max(b,Math.floor(end));break;
        }
      }
    }
    // At least two scan lines and no second location for this ID.
    return [...marks.values()].filter(m=>m.hits>=2&&!m.ambiguous);
  }
  function markerTarget(page,index,rect,method){
    const [x1,y1,x2,y2]=[Math.min(rect[0],rect[2]),Math.min(rect[1],rect[3]),Math.max(rect[0],rect[2]),Math.max(rect[1],rect[3])];
    const long=Math.max(x2-x1,y2-y1),short=Math.min(x2-x1,y2-y1);
    // Reject surprising annotation boxes instead of painting over any text.
    if(![x1,y1,x2,y2].every(Number.isFinite)||short<1||short>25||long<15||long>130||long/short<4)return null;
    const v=page.view;if(x1<v[0]-1||y1<v[1]-1||x2>v[2]+1||y2>v[3]+1)return null;
    return {page:index,top:Math.min(v[3],y2+10),y:y2,size:0,method,markerRect:[x1,y1,x2,y2]};
  }
  async function renderMarkerPage(page,index,token,ids,makeCanvas){
    // Render only for local tag recognition; never use this raster as the PDF output.
    const viewport=page.getViewport({scale:3});
    if(viewport.width*viewport.height>32e6)throw Error('Page too large for visual tag scan');
    const canvas=makeCanvas?makeCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height)):document.createElement('canvas');
    canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    try{
      await page.render({canvas,canvasContext:ctx,viewport,intent:'print',annotationMode:0,background:'#ffffff'}).promise;
      const marks=detectMarkerPixels(ctx.getImageData(0,0,canvas.width,canvas.height),token,ids);
      return marks.flatMap(m=>{
        // Cover only the black bars (plus 1.5 rendered pixels); the quiet zone
        // is intentionally white and reserved by the heading's right padding.
        const a=viewport.convertToPdfPoint(m.left-1.5,m.top-2.5),b=viewport.convertToPdfPoint(m.right+1.5,m.bottom+2.5);
        const target=markerTarget(page,index,[...a,...b],'visual');
        return target?[{id:m.id,target}]:[];
      });
    }finally{canvas.width=canvas.height=1;}
  }
