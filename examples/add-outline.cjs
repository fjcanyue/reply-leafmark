// Run the shipped userscript's PDF matching and bookmark implementation on the demo.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'), nm=process.env.CGP_NODE_MODULES||path.join(root,'node_modules');
const canvas=require(path.join(nm,'@napi-rs/canvas'));
globalThis.DOMMatrix=canvas.DOMMatrix;globalThis.ImageData=canvas.ImageData;globalThis.Path2D=canvas.Path2D;
globalThis.window=globalThis;globalThis.document={fonts:new Set(),baseURI:'about:blank',createElement(){throw Error('Use the supplied Node CanvasFactory');}};
globalThis.fetch=()=>{throw Error('Unexpected network request');};
globalThis.XMLHttpRequest=function(){throw Error('Unexpected network request');};
class Factory {
  create(w,h){const c=canvas.createCanvas(w,h);return {canvas:c,context:c.getContext('2d')};}
  reset(o,w,h){o.canvas.width=w;o.canvas.height=h;}
  destroy(o){o.canvas.width=o.canvas.height=1;o.canvas=o.context=null;}
}
const source=fs.readFileSync(path.join(root,'dist','reply-leafmark.user.js'),'utf8');
const part=n=>source.split('/* BEGIN '+n+' */')[1].split('/* END '+n+' */')[0];
const api=vm.runInThisContext('(function(){'+part('CGP_MARKERS_MODULE')+part('CGP_OUTLINE_MODULE')+part('CGP_PDF_LIBS_MODULE')+'\nreturn {headingHierarchy,analyzeOutlinePDF,writeOutlinePDF}})()');
(async()=>{
  const work=path.join(__dirname,'.work');
  const input=new Uint8Array(fs.readFileSync(path.join(work,'placeholder-tagged.pdf')));
  const headings=api.headingHierarchy(JSON.parse(fs.readFileSync(path.join(work,'headings.json'),'utf8')));
  const result=await api.analyzeOutlinePDF(input,headings,()=>{},{CanvasFactory:Factory,makeCanvas:(w,h)=>canvas.createCanvas(w,h)});
  assert.equal(result.rows.length,headings.length);
  assert.equal(result.renderFailures,0);
  assert.equal(result.annotationCount,headings.length);
  for(const row of result.rows) assert.equal(row.target?.page,row.expectedPage,row.title);
  const output=await api.writeOutlinePDF(input,result.rows,true,result);
  fs.writeFileSync(path.join(root,'docs','assets','placeholder-output.pdf'),output);
  console.log('Bookmarks:',result.rows.length,'/ link:',result.annotationCount,'/ visual:',result.visualCount);
})().catch(e=>{console.error(e);process.exitCode=1;});
