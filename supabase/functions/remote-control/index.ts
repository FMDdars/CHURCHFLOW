import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const origin=Deno.env.get("CHURCHFLOW_SITE_ORIGIN")||"https://fmddars.github.io";
const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,x-client-info,apikey,content-type","Access-Control-Allow-Methods":"POST,OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const hash=async(v:string)=>{const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("")};
const randomHex=(n:number)=>[...crypto.getRandomValues(new Uint8Array(n))].map(x=>x.toString(16).padStart(2,"0")).join("");
const uuid=(v:unknown)=>/^[a-f0-9-]{36}$/i.test(String(v||""));
const active=(e:any)=>e?.status==="active"&&(!e.expires_at||new Date(e.expires_at).getTime()>Date.now());
const allCommands=new Set(["previous","next","go-live","blackout","clear","select","service-add","service-reorder","settings"]);
const operatorCommands=new Set(["previous","next","go-live","clear","select"]);
const pastorCommands=new Set(["previous","next","go-live","blackout","clear","select"]);
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed."},405);
 const auth=req.headers.get("Authorization"),url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY")||Deno.env.get("SUPABASE_PUBLISHABLE_KEY"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||Deno.env.get("SUPABASE_SECRET_KEY");
 if(!auth||!url||!anon||!secret)return reply({error:"Sign in to ChurchFlow Pro first."},401);
 const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false}});
 const {data:authData,error:authError}=await userClient.auth.getUser();
 const authenticatedUserId: string = authData?.user?.id || "";
 if(authError||!authenticatedUserId)return reply({error:"Your account session could not be verified."},401);
 let body:any;try{body=await req.json()}catch{return reply({error:"Invalid request."},400)}
 const admin=createClient(url,secret,{auth:{persistSession:false}}),action=String(body.action||"");
 async function member(teamId:string){
  const {data,error}=await admin.from("church_team_memberships").select("team_id,role,status,church_teams(owner_user_id)").eq("team_id",teamId).eq("user_id",authenticatedUserId).eq("status","active").maybeSingle();
  if(error)throw new Error("Could not verify team membership.");
  const t=Array.isArray(data?.church_teams)?data.church_teams[0]:data?.church_teams;
  return data&&t?.owner_user_id?{...data,ownerId:t.owner_user_id}:null;
 }
 async function subscription(ownerId:string){
  const {data,error}=await admin.from("pro_entitlements").select("status,expires_at").eq("user_id",ownerId).maybeSingle();
  if(error)throw new Error("Could not verify the team's Pro subscription.");
  return active(data);
 }
 try{
  if(action==="host-create"){
   const deviceId=String(body.deviceId||"");if(!uuid(deviceId))return reply({error:"Invalid host device."},400);
   const {data:d,error}=await admin.from("pro_device_activations").select("status,team_id").eq("user_id",authenticatedUserId).eq("device_id",deviceId).maybeSingle();
   if(error)return reply({error:"Could not verify device activation."},500);
   if(d?.status!=="active"||!d.team_id)return reply({error:"An activated Pro team computer is required."},403);
   const m=await member(d.team_id);if(!m||!["owner","admin"].includes(m.role))return reply({error:"Only a team owner or administrator can host remote control."},403);
   if(!await subscription(m.ownerId))return reply({error:"The team's Pro subscription is not active."},403);
   const hostToken=randomHex(32),pairingCode=randomHex(16),expiresAt=new Date(Date.now()+8*3600000).toISOString();
   await admin.from("church_remote_sessions").update({revoked_at:new Date().toISOString()}).eq("host_device_id",deviceId).is("revoked_at",null);
   const {data:s,error:insertError}=await admin.from("church_remote_sessions").insert({team_id:d.team_id,host_user_id:authenticatedUserId,host_device_id:deviceId,host_token_hash:await hash(hostToken),pairing_code_hash:await hash(pairingCode),expires_at:expiresAt}).select("id").single();
   if(insertError||!s)return reply({error:"Could not start remote session."},500);
   return reply({started:true,sessionId:s.id,hostToken,pairingCode,expiresAt});
  }
  if(action==="pair"){
   const code=String(body.pairingCode||"").toLowerCase();if(!/^[a-f0-9]{32}$/.test(code))return reply({error:"Invalid or expired pairing code."},400);
   const {data:s,error}=await admin.from("church_remote_sessions").select("id,team_id,expires_at,revoked_at,controller_user_id").eq("pairing_code_hash",await hash(code)).maybeSingle();
   if(error||!s||s.revoked_at||new Date(s.expires_at).getTime()<=Date.now())return reply({error:"Pairing code is invalid or expired."},404);
   const m=await member(s.team_id);if(!m||!["owner","admin","operator","pastor"].includes(m.role)||!await subscription(m.ownerId))return reply({error:"Active team membership and Pro subscription are required."},403);
   const {count}=await admin.from("church_remote_session_controllers").select("user_id",{count:"exact",head:true}).eq("session_id",s.id).is("revoked_at",null);
   if((count||0)>=10)return reply({error:"This session already has the maximum of ten connected operators."},409);
   const {error:pairError}=await admin.from("church_remote_session_controllers").upsert({session_id:s.id,user_id:authenticatedUserId,role:m.role,revoked_at:null},{onConflict:"session_id,user_id"});
   if(pairError)return reply({error:"Could not add this operator to the remote session."},409);
   return reply({paired:true,sessionId:s.id,role:m.role,permissions:m.role==="operator"?[...operatorCommands]:m.role==="pastor"?[...pastorCommands]:[...allCommands]});
  }
  if(action==="status"){
   const sessionId=String(body.sessionId||"");if(!uuid(sessionId))return reply({error:"Invalid remote session."},400);
   const {data:s,error}=await admin.from("church_remote_sessions").select("id,team_id,expires_at,revoked_at,last_seen_at").eq("id",sessionId).maybeSingle();
   if(error||!s||s.revoked_at||new Date(s.expires_at).getTime()<=Date.now())return reply({active:false,hostOnline:false},403);
   const {data:controller}=await admin.from("church_remote_session_controllers").select("user_id").eq("session_id",s.id).eq("user_id",authenticatedUserId).is("revoked_at",null).maybeSingle();
   const m=await member(s.team_id);if(!controller||!m||!await subscription(m.ownerId))return reply({active:false,hostOnline:false},403);
   const lastSeen=s.last_seen_at?new Date(s.last_seen_at).getTime():0;
   return reply({active:true,hostOnline:lastSeen>0&&Date.now()-lastSeen<6000,expiresAt:s.expires_at,lastSeenAt:s.last_seen_at});
  }
  if(action==="command"){
   const sessionId=String(body.sessionId||""),command=String(body.command||"");if(!uuid(sessionId)||!allCommands.has(command))return reply({error:"Unsupported command."},400);
   const {data:s,error}=await admin.from("church_remote_sessions").select("id,team_id,expires_at,revoked_at,controller_user_id").eq("id",sessionId).maybeSingle();
   if(error||!s||s.revoked_at||new Date(s.expires_at).getTime()<=Date.now()||s.controller_user_id!==authenticatedUserId)return reply({error:"Remote session is no longer active."},403);
   const m=await member(s.team_id);if(!m||!await subscription(m.ownerId))return reply({error:"Team access or Pro subscription is no longer active."},403);
   const {data:controller}=await admin.from("church_remote_session_controllers").select("role").eq("session_id",s.id).eq("user_id",authenticatedUserId).is("revoked_at",null).maybeSingle();
   if(!controller)return reply({error:"This account is not connected to the remote session."},403);
   if(m.role==="operator"&&!operatorCommands.has(command))return reply({error:"Your role cannot perform that action."},403);
   if(m.role==="pastor"&&!pastorCommands.has(command))return reply({error:"Pastor access does not include team settings or service administration."},403);
   const payload=body.payload&&typeof body.payload==="object"&&!Array.isArray(body.payload)?body.payload:{};
   if(JSON.stringify(payload).length>3000)return reply({error:"Command payload too large."},413);
   const {count:recentCount}=await admin.from("church_remote_commands").select("id",{count:"exact",head:true}).eq("session_id",s.id).eq("issued_by",authenticatedUserId).gt("issued_at",new Date(Date.now()-1000).toISOString());
   const {count:pendingCount}=await admin.from("church_remote_commands").select("id",{count:"exact",head:true}).eq("session_id",s.id).is("consumed_at",null).gt("expires_at",new Date().toISOString());
   if((recentCount||0)>=5||(pendingCount||0)>=20)return reply({error:"Remote controller is receiving commands too quickly. Wait a moment and try again."},429);
   const {error:insertError}=await admin.from("church_remote_commands").insert({session_id:s.id,issued_by:authenticatedUserId,command,payload,expires_at:new Date(Date.now()+30000).toISOString()});
   if(insertError)return reply({error:"Could not queue command."},500);
   return reply({accepted:true});
  }
  if(action==="host-poll"){
   const sessionId=String(body.sessionId||""),deviceId=String(body.deviceId||""),hostToken=String(body.hostToken||"");
   if(!uuid(sessionId)||!uuid(deviceId)||!/^[a-f0-9]{64}$/.test(hostToken))return reply({error:"Invalid host session."},400);
   const {data:s,error}=await admin.from("church_remote_sessions").select("id,team_id,host_device_id,host_token_hash,expires_at,revoked_at").eq("id",sessionId).eq("host_user_id",authenticatedUserId).maybeSingle();
   if(error||!s||s.host_device_id!==deviceId||s.revoked_at||new Date(s.expires_at).getTime()<=Date.now()||s.host_token_hash!==await hash(hostToken))return reply({active:false,commands:[]},403);
   const {data:activation,error:activationError}=await admin.from("pro_device_activations").select("status,team_id").eq("user_id",authenticatedUserId).eq("device_id",deviceId).maybeSingle();
   if(activationError||activation?.status!=="active"||activation.team_id!==s.team_id){await admin.from("church_remote_sessions").update({revoked_at:new Date().toISOString()}).eq("id",s.id);return reply({active:false,commands:[]},403);}
   const m=await member(s.team_id);if(!m||!await subscription(m.ownerId)){await admin.from("church_remote_sessions").update({revoked_at:new Date().toISOString()}).eq("id",s.id);return reply({active:false,commands:[]},403)}
   await admin.from("church_remote_sessions").update({last_seen_at:new Date().toISOString()}).eq("id",s.id);
   const {data:commands,error:cmdError}=await admin.from("church_remote_commands").select("id,command,payload,issued_at").eq("session_id",s.id).is("consumed_at",null).gt("expires_at",new Date().toISOString()).order("issued_at").limit(20);
   if(cmdError)return reply({error:"Could not retrieve remote commands."},500);
   const ids=(commands||[]).map((c:any)=>c.id);if(ids.length)await admin.from("church_remote_commands").update({consumed_at:new Date().toISOString()}).in("id",ids);
   return reply({active:true,commands:commands||[]});
  }
  if(action==="unpair"){
   const sessionId=String(body.sessionId||"");if(!uuid(sessionId))return reply({error:"Invalid session."},400);
   const {data:removed,error:removeError}=await admin.from("church_remote_session_controllers").update({revoked_at:new Date().toISOString()}).eq("session_id",sessionId).eq("user_id",authenticatedUserId).is("revoked_at",null).select("user_id").maybeSingle();
   if(removeError||!removed)return reply({error:"This device is not paired to the remote session."},404);
   return reply({unpaired:true});
  }
  if(action==="revoke"){
   const sessionId=String(body.sessionId||"");if(!uuid(sessionId))return reply({error:"Invalid session."},400);
   const {data:s,error}=await admin.from("church_remote_sessions").select("id,team_id,host_user_id,controller_user_id,revoked_at").eq("id",sessionId).maybeSingle();
   if(error||!s||s.revoked_at)return reply({error:"Session not found."},404);
   const m=await member(s.team_id);if(authenticatedUserId===s.host_user_id||(m&&["owner","admin"].includes(m.role))){
    await admin.from("church_remote_sessions").update({revoked_at:new Date().toISOString(),pairing_code_hash:null}).eq("id",s.id);
    await admin.from("church_remote_commands").delete().eq("session_id",s.id);
    return reply({revoked:true,sessionEnded:true});
   }
   const {data:removed,error:removeError}=await admin.from("church_remote_session_controllers").update({revoked_at:new Date().toISOString()}).eq("session_id",s.id).eq("user_id",authenticatedUserId).is("revoked_at",null).select("user_id").maybeSingle();
   if(removeError||!removed)return reply({error:"You cannot revoke this session."},403);
   return reply({revoked:true,sessionEnded:false});
  }
  return reply({error:"Unsupported action."},400);
 }catch(error){return reply({error:error instanceof Error?error.message:"Remote-control request failed."},500)}
});
