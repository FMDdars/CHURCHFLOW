import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const origin=Deno.env.get("CHURCHFLOW_SITE_ORIGIN")||"https://fmddars.github.io";
const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,x-client-info,apikey,content-type","Access-Control-Allow-Methods":"POST,OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const uuid=(v:unknown)=>/^[a-f0-9-]{36}$/i.test(String(v||""));
const active=(e:any)=>e?.status==="active"&&(!e.expires_at||new Date(e.expires_at).getTime()>Date.now());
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
 const deviceId=String(body.deviceId||"");if(!uuid(deviceId))return reply({error:"Invalid activated computer."},400);
 const admin=createClient(url,secret,{auth:{persistSession:false}});
 const {data:device,error:deviceError}=await admin.from("pro_device_activations").select("status,team_id").eq("user_id",authenticatedUserId).eq("device_id",deviceId).maybeSingle();
 if(deviceError)return reply({error:"Could not verify this computer's activation."},500);
 if(device?.status!=="active"||!device.team_id)return reply({error:"An activated ChurchFlow Pro team computer is required."},403);
 const {data:membership,error:membershipError}=await admin.from("church_team_memberships").select("team_id,role,church_teams(owner_user_id)").eq("team_id",device.team_id).eq("user_id",authenticatedUserId).eq("status","active").maybeSingle();
 if(membershipError)return reply({error:"Could not verify your team membership."},500);
 const team=Array.isArray(membership?.church_teams)?membership.church_teams[0]:membership?.church_teams;
 if(!membership||!team?.owner_user_id)return reply({error:"You are not an active member of this ChurchFlow team."},403);
 const {data:entitlement,error:entitlementError}=await admin.from("pro_entitlements").select("status,expires_at").eq("user_id",team.owner_user_id).maybeSingle();
 if(entitlementError)return reply({error:"Could not verify the team's Pro subscription."},500);
 if(!active(entitlement))return reply({error:"The team's ChurchFlow Pro subscription is not active."},403);
 const action=String(body.action||"");
 if(action==="list"){
  const {data,error}=await admin.from("church_team_services").select("id,title,scheduled_for,schedule_timezone,notes,service_order,created_by,created_at,updated_at").eq("team_id",device.team_id).is("archived_at",null).order("scheduled_for",{ascending:true,nullsFirst:false}).order("updated_at",{ascending:false}).limit(100);
  if(error)return reply({error:"Could not load the shared service plans."},500);
  return reply({plans:(data||[]).map((plan:any)=>({...plan,canEdit:plan.created_by===authenticatedUserId||["owner","admin"].includes(membership.role),canDelete:plan.created_by===authenticatedUserId||["owner","admin"].includes(membership.role)}))});
 }
 if(action==="save"){
  const title=String(body.title||"").trim().slice(0,120),notes=String(body.notes||"").slice(0,2000),id=body.id?String(body.id):"";
  const scheduledDate=body.scheduledFor?new Date(String(body.scheduledFor)):null;
  if(scheduledDate&&!Number.isFinite(scheduledDate.getTime()))return reply({error:"Choose a valid service date and time."},400);
  const scheduledFor=scheduledDate?scheduledDate.toISOString():null;
  const scheduleTimezone=String(body.scheduleTimezone||"UTC").trim();
  if(scheduleTimezone.length>80)return reply({error:"Enter a valid IANA time-zone name."},400);
  try{new Intl.DateTimeFormat("en-US",{timeZone:scheduleTimezone}).format(new Date())}catch{return reply({error:"Enter a valid IANA time-zone name, such as Africa/Lagos."},400)}
  const order=Array.isArray(body.serviceOrder)?body.serviceOrder.slice(0,200):null;
  if(title.length<2||!order||order.length>200)return reply({error:"Enter a plan title and a valid service order."},400);
  const safeOrder=[];
  for(const entry of order){
   if(!entry||typeof entry!=="object")return reply({error:"The service order contains an invalid item."},400);
   const itemId=String(entry.id||"").slice(0,100),itemTitle=String(entry.title||"").trim().slice(0,160),type=String(entry.type||"song");
   if(!itemId||!itemTitle||!/^[a-z][a-z0-9-]{0,29}$/i.test(type))return reply({error:"The service order contains an invalid item."},400);
   safeOrder.push({id:itemId,title:itemTitle,type});
  }
  if(JSON.stringify(safeOrder).length>24000)return reply({error:"This service plan is too large to sync."},413);
  if(id){
   if(!uuid(id))return reply({error:"Invalid service plan."},400);
   const expectedUpdatedAt=String(body.expectedUpdatedAt||"");
   if(!expectedUpdatedAt||!Number.isFinite(new Date(expectedUpdatedAt).getTime()))return reply({error:"Refresh the plans before editing so the latest revision can be checked."},409);
   const {data:existing,error}=await admin.from("church_team_services").select("id,created_by,updated_at").eq("id",id).eq("team_id",device.team_id).maybeSingle();
   if(error||!existing)return reply({error:"Service plan not found."},404);
   if(existing.created_by!==authenticatedUserId&&!["owner","admin"].includes(membership.role))return reply({error:"Only the plan creator or a team administrator can update this plan."},403);
   if(String(existing.updated_at)!==expectedUpdatedAt)return reply({error:"This service plan was changed by another team member. Refresh the plans before editing again."},409);
   const {data,error:updateError}=await admin.from("church_team_services").update({title,scheduled_for:scheduledFor,schedule_timezone:scheduleTimezone,notes,service_order:safeOrder,updated_at:new Date().toISOString()}).eq("id",id).eq("updated_at",existing.updated_at).select("id,title,scheduled_for,schedule_timezone,notes,service_order,created_by,created_at,updated_at").maybeSingle();
   if(updateError)return reply({error:"Could not update the shared service plan."},500);
   if(!data)return reply({error:"This service plan was changed by another team member. Refresh the plans before editing again."},409);
   return reply({saved:true,plan:data});
  }
  const {data,error:insertError}=await admin.from("church_team_services").insert({team_id:device.team_id,created_by:authenticatedUserId,title,scheduled_for:scheduledFor,schedule_timezone:scheduleTimezone,notes,service_order:safeOrder}).select("id,title,scheduled_for,schedule_timezone,notes,service_order,created_by,created_at,updated_at").single();
  if(insertError||!data)return reply({error:"Could not save the shared service plan."},500);
  return reply({saved:true,plan:data});
 }
 if(action==="delete"){
  const id=String(body.id||"");if(!uuid(id))return reply({error:"Invalid service plan."},400);
  let query=admin.from("church_team_services").update({archived_at:new Date().toISOString()}).eq("id",id).eq("team_id",device.team_id).is("archived_at",null);
  if(!["owner","admin"].includes(membership.role))query=query.eq("created_by",authenticatedUserId);
  const {data,error}=await query.select("id").maybeSingle();
  if(error||!data)return reply({error:"You cannot delete this plan, or it no longer exists."},403);
  return reply({deleted:true});
 }
 return reply({error:"Unsupported service-plan action."},400);
});
