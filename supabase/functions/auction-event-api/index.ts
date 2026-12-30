// Single-event backend: validates roomless guest tokens and private host capability.
// Privileged database credentials never leave this function.
const headers = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type, apikey, authorization','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json','Cache-Control':'no-store'};
const reply = (data: unknown,status=200) => new Response(JSON.stringify(data),{status,headers});
const actions=new Set(['host_state','open','start','stop','join','state','bid']);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async(req:Request)=>{
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({error:'POST required'},405);
 try{
  const raw=await req.text();if(raw.length>4096)return reply({error:'Request too large'},413);
  let x;try{x=JSON.parse(raw)}catch{return reply({error:'Invalid request'},400)}
  if(!x||!actions.has(x.action)||typeof x.token!=='string'||! /^[a-f0-9]{64}$/.test(x.token))return reply({error:'Invalid session or action'},400);
  if(['state','bid'].includes(x.action)&&(typeof x.event_id!=='string'||!uuid.test(x.event_id)))return reply({error:'Invalid game session'},400);
  if(x.action==='join'&&(typeof x.name!=='string'||!x.name.trim()||x.name.trim().length>24))return reply({error:'Enter a name of 1–24 characters'},400);
  if(x.action==='bid'&&(!Number.isInteger(x.amount)||x.amount<25||x.amount>1000||!Number.isInteger(x.lot)||x.lot<1||x.lot>32))return reply({error:'Invalid bid'},400);
  if(x.action==='open'&&![12,18,24,32].includes(x.rounds))return reply({error:'Invalid lot count'},400);
  const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(!url||!key)return reply({error:'Backend not configured'},503);
  const payload={p_action:x.action,p_token:x.token,p_event:['state','bid'].includes(x.action)?x.event_id:null,p_name:x.action==='join'?x.name.trim():null,p_amount:x.action==='bid'?x.amount:null,p_lot:x.action==='bid'?x.lot:null,p_rounds:x.action==='open'?x.rounds:24};
  const r=await fetch(url+'/rest/v1/rpc/auction_event_command_v2',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(payload)});
  const data=await r.json();
  if(!r.ok){if(data?.code==='P0001')return reply({error:data.message},409);console.error('Game RPC failed',r.status,data?.code);return reply({error:'Game server error. Please retry.'},500)}
  return reply(data);
 }catch(e){console.error('Game request error',e instanceof Error?e.name:'unknown');return reply({error:'Connection interrupted. Please retry.'},500)}
});
