const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm');
const nm=process.env.CGP_NODE_MODULES||path.resolve(__dirname,'..','node_modules');
const canvas=require(path.join(nm,'@napi-rs/canvas'));
globalThis.DOMMatrix=canvas.DOMMatrix;globalThis.ImageData=canvas.ImageData;globalThis.Path2D=canvas.Path2D;
globalThis.window=globalThis;globalThis.document={fonts:new Set(),baseURI:'about:blank',createElement(){throw Error('Node fixture uses CanvasFactory');}};
let requests=0;globalThis.fetch=()=>{requests++;throw Error('No network');};globalThis.XMLHttpRequest=function(){requests++;throw Error('No network');};
class Factory{create(w,h){const c=canvas.createCanvas(w,h);return {canvas:c,context:c.getContext('2d')};}reset(o,w,h){o.canvas.width=w;o.canvas.height=h;}destroy(o){o.canvas.width=o.canvas.height=1;o.canvas=o.context=null;}}
const src=fs.readFileSync(path.join(__dirname,'..','dist','reply-leafmark.user.js'),'utf8');
function part(n){return src.split('/* BEGIN '+n+' */')[1].split('/* END '+n+' */')[0]}
const api=vm.runInThisContext('(function(){'+part('CGP_MARKERS_MODULE')+part('CGP_OUTLINE_MODULE')+part('CGP_PDF_LIBS_MODULE')+'\nreturn {markerBits,detectMarkerPixels,headingHierarchy,analyzeOutlinePDF,writeOutlinePDF,cgpPdfLib,cgpPdfJs,MARKER_BASE}})()');
(async()=>{
 const P=api.cgpPdfLib(),pdf=await P.PDFDocument.create(),token='8c9d3fa0';
 const headings=api.headingHierarchy(Array.from({length:44},(_,i)=>({rank:i%4===0?2:3,title:'中文重复章节 '+(i%4),markerToken:token})));
 const ids=new Set(headings.map(h=>h.id)),expected=[],rects=[];
 for(let page=0;page<28;page++){
  const p=pdf.addPage([595.28,841.89]),num=page<16?2:1;
  // Vector page contains no PDF text objects at all. Simulate print-to-image.
  for(let j=0;j<28;j++)p.drawRectangle({x:46,y:770-j*24,width:100+(j*19%340),height:1.4,color:P.rgb(.18,.18,.18)});
  p.drawRectangle({x:44,y:45,width:480,height:32,color:P.rgb(.9,.94,.98)});
  for(let j=0;j<num;j++){
   const id=expected.length,w=(id%5===0?53:73.7),h=6.8,x=542-w,y=710-j*321,unit=w/76;
   expected.push(page);rects.push({id,page,x,y,w,h});
   const bits=api.markerBits(token,id);
   // Alternate vector tags and rasterized tags with print resampling.
   if(id%3===0){
     const c=canvas.createCanvas(228,21),ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,228,21);ctx.fillStyle='#000';
     for(let i=0;i<bits.length;i++)if(bits[i]==='1')ctx.fillRect((i+2)*3,0,3,21);
     const img=await pdf.embedPng(c.toBuffer('image/png'));p.drawImage(img,{x,y,width:w,height:h});
   }else{
     p.drawRectangle({x,y,width:w,height:h,color:P.rgb(1,1,1)});
     for(let i=0;i<bits.length;i++)if(bits[i]==='1')p.drawRectangle({x:x+(i+2)*unit,y,width:unit+.00001,height:h,color:P.rgb(0,0,0)});
   }
  }
 }
 const raw=await pdf.save();fs.mkdirSync(path.join(__dirname,'output'),{recursive:true});
 fs.writeFileSync(path.join(__dirname,'output','marker-input.pdf'),raw);
 const opts={CanvasFactory:Factory,makeCanvas:(w,h)=>canvas.createCanvas(w,h)};
 const a=await api.analyzeOutlinePDF(raw,headings,(i,n,phase)=>{if(i%7===0)console.log(phase,i,n)},opts);
 console.log('LOCATED',a.rows.filter(x=>x.target).length,'VISUAL',a.visualCount,'LINKS',a.annotationCount,'RENDER FAILURES',a.renderFailures);
 if(a.visualCount!==44)console.log('MISSING',a.rows.filter(x=>!x.target).map(x=>x.id));
 assert.equal(a.visualCount,44);assert.equal(a.renderFailures,0);assert.deepEqual(a.rows.map(r=>r.target?.page),expected);
 const out=await api.writeOutlinePDF(raw,a.rows,true,a);fs.writeFileSync(path.join(__dirname,'output','marker-output.pdf'),out);
 fs.writeFileSync(path.join(__dirname,'output','marker-rects.json'),JSON.stringify(rects));
 // Wrong session must never resolve these visual tags.
 const wrong=await api.analyzeOutlinePDF(raw.slice(),[{...headings[0],markerToken:'00000000'}],()=>{},opts);
 assert.equal(wrong.rows[0].target,null);
 // Link path: valid annotation, no need to extract text or render page.
 const doc=await P.PDFDocument.create(),p=doc.addPage([595,842]),ctx=doc.context,rect=ctx.obj([480,700,554,707]);
 const annot=ctx.register(ctx.obj({Type:'Annot',Subtype:'Link',Rect:rect,Border:[0,0,0],A:{S:'URI',URI:P.PDFString.of(api.MARKER_BASE+token+'/0')}}));
 const unrelated=ctx.register(ctx.obj({Type:'Annot',Subtype:'Link',Rect:[40,50,120,70],Border:[0,0,0],A:{S:'URI',URI:P.PDFString.of('https://example.com/')}}));
 p.node.set(P.PDFName.of('Annots'),ctx.obj([annot,unrelated]));
 const bytes=await doc.save(),l=await api.analyzeOutlinePDF(bytes,[headings[0]],()=>{},opts);
 assert.equal(l.annotationCount,1);assert.equal(l.visualCount,0);
 const lout=await api.writeOutlinePDF(bytes,l.rows,true,l),loaded=await P.PDFDocument.load(lout);
 assert.equal(loaded.getPages()[0].node.Annots().size(),1);
 assert.equal(loaded.getPages()[0].node.Annots().lookup(0).lookup(P.PDFName.of('A')).lookup(P.PDFName.of('URI')).decodeText(),'https://example.com/');
 assert.equal(requests,0);
 console.log('PASS 44/44 tags in 28-page no-text/no-link PDF, including raster and scaled tags, wrong session rejection, link cleanup, no network.');
})().catch(e=>{console.error(e);process.exitCode=1});
