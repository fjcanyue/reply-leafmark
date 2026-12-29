  // Navigation deliberately has no "total replies" count. ChatGPT virtualizes
  // turns, so the rail remembers previously observed replies in this route.
  let navBar=null,navFrame=0,navHighlightTimer=0,navHighlight=null,navSelected=null,navJob=null,navNoticeTimer=0;
  let navList, navPreview, navStatus, navCurrent, navPreviewEntry;
  let navEntries = new Map(), navDirection = 1, navWindow, navHasTurns = false;
  const outgoingNavNodes = new WeakMap();
  const NAV_TURN='[data-turn-key],[data-turn-id],[data-testid^="conversation-turn"],article[data-turn],section[data-turn]';
  const NAV_USER_TURN = 'article[data-turn="user"],section[data-turn="user"],[data-testid^="conversation-turn"][data-turn="user"]';
  function replyIdentity(n){
    const turn=n.closest(NAV_TURN);
    const turnId=turn?.getAttribute('data-turn-key')||turn?.getAttribute('data-turn-id');
    const message=n.getAttribute('data-message-id')||n.closest('[data-message-id]')?.getAttribute('data-message-id')||n.querySelector('[data-message-id]')?.getAttribute('data-message-id');
    const messageKey=message||n.getAttribute('data-chatgpt-search-unit-key');
    const testid=n.closest('[data-testid^="conversation-turn"]')?.getAttribute('data-testid')||turn?.getAttribute('data-testid'), ordinal=/^conversation-turn-(\d+)$/.exec(testid||'');
    // Turn key survives message re-render or regenerated answer. The ordinal
    // is only a relative ordering hint, never a conversation total.
    return {key:turnId?'turn:'+turnId:testid?.startsWith('conversation-turn-')?'test:'+testid:messageKey?'message:'+messageKey:n,ordinal:ordinal?Number(ordinal[1]):null,turn:turn||n,message};
  }
  function recordsFrom(nodes, include){
    const out=[],seen=new Map();
    for(const n of nodes){
      const record = {node:n, ...replyIdentity(n)};
      if (include && !include(record)) continue;
      const prior = seen.get(record.key);
      if(prior){
        if (prior.node.contains(n)) {
          prior.node = n;
          prior.message = record.message;
        }
        continue;
      }
      seen.set(record.key,record);out.push(record);
    }
    return out;
  }
  function renderedReplies(candidates=replyCandidates()){return recordsFrom(candidates.filter(hasReply)).map(r=>r.node);}
  function navRecords(){return recordsFrom(replyCandidates().filter(hasReply), isCurrentNavRecord);}
  function navigationIndex(replies, threshold) {
    let index=-1;
    for(let i=0;i<replies.length;i++){if(replies[i].getBoundingClientRect().top<=threshold)index=i;else break;}
    return index;
  }
  function adjacentReply(replies,index,offset){const next=index+offset;return next>=0&&next<replies.length?replies[next]:null;}
  function navScroller(node){
    for(let p=node?.parentElement;p&&p!==document.body;p=p.parentElement){
      const c=getComputedStyle(p);if(/^(auto|scroll|overlay)$/.test(c.overflowY)&&p.clientHeight>100&&p.scrollHeight>p.clientHeight+2)return p;
    }
    const timeline=document.querySelector('[data-app-action-timeline-scroll]');
    if(timeline)return timeline;
    const main=document.querySelector('main');
    if(main){
      for(const n of [main,...main.querySelectorAll('[data-scroll-root], [class*="overflow-y"]')]){
        if(n.clientHeight>100&&n.scrollHeight>n.clientHeight+2&&/^(auto|scroll|overlay)$/.test(getComputedStyle(n).overflowY))return n;
      }
    }
    return document.scrollingElement||document.documentElement;
  }
  function scrollBounds(scroller){
    if(scroller===document.scrollingElement||scroller===document.documentElement||scroller===document.body)return {top:0,bottom:window.innerHeight,height:window.innerHeight};
    const r=scroller.getBoundingClientRect(),top=Math.max(0,r.top),bottom=Math.min(window.innerHeight,r.bottom);return {top,bottom,height:Math.max(100,bottom-top)};
  }
  function navRect(r){return r.node.getBoundingClientRect();}
  function floatingOrigin(records,scroller){
    const bounds=scrollBounds(scroller),y=bounds.top+Math.min(140,bounds.height*.28);
    const selected=navSelected&&records.find(r=>r.key===navSelected);
    if(selected){const r=navRect(selected);if(r.bottom>bounds.top&&r.top<bounds.bottom)return {record:selected,y};}
    const current=records.find(r=>{const q=navRect(r);return q.top<=y&&q.bottom>=y;});
    return {record:current||null,y};
  }
  function relativeCandidate(records,origin,offset,knownOpposite,scroller,y){
    const bounds=scrollBounds(scroller);
    const index=origin?records.findIndex(r=>r.key===origin.key):-1;
    let candidates=records.filter((r,i)=>{
      if((origin&&r.key===origin.key)||knownOpposite.has(r.key))return false;
      if(index>=0&&Math.sign(i-index)!==offset)return false;
      if(origin&&origin.ordinal!==null&&r.ordinal!==null&&Math.sign(r.ordinal-origin.ordinal)!==offset)return false;
      const q=navRect(r);
      if(q.bottom<=bounds.top+2||q.top>=bounds.bottom-2)return false;
      if(!origin&&y!=null)return offset<0?q.bottom<=y:q.top>=y;
      return true;
    });
    // If we know consecutive numerical turns, respect their order. Otherwise
    // use the nearest visible DOM neighbor in the direction of the search.
    return offset<0?candidates.at(-1)||null:candidates[0]||null;
  }
  function pendingBetween(origin,candidate,offset,scroller,records){
    const bounds=scrollBounds(scroller),known=new Set(records.map(r=>r.key)),cr=navRect(candidate);
    for(const p of document.querySelectorAll(TURN)){
      if(!p.isConnected||p.hidden||p.closest('[hidden],[aria-hidden="true"]'))continue;
      const id=replyIdentity(p);if(known.has(id.key)||id.key===origin?.key||id.key===candidate.key||p.contains(candidate.node)||p.contains(origin?.node||candidate.node))continue;
      const r=p.getBoundingClientRect();
      if(r.height<4||r.bottom<=bounds.top||r.top>=bounds.bottom)continue;
      if(origin?.ordinal!==null&&origin?.ordinal!==undefined&&id.ordinal!==null&&candidate.ordinal!==null){
        if(Math.sign(id.ordinal-origin.ordinal)===offset&&Math.sign(candidate.ordinal-id.ordinal)===offset)return true;
      }else if(offset<0?r.top>=cr.bottom:r.bottom<=cr.top)return true;
    }
    return false;
  }
  function navigationMessage(message,timeout=0){
    if(!navStatus)return;
    navStatus.textContent=message;
    clearTimeout(navNoticeTimer);if(timeout)navNoticeTimer=setTimeout(()=>{if(!navJob)navigationMessage('');},timeout);
  }
  function cancelNavigation(){
    if(navJob){navJob.cancelled=true;navJob=null;}
    navSelected=null;navigationMessage('');scheduleNavigation();
  }
  function navScroll(scroller,value){
    const max=Math.max(0,scroller.scrollHeight-scroller.clientHeight),top=Math.max(0,Math.min(max,value));
    try{scroller.scrollTo({top,behavior:'instant'});}catch(_){scroller.scrollTop=top;}
  }
  const navWait=ms=>new Promise(r=>setTimeout(r,ms));
  function jumpToRecord(target,scroller){
    if(!target?.node.isConnected)return false;
    if(navHighlight){navHighlight.removeAttribute('data-cgp-nav-highlight');navHighlight.classList.remove('cgp-nav-target');clearTimeout(navHighlightTimer);}
    target.node.setAttribute('data-cgp-nav-highlight','');target.node.classList.add('cgp-nav-target');
    const top=scrollBounds(scroller).top+84;
    navScroll(scroller,scroller.scrollTop+navRect(target).top-top);
    navSelected=target.key;navHighlight=target.node;
    navHighlightTimer=setTimeout(()=>{target.node.removeAttribute('data-cgp-nav-highlight');target.node.classList.remove('cgp-nav-target');navHighlight=null;},1300);
    return true;
  }
  function navAnchor(record) {
    if (record.node?.isConnected && record.node.getClientRects().length) return record.node;
    return record.turn?.isConnected ? record.turn : null;
  }

  async function navigateReply(source,offset,target=null){
    if(active||printing||picking)return;
    if(navJob){cancelNavigation();return;}
    closeNavPreview();
    let records=navRecords(),sourceId=source?replyIdentity(source):null;
    let origin=sourceId?records.find(r=>r.key===sourceId.key):null;
    const anchor=target&&navAnchor(target);
    const scroller=navScroller(anchor||origin?.node||records.find(r=>{const q=navRect(r);return q.bottom>0&&q.top<window.innerHeight;})?.node||records[0]?.node);
    const floated=floatingOrigin(records,scroller);
    if(!origin)origin=floated.record;
    const route=location.pathname+location.search,job={cancelled:false};navJob=job;navDirection=offset;
    const originalTop=scroller.scrollTop,originIndex=origin?records.findIndex(r=>r.key===origin.key):-1;
    // Keep only known opposite-side identities, not stale indices or counts.
    const opposite=new Set(origin?records.filter((r,i)=>Math.sign(i-originIndex)===-offset).map(r=>r.key):records.filter(r=>offset<0?navRect(r).top>=floated.y:navRect(r).bottom<=floated.y).map(r=>r.key));
    const originalY=origin?null:originalTop+floated.y;let found=null,stalled=0,pendingSince=0;
    const findCandidate=items=>target
      ?items.find(r=>r.key===target.key)||items.find(r=>target.ordinal!==null&&r.ordinal===target.ordinal)
      :relativeCandidate(items,origin,offset,opposite,scroller,origin?null:originalY-scroller.scrollTop);
    const alive=()=>navJob===job&&!job.cancelled&&route===location.pathname+location.search&&!active&&!printing&&!picking&&scroller.isConnected;
    navigationMessage(target?T('Finding reply…','正在定位回复…'):offset<0?T('Finding previous…','查找上一条…'):T('Finding next…','查找下一条…'));scheduleNavigation();
    try{
      // Start at the relevant boundary of the current reply: do not scroll
      // across every page of a long answer, and do not skip the user turn.
      const bounds=scrollBounds(scroller);
      if(anchor){
        navScroll(scroller,scroller.scrollTop+anchor.getBoundingClientRect().top-bounds.top-84);
        await navWait(160);
      }else if(origin){
        const r=navRect(origin);
        navScroll(scroller,scroller.scrollTop+(offset<0?r.top-bounds.top-bounds.height*.62:r.bottom-bounds.top-bounds.height*.30));
        await navWait(160);
      }
      const started=Date.now();
      for(let step=0;step<140&&Date.now()-started<25000&&alive();step++){
        records=navRecords();
        // In virtualized lists, a newly mounted candidate must actually be in
        // the viewport before we accept it. Step forward/back by < one viewport
        // instead of leaping over unloaded conversation segments.
        const candidate=findCandidate(records);
        if(candidate){
          if(!target&&pendingBetween(origin,candidate,offset,scroller,records)){
            pendingSince=pendingSince||Date.now();if(Date.now()-pendingSince>3500)break;
            await navWait(250);continue;
          }
          pendingSince=0;
          await navWait(250);if(!alive())break;
          const fresh=navRecords(),next=findCandidate(fresh);
          if(next&&next.key===candidate.key&&(target||!pendingBetween(origin,next,offset,scroller,fresh))){found=next;break;}
          continue;
        }
        if(anchor?.isConnected){
          const rect=anchor.getBoundingClientRect(), visible=rect.bottom>bounds.top&&rect.top<bounds.bottom;
          if(visible){
            pendingSince=pendingSince||Date.now();if(Date.now()-pendingSince>3500)break;
            await navWait(250);continue;
          }
        }
        const before=scroller.scrollTop,b=scrollBounds(scroller),heightBefore=scroller.scrollHeight;
        navScroll(scroller,before+offset*Math.max(80,b.height*.64));
        await navWait(150);
        const moved=Math.abs(scroller.scrollTop-before)>2||Math.abs(scroller.scrollHeight-heightBefore)>2;
        if(moved){stalled=0;continue;}
        // Scroll-to-edge can trigger async pagination. Wait and retry before
        // reporting the currently accessible boundary; never permanently disable.
        // Some virtual lists only schedule fetching from an actual scroll event.
        if(stalled===1&&scroller.scrollHeight-scroller.clientHeight>16){navScroll(scroller,before-offset*8);await navWait(80);navScroll(scroller,before);}
        await navWait(350);
        if(Math.abs(scroller.scrollTop-before)>2||Math.abs(scroller.scrollHeight-heightBefore)>2){stalled=0;continue;}
        if(++stalled>=5)break;
      }
      if(!alive())return;
      if(found&&jumpToRecord(found,scroller)){
        // Recheck stable ID after React replaces the target or adjusts anchoring.
        await navWait(220);
        if(alive()){
          const refreshed=navRecords().find(r=>r.key===found.key);
          if(refreshed){const r=navRect(refreshed),b=scrollBounds(scroller);if(r.top<b.top+20||r.top>b.top+125)jumpToRecord(refreshed,scroller);}
          navigationMessage('');
        }
      }else{
        const fresh=origin&&navRecords().find(r=>r.key===origin.key);
        if(fresh)jumpToRecord(fresh,scroller);else if(!origin)navScroll(scroller,originalTop);
        navigationMessage(T('No more loaded replies; retry','暂未找到，可重试'),4200);
      }
    }finally{
      if(navJob===job){navJob=null;scheduleNavigation();}
    }
  }
  function navButton(offset,source=null,floating=false){
    const b=button(offset<0?'↑':'↓',()=>navigateReply(source,offset),floating?'cgp-nav-button':'cgp-inline cgp-reply-nav');
    b.dataset.cgpNav=offset<0?'prev':'next';
    b.title=offset<0?T('Previous AI reply (load on demand)','上一条 AI 回复（尝试动态加载）'):T('Next AI reply (load on demand)','下一条 AI 回复（尝试动态加载）');
    b.setAttribute('aria-label',b.title);return b;
  }
  function questionForReply(record, messages, index) {
    for (let i = index.get(record.node) - 1; i >= 0; i--) {
      const message = messages[i];
      if (message.contains(record.node) || message.closest('[hidden],[aria-hidden="true"]')) continue;
      if (message.matches(ASSISTANT + ',' + TURN)) return null;
      const ordinal = replyIdentity(message).ordinal;
      return ordinal !== null && record.ordinal !== null && ordinal !== record.ordinal - 1 ? null : message;
    }
    return null;
  }

  function navExcerpt(message, limit) {
    if (!message) return '';
    const readText = node => (node.innerText || node.textContent || '').trim();
    const content = Array.from(message.querySelectorAll(MARKDOWN)).find(node =>
      !node.closest('[hidden],[aria-hidden="true"]') && readText(node));
    const text = content ? readText(content) : Array.from(message.childNodes, node => {
      if (node.nodeType === Node.TEXT_NODE) return node.nodeValue;
      if (node instanceof HTMLElement && !node.matches(DROP_SELECTOR) &&
          !node.matches('[hidden],[aria-hidden="true"]')) return readText(node);
      return '';
    }).join(' ');
    const characters = Array.from(text.replace(/\s+/g, ' ').trim().slice(0, limit * 2));
    return characters.length > limit ? characters.slice(0, limit).join('').trimEnd() + '…' : characters.join('');
  }

  function closeNavPreview() {
    if (!navPreviewEntry) return;
    navPreviewEntry.marker.removeAttribute('aria-describedby');
    navPreview.hidden = true;
    navPreviewEntry = null;
  }

  function positionNavPreview() {
    const marker = navPreviewEntry.marker.getBoundingClientRect();
    const list = navList.getBoundingClientRect();
    if (marker.bottom <= list.top || marker.top >= list.bottom) {
      closeNavPreview();
      return;
    }
    const height = navPreview.offsetHeight;
    const top = Math.max(12, Math.min(marker.top + (marker.height - height) / 2, window.innerHeight - height - 12));
    navPreview.style.top = top + 'px';
  }

  function showNavPreview(entry) {
    if (!entry || navJob || navBar.hidden) return;
    if (navPreviewEntry !== entry) closeNavPreview();
    if (entry.record.node?.isConnected) entry.answer = navExcerpt(entry.record.node, 260) || entry.answer;
    const question = entry.question || T('Question unavailable', '暂无问题预览');
    const answer = entry.answer || T('No text preview', '暂无回答文字预览');
    if (navPreview.firstElementChild.textContent !== question) navPreview.firstElementChild.textContent = question;
    if (navPreview.lastElementChild.textContent !== answer) navPreview.lastElementChild.textContent = answer;
    navPreviewEntry = entry;
    navPreview.hidden = false;
    entry.marker.setAttribute('aria-describedby', navPreview.id);
    positionNavPreview();
  }

  function createNavMarker(record) {
    const marker = button(null, () => {
      if (navJob) cancelNavigation();
      closeNavPreview();
      const records = Array.from(navEntries.values());
      const offset = records.indexOf(entry) < records.indexOf(navCurrent) ? -1 : 1;
      navDirection = offset;
      const {node} = entry.record;
      if (node?.isConnected && hasReply(node)) {
        jumpToRecord(entry.record, navScroller(node));
        scheduleNavigation();
      } else {
        navigateReply(null, offset, entry.record);
      }
    }, 'cgp-nav-marker');
    const entry = {record, marker};
    marker.setAttribute('aria-label', T('Jump to this reply', '跳转到这条回复'));
    marker.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch') showNavPreview(entry);
    });
    marker.addEventListener('pointerleave', event => {
      if (navPreviewEntry === entry && !navPreview.contains(event.relatedTarget) && !marker.matches(':focus-visible')) closeNavPreview();
    });
    marker.addEventListener('focus', () => {
      if (marker.matches(':focus-visible')) showNavPreview(entry);
    });
    marker.addEventListener('blur', () => {
      if (navPreviewEntry === entry && !marker.matches(':hover') && !navPreview.matches(':hover')) closeNavPreview();
    });
    return entry;
  }

  function resetNavHistory(pathname) {
    closeNavPreview();
    for (const {record, answer} of navEntries.values()) {
      if (record.node) outgoingNavNodes.set(record.node, {pathname, key:record.key, message:record.message, answer:answer || ''});
    }
    navEntries.clear();
    navList?.replaceChildren();
    if (navBar) navBar.hidden = true;
    navCurrent = undefined;
    navDirection = 1;
    navWindow = undefined;
    navHasTurns = false;
  }

  function isCurrentNavRecord({node, key, message}) {
    // A cached reply may stay mounted during a switch or be reused on browser Back.
    const outgoing = outgoingNavNodes.get(node);
    if (!outgoing || outgoing.pathname === location.pathname) return true;
    if (outgoing.key === key && outgoing.message === message && (message || outgoing.answer === navExcerpt(node, 260))) return false;
    outgoingNavNodes.delete(node);
    return true;
  }

  function syncNavMarkers(candidates) {
    // A turn can have text in the DOM while its offscreen layout is skipped.
    // Keep explicit assistant shells as anchors while their message remounts.
    const visible = candidates.filter(node =>
      !node.closest('[hidden],[aria-hidden="true"]') && getComputedStyle(node).visibility !== 'hidden'
    );
    const current = recordsFrom(visible, isCurrentNavRecord);
    const seen = current.filter(({node, key}) => hasReplyContent(node, child => child.textContent) ||
      (typeof key === 'string' && node.matches(TURN) && node.getClientRects().length));
    navHasTurns = (!visible.length || current.length > 0) && !!document.querySelector(NAV_TURN);

    const messages = Array.from(document.querySelectorAll([ASSISTANT, TURN, USER, NAV_USER_TURN].join(',')));
    const index = new Map(messages.map((message, position) => [message, position]));
    const ordered = Array.from(navEntries.values());
    const slots = new Map(ordered.filter(entry => entry.record.ordinal !== null)
      .map(entry => [entry.record.ordinal, entry]));
    const known = seen.map(record => navEntries.get(record.key) || slots.get(record.ordinal));
    const firstShared = known.findIndex(Boolean);
    const scroller = seen.length && navScroller(seen[0].turn);
    const scrollOrigin = scroller ? scroller.scrollTop - scrollBounds(scroller).top : 0;
    const positions = seen.map(record => scrollOrigin + record.turn.getBoundingClientRect().top);
    if (scroller) {
      const {scrollTop, scrollHeight} = scroller;
      if (navWindow?.scroller === scroller && Math.abs(scrollHeight - navWindow.height) < scroller.clientHeight &&
          !navJob && Math.abs(scrollTop - navWindow.top) > 2) navDirection = Math.sign(scrollTop - navWindow.top);
      navWindow = {scroller, top:scrollTop, height:scrollHeight};
    }
    // A shared turn lets us align saved offsets when the site resizes or
    // prepends its virtualized window. Preserve relative order within both lists.
    if (firstShared >= 0) {
      const shift = positions[firstShared] - known[firstShared].position;
      if (Number.isFinite(shift)) for (const entry of ordered) entry.position += shift;
    }
    let insertAt = firstShared >= 0 || navDirection < 0 ? 0 : ordered.length;
    const mounted = new Set();

    for (const [position, record] of seen.entries()) {
      let entry = known[position];
      if (entry) {
        insertAt = ordered.indexOf(entry) + 1;
      } else {
        if (firstShared >= 0) {
          const nextShared = known.slice(position + 1).find(Boolean);
          const limit = nextShared ? ordered.indexOf(nextShared) : ordered.length;
          while (insertAt < limit && ordered[insertAt].position <= positions[position]) insertAt++;
        }
        entry = createNavMarker(record);
        ordered.splice(insertAt++, 0, entry);
      }
      if (entry.record.key !== record.key && !entry.record.turn?.contains(record.node)) {
        entry.question = '';
        entry.answer = '';
      }
      const remounted = entry.record.node !== record.node;
      entry.record = record;
      entry.position = positions[position];
      if (remounted || !entry.question) entry.question = navExcerpt(questionForReply(record, messages, index), 140) || entry.question;
      if (remounted || !entry.answer || entry.answer.length < 260) entry.answer = navExcerpt(record.node, 260) || entry.answer;
      mounted.add(entry);
    }
    const entries = ordered.filter(entry => {
      if (mounted.has(entry)) return true;
      if (typeof entry.record.key === 'string') {
        // Retain a bounded text preview, without retaining the detached subtree.
        entry.record = {...entry.record, node:null, turn:null};
        return true;
      }
      if (entry === navPreviewEntry) closeNavPreview();
      entry.marker.remove();
      return false;
    });
    if (entries.every(entry => entry.record.ordinal !== null)) entries.sort((a, b) => a.record.ordinal - b.record.ordinal);
    let next = navList.firstElementChild;
    for (const {marker} of entries) {
      if (marker !== next) navList.insertBefore(marker, next);
      next = marker.nextElementSibling;
    }
    navEntries = new Map(entries.map(entry => [entry.record.key, entry]));
    if (navPreviewEntry) showNavPreview(navPreviewEntry);
  }

  function updateNavCurrent() {
    const mounted = [];
    for (const entry of navEntries.values()) {
      const anchor = navAnchor(entry.record);
      if (anchor) mounted.push({entry, anchor});
    }
    const first = mounted[0];
    let current = first?.entry || navCurrent;
    if (first) {
      const scroller = navScroller(first.anchor);
      const bounds = scrollBounds(scroller);
      const threshold = bounds.top + Math.min(140, bounds.height * .28);
      const atEnd = scroller.scrollTop > 0 && scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 2;
      for (const {entry, anchor} of mounted) {
        if (!atEnd && anchor.getBoundingClientRect().top > threshold) break;
        current = entry;
      }
      const selected = navEntries.get(navSelected);
      const anchor = selected && navAnchor(selected.record);
      if (anchor) {
        const rect = anchor.getBoundingClientRect();
        if (rect.bottom > bounds.top && rect.top < bounds.bottom) current = selected;
      }
    }
    if (current === navCurrent) return;
    navCurrent?.marker.removeAttribute('aria-current');
    navCurrent = current;
    if (!current) return;
    current.marker.setAttribute('aria-current', 'location');
    if (!navBar.matches(':hover,:focus-within')) {
      const top = current.marker.offsetTop;
      const bottom = top + current.marker.offsetHeight;
      if (top < navList.scrollTop) navList.scrollTop = top;
      if (bottom > navList.scrollTop + navList.clientHeight) navList.scrollTop = bottom - navList.clientHeight;
    }
  }

  function createNavigation() {
    navBar = el('nav', 'cgp-floating-nav');
    navBar.setAttribute('data-cgp-ui', '');
    navBar.setAttribute('aria-label', T('Conversation navigation', '对话导航'));
    navList = el('div', 'cgp-nav-markers');
    navStatus = el('span', 'cgp-nav-status');
    navStatus.setAttribute('role', 'status');
    navPreview = el('div', 'cgp-nav-preview');
    navPreview.id = 'cgp-reply-nav-preview';
    navPreview.setAttribute('role', 'tooltip');
    navPreview.hidden = true;
    navPreview.append(el('strong', 'cgp-nav-question'), el('p', 'cgp-nav-answer'));
    navPreview.addEventListener('pointerleave', event => {
      const marker = navPreviewEntry?.marker;
      if (marker && event.relatedTarget !== marker && !marker.matches(':focus-visible')) closeNavPreview();
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') closeNavPreview();
    });
    navBar.append(navButton(-1, null, true), navList, navButton(1, null, true), navStatus, navPreview);
    document.body.append(navBar);
  }

  function refreshNavigation(replies) {
    if (IS_FRAME || !document.body) return;
    if (!settings.replyNavigation || active || printing || picking) {
      closeNavPreview();
      if (navBar) navBar.hidden = true;
      return;
    }
    if (!navBar) createNavigation();
    if (replies) syncNavMarkers(replies);
    navBar.hidden = !navEntries.size && !navJob && !navHasTurns;
    if (navBar.hidden) return;
    for (const arrow of navBar.querySelectorAll('[data-cgp-nav]')) arrow.setAttribute('aria-busy', String(!!navJob));
    updateNavCurrent();
    if (navPreviewEntry) positionNavPreview();
  }
  function scheduleNavigation(){
    if(navFrame)return;
    navFrame=requestAnimationFrame(()=>{navFrame=0;refreshNavigation();});
  }
