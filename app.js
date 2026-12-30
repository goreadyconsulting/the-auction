'use strict';
const API = 'https://agcmyvzfjersvwoqwkkc.supabase.co/functions/v1/auction-game-api';
const PUBLIC_KEY = 'sb_publishable_d8fd_YY_Aewl3wyp7pE-Qg_prvNRYvv';
const STORAGE_KEY = 'the-auction:session:v1';
const app = document.getElementById('app');
const header = document.getElementById('header-actions');
const toast = document.getElementById('toast');
const fmt = n => Number(n || 0).toLocaleString('en-IN');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const signed = n => (n >= 0 ? '+' : '−') + fmt(Math.abs(n));
const codePattern = /^[A-F0-9]{6}$/i;
let session = null, state = null, busy = false, pollTimer, toastTimer, offset = 0, connection = 'connecting', pendingToken, stopped = false;
let linkCode = new URLSearchParams(location.search).get('join') || '';
if (!codePattern.test(linkCode)) linkCode = '';
try {
  session = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
  if (session && (!session.token || !session.room_id || !/^[a-f0-9]{64}$/.test(session.token))) session=null;
} catch { session = null; }
function newToken() { return Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2,'0')).join(''); }
function notify(msg, error = false) {
  clearTimeout(toastTimer); toast.textContent = msg; toast.className = 'show' + (error ? ' error' : '');
  toastTimer = setTimeout(() => { toast.className = ''; }, 3400);
}
function saveSession(value) {
  session = value;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); }
  catch { notify('This browser cannot save your session; keep the tab open.',true); }
}
function roomLink() {
  const url = new URL(location.href); url.search = ''; url.hash = ''; url.searchParams.set('join', state.code); return url.href;
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); notify('Copied to clipboard'); }
  catch { const field = document.createElement('textarea'); field.value = text; field.setAttribute('readonly',''); field.style.position='fixed'; field.style.opacity='0'; document.body.append(field); field.select(); const ok=document.execCommand('copy'); field.remove(); notify(ok?'Copied to clipboard':'Copy unavailable on this browser',!ok); }
}
async function request(payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(API, {method:'POST',headers:{'Content-Type':'application/json',apikey:PUBLIC_KEY},body:JSON.stringify(payload),signal:controller.signal});
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.room_id) {
      const err = new Error(data?.error || data?.message || 'Could not reach the auction. Try again.'); err.status=res.status; throw err;
    }
    return data;
  } finally { clearTimeout(timeout); }
}
function accept(next) {
  if (!next || (state && (next.room_id!==state.room_id || next.revision<state.revision))) return;
  offset = Date.parse(next.server_time) - Date.now();
  const redraw = !state || next.revision !== state.revision || next.status!==state.status || next.role!==state.role;
  state = next; connection='online';
  if (redraw) render(); else { renderConnection(); tick(); }
}
function renderConnection() {
  const el=document.getElementById('connection-state');
  if(!el)return;
  el.innerHTML = '<span class="dot '+(connection==='online'?'':connection==='retrying'?'bad':'warn')+'"></span><span class="conn-text">'+(connection==='online'?'Connected':connection==='retrying'?'Reconnecting':'Connecting')+'</span>';
}
function renderHeader() {
  header.innerHTML = session ? '<div class="header-actions"><span class="connection" id="connection-state"></span><button class="btn small ghost" data-action="exit" '+(busy?'disabled':'')+'>Exit</button></div>' : '';
  renderConnection();
}
function tick() {
  if(!state || state.status!=='bidding') return;
  const ms=Math.max(0,Date.parse(state.ends_at)-Date.now()-offset),seconds=Math.ceil(ms/1000);
  const timer=document.getElementById('timer');const fill=document.getElementById('time-fill');
  if(timer){timer.textContent=String(seconds).padStart(2,'0')+'s';timer.classList.toggle('urgent',seconds<=5)}
  if(fill){fill.style.width=Math.min(100,ms/(state.seconds_per_round*1000)*100)+'%';fill.classList.toggle('urgent',seconds<=5)}
  if(seconds===0)document.querySelectorAll('[data-bid]').forEach(b=>b.disabled=true);
}
function button(label,action,kind='primary',disabled=false,extra='') {
  return '<button type="button" class="btn '+kind+' '+extra+'" data-action="'+esc(action)+'"'+(disabled?' disabled':'')+'>'+esc(label)+'</button>';
}
function renderHome() {
  app.innerHTML = '<div class="landing"><div class="hero"><div class="eyebrow">A live party game</div><h1>Going once.<br>Going twice.</h1><p>Bid on mysterious treasures, trust your instincts and turn 1,000 coins into the biggest fortune in the room.</p></div><div class="landing-grid"><section class="card"><h2>Join an auction</h2><p>Use the code from your auctioneer.</p><form id="join-form"><div class="field"><label for="room-code">Room code</label><input id="room-code" class="room-input" name="code" placeholder="A1B2C3" maxlength="6" value="'+esc(linkCode.toUpperCase())+'" autocomplete="off" spellcheck="false" required pattern="[A-Fa-f0-9]{6}"></div><div class="field"><label for="player-name">Your name</label><input id="player-name" name="name" placeholder="Enter your name" maxlength="24" autocomplete="nickname" required></div><button class="btn primary full" type="submit">Join game</button></form></section><section class="card"><h2>Host an auction</h2><p>Run the game on a shared screen. Up to 50 bidders.</p><form id="host-form"><div class="fieldrow"><div class="field"><label for="rounds">Lots to sell</label><select name="rounds" id="rounds"><option value="12">12 lots</option><option value="18" selected>18 lots</option><option value="24">24 lots</option></select></div><div class="field"><label for="seconds">Time per lot</label><select name="seconds" id="seconds"><option value="20">20 seconds</option><option value="30" selected>30 seconds</option><option value="45">45 seconds</option></select></div></div><button class="btn secondary full" type="submit">Create room</button></form><p class="caption" style="margin:16px 0 0">The host controls the auction. Players use their own phones.</p></section></div><div class="rules"><div class="rule"><strong>1,000 coins</strong>Everyone starts with the same budget.</div><div class="rule"><strong>Bid smart</strong>Read clues. The real value is revealed after each lot.</div><div class="rule"><strong>Build a fortune</strong>Cash left + item values = your final score.</div></div></div>';
}
function roomHead(title) {
  return '<div class="room-head"><div><div class="eyebrow">'+(state.role==='host'?'Auctioneer':'Bidder')+'</div><h1>'+esc(title)+'</h1></div><div class="share"><span class="room-code">'+esc(state.code)+'</span>'+button('Copy invite','copy-link','ghost',false,'small')+'</div></div>';
}
function renderLobby() {
  const h=state.role==='host';
  app.innerHTML=roomHead(h?'Waiting for bidders':'You’re in, '+state.me.name)+
    '<div class="lobby-grid"><section class="card"><div class="eyebrow">Room code</div><div class="code-display">'+esc(state.code)+'</div><p>Share the invite link or let players enter this code on their phones.</p><div class="lobby-actions">'+button('Copy invite link','copy-link','secondary')+(h?button('Start auction','start','primary',busy||state.player_count===0):'<div class="status-box">Waiting for the auctioneer to begin.</div>')+'</div><p class="caption" style="margin:15px 0 0">'+state.round_count+' lots · '+state.seconds_per_round+' seconds per lot · 1,000 coins per player</p></section><section class="card"><div class="eyebrow">Bidders in the room</div><div class="big-count">'+state.player_count+'<span class="caption"> / 50</span></div><div class="caption">Players can join until the auction starts.</div><div class="chip-grid">'+(state.players.length?state.players.map(p=>'<div class="chip"><div class="avatar">'+esc(p.name.trim().slice(0,1).toUpperCase())+'</div><span title="'+esc(p.name)+'">'+esc(p.name)+(p.id===state.me?.id?' (you)':'')+'</span></div>').join(''):'<div class="empty">Waiting for the first bidder.</div>')+'</div></section></div>';
}
function rankRows(limit=50) {
  return state.players.slice(0,limit).map((p,i,a)=>{const rank=a.findIndex(x=>x.score===p.score)+1;return '<li class="rank-row '+(p.id===state.me?.id?'self':'')+'"><span class="rank-num">'+rank+'.</span><span class="rank-name" title="'+esc(p.name)+'">'+esc(p.name)+(p.id===state.me?.id?' (you)':'')+'</span><span class="score">'+fmt(p.score)+'</span></li>'}).join('');
}
function resultsRows(results) {
  if(!results.length)return '<div class="empty">No lots revealed yet.</div>';
  return results.map(r=>'<div class="result-row"><div style="min-width:0"><div class="result-title" title="'+esc(r.title)+'">'+esc(r.title)+'</div><p>'+esc(r.winner||'Unsold')+' · Value '+fmt(r.value)+(r.winner?' · Paid '+fmt(r.paid):'')+'</p></div>'+(r.winner?'<span class="'+(r.value-r.paid>=0?'gain':'loss')+'">'+signed(r.value-r.paid)+'</span>':'<span class="caption">—</span>')+'</div>').join('');
}
function wallet() {
  if(!state.me)return '';
  return '<div class="wallet"><div class="wallet-block"><span>Available coins</span><strong>'+fmt(state.me.cash)+'</strong></div><div class="wallet-block"><span>Item value</span><strong>'+fmt(state.me.assets)+'</strong></div></div>';
}
function sidebar() {
  const mine=state.results.filter(r=>r.winner_id===state.me?.id);
  return '<aside class="sidebar">'+(state.me?'<section class="card"><div class="side-head"><h2>Your collection</h2><span class="caption">'+mine.length+' won · '+fmt(state.me.assets)+' coins</span></div><div class="results">'+resultsRows(mine)+'</div></section>':'')+'<section class="card"><div class="side-head"><h2>Leaderboard</h2><span class="caption">'+state.player_count+' players</span></div><ol class="ranking">'+rankRows()+'</ol></section><section class="card"><div class="side-head"><h2>Recent lots</h2></div><div class="results">'+resultsRows(state.results)+'</div></section></aside>';
}
function renderBidding() {
  const leader=state.players.find(p=>p.id===state.high_player);
  const leading=state.me&&state.high_player===state.me.id;
  const canBid=state.me&&!leading&&!busy&&Date.parse(state.ends_at)>Date.now()+offset;
  let bidActions;
  if(state.role==='host')bidActions='<div class="actions"><div class="status-box">The lot closes automatically when the timer expires. Bids in the final five seconds may extend it briefly.</div></div>';
  else {
    let message=leading?'You are the highest bidder.':state.me.cash<state.minimum_bid?'Not enough coins for the next bid.':'Bid only what you think this item is worth.';
    const opts=[state.minimum_bid,state.minimum_bid+50,state.minimum_bid+100];
    bidActions='<div class="actions"><div class="status-box '+(leading?'good':'')+'">'+message+'</div><div class="bid-options">'+opts.map((n,i)=>'<button type="button" class="btn '+(i===0?'primary':'secondary')+'" data-bid="'+n+'" '+(!canBid||n>state.me.cash?'disabled':'')+'><small>'+(i===0?'MINIMUM BID':'RAISE BID')+'</small>'+fmt(n)+'</button>').join('')+'</div></div>';
  }
  return '<section class="card lot-card"><div class="lot-top"><div><div class="eyebrow">Now selling</div><div class="lot-count">Lot '+state.lot_no+' of '+state.round_count+'</div></div><div class="timer-area"><span class="caption">Closes in</span><span id="timer" class="timer">--s</span></div></div><div class="time-track"><div id="time-fill" class="time-fill"></div></div>'+lotContent()+'<div class="bid-display"><div><div class="caption">'+(state.high_bid?'Current bid':'Starting bid')+'</div><div class="bid-num">'+fmt(state.high_bid||50)+'</div><div class="caption">coins</div></div><div><div class="caption">Highest bidder</div><div class="leading">'+(leader?'<span class="'+(leading?'positive':'')+'">'+esc(leading?'You':leader.name)+'</span>':'No bids yet')+'</div></div></div>'+bidActions+'</section>';
}
function lotContent() {return '<div class="lot-main"><span class="lot-category">'+esc(state.lot.category)+'</span><h2>'+esc(state.lot.title)+'</h2><p>'+esc(state.lot.clue)+'</p></div>';}
function renderReveal() {
  const r=state.results.find(r=>r.lot_no===state.lot_no);
  const mine=r.winner_id===state.me?.id && !!state.me;
  const gain=r.value-r.paid;
  return '<section class="card lot-card"><div class="lot-top"><div><div class="eyebrow">Lot '+state.lot_no+' of '+state.round_count+'</div><div class="lot-count">Value revealed</div></div><span class="lot-category">'+(r.winner?'Sold':'Unsold')+'</span></div>'+lotContent()+'<div class="reveal-main"><div class="win-banner">'+(mine?'You won the lot':r.winner?'Sold to':'No winning bid')+'</div><div class="reveal-winner">'+esc(mine?'Congratulations, '+state.me.name:r.winner||'Passed over')+'</div><div class="reveal-values"><div class="wallet-block"><span>Real value</span><strong style="color:var(--gold)">'+fmt(r.value)+'</strong></div><div class="wallet-block"><span>Paid</span><strong>'+fmt(r.paid)+'</strong></div><div class="wallet-block"><span>Profit / loss</span><strong class="'+(gain>=0?'gain':'loss')+'">'+(r.winner?signed(gain):'—')+'</strong></div></div>'+(state.role==='host'?button(state.lot_no===state.round_count?'Reveal final results':'Open next lot','next','primary',busy,'full')+'<div style="margin-top:10px">'+button('End auction early','finish','ghost',busy,'full')+'</div>':'<div class="status-box">Waiting for the auctioneer to continue.</div>')+'</div></section>';
}
function renderGame() {
  const isHost=state.role==='host';
  app.innerHTML=roomHead(isHost?'Auction floor':state.me.name)+(!isHost?'<div class="wallet" style="margin-bottom:16px"><div class="wallet-block"><span>Your coins</span><strong>'+fmt(state.me.cash)+'</strong></div><div class="wallet-block"><span>Current fortune</span><strong>'+fmt(state.me.score)+'</strong></div></div>':'')+'<div class="game-grid">'+(state.status==='bidding'?renderBidding():renderReveal())+sidebar()+'</div>';
}
function renderFinished() {
  const winners=state.players.filter(p=>p.score===state.players[0]?.score);
  const title=winners.length===1?winners[0].name:winners.length?winners.map(p=>p.name).join(' & '):'No bidders';
  const myRank=state.me?state.players.findIndex(p=>p.score===state.me.score)+1:0;
  const rows=state.players.map(p=>'<tr class="'+(p.id===state.me?.id?'self':'')+'"><td>'+(state.players.findIndex(x=>x.score===p.score)+1)+'</td><td>'+esc(p.name)+(p.id===state.me?.id?' (you)':'')+'</td><td>'+fmt(p.cash)+'</td><td>'+fmt(p.assets)+'</td><td><strong>'+fmt(p.score)+'</strong></td></tr>').join('');
  app.innerHTML=roomHead('Auction complete')+'<section class="final-hero"><div class="eyebrow">'+(winners.length>1?'Joint winners':'Winner')+'</div><h1>'+esc(title)+'</h1><div class="winner-score">'+fmt(winners[0]?.score)+' coins</div>'+(state.me?'<p>Your rank: #'+myRank+' of '+state.player_count+' · Fortune '+fmt(state.me.score)+'</p>':'')+'</section><div class="final-grid"><section class="card"><div class="side-head"><h2>Final standings</h2></div><div style="overflow-x:auto"><table class="final-table"><thead><tr><th>Rank</th><th>Player</th><th>Cash</th><th>Assets</th><th>Total</th></tr></thead><tbody>'+rows+'</tbody></table></div></section><section class="card"><div class="side-head"><h2>All revealed lots</h2></div><div class="results" style="max-height:500px">'+resultsRows(state.results)+'</div></section></div>';
}
function render() {
  renderHeader();
  if(!session){renderHome();return;}
  if(!state){app.innerHTML='<div class="loading">Reconnecting to your auction…</div>';return;}
  if(state.status==='lobby')renderLobby();
  else if(state.status==='finished')renderFinished();
  else renderGame();
  tick();
}
function schedulePoll(ms) {clearTimeout(pollTimer);if(session&&!stopped)pollTimer=setTimeout(poll,ms);}
async function poll() {
  if(!session||stopped)return;
  const current=session;
  try {
    const s=await request({action:'state',room_id:current.room_id,token:current.token});
    if(session!==current)return;
    accept(s);
    schedulePoll(document.hidden?5000:state.status==='bidding'?1000:state.status==='finished'?10000:1700);
  } catch(err) {
    if(session!==current)return;
    connection='retrying';renderConnection();
    if(err.status===409 && /expired|not a member|session/i.test(err.message)){
      stopped=true;app.innerHTML='<section class="card session-error"><h2>Room unavailable</h2><p>'+esc(err.message)+'</p>'+button('Return home','exit','primary')+'</section>';return;
    }
    if(!state)app.innerHTML='<section class="card session-error"><h2>Reconnecting…</h2><p>Check your internet connection. We’ll keep trying.</p>'+button('Return home','exit','ghost')+'</section>';
    schedulePoll(3000);
  }
}
async function enter(action, form) {
  if(busy)return;
  busy=true;const submit=form.querySelector('button[type="submit"]');submit.disabled=true;const old=submit.textContent;submit.textContent='Connecting…';
  if(!pendingToken)pendingToken=newToken();
  try {
    const f=new FormData(form), token=pendingToken;
    const payload=action==='create'?{action,token,rounds:Number(f.get('rounds')),seconds:Number(f.get('seconds'))}:{action,token,code:String(f.get('code')).trim().toUpperCase(),name:String(f.get('name')).trim()};
    const s=await request(payload);
    saveSession({token,room_id:s.room_id,code:s.code,role:s.role});pendingToken=null;stopped=false;state=null;busy=false;
    const url=new URL(location.href);url.search='';url.hash='';history.replaceState(null,'',url);
    accept(s);schedulePoll(1000);
  } catch(e){notify(e.message||'Could not connect',true);busy=false;submit.disabled=false;submit.textContent=old;}
}
async function perform(action, extra={}) {
  if(busy || !session)return;
  busy=true;render();
  const current=session;
  try{
    const s=await request({action,room_id:current.room_id,token:current.token,...extra});
    if(session!==current)return;
    busy=false;accept(s);render();
    if(action==='bid')notify('Bid placed: '+fmt(extra.amount)+' coins');
    if(action==='next'||action==='start')scrollTo({top:0,behavior:'smooth'});
  }catch(e){busy=false;notify(e.message||'Action failed',true);render();schedulePoll(200);}
}
function exitRoom() {
  if(busy)return;
  if(state&&state.status!=='finished'&&!confirm('Exit this device? Your current session will be forgotten and you cannot recover the same player or host access.'))return;
  stopped=true;clearTimeout(pollTimer);session=null;state=null;pendingToken=null;try{localStorage.removeItem(STORAGE_KEY)}catch{}
  const url=new URL(location.href);url.search='';url.hash='';history.replaceState(null,'',url);linkCode='';render();
}
app.addEventListener('submit', e=>{e.preventDefault();if(e.target.id==='join-form')enter('join',e.target);if(e.target.id==='host-form')enter('create',e.target)});
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||b.disabled)return;
  if(b.dataset.bid&&state?.status==='bidding'){perform('bid',{amount:Number(b.dataset.bid),lot:state.lot_no});return}
  const a=b.dataset.action;
  if(a==='copy-link'&&state)copyText(roomLink());
  if(a==='exit')exitRoom();
  if(a==='start'||a==='next')perform(a);
  if(a==='finish'&&confirm('End the auction and show final standings?'))perform(a);
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&session&&!stopped)schedulePoll(100)});
window.addEventListener('online',()=>{if(session&&!stopped)schedulePoll(100)});
setInterval(tick,250);
render();if(session)schedulePoll(0);
