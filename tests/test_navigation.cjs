const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','src','navigation.js'),'utf8');
let scrollTop=0,scrollHeight=5900,mounted=[],log=[],generation=0,tracked=[],autoLoadAtEdge=false,loadedLast=false;
let entries=[{id:1,top:100,height:500},{id:3,top:1400,height:1800},{id:5,top:3700,height:900},{id:7,top:4800,height:1000}];
function create(row){
 const attrs={'data-turn-id':'stable-'+row.id,'data-testid':'conversation-turn-'+row.id},classes=new Set();
 const n={id:row.id,generation:generation++,isConnected:true,hidden:false,parentElement:scroller,closest(sel){if(sel.includes('data-turn')||sel.includes('conversation-turn'))return n;return null;},getAttribute(k){return attrs[k]||null;},querySelector(){return null;},contains(other){return other===n;},getBoundingClientRect(){return {top:row.top-scrollTop,bottom:row.top+row.height-scrollTop,height:row.height}},setAttribute(k,v){attrs[k]=v;if(k==='data-cgp-nav-highlight')log.push(row.id);},removeAttribute(k){delete attrs[k];},classList:{add(k){classes.add(k);},remove(k){classes.delete(k)}}};
 return n;
}
function mount(){
 mounted.forEach(n=>n.isConnected=false);
 mounted=entries.filter(r=>r.top+r.height>scrollTop-60&&r.top<scrollTop+740).map(create);
 // Deliberately duplicate the rendered wrapper for a reply; stable ID dedup.
 if(mounted.length)mounted.push(create(entries.find(r=>r.id===mounted.at(-1).id)));
}
const scroller={isConnected:true,clientHeight:700,parentElement:null,get scrollHeight(){return scrollHeight},get scrollTop(){return scrollTop},getBoundingClientRect(){return {top:0,bottom:700,height:700}},scrollTo({top}){scrollTop=Math.max(0,Math.min(scrollHeight-700,top));tracked.push(scrollTop);if(autoLoadAtEdge&&!loadedLast&&scrollTop>=scrollHeight-700-1){loadedLast=true;setTimeout(()=>{entries.push({id:9,top:6200,height:500});scrollHeight=6900;mount()},8);}mount();}};
const doc={body:{},documentElement:{},scrollingElement:scroller,querySelector(sel){return sel==='main'?scroller:null},querySelectorAll(){return []}};
const context={document:doc,window:{innerHeight:700},location:{pathname:'/c/test',search:''},active:null,printing:false,picking:null,IS_FRAME:true,settings:{replyNavigation:true},TURN:'article[data-turn="assistant"]',getComputedStyle:()=>({overflowY:'auto'}),replyCandidates:()=>mounted,hasReply:()=>true,T:(e,c)=>c,requestAnimationFrame:()=>1,setTimeout:(fn,ms)=>setTimeout(fn,Math.min(ms,4)),clearTimeout,console};
const api=vm.runInNewContext('(function(){'+source+';return {navigateReply,navRecords,current:()=>navSelected,cancelNavigation,replyIdentity,relativeCandidate}})()',context);
(async()=>{
 scroller.scrollTo({top:1500});let origin=mounted.find(x=>x.id===3);assert(origin);
 assert.equal(api.navRecords().length,1); // duplicate wrapper not a 2nd reply
 await api.navigateReply(origin,1);assert.equal(log.at(-1),5);assert.equal(api.current(),'turn:stable-5');
 let before=log.length;await api.navigateReply(null,1);assert.equal(log.at(-1),7);assert(log.length>before);
 await api.navigateReply(null,-1);assert.equal(log.at(-1),5);
 await api.navigateReply(null,-1);assert.equal(log.at(-1),3);
 await api.navigateReply(null,-1);assert.equal(log.at(-1),1);
 // At a user turn between replies, previous resolves the preceding assistant.
 api.cancelNavigation();scroller.scrollTo({top:850});await api.navigateReply(null,-1);assert.equal(log.at(-1),1);
 api.cancelNavigation();scroller.scrollTo({top:850});await api.navigateReply(null,1);assert.equal(log.at(-1),3);
 // A later reply is not yet mounted, nor even part of the current scroll height.
 autoLoadAtEdge=true;api.cancelNavigation();scroller.scrollTo({top:4850});await api.navigateReply(mounted.find(x=>x.id===7),1);assert(loadedLast);assert.equal(log.at(-1),9);
 assert(tracked.length>10);
 console.log('PASS: stable turn IDs, duplicate DOM, unmount/remount, user-gap origin, previous/next, asynchronous edge loading.');
})().catch(e=>{console.error(e);process.exitCode=1});
