import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://fmddars.github.io","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req)=>{if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return reply({error:"Method not allowed."},405);
const url=Deno.env.get("SUPABASE_URL");const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||Deno.env.get("SUPABASE_SECRET_KEY");if(!url||!key)return reply({error:"Support service is not configured."},503);
let body:Record<string,unknown>;try{body=await req.json();}catch{return reply({error:"Invalid submission."},400);}
if(String(body.website||"").trim())return reply({reference:"received"});
const type=String(body.type||"");const subject=String(body.subject||"").trim();const message=String(body.message||"").trim();const name=String(body.name||"").trim();const email=String(body.email||"").trim().toLowerCase();
if(!["suggestion","bug","support","other"].includes(type)||subject.length<3||subject.length>140||message.length<10||message.length>6000||name.length>100||!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)||email.length>254)return reply({error:"Please check the required fields and try again."},400);
const admin=createClient(url,key,{auth:{persistSession:false}});const reference="CF-"+new Date().toISOString().slice(0,10).replace(/-/g,"")+"-"+crypto.randomUUID().slice(0,8).toUpperCase();
const {error}=await admin.from("churchflow_support_tickets").insert({reference,type,subject,message,name:name||null,email,status:"new",priority:"normal"});
if(error)return reply({error:"Your message could not be saved right now. Please try again later."},500);

const escapeHtml=(value:string)=>value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\\n/g,"<br>");
const mailHtml="<h2>New ChurchFlow support submission</h2><p><strong>Reference:</strong> "+reference+"</p><p><strong>Type:</strong> "+escapeHtml(type)+"</p><p><strong>From:</strong> "+escapeHtml(name||"Visitor")+" ("+escapeHtml(email)+")</p><p><strong>Subject:</strong> "+escapeHtml(subject)+"</p><p>"+escapeHtml(message)+"</p>";
let notified=false;
const gmailKey=Deno.env.get("GMAIL_INTERNAL_API_KEY");
if(gmailKey){
 try{
  const sent=await fetch(url+"/functions/v1/gmail-send",{method:"POST",headers:{"Content-Type":"application/json","x-churchflow-internal-key":gmailKey},body:JSON.stringify({to:"churchflow.support@gmail.com",reply_to:email,subject:"[ChurchFlow Support] "+subject,html:mailHtml})});
  notified=sent.ok;
  if(!sent.ok)console.error("Gmail support notification failed:",sent.status,(await sent.text()).slice(0,500));
 }catch(error){console.error("Gmail support notification request failed:",error);}
}
if(!notified){
 const resendKey=Deno.env.get("RESEND_API_KEY");const from=Deno.env.get("CHURCHFLOW_SUPPORT_FROM_EMAIL")||Deno.env.get("CHURCHFLOW_ADMIN_FROM_EMAIL");
 if(resendKey&&from){
  try{
   const mail=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+resendKey,"Content-Type":"application/json"},body:JSON.stringify({from,to:["churchflow.support@gmail.com"],reply_to:email,subject:"[ChurchFlow Support] "+subject,html:mailHtml})});
   notified=mail.ok;
   if(!mail.ok)console.error("Resend support notification rejected:",mail.status,(await mail.text()).slice(0,500));
  }catch(notificationError){console.error("Resend support notification failed:",notificationError);}
 }else console.warn("Support inbox notification skipped: Gmail and Resend senders are not configured.");
}
return reply({received:true,reference,notificationSent:notified});
});
