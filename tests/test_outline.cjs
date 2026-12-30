const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm');
const nm=process.env.CGP_NODE_MODULES||path.resolve(__dirname,'..','node_modules');
const canvas=require(path.join(nm,'@napi-rs/canvas'));
let externalRequests=0;globalThis.fetch=()=>{externalRequests++;throw Error('unexpected external fetch');};globalThis.XMLHttpRequest=function(){externalRequests++;throw Error('unexpected external XHR');};
globalThis.DOMMatrix=canvas.DOMMatrix;globalThis.ImageData=canvas.ImageData;globalThis.Path2D=canvas.Path2D;
globalThis.document={fonts:new Set(),baseURI:'about:blank',createElement(){throw Error('unexpected rendering call');}};
globalThis.window=globalThis;
const src=fs.readFileSync(path.join(__dirname,'..','dist','reply-leafmark.user.js'),'utf8');
function part(name){return src.split('/* BEGIN '+name+' */')[1].split('/* END '+name+' */')[0]}
const api=vm.runInThisContext('(function(){'+part('CGP_OUTLINE_MODULE')+'\n'+part('CGP_PDF_LIBS_MODULE')+'\nreturn {headingHierarchy,pdfTextLines,textMatches,findOutlineTargets,retainedOutlineTree,analyzeOutlinePDF,writeOutlinePDF,cgpPdfLib,cgpPdfJs}})()');
(async()=>{
const P=api.cgpPdfLib(), input=fs.readFileSync(path.join(__dirname,'output','outline-input.pdf'));
// pdf-lib load/save roundtrip keeps the write path identical to production input.
const d=await P.PDFDocument.load(input,{updateMetadata:false});
const pdf=await d.save({useObjectStreams:true,updateFieldAppearances:false});
const headings=api.headingHierarchy([
{rank:2,title:'一、占位标题 A'},{rank:3,title:'同一页子标题'},{rank:4,title:'第一段很长的标题 第二段续行'},{rank:2,title:'二、占位标题 B'},{rank:3,title:'重复章节'},{rank:3,title:'重复章节'},{rank:3,title:'精确锚点测试'},{rank:2,title:'四、总结'},{rank:3,title:'不存在的章节'}
],6);
assert.deepEqual(headings.map(h=>h.depth),[1,2,3,1,2,2,2,1,2]);
const result=await api.analyzeOutlinePDF(pdf,headings,(i,n)=>console.log('read',i,n));
console.log(JSON.stringify(result.rows.map(x=>({title:x.title,target:x.target,choices:x.choices})),null,2));
assert.equal(result.pageCount,4);assert.equal(result.exactCount,0);
assert.deepEqual(result.rows.map(r=>r.target?.page??null),[0,0,0,1,1,2,2,3,null]);
assert.equal(result.rows[6].target.method,'text');
assert(result.rows[1].target.top<result.rows[0].target.top);
assert.equal(api.headingHierarchy([{rank:2,title:'A'},{rank:4,title:'B'},{rank:6,title:'C'},{rank:3,title:'D'}],2).map(h=>h.title).join(','),'A,B,D');
// Baseline for tests/verify_pdf_fixture.py: it compares outline-output.pdf
// against outline-with-dest.pdf (same content before bookmarks are added).
// Nothing else in the chain generates that file, so save the pdf-lib
// roundtrip bytes here — exactly the input writeOutlinePDF receives.
fs.writeFileSync(path.join(__dirname,'output','outline-with-dest.pdf'),pdf);
const out=await api.writeOutlinePDF(pdf,result.rows,true);
fs.writeFileSync(path.join(__dirname,'output','outline-output.pdf'),out);
const readback=api.cgpPdfJs().getDocument({data:out.slice(),isEvalSupported:false,useWasm:false,useWorkerFetch:false,verbosity:0});const readbackPDF=await readback.promise;const bookmarks=await readbackPDF.getOutline();assert.equal(bookmarks.length,3);assert.equal(bookmarks[0].items[0].items[0].title,'第一段很长的标题 第二段续行');assert.equal(bookmarks[0].items[0].dest[3],683);await readback.destroy();assert.equal(externalRequests,0);
const encrypted=fs.readFileSync(path.join(__dirname,'output','encrypted.pdf'));await assert.rejects(()=>api.analyzeOutlinePDF(encrypted,headings),/Password-protected/);
const loaded=await P.PDFDocument.load(out);assert.equal(loaded.getPageCount(),4);assert.equal(String(loaded.catalog.get(P.PDFName.of('PageMode'))),'/UseOutlines');
const tree=api.retainedOutlineTree([{id:0,parent:null,title:'a',target:{page:0}},{id:1,parent:null,title:'missing',target:null},{id:2,parent:1,title:'b',target:{page:1}}],4);
assert.equal(tree.length,2);
const nav=vm.runInThisContext('(function(){'+part('CGP_NAVIGATION_MODULE')+'\nreturn {navigationIndex,adjacentReply}})()');
const reply=[-200,60,800].map(top=>({getBoundingClientRect:()=>({top})}));assert.equal(nav.navigationIndex(reply,120),1);assert.equal(nav.navigationIndex(reply,-500),-1);assert.equal(nav.adjacentReply(reply,1,-1),reply[0]);assert.equal(nav.adjacentReply(reply,2,1),null);assert.equal(nav.adjacentReply(reply,-1,1),reply[0]);
console.log('PASS: actual PDF extraction, Chinese/wrapped/repeated headings, named destinations, hierarchy, unmatched heading, write, navigation boundaries');
})().catch(e=>{console.error(e.message,e.stack||e);process.exitCode=1});
