import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const config=window.CHURCHFLOW_CONFIG||{};
const $=id=>document.getElementById(id);
const notice=$("remoteNotice");
const auth=$("remoteAuth"),pair=$("remotePair"),controls=$("remoteControls");
let supabase=null,sessionId=sessionStorage.getItem("churchflow-remote-session")||null,role=null;
const show=(message,error=false)=>{notice.textContent=message;notice.dataset.kind=error?"error":"info";};
function render(){
 const signed=Boolean(supabase);
 auth.hidden=signed;pair.hidden=!signed||Boolean(sessionId);controls.hidden=!signed||!sessionId;
 if(sessionId){$("remoteRole").textContent="Paired as "+(role||"team member");document.querySelectorAll("[data-admin-only]").forEach(el=>el.hidden=role==="operator");}
}
async function invoke(body){
 const {data,error}=await supabase.functions.invoke("remote-control",{body});
 if(error)throw new Error(data?.error||error.message||"Remote-control request failed.");
 if(data?.error)throw new Error(data.error);
 return data;
}
$("remoteLogin").addEventListener("submit",async event=>{
 event.preventDefault();const button=event.currentTarget.querySelector("button");button.disabled=true;show("Signing in…");
 try{
  if(!config.supabaseUrl||!config.supabaseAnonKey)throw new Error("ChurchFlow account services are not configured.");
  supabase=createClient(config.supabaseUrl,config.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true}});
  const {data,error}=await supabase.auth.signInWithPassword({email:$("remoteEmail").value.trim(),password:$("remotePassword").value});
  if(error)throw error;
  $("remotePassword").value="";show("Signed in. Enter the pairing code shown on the host computer.");render();
 }catch(error){show(error.message||"Sign-in failed.",true);}
 finally{button.disabled=false;}
});
$("remotePairForm").addEventListener("submit",async event=>{
 event.preventDefault();const button=event.currentTarget.querySelector("button");button.disabled=true;show("Verifying pairing code and team permissions…");
 try{
  const result=await invoke({action:"pair",pairingCode:$("remotePairCode").value.trim().toLowerCase()});
  sessionId=result.sessionId;role=result.role;sessionStorage.setItem("churchflow-remote-session",sessionId);sessionStorage.setItem("churchflow-remote-role",role);
  $("remotePairCode").value="";show("This device is paired. Remote controls are ready.");render();
 }catch(error){show(error.message||"Could not pair this device.",true);}
 finally{button.disabled=false;}
});
document.querySelectorAll("[data-command]").forEach(button=>button.addEventListener("click",async()=>{
 if(!sessionId)return;button.disabled=true;
 try{await invoke({action:"command",sessionId,command:button.dataset.command});show("Command sent to ChurchFlow.");}
 catch(error){show(error.message||"Command could not be sent.",true);}
 finally{button.disabled=false;}
}));
$("remoteEndSession").addEventListener("click",async()=>{
 if(!sessionId)return;
 try{await invoke({action:"unpair",sessionId});show("This device has been unpaired.");}
 catch(error){show(error.message||"Could not end the session.",true);}
 sessionId=null;role=null;sessionStorage.removeItem("churchflow-remote-session");sessionStorage.removeItem("churchflow-remote-role");render();
});
async function signOut(){if(sessionId&&supabase){try{await invoke({action:"unpair",sessionId});}catch{}}if(supabase)await supabase.auth.signOut();supabase=null;sessionId=null;role=null;sessionStorage.removeItem("churchflow-remote-session");sessionStorage.removeItem("churchflow-remote-role");render();show("You have signed out.");}
$("remoteSignOut").addEventListener("click",signOut);
$("remoteSignOutPaired").addEventListener("click",signOut);
async function refreshRemoteStatus(){
 if(!sessionId||!supabase)return;
 try{
  const state=await invoke({action:"status",sessionId});
  if(!state.active){show("This remote session has ended or your team access was revoked.",true);sessionId=null;role=null;sessionStorage.removeItem("churchflow-remote-session");sessionStorage.removeItem("churchflow-remote-role");render();return;}
  show(state.hostOnline?"Connected to the ChurchFlow host computer.":"Paired · waiting for the ChurchFlow host computer to reconnect.");
 }catch(error){show(error.message||"Could not verify the remote session.",true);}
}
async function start(){
 if(!config.supabaseUrl||!config.supabaseAnonKey){show("ChurchFlow account services are not configured.",true);return;}
 supabase=createClient(config.supabaseUrl,config.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true}});
 const {data}=await supabase.auth.getSession();
 if(!data.session){supabase=null;sessionId=null;role=null;sessionStorage.removeItem("churchflow-remote-session");sessionStorage.removeItem("churchflow-remote-role");}
 else if(sessionId){role=sessionStorage.getItem("churchflow-remote-role")||"team member";}
 render();
 if(sessionId){show("This device is paired. Checking host connection…");refreshRemoteStatus();window.setInterval(refreshRemoteStatus,3000);}
}
start().catch(error=>show(error.message||"Could not initialise the remote controller.",true));
