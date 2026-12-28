// Dependency-free test for the actual code classification/reconstruction
// functions, using a minimal DOM/style double. Not a browser layout test.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(path.join(__dirname,'..','dist','reply-leafmark.user.js'),'utf8');
const HTML='http://www.w3.org/1999/xhtml';
const style=(o={})=>Object.assign({display:'block',visibility:'visible',fontFamily:'Arial',whiteSpace:'normal',overflowX:'visible',overflowY:'visible',color:'rgb(0, 0, 0)',fontWeight:'400',fontStyle:'normal',setProperty(k,v){this[k]=v;}},o);
class Node {
  constructor(tag,st={},attrs={}){
    this.nodeType=1;this.localName=tag;this.namespaceURI=HTML;this.style=style(st);this.attrs=attrs;this.childNodes=[];this.clientHeight=100;this.clientWidth=500;this.scrollHeight=100;this.scrollWidth=500;
    this.classList={ [Symbol.iterator]:()=>this.classes()[Symbol.iterator](),add:(v)=>{this.attrs.class=[...new Set([...this.classes(),v])].join(' ')},contains:v=>this.classes().includes(v)};
  }
  classes(){return (this.attrs.class||'').split(/\s+/).filter(Boolean)}
  get className(){return this.attrs.class||''} set className(v){this.attrs.class=v}
  get children(){return this.childNodes.filter(x=>x.nodeType===1)} get firstElementChild(){return this.children[0]}
  get textContent(){return this.childNodes.map(x=>x.textContent).join('')}
  set textContent(v){this.childNodes=[];this.append(new Txt(v))}
  get innerText(){return this.textContent}
  append(...nodes){for(const n of nodes){n.parentElement=this;this.childNodes.push(n)}}
  getAttribute(k){return this.attrs[k]??null} hasAttribute(k){return k in this.attrs}
  getBoundingClientRect(){return {width:this.clientWidth,height:this.clientHeight}}
  matches(selectors){
    // Only selectors exercised by these functions. No layout emulation.
    return selectors.split(',').some(sel=>{
      sel=sel.trim();if(!sel)return false;
      // Handle the only compound ancestor selector needed for code bodies.
      if(sel==='.monaco-editor .view-lines')return this.classes().includes('view-lines')&&!!this.parentElement?.closest('.monaco-editor');
      if(sel.includes(' ')&&!sel.includes('['))return false;
      const tag=sel.match(/^[\w-]+/);if(tag&&tag[0]!==this.localName)return false;
      for(const m of sel.matchAll(/\.([\w-]+)/g))if(!this.classes().includes(m[1]))return false;
      for(const m of sel.matchAll(/\[([\w-]+)(?:([*$^]?=)"([^"]*)"(?:( i))?)?\]/g)){
        let x=this.getAttribute(m[1]),v=m[3];if(x===null)return false;if(!m[2])continue;if(m[4]){x=x.toLowerCase();v=v.toLowerCase()}
        if(m[2]==='='&&x!==v||m[2]==='*='&&!x.includes(v)||m[2]==='$='&&!x.endsWith(v)||m[2]==='^='&&!x.startsWith(v))return false;
      }
      if(sel.startsWith('#'))return this.attrs.id===sel.slice(1);
      return !!(tag||sel.startsWith('.')||sel.startsWith('['));
    });
  }
  querySelectorAll(s){const out=[];for(const n of this.children){if(n.matches(s))out.push(n);out.push(...n.querySelectorAll(s))}return out}
  querySelector(s){return this.querySelectorAll(s)[0]||null}
  closest(s){return this.matches(s)?this:this.parentElement?.closest(s)||null}
}
class Txt{constructor(v){this.nodeType=3;this.nodeValue=v;}get textContent(){return this.nodeValue}appendData(s){this.nodeValue+=s}}
const doc={documentElement:{namespaceURI:HTML},createElement:t=>new Node(t),createTextNode:t=>new Txt(t)};
const context={document:doc,getComputedStyle:n=>n.style,console,T:(en,cn)=>cn,ROOT:'cgp-exporter',ACTIONS:'cgp-pdf-actions',Set,Map,WeakMap};
vm.createContext(context);
const segment=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
const constants=['ASSISTANT','MARKDOWN','DROP_SELECTOR','ACTION_RE'].map(name=>src.match(new RegExp('^  const '+name+' = .*;$','m'))[0]).join('\n');
vm.runInContext(constants+'\n'+segment('  function el(','  function button(')+segment('  function colorForPaper(','  function placeholder(')+segment('  function copyCode(','  function copySvg(')+segment('  function isCodeLabel(','  // v2.1:')+segment('  function composedChildren(','  const VISUAL_HINT =')+segment('  function enforceCodeFlow(','  // Optional local troubleshooting')+segment('  function isVisualRoot(','  function snapshotValue(')+'\nthis.api={copyCode,codeBodies,codeWrapper,enforceCodeFlow,isVisualRoot}',context);
const a=context.api, make=(tag,o={},txt=null,attrs={})=>{const n=new Node(tag,o,attrs);if(txt!==null)n.textContent=txt;return n};
const ctx=()=>({settings:{preserveVisuals:true},warnings:new Set(),inCode:false,inMath:false,inSvg:false});
function check(shell,expect){
  const c=ctx(), wrapper=a.codeWrapper(shell,c);
  assert(wrapper,'code-only wrapper not identified');assert.equal(a.isVisualRoot(shell,c),false,'must not become a frozen graphic');
  const box=a.copyCode(wrapper.pre,c,wrapper.language), code=box.querySelector('code');
  assert.equal(code.textContent,expect);
  const root=make('article'), outer=make('div',{height:'150px',overflowY:'scroll'});root.append(outer);outer.append(box);
  assert.equal(a.enforceCodeFlow(root),1);
  for(const n of [outer,box,box.querySelector('pre'),code]){assert.equal(n.style.height,'auto');assert.equal(n.style.overflow,'visible');assert.equal(n.style['max-height'],'none');}
  assert.equal(code.style['white-space'],'pre-wrap');
}
const rows=Array.from({length:96},(_,i)=>'    DIV_CODE_'+String(i).padStart(3,'0')), raw=rows.join('\n')+'\n'+'W'.repeat(1000);
const shell=make('div',{},null,{class:'VisualizationBlock-Unknown'});
const scroll=make('div',{fontFamily:'monospace',whiteSpace:'pre',overflowY:'scroll',overflowX:'scroll'},raw);
scroll.scrollHeight=2200;scroll.scrollWidth=1600;scroll.scrollTop=200;
shell.append(make('div',{},'纯文本'),scroll);check(shell,raw);
const host=make('div',{},null,{class:'VisualizationBlock-ShadowCode'}), sh=make('div');host.shadowRoot=sh;
const lineBody=make('div',{fontFamily:'Consolas',whiteSpace:'pre',overflowY:'auto'});lineBody.scrollHeight=2000;
const expected=[];
for(let i=0;i<82;i++){const v='  SHADOW_CODE_'+String(i).padStart(3,'0');expected.push(v);const line=make('div',{fontFamily:'Consolas',whiteSpace:'pre'},v,{'data-line-number':String(i)});lineBody.append(line);if(i===14){expected.push('');const blank=make('div',{fontFamily:'Consolas'});blank.append(make('br',{display:'inline'}));lineBody.append(blank)}}
sh.append(make('div',{},'纯文本'),lineBody);check(host,expected.join('\n'));
const pre=make('pre',{fontFamily:'monospace',whiteSpace:'pre'});const code=make('code',{display:'inline',fontFamily:'monospace'});code.append(make('span',{display:'inline',color:'rgb(120, 20, 60)'},'SELECT'));
code.append(new Txt(' *\n  FROM table;\n'));pre.append(code);
const pShell=make('div');pShell.append(make('div',{},'SQL'),pre);check(pShell,'SELECT *\n  FROM table;\n');
const mixed=make('div');mixed.append(make('h2',{},'Important prose'),shell);assert.equal(a.codeWrapper(mixed,ctx()),null);assert.equal(a.isVisualRoot(mixed,ctx()),false);
const inline=make('code',{display:'inline',fontFamily:'monospace'},'single_token');assert.equal(a.codeBodies(inline,ctx()).length,0);
const chart=make('div',{},null,{class:'VisualizationBlock-Graph'});chart.append(make('div',{},'Chart A'),make('div',{},'Chart B'));assert.equal(a.codeBodies(chart,ctx()).length,0);
console.log('PASS: DOM/style double: 96 raw lines + 82 shadow rows (including blank row) + pre/code, full text, no visual freeze, unclamped styles, prose/inline/chart negative controls.');
