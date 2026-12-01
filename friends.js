/* Blob Arcade friends.js v1  -  friends, presence and invites over PeerJS (no server storage).
   Include with ONE line in the hub or in any game:  <script src="../friends.js"></script>
   Hub only: set  window.BA_FRIENDS_CFG={hub:true}  BEFORE the include.  Docs: docs/FRIENDS.md (blob-arcade-docs repo). */
(function(){
'use strict';
if(window.BAFriends)return;
var CFG=window.BA_FRIENDS_CFG||{};
var PREFIX='blobarcade-friend-',PEER_SRC=CFG.peerSrc||'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
var ICE=[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun1.l.google.com:19302'},
  {urls:'turn:openrelay.metered.ca:80',username:'openrelayproject',credential:'openrelayproject'},
  {urls:'turn:openrelay.metered.ca:443',username:'openrelayproject',credential:'openrelayproject'}];
var NAME_KEYS=['gt_name','bk_name','bf_name','dd_name','mr_name','mn_name','hb_name','dg_name','cq_name','cl_name','bs_name','bp_name'];
var ALPHA='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',ID_RE=/^[A-HJ-NP-Z2-9]{8}$/;
var POLL_MS=30000,CONN_TIMEOUT=8000,MAX_PAR=3;

/* ---------- storage helpers ---------- */
function jget(k,d){try{var v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}}
function jset(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}
function clean(s,n){return String(s==null?'':s).replace(/[<>&"'`\u0000-\u001f]/g,'').trim().slice(0,n||16)}
function genId(){var a=new Uint8Array(8),s='',i;if(window.crypto&&crypto.getRandomValues)crypto.getRandomValues(a);else for(i=0;i<8;i++)a[i]=Math.random()*256;for(i=0;i<8;i++)s+=ALPHA[a[i]%32];return s}
var myId=(function(){var v=null;try{v=localStorage.getItem('ba_id')}catch(e){}if(!ID_RE.test(v||'')){v=genId();try{localStorage.setItem('ba_id',v)}catch(e){}}return v})();
function fmt(id){return id.slice(0,4)+'-'+id.slice(4)}
function getName(){var p=jget('ba_profile',{});if(p&&p.name){var n=clean(p.name);if(n)return n}
  for(var i=0;i<NAME_KEYS.length;i++){try{var v=localStorage.getItem(NAME_KEYS[i]);if(v){if(v[0]==='"')try{v=JSON.parse(v)}catch(e){}v=clean(v);if(v)return v}}catch(e){}}return 'Player'}
function prefs(){var s=jget('ba_settings',{})||{};return{online:s.showOnline!==false,invites:s.allowInvites!==false,sound:s.sound!==false,vib:s.vibration!==false}}

/* ---------- state ---------- */
var friends=load(),blocked=jget('ba_blocked',[]).filter(function(x){return ID_RE.test(x)}),pres={},room=null,listeners={};
function load(){return(jget('ba_friends',[])||[]).filter(function(f){return f&&ID_RE.test(f.id)}).map(function(f){return{id:f.id,name:clean(f.name)||'Friend',addedAt:f.addedAt||Date.now(),lastSeen:f.lastSeen||0,pending:f.pending==='in'||f.pending==='out'?f.pending:false,ack:!!f.ack}})}
function save(){jset('ba_friends',friends)}
function find(id){for(var i=0;i<friends.length;i++)if(friends[i].id===id)return friends[i];return null}
function isBlocked(id){return blocked.indexOf(id)>=0}
function on(ev,fn){(listeners[ev]=listeners[ev]||[]).push(fn);return function(){var l=listeners[ev];l.splice(l.indexOf(fn),1)}}
function emit(ev,d){(listeners[ev]||[]).slice().forEach(function(f){try{f(d)}catch(e){console.error(e)}})}
function changed(){emit('change')}
window.addEventListener('storage',function(e){if(e.key==='ba_friends'){friends=load();changed()}});

function gameId(){if(CFG.game)return CFG.game;if(CFG.hub)return null;var p=location.pathname.replace(/\/index\.html$/,'').split('/').filter(Boolean),l=p[p.length-1];return l&&l.indexOf('.')<0?l:null}
function rootUrl(){if(CFG.root)return CFG.root;return(CFG.hub||!gameId())?new URL('./',location.href).href:new URL('../',location.href).href}
function status(){return{g:gameId(),rm:room}}
function hello(reply){var p=prefs();return p.online?{t:'hello',f:myId,n:getName(),g:status().g,rm:status().rm,r:reply?1:0}:{t:'hello',f:myId,off:1,r:reply?1:0}}

/* ---------- peer lifecycle ---------- */
var peer=null,state='offline',attempt=0,retryT=0,anon=false;
function setState(s){if(state!==s){state=s;emit('state',s);changed()}}
function loadPeer(cb){if(window.Peer)return cb(true);var s=document.createElement('script');s.src=PEER_SRC;s.async=true;s.onload=function(){cb(!!window.Peer)};s.onerror=function(){cb(false)};document.head.appendChild(s)}
function backoff(){return Math.min(60000,2000*Math.pow(2,Math.min(attempt++,5)))}
function retry(){if(retryT)return;retryT=setTimeout(function(){retryT=0;start()},backoff())}
function start(){if(peer)return;setState('connecting');loadPeer(function(ok){if(!ok){setState('offline');retry();return}openPeer(false)})}
function openPeer(asAnon){
  anon=!!asAnon;var p;
  try{p=asAnon?new Peer({debug:0,config:{iceServers:ICE}}):new Peer(PREFIX+myId,{debug:0,config:{iceServers:ICE}})}catch(e){setState('offline');retry();return}
  peer=p;
  p.on('open',function(){if(peer!==p)return;attempt=0;setState(anon?'anon':'online');if(anon)setTimeout(function(){if(peer===p&&anon){try{p.destroy()}catch(e){}}},60000);pollSoon(500)});
  p.on('connection',onConn);
  p.on('disconnected',function(){if(peer!==p)return;setState('connecting');setTimeout(function(){try{if(peer===p&&!p.destroyed)p.reconnect()}catch(e){}},backoff())});
  p.on('close',function(){if(peer===p){peer=null;conns={};setState('offline');retry()}});
  p.on('error',function(err){
    var t=err&&err.type;
    if(t==='unavailable-id'){peer=null;try{p.destroy()}catch(e){}openPeer(true);return}
    if(t==='peer-unavailable'){var m=/friend-([A-Z0-9]{8})/.exec(err.message||'');if(m&&failers[m[1]])failers[m[1]]();return}
    if(t==='network'||t==='server-error'||t==='socket-error'||t==='socket-closed'||t==='browser-incompatible'){if(peer===p){try{p.destroy()}catch(e){}}}
  });
}

/* ---------- connections ---------- */
var conns={},waiting={},failers={};
function senderId(conn,m){var cp=conn.peer||'';if(cp.indexOf(PREFIX)===0){var id=cp.slice(PREFIX.length);return ID_RE.test(id)?id:null}return m&&ID_RE.test(m.f||'')?m.f:null}
function idle(conn){clearTimeout(conn._it);conn._it=setTimeout(function(){try{conn.close()}catch(e){}},14000)}
function bind(conn){conn.on('data',function(m){idle(conn);onMsg(conn,m)});conn.on('close',function(){for(var k in conns)if(conns[k]===conn)delete conns[k]});conn.on('error',function(){})}
function onConn(conn){bind(conn);idle(conn)}
function connect(id,cb){
  if(!peer||!peer.open||isBlocked(id)){cb(null);return}
  var c=conns[id];if(c&&c.open){idle(c);cb(c);return}
  if(waiting[id]){waiting[id].push(cb);return}
  waiting[id]=[cb];var done=false,c2,to;
  function fin(conn){if(done)return;done=true;clearTimeout(to);delete failers[id];var l=waiting[id]||[];delete waiting[id];l.forEach(function(f){f(conn)})}
  to=setTimeout(function(){try{c2&&c2.close()}catch(e){}fin(null)},CONN_TIMEOUT);
  failers[id]=function(){fin(null)};
  try{c2=peer.connect(PREFIX+id,{reliable:true,serialization:'json'})}catch(e){fin(null);return}
  c2.on('open',function(){conns[id]=c2;bind(c2);idle(c2);fin(c2)});
  c2.on('error',function(){fin(null)});
}
function sendMsg(id,msg,cb){connect(id,function(c){if(!c){cb&&cb(false);return}try{c.send(msg);cb&&cb(true)}catch(e){cb&&cb(false)}})}

/* ---------- presence ---------- */
function setPresence(id,onl,g,rm){var o=pres[id],n={on:!!onl,g:onl?g||null:null,rm:onl?rm||null:null,at:Date.now()},ch=!o||o.on!==n.on||o.g!==n.g||o.rm!==n.rm;pres[id]=n;
  var f=find(id);if(f&&onl&&Date.now()-f.lastSeen>60000){f.lastSeen=Date.now();save()}else if(f&&!onl&&o&&o.on){f.lastSeen=Date.now();save()}
  if(ch)changed()}
function presence(id){var p=pres[id];return p&&p.on?{online:true,game:p.g,room:p.rm}:{online:false,game:null,room:null}}
var pollT=0,polling=false,forcePoll=false;
function pollSoon(ms){clearTimeout(pollT);pollT=setTimeout(poll,ms||0)}
function poll(){
  clearTimeout(pollT);pollT=setTimeout(poll,POLL_MS);
  if(polling||!peer||!peer.open)return;
  var q=friends.filter(function(f){return !isBlocked(f.id)&&f.pending!=='in'}).map(function(f){return f.id});
  if(!q.length||(document.hidden&&!CFG.pollHidden&&!forcePoll))return;forcePoll=false;
  polling=true;var active=0,i=0;
  (function next(){
    if(i>=q.length&&active===0){polling=false;return}
    while(active<MAX_PAR&&i<q.length){(function(id){active++;i++;check(id,function(){active--;setTimeout(next,150)})})(q[i])}
  })();
}
function check(id,done){
  connect(id,function(c){
    if(!c){setPresence(id,false);done();return}
    var fr=find(id);try{if(fr&&fr.pending==='out')c.send({t:'req',f:myId,n:getName()});else c.send(hello(false))}catch(e){}
    if(fr&&fr.pending){done();return}
    var t0=Date.now(),w=setInterval(function(){var p=pres[id];if((p&&p.at>=t0)||Date.now()-t0>4000){clearInterval(w);if(!(p&&p.at>=t0))setPresence(id,false);done()}},200);
  });
}
function broadcast(){friends.forEach(function(f){if(f.pending)return;var p=pres[f.id];if(p&&p.on)sendMsg(f.id,hello(false))})}

/* ---------- message handling ---------- */
function onMsg(conn,m){
  if(!m||typeof m!=='object')return;
  var id=senderId(conn,m);if(!id||id===myId||isBlocked(id))return;
  switch(m.t){
    case'hello':onHello(id,m,conn);break;
    case'req':onReq(id,m,conn);break;
    case'acc':onAcc(id);break;
    case'dec':onDec(id);break;
    case'invite':onInvite(id,m);break;
    case'bye':setPresence(id,false);break;
  }
}
function onHello(id,m,conn){
  var f=find(id);
  if(!f||f.pending)return; /* strangers and unconfirmed requests get no presence info */
  if(!m.r){try{conn.send(hello(true))}catch(e){}}
  if(m.off)setPresence(id,false);else{setPresence(id,true,clean(m.g,24),/^[A-Za-z0-9]{1,8}$/.test(m.rm||'')?m.rm:null);if(!f.pending&&m.n){var nn=clean(m.n);if(nn&&nn!==f.name){f.name=nn;save()}}}
  if(f.ack&&!f.pending)sendMsg(id,{t:'acc',f:myId,n:getName()},function(ok){if(ok){f.ack=false;save()}});
}
function onReq(id,m,conn){
  var f=find(id),nm=clean(m.n)||'Friend';
  if(f){
    if(f.pending==='out'){f.pending=false;f.name=nm;f.ack=false;save();try{conn.send({t:'acc',f:myId,n:getName()})}catch(e){};emit('friend',f);toastMsg(nm+' is now your friend');changed()}
    else if(!f.pending){try{conn.send({t:'acc',f:myId,n:getName()})}catch(e){}}
    return;
  }
  if(friends.filter(function(x){return x.pending==='in'}).length>=20)return;
  f={id:id,name:nm,addedAt:Date.now(),lastSeen:0,pending:'in',ack:false};friends.push(f);save();
  emit('request',f);changed();showRequest(f);
}
function onAcc(id){var f=find(id);if(f&&f.pending==='out'){f.pending=false;save();emit('friend',f);toastMsg(f.name+' accepted your request');pollSoon(300);changed()}}
function onDec(id){var f=find(id);if(f&&f.pending==='out'){remove(id,true);toastMsg('Friend request was declined')}}
function onInvite(id,m){
  var f=find(id);if(!f||f.pending||!prefs().invites)return;
  var p=String(m.p||'');if(!/^[a-z0-9_-]+\/(#[A-Za-z0-9=_&-]{1,24})?$/i.test(p))return;
  var inv={from:f,game:clean(m.g,24),gameName:clean(m.gn,32)||clean(m.g,24),url:rootUrl()+p,at:Date.now()};
  emit('invite',inv);showInvite(inv);
}

/* ---------- friend management ---------- */
function parseCode(s){
  s=String(s||'').trim();var m=/[#&?]add=([A-Za-z0-9]{8})(?:&n=([^&]*))?/.exec(s);
  if(m){var nm='';try{nm=decodeURIComponent(m[2]||'')}catch(e){}return{id:m[1].toUpperCase(),name:clean(nm)}}
  var c=s.replace(/[^A-Za-z0-9]/g,'').toUpperCase();return ID_RE.test(c)?{id:c,name:''}:null;
}
function addFriend(input,nameHint){
  var p=typeof input==='string'?parseCode(input):input;
  if(!p||!ID_RE.test(p.id))return{ok:false,msg:'That friend code does not look right'};
  if(p.id===myId)return{ok:false,msg:'That is your own code'};
  var i=blocked.indexOf(p.id);if(i>=0){blocked.splice(i,1);jset('ba_blocked',blocked)}
  var f=find(p.id);
  if(f){if(f.pending==='in'){accept(p.id);return{ok:true,msg:'Added '+f.name}}return{ok:false,msg:f.pending==='out'?'Request already sent':'Already friends'}}
  f={id:p.id,name:clean(nameHint||p.name)||'Friend',addedAt:Date.now(),lastSeen:0,pending:'out',ack:false};friends.push(f);save();changed();
  sendMsg(p.id,{t:'req',f:myId,n:getName()});pollSoon(1500);
  return{ok:true,msg:'Request sent to '+f.name+'. It stays pending until they are online.'};
}
function accept(id){dropReq(id);var f=find(id);if(!f||f.pending!=='in')return;f.pending=false;f.ack=true;save();changed();emit('friend',f);
  sendMsg(id,{t:'acc',f:myId,n:getName()},function(ok){if(ok){f.ack=false;save()}});pollSoon(800)}
function remove(id,quiet){dropReq(id);var f=find(id);if(!f)return;friends=friends.filter(function(x){return x.id!==id});save();delete pres[id];
  if(!quiet)sendMsg(id,{t:'dec',f:myId});changed()}
function decline(id){remove(id)}
function block(id){remove(id,true);if(!isBlocked(id)){blocked.push(id);jset('ba_blocked',blocked)}changed()}
function invite(id,o){
  o=o||{};var f=find(id);return new Promise(function(res){
    if(!f||f.pending||!o.game){res(false);return}
    var path=o.game+'/'+(o.code?'#'+o.code:'#invite='+myId);
    sendMsg(id,{t:'invite',f:myId,n:getName(),g:o.game,gn:o.gameName||o.game,p:path},function(ok){res(!!ok)});
  });
}
function setRoom(c){c=c&&/^[A-Za-z0-9]{1,8}$/.test(c)?String(c).toUpperCase():null;if(c===room)return;room=c;updateBtn();broadcast();changed()}
function linkFor(game,code){return rootUrl()+game+'/'+(code?'#'+code:'')}
function addLink(){return rootUrl().split('#')[0]+'#add='+myId+'&n='+encodeURIComponent(getName())}
function copy(t){return new Promise(function(res){
  function fb(){try{var a=document.createElement('textarea');a.value=t;a.style.cssText='position:fixed;opacity:0';document.body.appendChild(a);a.select();var ok=document.execCommand('copy');a.remove();res(ok)}catch(e){res(false)}}
  if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t).then(function(){res(true)},fb);else fb()})}
function share(text,url){if(navigator.share)return navigator.share({title:'Blob Arcade',text:text,url:url}).then(function(){return true},function(e){return e&&e.name==='AbortError'?true:copy(url)});return copy(url)}

/* ---------- UI: banners, floating invite button, picker ---------- */
var host,css=false;
function injectCss(){if(css)return;css=true;var s=document.createElement('style');s.textContent=
'#ba-fr-host{position:fixed;left:0;right:0;top:max(10px,env(safe-area-inset-top));z-index:2147483000;display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none;font:500 14px/1.35 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}'+
'.ba-fr-card{pointer-events:auto;box-sizing:border-box;width:min(92vw,400px);padding:12px 14px;color:#e8eaf0;background:#1b202c;border:1px solid rgba(255,255,255,.16);border-radius:16px;box-shadow:0 18px 40px -10px rgba(0,0,0,.7);animation:bafr-in .3s cubic-bezier(.34,1.45,.5,1) both}'+
'.ba-fr-card b{font-weight:700}.ba-fr-card .t{margin:0 0 10px;color:#e8eaf0}.ba-fr-card .a{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}'+
'.ba-fr-b{min-height:44px;padding:0 16px;border-radius:12px;border:1px solid rgba(255,255,255,.15);background:#252b3a;color:#e8eaf0;font:600 14px Inter,system-ui,sans-serif;cursor:pointer}'+
'.ba-fr-b.p{border-color:transparent;color:#fff;background:linear-gradient(135deg,#6556f5,#7a4fef)}'+
'.ba-fr-b:focus-visible,#ba-fr-btn:focus-visible{outline:2px solid #8b7bff;outline-offset:2px}'+
'#ba-fr-btn{position:fixed;left:max(12px,env(safe-area-inset-left));bottom:max(12px,env(safe-area-inset-bottom));z-index:2147482000;min-height:44px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,.2);background:rgba(27,32,44,.92);color:#e8eaf0;font:600 14px Inter,system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 20px -6px rgba(0,0,0,.6);display:none}'+
'#ba-fr-pick{position:fixed;left:max(12px,env(safe-area-inset-left));bottom:max(64px,calc(env(safe-area-inset-bottom) + 56px));z-index:2147482500;width:min(92vw,340px);max-height:min(70vh,420px);display:none;flex-direction:column;color:#e8eaf0;background:#1b202c;border:1px solid rgba(255,255,255,.16);border-radius:16px;box-shadow:0 18px 40px -10px rgba(0,0,0,.7);font:500 14px/1.35 Inter,system-ui,sans-serif}'+
'#ba-fr-pick.on{display:flex}#ba-fr-pick h4{margin:0;padding:12px 14px;font:700 15px Inter,system-ui,sans-serif;border-bottom:1px solid rgba(255,255,255,.08)}'+
'#ba-fr-pick .l{overflow:auto;padding:6px 8px}#ba-fr-pick .r{display:flex;align-items:center;gap:10px;min-height:48px;padding:2px 6px}#ba-fr-pick .r span.n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'+
'#ba-fr-pick .d{width:9px;height:9px;border-radius:50%;background:#6b7586;flex:none}#ba-fr-pick .d.on{background:#5fd0a0}#ba-fr-pick .f{display:flex;gap:8px;padding:10px 12px;border-top:1px solid rgba(255,255,255,.08)}#ba-fr-pick .e{padding:14px;color:#9aa3b2}'+
'@keyframes bafr-in{from{transform:translateY(-14px) scale(.96);opacity:0}}@media(prefers-reduced-motion:reduce){.ba-fr-card{animation:none}}';
  document.head.appendChild(s)}
function ensureHost(){if(host&&host.isConnected)return host;injectCss();host=document.createElement('div');host.id='ba-fr-host';host.setAttribute('aria-live','polite');(document.body||document.documentElement).appendChild(host);return host}
function cue(){var p=prefs();if(p.vib&&navigator.vibrate&&(!navigator.userActivation||navigator.userActivation.hasBeenActive))try{navigator.vibrate([40,40,40])}catch(e){}
  if(p.sound)try{var A=window.AudioContext||window.webkitAudioContext,ac=window._baAc=window._baAc||new A(),o=ac.createOscillator(),g=ac.createGain();o.type='triangle';o.frequency.value=880;g.gain.setValueAtTime(.06,ac.currentTime);g.gain.exponentialRampToValueAtTime(.001,ac.currentTime+.18);o.connect(g);g.connect(ac.destination);o.start();o.stop(ac.currentTime+.2)}catch(e){}}
function card(parts,actions,ttl){
  var h=ensureHost(),c=document.createElement('div');c.className='ba-fr-card';c.setAttribute('role','alert');
  var t=document.createElement('p');t.className='t';parts.forEach(function(x){var e=typeof x==='string'?document.createTextNode(x):(function(){var b=document.createElement('b');b.textContent=x.b;return b})();t.appendChild(e)});c.appendChild(t);
  var a=document.createElement('div');a.className='a';
  function close(){clearTimeout(tm);c.remove()}
  actions.forEach(function(x){var b=document.createElement('button');b.type='button';b.className='ba-fr-b'+(x.p?' p':'');b.textContent=x.l;b.onclick=function(){close();x.f&&x.f()};a.appendChild(b)});
  c.appendChild(a);h.appendChild(c);var tm=setTimeout(close,ttl||20000);return close}
function toastMsg(s){card([s],[{l:'OK'}],3500)}
function showInvite(inv){cue();card([{b:inv.from.name},' invited you to play ',{b:inv.gameName}],[{l:'Later'},{l:'Join',p:1,f:function(){location.href=inv.url}}],30000)}
var reqClose={};
function dropReq(id){if(reqClose[id]){reqClose[id]();delete reqClose[id]}}
function showRequest(f){cue();reqClose[f.id]=card([{b:f.name},' wants to be your friend'],[{l:'Decline',f:function(){decline(f.id)}},{l:'Accept',p:1,f:function(){accept(f.id)}}],45000)}
var btn,pick;
function updateBtn(){
  if(CFG.hub||CFG.noButton||!document.body)return;
  if(!btn){injectCss();btn=document.createElement('button');btn.id='ba-fr-btn';btn.type='button';btn.innerHTML='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin-right:8px"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>Invite';btn.onclick=openInvite;document.body.appendChild(btn)}
  btn.style.display=room?'inline-flex':'none';btn.style.alignItems='center';
  if(!room&&pick)pick.classList.remove('on');
}
function openInvite(){
  injectCss();if(!pick){pick=document.createElement('div');pick.id='ba-fr-pick';pick.setAttribute('role','dialog');pick.setAttribute('aria-label','Invite friends');document.body.appendChild(pick)}
  if(pick.classList.contains('on')){pick.classList.remove('on');return}
  renderPick();pick.classList.add('on');
}
function renderPick(){
  if(!pick)return;pick.textContent='';
  var h=document.createElement('h4');h.textContent='Invite friends';pick.appendChild(h);
  var l=document.createElement('div');l.className='l';pick.appendChild(l);
  var list=friends.filter(function(f){return !f.pending});
  if(!list.length){var e=document.createElement('div');e.className='e';e.textContent='No friends yet. Add friends from the Blob Arcade hub.';l.appendChild(e)}
  list.sort(function(a,b){return presence(b.id).online-presence(a.id).online});
  list.forEach(function(f){
    var on=presence(f.id).online,r=document.createElement('div');r.className='r';
    var d=document.createElement('i');d.className='d'+(on?' on':'');r.appendChild(d);
    var n=document.createElement('span');n.className='n';n.textContent=f.name+(on?'':' (offline)');r.appendChild(n);
    if(on){var b=document.createElement('button');b.className='ba-fr-b p';b.textContent='Invite';b.onclick=function(){b.disabled=true;b.textContent='Sending';invite(f.id,{game:gameId()||'',gameName:CFG.gameName||document.title,code:room}).then(function(ok){b.textContent=ok?'Sent':'Failed';b.disabled=false;setTimeout(function(){b.textContent='Invite'},2000)})};r.appendChild(b)}
    l.appendChild(r)});
  var ft=document.createElement('div');ft.className='f';
  var lk=document.createElement('button');lk.className='ba-fr-b';lk.textContent='Copy link';lk.onclick=function(){copy(linkFor(gameId()||'',room)).then(function(ok){lk.textContent=ok?'Copied':'Copy failed';setTimeout(function(){lk.textContent='Copy link'},1800)})};
  var sh=document.createElement('button');sh.className='ba-fr-b';sh.textContent='Share';sh.onclick=function(){share('Join my game on Blob Arcade',linkFor(gameId()||'',room))};
  var cl=document.createElement('button');cl.className='ba-fr-b';cl.textContent='Close';cl.onclick=function(){pick.classList.remove('on')};
  ft.appendChild(lk);ft.appendChild(sh);ft.appendChild(cl);pick.appendChild(ft);
}
on('change',function(){if(pick&&pick.classList.contains('on'))renderPick()});

/* ---------- boot ---------- */
function hashRoom(){var m=/^#([A-Za-z]{4})$/.exec(location.hash);return m?m[1]:null}
function init(){
  if(!CFG.hub&&hashRoom())setRoom(hashRoom());
  window.addEventListener('hashchange',function(){if(!CFG.hub){var r=hashRoom();if(r)setRoom(r)}});
  document.addEventListener('visibilitychange',function(){if(!document.hidden)pollSoon(300)});
  window.addEventListener('online',function(){if(!peer){attempt=0;clearTimeout(retryT);retryT=0;start()}});
  window.addEventListener('pagehide',function(){for(var k in conns){try{if(conns[k].open)conns[k].send({t:'bye',f:myId})}catch(e){}}});
  updateBtn();start();
}
window.BAFriends={
  version:1,id:myId,get code(){return fmt(myId)},get name(){return getName()},get state(){return state},get anonymous(){return anon},
  fmt:fmt,parseCode:parseCode,setName:function(n){n=clean(n);if(!n)return;var p=jget('ba_profile',{});if(!p||typeof p!=='object')p={};p.name=n;jset('ba_profile',p);broadcast();changed()},
  friends:function(){return friends.slice()},blockedIds:function(){return blocked.slice()},presence:presence,
  counts:function(){var o=0,r=0;friends.forEach(function(f){if(f.pending==='in')r++;else if(!f.pending&&presence(f.id).online)o++});return{online:o,requests:r,total:friends.length}},
  addFriend:addFriend,accept:accept,decline:decline,remove:function(id){remove(id)},block:block,
  unblock:function(id){var i=blocked.indexOf(id);if(i>=0){blocked.splice(i,1);jset('ba_blocked',blocked);changed()}},
  invite:invite,setRoom:setRoom,getRoom:function(){return room},linkFor:linkFor,addLink:addLink,copy:copy,share:share,
  openInvite:openInvite,refresh:function(){forcePoll=true;pollSoon(0)},on:on,toast:toastMsg
};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
