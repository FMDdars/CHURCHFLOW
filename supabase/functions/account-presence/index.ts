import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const origin=Deno.env.get("CHURCHFLOW_SITE_ORIGIN")||"https://fmddars.github.io";
const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,x-client-info,apikey,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed."},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY")||Deno.env.get("SUPABASE_PUBLISHABLE_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||Deno.env.get("SUPABASE_SECRET_KEY");
 if(!url||!anon||!service)return reply({error:"Presence service is not configured."},503);
 const authorization=req.headers.get("Authorization");if(!authorization)return reply({error:"Sign in to ChurchFlow first."},401);
 const userClient=createClient(url,anon,{global:{headers:{Authorization:authorization}},auth:{persistSession:false}});
 const {data,error}=await userClient.auth.getUser();if(error||!data?.user)return reply({error:"Your ChurchFlow session could not be verified."},401);
 let body:Record<string,unknown>;try{body=await req.json();}catch{return reply({error:"Invalid request body."},400);}
 if(body.action!=="heartbeat"||!/^[a-f0-9-]{36}$/i.test(String(body.clientId||"")))return reply({error:"Invalid presence heartbeat."},400);
 const clientType=String(body.clientType||""),state=String(body.state||"idle");
 if(!["desktop","web"].includes(clientType)||!["in-use","idle","offline"].includes(state))return reply({error:"Invalid presence state."},400);
 const admin=createClient(url,service,{auth:{persistSession:false}}),now=new Date().toISOString();
 const {error:writeError}=await admin.from("churchflow_account_presence").upsert({user_id:data.user.id,client_id:String(body.clientId),client_type:clientType,activity_state:state,last_seen_at:now},{onConflict:"user_id,client_id"});
 if(writeError)return reply({error:"Could not update account presence."},500);
 return reply({ok:true,state,serverTime:now});
});
