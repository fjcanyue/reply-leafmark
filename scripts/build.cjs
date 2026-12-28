// Offline reproducible build. Run after installing the pinned dependencies;
// no runtime CDN or network load is needed in the resulting userscript.
const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
const root=path.resolve(__dirname,'..'), nm=path.resolve(process.argv[2]||process.env.CGP_NODE_MODULES||path.join(root,'node_modules'));
const read=f=>fs.readFileSync(f,'utf8');
const modules=new Map(), sources=[];
function include(file){
  if(modules.has(file))return modules.get(file);
  if(!path.isAbsolute(file)||!file.startsWith(path.resolve(nm)+path.sep))throw Error('External module: '+file);
  let id=sources.length;modules.set(file,id);sources.push('');
  if(file.endsWith('.json'))sources[id]='module.exports='+read(file).trim()+';';
  else{
    const resolve=createRequire(file);
    sources[id]=read(file).replace(/^[ \t]*\/\/# sourceMappingURL=.*$/gm,'').replace(/\brequire\(\s*(['"])([^'"]+)\1\s*\)/g,(_,q,req)=>'require('+include(resolve.resolve(req))+')');
  }
  return id;
}
const libEntry=include(require.resolve(path.join(nm,'pdf-lib')));
const cjs='let cgpPdfLibCache;\n  function cgpPdfLib(){\n if(cgpPdfLibCache)return cgpPdfLibCache;\n const defs=['+sources.map((s,i)=>'/* '+i+' */ function(require,module,exports){\n'+s+'\n}').join(',\n')+'];\n const cache={};\n function load(id){if(!Number.isInteger(id)||!defs[id])throw Error("External module blocked");if(cache[id])return cache[id].exports;const mod={exports:{}};cache[id]=mod;defs[id](load,mod,mod.exports);return mod.exports;}\n return cgpPdfLibCache=load('+libEntry+');\n }';
function pdfjsFile(name,kind){
  let source=read(path.join(nm,'pdfjs-dist','build',name));
  // Keep vendor license text. Replace ES module glue with lazy lexical IIFEs,
  // disable remote runtime imports and network; use PDF.js's supported
  // loopback/fake-worker path with the bundled WorkerMessageHandler.
  source=source.replace(/import\.meta\.url/g,'""').replace(/\bimport\(/g,'cgpBlockedImport(').replace(/\b([a-zA-Z_$][\w$]*)\?\.toHex\(\)/g,'($1==null?undefined:cgpHex($1))').replace(/\b([a-zA-Z_$][\w$]*)\.toHex\(\)/g,'cgpHex($1)').replace(/Uint8Array\.fromBase64\(/g,'cgpFromBase64(');
  if(kind==='worker'){
    const marker='globalThis.pdfjsWorker={WorkerMessageHandler};export{WorkerMessageHandler};';
    if(!source.includes(marker))throw Error('Unexpected PDF.js worker export; update build for this version');
    source=source.replace(marker,'return {WorkerMessageHandler};');
  }else{
    source=source.replace('globalThis.pdfjsWorker?.WorkerMessageHandler','localWorker?.WorkerMessageHandler');
    const at=source.lastIndexOf('globalThis.pdfjsLib=');
    if(at<0||!source.includes('localWorker?.WorkerMessageHandler'))throw Error('Unexpected PDF.js export');
    source=source.slice(0,at).replace(/globalThis\._pdfjsTestingUtils=\{HighlightOutliner\};/g,'')+'return {getDocument};';
  }
  return source;
}
const worker=pdfjsFile('pdf.worker.min.mjs','worker'), lib=pdfjsFile('pdf.min.mjs','main');
const pdfjs='let cgpPdfJsCache;\n  function cgpPdfJs(){\n if(cgpPdfJsCache)return cgpPdfJsCache;\n const process=undefined;\n // Local compatibility only: do not patch ChatGPT prototypes.\n class Map extends globalThis.Map {getOrInsertComputed(key,fn){if(!this.has(key))this.set(key,fn(key));return this.get(key);}getOrInsert(key,value){if(!this.has(key))this.set(key,value);return this.get(key);}}\n class WeakMap extends globalThis.WeakMap {getOrInsertComputed(key,fn){if(!this.has(key))this.set(key,fn(key));return this.get(key);}getOrInsert(key,value){if(!this.has(key))this.set(key,value);return this.get(key);}}\n const cgpHex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,"0")).join("");\n const cgpFromBase64=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));\n const cgpBlockedImport=()=>Promise.reject(Error("Offline PDF: imports blocked"));\n const fetch=()=>Promise.reject(Error("Offline PDF: network blocked"));\n const XMLHttpRequest=function(){throw Error("Offline PDF: network blocked");};\n const localWorker=(function(){\n'+worker+'\n})();\n return cgpPdfJsCache=(function(){\n'+lib+'\n})();\n }';
let out=read(path.join(root,'src','main.template.js'));
const projectLicense=read(path.join(root,'LICENSE')).trimEnd();
const licensesDir=path.join(root,'licenses');
const vendorLicenses=fs.readdirSync(licensesDir).filter(file=>file.endsWith('.txt')).sort().map(file=>
  [file,read(path.join(licensesDir,file)).trimEnd()].join('\n')
).join('\n\n');
// Line comments preserve notices that already contain block comment delimiters.
const vendorNotices='Third-party license notices\n\n'+vendorLicenses;
out=out.replace('/* CGP_PROJECT_LICENSE */',()=> '/*\n'+projectLicense+'\n*/\n\n'+
  vendorNotices.split(/\r?\n/).map(line=>line?'// '+line:'//').join('\n'));
for(const [marker,file] of [['CGP_NAVIGATION_MODULE','navigation.js'],['CGP_MARKERS_MODULE','markers.js'],['CGP_OUTLINE_MODULE','outline.js'],['CGP_OUTLINE_UI_MODULE','outline-ui.js']]){
 const content=read(path.join(root,'src',file));
 out=out.replace('/* '+marker+' */',()=> '/* BEGIN '+marker+' */\n'+content+'\n/* END '+marker+' */');
}
out=out.replace('/* CGP_PDF_LIBS_MODULE */',()=> '/* BEGIN CGP_PDF_LIBS_MODULE */\n'+cjs+'\n'+pdfjs+'\n/* END CGP_PDF_LIBS_MODULE */');
fs.mkdirSync(path.join(root,'dist'),{recursive:true});
fs.writeFileSync(path.join(root,'dist','reply-leafmark.user.js'),out);
console.log('Bundled',sources.length,'CJS modules; userscript bytes:',Buffer.byteLength(out));
