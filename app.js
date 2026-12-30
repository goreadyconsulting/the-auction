'use strict';
const API='https://agcmyvzfjersvwoqwkkc.supabase.co/functions/v1/auction-event-api',KEY='sb_publishable_d8fd_YY_Aewl3wyp7pE-Qg_prvNRYvv';
const PLAYER_KEY='the-auction:event-player:v2',HOST_KEY='the-auction:event-host:v2';
const app=document.getElementById('app'),topActions=document.getElementById('top-actions'),toast=document.getElementById('toast');
const isHost=new URLSearchParams(location.search).get('host')==='1';
const fmt=n=>Number(n||0).toLocaleString('en-IN');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const valid=t=>typeof t==='string'&&/^[a-f0-9]{64}$/.test(t);
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
let hostToken=null,session=null,state=null,busy=false,connected=false,offset=0,pollTimer,toastTimer,pendingToken=null,lastPhase='',requestNo=0,acceptedNo=0,stopped=false;
function getStorage(k){try{return localStorage.getItem(k)}catch{return null}}
function writeStorage(k,v){try{localStorage.setItem(k,v)}catch{notify('Browser storage is unavailable. Keep this tab open.',true)}}
function removeStorage(k){try{localStorage.removeItem(k)}catch{}}
if(isHost){
 const hash=new URLSearchParams(location.hash.slice(1)).get('key');
 if(valid(hash)){hostToken=hash;writeStorage(HOST_KEY,hash);history.replaceState(null,'',location.pathname+location.search)}
 else {const k=getStorage(HOST_KEY);if(valid(k))hostToken=k;}
}else{
 try{let p=JSON.parse(getStorage(PLAYER_KEY)||'null');if(p&&valid(p.token)&&p.event_id)session=p}catch{}
}
function notify(msg,error=false){clearTimeout(toastTimer);toast.textContent=msg;toast.className='show'+(error?' error':'');toastTimer=setTimeout(()=>toast.className='',3400)}
function shareUrl(){let u=new URL(location.href);u.search='';u.hash='';return u.href}
async function copyPlayerLink(){try{await navigator.clipboard.writeText(shareUrl());notify('Player link copied')}catch{const field=document.createElement('textarea');field.value=shareUrl();field.style.position='fixed';field.style.opacity='0';document.body.append(field);field.select();const ok=document.execCommand('copy');field.remove();notify(ok?'Player link copied':'Copy the player URL manually',!ok)}}
const button=(label,action,kind='',disabled=false,extra='')=>'<button type="button" class="btn '+kind+' '+extra+'" data-action="'+esc(action)+'"'+(disabled?' disabled':'')+'>'+esc(label)+'</button>';
function art(i,title,extra=''){const n=Number(i);if(!Number.isInteger(n)||n<0||n>31)return '<div class="art"></div>';let cell=n%16,x=(cell%4)*100/3,y=Math.floor(cell/4)*100/3;return '<div class="art '+(n<16?'a':'b')+' '+extra+'" role="img" aria-label="'+esc(title)+'" style="--pos:'+x+'% '+y+'%"></div>'}
async function request(action,extra={},auth=null){
 const seq=++requestNo,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try {
  const res=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json',apikey:KEY},body:JSON.stringify({action,token:auth??(isHost?hostToken:session?.token),...extra}),signal:controller.signal});
  const data=await res.json().catch(()=>null);
  if(!res.ok||!data?.status){let e=new Error(data?.error||'Unable to connect to the auction. Try again.');e.status=res.status;throw e}
  return {data,seq};
 }finally{clearTimeout(timer)}
}
function afterResponse(result,force=false){
 if(result.seq<acceptedNo&&!force)return;
 const s=result.data;
 if(!force&&state?.event_id===s.event_id&&typeof state.revision==='number'&&s.revision<state.revision)return;
 acceptedNo=Math.max(acceptedNo,result.seq);let redraw=force||!state||s.status!==state.status||s.event_id!==state.event_id||s.revision!==state.revision;
 state=s;connected=true;offset=Date.parse(s.server_time)-Date.now();
 if(redraw)render();else {renderConnection();tick()}
}
function renderConnection(){let d=document.getElementById('conn');if(d)d.innerHTML='<span class="dot '+(connected?'':'off')+'"></span><span>'+(connected?'Live':'Reconnecting')+'</span>'}
function renderTop(){
 const c=(session||hostToken)?'<span class="connection" id="conn"></span>':'';
 topActions.innerHTML='<div class="top-actions">'+(state?.me?'<div class="balance"><span class="coin">C</span>'+fmt(state.me.cash)+'</div>':'')+c+(isHost&&hostToken?button('Sign out','host-home','ghost',false,'small'):'')+'</div>';renderConnection()
}
function renderJoin(){
 app.innerHTML='<div class="shell"><section class="hero"><div class="hero-art">'+art(0,'A toothbrush')+art(1,'The Taj Mahal')+art(31,'A UFO')+'</div><h1>Going once.<br>Going twice.</h1><p>The world’s most ridiculous auction.</p><form class="card join-card" id="join-form"><div class="field"><label for="name">Enter your name</label><input id="name" name="name" maxlength="24" autocomplete="nickname" placeholder="Your name" required></div><button type="submit" class="btn full">Join auction</button></form></section></div>';
}
function hostLogin(){app.innerHTML='<div class="shell"><section class="card hostpanel"><div class="eyebrow">Auctioneer access</div><h1>Host sign-in</h1><p>Use your private host link or enter the host key.</p><form id="host-login"><div class="field"><label for="host-key">Host key</label><input id="host-key" name="key" type="password" autocomplete="off" required></div><button class="btn full" type="submit">Open host dashboard</button></form></section></div>'}
function hostIdle(){app.innerHTML='<div class="shell"><section class="card hostpanel"><div class="eyebrow">Host dashboard</div><h1>Open the auction</h1><p>Players only need the public game link and their name. Start the countdown when everyone has joined.</p><form id="open-form"><div class="field"><label for="rounds">Number of properties</label><select id="rounds" name="rounds"><option value="12">12 lots</option><option value="18">18 lots</option><option value="24" selected>24 lots</option><option value="32">32 lots</option></select></div><button class="btn full" type="submit">Open lobby</button></form><div class="hostbar">'+button('Copy player link','copy','secondary')+button('Sign out','sign-out','ghost')+'</div></section></div>'}
function renderRules(){
 const waiting=state.status==='waiting';
 app.innerHTML='<div class="shell"><div class="pagehead"><div><div class="eyebrow">'+(isHost?'Host dashboard':'Welcome, '+esc(state.me?.name))+'</div><h1>Get ready to bid</h1></div><span class="caption">'+state.player_count+' players · '+state.round_count+' lots</span></div><div class="rules-layout"><section class="card rules-card"><div class="eyebrow">How to play</div><h1>Four simple rules.</h1><ol class="rule-list"><li><span>1</span><div>You start with <strong>1,000 coins</strong>.</div></li><li><span>2</span><div>Each item is auctioned for <strong>30 seconds</strong>. Highest bid wins.</div></li><li><span>3</span><div>Spend only the coins you have. Every winning bid buys one property.</div></li><li><span>4</span><div>Two leaderboards: <strong>most properties</strong> and <strong>most coins left</strong>.</div></li></ol></section><section class="card countdown"><div class="eyebrow">'+(waiting?'Waiting for players':'Auction starts in')+'</div><div id="countdown" class="count-big">'+(waiting?state.player_count:'15')+'</div><div class="count-sub">'+(waiting?'of 50 bidders joined':'SECONDS')+'</div>'+(waiting?'<p class="caption">The auctioneer will start the game when everyone is ready.</p>':'<p class="caption">Get your bidding fingers ready.</p>')+(isHost&&waiting?'<div class="hostbar" style="justify-content:center">'+button('Start 15-second countdown','start','',busy||state.player_count===0)+button('Copy player link','copy','secondary')+button('Close lobby','stop','danger',busy)+'</div>':'')+'<div class="people">'+state.players.map(p=>'<div class="person" title="'+esc(p.name)+'">'+esc(p.name)+(state.me?.id===p.id?' (you)':'')+'</div>').join('')+'</div></section></div></div>';
}
function ranking(field,title,all=false){
 const sorted=[...state.players].sort((a,b)=>b[field]-a[field]||a.name.localeCompare(b.name));
 const show=all?sorted:sorted.slice(0,10);
 return '<section class="card"><div class="side-head"><h2>'+esc(title)+'</h2><span class="caption">'+(field==='owned'?'Properties':'Coins')+'</span></div><div class="rank-list">'+(show.length?show.map(p=>'<div class="rank '+(p.id===state.me?.id?'me':'')+'"><span class="rank-no">'+(sorted.findIndex(q=>q[field]===p[field])+1)+'.</span><span class="rank-name" title="'+esc(p.name)+'">'+esc(p.name)+(p.id===state.me?.id?' (you)':'')+'</span><span class="rank-value">'+fmt(p[field])+'</span></div>').join(''):'<div class="empty">No bidders yet.</div>')+'</div></section>';
}
function myProperties(){return state.me?state.results.filter(r=>r.winner_id===state.me.id):[]}
function lotSection(animate){
 const sold=state.status==='sold',lot=state.lot,leader=state.players.find(p=>p.id===state.high_player),leading=!!state.me&&state.high_player===state.me.id;
 const result=state.results.find(r=>r.lot_no===state.lot_no);
 let stamp=sold?'<div class="sold-stamp '+(!result?.winner?'unsold':'')+'">'+(result?.winner?'SOLD':'UNSOLD')+'</div>':'';
 return '<section class="card lot-card"><div class="lot-header"><div><div class="eyebrow">'+(sold?'Hammer down':'Live auction')+'</div><div class="lot-number">Lot '+state.lot_no+' of '+state.round_count+'</div></div><div style="text-align:right"><div class="caption">'+(sold?'Next lot in':'Time left')+'</div><div id="timer" class="timer">--s</div></div></div><div class="timer-track"><div id="time-fill" class="timer-fill"></div></div><div class="lot-body"><div class="lot-art-wrap '+(animate?'enter':'')+'">'+art(lot.art,lot.title)+stamp+'</div><div><div class="eyebrow">Now selling</div><h2 class="lot-title">'+esc(lot.title)+'</h2><p class="lot-desc">'+esc(lot.description)+'</p></div></div>'+
 (sold?'<div class="sold-text"><div class="eyebrow">'+(result?.winner?'New owner':'No winning bid')+'</div><div class="sold-winner">'+(result?.winner_id&&result.winner_id===state.me?.id?'<span class="win">You won!</span>':esc(result?.winner||'Passed over'))+'</div><p>'+(result?.winner?'Sold for <strong>'+fmt(result.paid)+' coins</strong>.':'No one bought this property.')+' '+(state.lot_no===state.round_count?'Final results coming up.':'Next property is on the way.')+'</p></div>':
 '<div class="price"><div><div class="price-label">'+(state.high_bid?'Current highest bid':'Opening bid')+'</div><div class="price-value">'+fmt(state.high_bid||lot.opening)+'</div><span class="caption">coins</span></div><div><div class="price-label">Leading bidder</div><div class="leader '+(leading?'you':'')+'">'+esc(leading?'You':leader?.name||'No bids yet')+'</div></div></div>'+bidArea(leading))+'</section>';
}
function bidArea(leading){
 if(isHost)return '<div class="bid-area"><div class="status-line">Players place bids on their phones. This auction closes automatically.</div></div>';
 const can=!leading&&!busy&&Date.parse(state.phase_end)>Date.now()+offset;
 const min=state.minimum_bid,amounts=[min,min+50,min+100],message=leading?'You have the highest bid.':state.me.cash<min?'Not enough coins to bid.':'Pick your bid. Only the winner pays.';
 return '<div class="bid-area"><div class="status-line '+(leading?'good':'')+'">'+message+'</div><div class="bid-options">'+amounts.map((n,i)=>'<button type="button" class="btn '+(i?'secondary':'')+'" data-bid="'+n+'" '+(!can||n>state.me.cash?'disabled':'')+'><small>'+(i?'RAISE BID':'BID')+'</small>'+fmt(n)+'</button>').join('')+'</div></div>';
}
function renderAuction(animate){
 app.innerHTML='<div class="shell"><div class="pagehead"><div><div class="eyebrow">'+(isHost?'Auctioneer':'Your auction')+'</div><h1>'+esc(isHost?'The auction floor':state.me.name)+'</h1></div><span class="caption">'+state.player_count+' bidders'+(state.me?' · '+state.me.owned+' properties owned':'')+'</span></div>'+(isHost?'<div class="host-control"><span>Game advances automatically.</span>'+button('End game','stop','danger',busy,'small')+'</div>':'')+'<div class="auction-grid">'+lotSection(animate)+'<aside class="sidebar">'+ranking('owned','Most properties')+ranking('cash','Most coins left')+'</aside></div></div>';
}
function renderFinal(){
 const mine=myProperties();
 const bestOwned=Math.max(0,...state.players.map(p=>p.owned)),bestCash=Math.max(0,...state.players.map(p=>p.cash));
 const owners=state.players.filter(p=>p.owned===bestOwned).map(p=>p.name);
 const savers=state.players.filter(p=>p.cash===bestCash).map(p=>p.name);
 app.innerHTML='<div class="shell"><div class="final-head"><div class="eyebrow">Auction complete</div><h1>That’s a wrap.</h1>'+(state.me?'<div class="summary-row"><div class="summary-stat"><strong>'+state.me.owned+'</strong>Properties owned</div><div class="summary-stat"><strong>'+fmt(state.me.cash)+'</strong>Coins remaining</div></div>':'<p class="caption">'+state.player_count+' players · '+state.results.filter(r=>r.winner).length+' properties sold</p>')+'</div><div class="final-grid">'+ranking('owned','Most properties',true)+ranking('cash','Most coins left',true)+'</div>'+(state.me?'<section class="card final-collection"><div class="side-head"><h2>Your properties</h2>'+button('Export properties (CSV)','export','')+'</div>'+(mine.length?'<div class="property-grid">'+mine.map(r=>'<div class="property">'+art(r.art,r.title)+'<strong>'+esc(r.title)+'</strong><span class="caption">Paid '+fmt(r.paid)+' coins</span></div>').join('')+'</div>':'<p class="caption">No properties purchased this time. Your coin balance is still included in your export.</p>')+'<div class="hostbar">'+button('Join next auction','reset-player','ghost')+'</div></section>':'<section class="card final-collection"><div class="side-head"><h2>Host controls</h2>'+button('Open another auction','new-event','')+'</div><div class="hostbar">'+button('Copy player link','copy','secondary')+'</div></section>')+'</div>';
}
function render(){
 renderTop();
 if(isHost&&!hostToken){hostLogin();return}
 if(!isHost&&!session){renderJoin();return}
 if(!state){app.innerHTML='<div class="loading">Connecting to the auction…</div>';return}
 if(state.status==='idle'){hostIdle();return}
 const phase=state.event_id+':'+state.status+':'+state.lot_no,animate=phase!==lastPhase;lastPhase=phase;
 if(['waiting','rules'].includes(state.status))renderRules();
 else if(['bidding','sold'].includes(state.status))renderAuction(animate);
 else if(state.status==='finished')renderFinal();
 tick();
}
function tick(){
 if(!state?.phase_end)return;
 const ms=Math.max(0,Date.parse(state.phase_end)-Date.now()-offset),sec=Math.ceil(ms/1000);
 const cd=document.getElementById('countdown');if(cd&&state.status==='rules')cd.textContent=sec;
 const t=document.getElementById('timer');if(t){t.textContent=sec+'s';t.classList.toggle('urgent',sec<=5&&state.status==='bidding')}
 const fill=document.getElementById('time-fill');if(fill){fill.style.width=Math.min(100,ms/(state.status==='bidding'?30000:5000)*100)+'%';fill.classList.toggle('urgent',sec<=5&&state.status==='bidding')}
 if(sec===0)document.querySelectorAll('[data-bid]').forEach(b=>b.disabled=true)
}
function schedule(ms){clearTimeout(pollTimer);if(!stopped&&(isHost?hostToken:session))pollTimer=setTimeout(poll,ms)}
async function poll(){
 if(stopped||!(isHost?hostToken:session))return;if(busy){schedule(250);return}
 try{const r=await request(isHost?'host_state':'state',isHost?{}:{event_id:session.event_id});afterResponse(r);schedule(document.hidden?4000:state.status==='bidding'||state.status==='rules'||state.status==='sold'?850:state.status==='finished'?4000:1500)}
 catch(e){connected=false;renderConnection();if(e.status===409){
  if(isHost&&/host access/i.test(e.message)){hostToken=null;removeStorage(HOST_KEY);state=null;render();notify('Invalid host key',true);return}
  if(!isHost&&/not part|not open|session/i.test(e.message)){stopped=true;app.innerHTML='<div class="shell"><section class="card hostpanel"><h1>Auction unavailable</h1><p>'+esc(e.message)+'</p>'+button('Return to join','reset-player','')+'</section></div>';return}
 }if(!state)app.innerHTML='<div class="loading">Reconnecting…</div>';schedule(2500)}
}
async function join(form){
 if(busy)return;busy=true;const b=form.querySelector('button');b.disabled=true;b.textContent='Joining…';pendingToken??=token();
 try{const name=new FormData(form).get('name').trim();let r=await request('join',{name},pendingToken);session={token:pendingToken,event_id:r.data.event_id};writeStorage(PLAYER_KEY,JSON.stringify(session));pendingToken=null;state=null;stopped=false;busy=false;afterResponse(r,true);schedule(200)}
 catch(e){busy=false;b.disabled=false;b.textContent='Join auction';notify(e.message,true)}
}
async function authenticate(form){
 const k=String(new FormData(form).get('key')).trim().toLowerCase();if(!valid(k)){notify('Invalid host key',true);return}
 if(busy)return;busy=true;
 try{const r=await request('host_state',{},k);hostToken=k;writeStorage(HOST_KEY,k);busy=false;stopped=false;afterResponse(r,true);schedule(300)}
 catch(e){busy=false;notify(e.message,true)}
}
async function perform(action,extra={}){
 if(busy)return;busy=true;document.querySelectorAll('[data-bid],[data-action="start"],[data-action="stop"],#open-form button').forEach(b=>b.disabled=true);
 try{let r=await request(action,extra);busy=false;afterResponse(r,true);if(action==='bid')notify('Bid placed: '+fmt(extra.amount)+' coins');schedule(200)}
 catch(e){busy=false;notify(e.message,true);render();schedule(200)}
}
function resetPlayer(){
 clearTimeout(pollTimer);session=null;state=null;pendingToken=null;stopped=false;removeStorage(PLAYER_KEY);render()
}
function exportProperties(){
 if(!state?.me||state.status!=='finished')return;
 const items=myProperties();
 const clean=v=>{let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};
 const rows=[['Player','Lot','Property','Coins paid','Total properties','Coins remaining'],...(items.length?items.map(r=>[state.me.name,r.lot_no,r.title,r.paid,state.me.owned,state.me.cash]):[[state.me.name,'','',0,state.me.owned,state.me.cash]])];
 const blob=new Blob(['\uFEFF',rows.map(r=>r.map(clean).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='The_Auction_'+state.me.name.replace(/[^a-zA-Z0-9_-]+/g,'_').slice(0,25)+'_Properties.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);notify('Properties exported');
}
app.addEventListener('submit',e=>{e.preventDefault();if(e.target.id==='join-form')join(e.target);if(e.target.id==='host-login')authenticate(e.target);if(e.target.id==='open-form')perform('open',{rounds:Number(new FormData(e.target).get('rounds'))})});
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b||b.disabled)return;
 if(b.dataset.bid&&state?.status==='bidding'){perform('bid',{event_id:session.event_id,lot:state.lot_no,amount:Number(b.dataset.bid)});return}
 const a=b.dataset.action;
 if(a==='copy')copyPlayerLink();if(a==='start')perform('start');
 if(a==='stop'&&confirm('End this auction? All completed sales will be kept.'))perform('stop');
 if(a==='reset-player')resetPlayer();if(a==='export')exportProperties();
 if(a==='new-event'){clearTimeout(pollTimer);state={status:'idle',role:'host'};render();/* opening form sends authenticated open command */}
 if(a==='host-home'){if(confirm('Sign out of the host dashboard on this device?')){hostToken=null;state=null;clearTimeout(pollTimer);removeStorage(HOST_KEY);render()}}
 if(a==='sign-out'){hostToken=null;state=null;clearTimeout(pollTimer);removeStorage(HOST_KEY);render()}
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule(100)});
window.addEventListener('online',()=>schedule(100));
setInterval(tick,200);
render();schedule(0);
