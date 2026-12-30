// No user accounts: 256-bit per-device room tokens authenticate game actions.
// This backend forwards ONLY the validated game command to one service-only RPC.
const headers = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type, apikey, authorization','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json','Cache-Control':'no-store'};
const reply = (data: unknown, status=200) => new Response(JSON.stringify(data),{status,headers});
const allowed = new Set(['create','join','state','start','bid','next','finish']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async (req: Request) => {
  if(req.method==='OPTIONS') return new Response(null,{status:204,headers});
  if(req.method!=='POST') return reply({error:'POST required'},405);
  try {
    const raw=await req.text(); if(raw.length>4096) return reply({error:'Request too large'},413);
    let x; try{x=JSON.parse(raw)}catch{return reply({error:'Invalid request'},400)}
    if(!x || !allowed.has(x.action) || typeof x.token!=='string' || !/^[a-f0-9]{64}$/.test(x.token)) return reply({error:'Invalid session or action'},400);
    if(!['create','join'].includes(x.action) && (typeof x.room_id!=='string' || !uuid.test(x.room_id))) return reply({error:'Invalid room'},400);
    if(x.action==='join' && (typeof x.code!=='string'||! /^[A-F0-9]{6}$/i.test(x.code.trim())||typeof x.name!=='string'||x.name.trim().length<1||x.name.trim().length>24)) return reply({error:'Check your room code and name'},400);
    if(x.action==='bid' && (!Number.isInteger(x.amount)||x.amount<50||x.amount>1000||!Number.isInteger(x.lot)||x.lot<1||x.lot>24)) return reply({error:'Invalid bid'},400);
    if(x.action==='create' && (! [12,18,24].includes(x.rounds) || ! [20,30,45].includes(x.seconds))) return reply({error:'Invalid game settings'},400);
    const url=Deno.env.get('SUPABASE_URL');
    const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if(!url||!key) return reply({error:'Game backend not configured'},503);
    const payload={p_action:x.action,p_token:x.token,p_room:uuid.test(x.room_id||'')?x.room_id:null,p_code:x.action==='join'?x.code.trim():null,p_name:x.action==='join'?x.name.trim():null,p_amount:x.action==='bid'?x.amount:null,p_lot:x.action==='bid'?x.lot:null,p_rounds:x.action==='create'?x.rounds:18,p_seconds:x.action==='create'?x.seconds:30};
    const res=await fetch(`${url}/rest/v1/rpc/auction_game_command_v1`,{method:'POST',headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const result=await res.json();
    if(!res.ok) {
      // Only our intentional validation messages reach clients; internal errors remain private.
      if(result?.code==='P0001') return reply({error:result.message},409);
      console.error('Auction RPC failed',res.status,result?.code); return reply({error:'Game server error. Please retry.'},500);
    }
    return reply(result);
  } catch(err) { console.error('Auction request failed',err instanceof Error?err.name:'Unknown'); return reply({error:'Connection interrupted. Please retry.'},500); }
});
