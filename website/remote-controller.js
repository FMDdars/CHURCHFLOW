import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const config=window.CHURCHFLOW_CONFIG||{};
const notice=document.getElementById("remoteNotice"),auth=document.getElementById("remoteAuth"),pair=document.getElementById("remotePair"),dashboard=document.getElementById("remoteDashboard");
const loginForm=document.getElementById("remoteLogin"),signupForm=document.getElementById("remoteSignup");
const pairingCodeFromLink=new URLSearchParams(window.location.search).get("code")||"";
if(/^[a-f0-9]{8}$/i.test(pairingCodeFromLink))document.getElementById("remoteCode").value=pairingCodeFromLink;
let supabase=null,sessionId=localStorage.getItem("churchflow.remote.session")||"",polling=false;
const ROLE_LABELS={owner:"Administrator",admin:"Administrator",operator:"Operator",pastor:"Pastor",viewer:"Monitor"};
const ROLE_DESCRIPTIONS={
 owner:"Administrator: full presentation, library, service, output and controller access. Team/account security remains governed by ChurchFlow administration.",
 admin:"Administrator: full presentation, library, service, output and controller access. Team/account security remains governed by ChurchFlow administration.",
 operator:"Operator: control slides, go live, service order, library, song editing and Scripture. No administrator-only output/device settings or role administration.",
 pastor:"Pastor: monitor the main output, navigate the live presentation and control Scripture. No library, service-order, song-editing or device administration.",
 viewer:"Monitor: view-only access to the main output and live status. No commands, editing, library or service access."
};
const ROLE_COMMANDS={
 owner:["previous","next","go-live","blackout","clear","select","service-add","service-reorder","settings","select-slide","go-live-slide","open-display","choose-background","start-ndi","stop-ndi","import-powerpoint","online-search","online-select","online-add","song-save","scripture-previous","scripture-next","scripture-open"],
 admin:["previous","next","go-live","blackout","clear","select","service-add","service-reorder","settings","select-slide","go-live-slide","open-display","choose-background","start-ndi","stop-ndi","import-powerpoint","online-search","online-select","online-add","song-save","scripture-previous","scripture-next","scripture-open"],
 operator:["previous","next","go-live","blackout","clear","select","service-add","service-reorder","select-slide","go-live-slide","open-display","choose-background","start-ndi","stop-ndi","import-powerpoint","online-search","online-select","online-add","song-save","scripture-previous","scripture-next","scripture-open"],
 pastor:["previous","next","go-live","blackout","clear","select","select-slide","go-live-slide","scripture-previous","scripture-next","scripture-open"],
 viewer:[]
};
const say=(message,error=false)=>{if(!notice)return;notice.textContent=message;notice.dataset.kind=error?"error":"info";};
const invoke=async(body)=>{const {data,error}=await supabase.functions.invoke("remote-control",{body});if(error||data?.error)throw new Error(data?.error||error.message);return data;};
function show(mode){auth.classList.toggle("hidden",mode!=="auth");pair.classList.toggle("hidden",mode!=="pair");dashboard.classList.toggle("hidden",mode!=="dashboard");}
function setAuthMode(mode){const signup=mode==="signup";loginForm.classList.toggle("hidden",signup);signupForm.classList.toggle("hidden",!signup);document.getElementById("remoteAuthTitle").textContent=signup?"Create your ChurchFlow account":"Sign in";document.getElementById("remoteAuthSwitch").classList.toggle("hidden",signup);document.getElementById("remoteSignupSwitch").classList.toggle("hidden",!signup);}
async function refreshStatus(){if(!sessionId||polling)return;polling=true;try{const state=await invoke({action:"status",sessionId});const host=state.hostState||{};document.getElementById("hostConnection").textContent=state.connected?"Connected":"Offline";document.getElementById("hostLiveTitle").textContent=host.liveTitle||"No live item";document.getElementById("hostLiveSlide").textContent=host.slideCount?((host.liveIndex||0)+1)+" / "+host.slideCount:"—";document.getElementById("hostRole").textContent=ROLE_LABELS[state.role]||"Monitor";window.remoteSelectedId=host.selectedId||"";renderOutputPreview(host,state.connected);applyRolePermissions(state.role,state.connected);renderActivity(state.activity||[],state.role);renderLibrary(host);renderScriptureControls(host.scriptureControls||{},state.role,state.connected);if(!state.connected)say("Your presentation computer is offline. Keep ChurchFlow running and connected to the internet on the presentation computer.");else say("Connected securely · updated "+new Date().toLocaleTimeString());}catch(e){say(e.message,true);if(/expired|revoked|sign in/i.test(e.message)){sessionId="";localStorage.removeItem("churchflow.remote.session");show("pair");}}finally{polling=false;}}
function renderOutputPreview(host,connected){
 const image=document.getElementById("remoteMainOutputPreview"),placeholder=document.getElementById("remoteOutputPlaceholder"),state=document.getElementById("remoteOutputState");
 if(!image||!placeholder||!state)return;
 const preview=typeof host.livePreview==="string"&&host.livePreview.startsWith("data:image/")?host.livePreview:"";
 state.textContent=!connected?"Host offline":host.liveCleared?"Cleared":host.liveBlank?"Black screen":host.liveTitle?"LIVE":"Standby";
 if(preview&&!host.liveBlank&&!host.liveCleared){if(image.src!==preview)image.src=preview;image.hidden=false;placeholder.hidden=true;}
 else{image.removeAttribute("src");image.hidden=true;placeholder.hidden=false;placeholder.textContent=!connected?"The presentation computer is offline.":host.liveCleared?"The audience output has been cleared.":host.liveBlank?"The audience output is currently black.":host.liveTitle?"The live output preview is being prepared.":"No presentation is currently live.";}
}
function applyRolePermissions(role,connected){
 const current=ROLE_LABELS[role]||"Monitor";
 const description=ROLE_DESCRIPTIONS[role]||ROLE_DESCRIPTIONS.viewer;
 const summary=document.getElementById("remoteRoleSummary");
 if(summary)summary.textContent=current+" access · "+description;
 document.querySelectorAll("[data-roles]").forEach(node=>{const visible=(node.dataset.roles||"").split(",").includes(role);node.hidden=!visible;node.classList.toggle("hidden",!visible);});
 const allowed=new Set(ROLE_COMMANDS[role]||[]);
 document.querySelectorAll("[data-command]").forEach(button=>{const permitted=allowed.has(button.dataset.command);button.hidden=!permitted;button.disabled=!permitted||!connected;});
 const settings=document.querySelector(".remote-output-settings");
 const saveSettings=document.getElementById("remoteSaveSettings");
 if(settings)settings.hidden=role!=="admin"&&role!=="owner";
 if(saveSettings)saveSettings.hidden=role!=="admin"&&role!=="owner";
 const activityAllowed=["owner","admin","operator","pastor"].includes(role);
 const activity=document.getElementById("remoteActivity"),heading=document.getElementById("remoteActivityHeading");
 if(activity)activity.hidden=!activityAllowed;if(heading)heading.hidden=!activityAllowed;
}
function updateRoleDescription(){
 const role=document.getElementById("remoteRole")?.value||"operator";
 const node=document.getElementById("remoteRoleDescription");
 if(node)node.textContent=ROLE_DESCRIPTIONS[role]||ROLE_DESCRIPTIONS.operator;
}
function renderScriptureControls(scripture,role,connected){
 const panel=document.getElementById("remoteScripturePanel");
 if(!panel)return;
 const available=Boolean(scripture?.available)&&role!=="viewer";
 panel.hidden=!available;
 panel.classList.toggle("hidden",!available);
 if(!available)return;
 const reference=document.getElementById("remoteScriptureReference");
 reference.textContent=(scripture.reference||scripture.title||"Scripture passage")+(scripture.isLive?" · LIVE":" · SELECTED");
 document.getElementById("remoteScriptureVersions").textContent=scripture.translation?"Bible versions: "+scripture.translation:"Bible versions are managed in Scripture Studio.";
 const disabled=!connected||role==="viewer";
 ["remoteScripturePrevious","remoteScriptureNext","remoteScriptureOpen"].forEach(id=>{document.getElementById(id).disabled=disabled;});
}
function renderActivity(entries,role){
 const panel=document.getElementById("remoteActivity"),heading=document.getElementById("remoteActivityHeading");
 // Older cached controller pages may not contain the activity region; never dereference a missing node.
 if(!panel||!heading)return;
 const allowed=["owner","admin","operator","pastor"].includes(String(role));
 panel.hidden=!allowed;heading.hidden=!allowed;
 if(!allowed)return;
 panel.replaceChildren();
 if(!entries.length){const empty=document.createElement("p");empty.className="muted";empty.textContent="No recent operator commands.";panel.append(empty);return;}
 for(const entry of entries){
  const row=document.createElement("div");row.className="remote-item";
  const label=document.createElement("span");label.textContent=String(entry.command||"Command").replace(/-/g," ").replace(/\b\w/g,char=>char.toUpperCase());
  const time=document.createElement("small");const date=new Date(entry.issuedAt);time.textContent=Number.isNaN(date.getTime())?"":date.toLocaleString();
  row.append(label,time);panel.append(row);
 }
}
function renderLibrary(state){
 const slides=document.getElementById("remoteSlides");slides.replaceChildren();
 (state.selectedSlides||[]).forEach((slide,index)=>{const row=document.createElement("div");row.className="remote-item";const label=document.createElement("span");label.textContent=(index+1)+". "+(slide.text||"");const actions=document.createElement("div");const select=document.createElement("button");select.textContent="Preview";select.onclick=()=>send("select-slide",{index});const live=document.createElement("button");live.textContent="Go live";live.onclick=()=>send("go-live-slide",{index});actions.append(select,live);row.append(label,actions);slides.append(row);});
 const list=document.getElementById("remoteLibrary");list.replaceChildren();
 for(const item of state.items||[]){const row=document.createElement("div");row.className="remote-item";const label=document.createElement("span");label.textContent=item.title+" · "+item.type;const actions=document.createElement("div");const select=document.createElement("button");select.textContent="Select";select.onclick=()=>send("select",{id:item.id});const add=document.createElement("button");add.textContent="Add to service";add.onclick=()=>send("service-add",{id:item.id});actions.append(select,add);row.append(label,actions);list.append(row);}
 const service=document.getElementById("remoteService");service.replaceChildren();const byId=new Map((state.items||[]).map(item=>[item.id,item]));
 const ids=state.service||[];ids.forEach((id,index)=>{const row=document.createElement("div");row.className="remote-item";const label=document.createElement("span");label.textContent=byId.get(id)?.title||id;const actions=document.createElement("div");if(!state.serviceTruncated&&index>0){const up=document.createElement("button");up.textContent="↑";up.onclick=()=>{const next=ids.slice();[next[index-1],next[index]]=[next[index],next[index-1]];send("service-reorder",{ids:next});};actions.append(up);}if(!state.serviceTruncated&&index<ids.length-1){const down=document.createElement("button");down.textContent="↓";down.onclick=()=>{const next=ids.slice();[next[index+1],next[index]]=[next[index],next[index+1]];send("service-reorder",{ids:next});};actions.append(down);}row.append(label,actions);service.append(row);});if(state.serviceTruncated){const warning=document.createElement("p");warning.className="muted";warning.textContent="Showing the first 40 service items. Reordering is disabled here to avoid changing an incomplete service list.";service.append(warning);}
 const songForm=document.getElementById("remoteSongForm");
 if(!songForm.contains(document.activeElement)&&!document.querySelector(".remote-output-settings")?.contains(document.activeElement)){
  document.getElementById("remoteOutputMode").value=state.outputMode||"full";document.getElementById("remoteLines").value=String(state.lines||4);
  const song=document.getElementById("remoteSongBody");song.value=state.selectedSongBody||"";
  const style=state.selectedSongStyle||{};document.getElementById("remoteFont").value=style.fontFamily||"Arial";document.getElementById("remoteFontSize").value=style.fontSize||62;document.getElementById("remoteFontColor").value=style.fontColor||"#ffffff";document.getElementById("remoteAlign").value=style.textAlign||"center";document.getElementById("remoteVertical").value=style.verticalPosition||50;document.getElementById("remoteHorizontal").value=style.horizontalPosition||50;document.getElementById("remoteBold").checked=Boolean(style.bold);document.getElementById("remoteItalic").checked=Boolean(style.italic);
 }
 const results=document.getElementById("remoteOnlineResults");results.replaceChildren();for(const item of state.onlineResults||[]){const row=document.createElement("div");row.className="remote-item";const label=document.createElement("span");label.textContent=item.title+(item.artist?" · "+item.artist:"")+" ("+item.provider+")";const actions=document.createElement("div");const choose=document.createElement("button");choose.textContent="Preview";choose.onclick=()=>send("online-select",{id:item.id,provider:item.provider});actions.append(choose);row.append(label,actions);results.append(row);}
 const preview=document.getElementById("remoteOnlinePreview");preview.hidden=!state.onlinePreview;preview.textContent=state.onlinePreview?(state.onlinePreview.title||"Online song")+" · "+(state.onlinePreview.artist||""):"";
 document.getElementById("remoteAddOnline").hidden=!state.onlinePreview;
 const selected=(state.items||[]).find(item=>item.id===window.remoteSelectedId);
 document.querySelector('#remoteSongForm button[type="submit"]').disabled=selected?.type!=="song"||Boolean(state.selectedSongBodyTruncated);
 if(state.selectedSongBodyTruncated)document.getElementById("remoteSongBody").placeholder="This song is too long to safely edit over the remote session. Edit it on the presentation computer.";
 if(!list.children.length)list.textContent="No library items received yet.";
}
let commandQueue=Promise.resolve();
function send(command,payload={}){
 const run=async()=>{try{await invoke({action:"command",sessionId,command,payload});say("Sent: "+command.replace(/-/g," "));setTimeout(refreshStatus,650);}catch(e){say(e.message,true);}};
 commandQueue=commandQueue.then(run,run);return commandQueue;
}
document.getElementById("remoteRole")?.addEventListener("change",updateRoleDescription);
updateRoleDescription();
document.getElementById("remoteShowSignup").addEventListener("click",()=>setAuthMode("signup"));
document.getElementById("remoteShowLogin").addEventListener("click",()=>setAuthMode("login"));
signupForm.addEventListener("submit",async e=>{e.preventDefault();const email=document.getElementById("remoteSignupEmail").value.trim(),password=document.getElementById("remoteSignupPassword").value,confirm=document.getElementById("remoteSignupConfirm").value,button=signupForm.querySelector("button[type=submit]");if(password!==confirm){say("The passwords do not match.",true);return;}button.disabled=true;try{const {data,error}=await supabase.auth.signUp({email,password,options:{emailRedirectTo:window.location.origin+window.location.pathname}});if(error)throw error;signupForm.reset();if(data.session){say("ChurchFlow account created. You are signed in.");show("pair");}else{setAuthMode("login");document.getElementById("remoteEmail").value=email;say("Account created. Check your email for a verification link, then sign in here before pairing.");}}catch(error){say(error.message,true);}finally{button.disabled=false;}});
document.getElementById("remoteLogin").addEventListener("submit",async e=>{e.preventDefault();const button=e.currentTarget.querySelector("button");button.disabled=true;try{const {error}=await supabase.auth.signInWithPassword({email:document.getElementById("remoteEmail").value.trim(),password:document.getElementById("remotePassword").value});if(error)throw error;document.getElementById("remotePassword").value="";if(sessionId){show("dashboard");await refreshStatus();}else{say("Signed in. Enter the pairing code from the presentation computer.");show("pair");}}catch(error){say(error.message,true);}finally{button.disabled=false;}});
document.getElementById("remotePairForm").addEventListener("submit",async e=>{e.preventDefault();const button=e.currentTarget.querySelector("button");button.disabled=true;try{const result=await invoke({action:"pair",pairingCode:document.getElementById("remoteCode").value.trim(),role:document.getElementById("remoteRole").value,name:document.getElementById("remoteName").value.trim()});sessionId=result.sessionId;localStorage.setItem("churchflow.remote.session",sessionId);say("Controller paired as "+(ROLE_LABELS[result.role]||result.role)+". Permissions are enforced by ChurchFlow.");show("dashboard");await refreshStatus();}catch(error){say(error.message,true);}finally{button.disabled=false;}});
document.querySelectorAll("[data-command]").forEach(button=>button.addEventListener("click",()=>send(button.dataset.command)));
document.getElementById("remoteSearchForm").addEventListener("submit",e=>{e.preventDefault();send("online-search",{query:document.getElementById("remoteSearchQuery").value.trim()});});
document.getElementById("remoteSongForm").addEventListener("submit",e=>{e.preventDefault();send("song-save",{id:window.remoteSelectedId||"",title:"",body:document.getElementById("remoteSongBody").value,lyricsStyle:{fontFamily:document.getElementById("remoteFont").value,fontSize:Number(document.getElementById("remoteFontSize").value),fontColor:document.getElementById("remoteFontColor").value,textAlign:document.getElementById("remoteAlign").value,verticalPosition:Number(document.getElementById("remoteVertical").value),horizontalPosition:Number(document.getElementById("remoteHorizontal").value),bold:document.getElementById("remoteBold").checked,italic:document.getElementById("remoteItalic").checked}});});
document.getElementById("remoteAddOnline").addEventListener("click",()=>send("online-add",{}));
document.getElementById("remoteSaveSettings").addEventListener("click",()=>send("settings",{outputMode:document.getElementById("remoteOutputMode").value,lines:Number(document.getElementById("remoteLines").value)}));
document.getElementById("remoteUnpair").addEventListener("click",async()=>{try{await invoke({action:"unpair",sessionId});}catch(e){say(e.message,true);}sessionId="";localStorage.removeItem("churchflow.remote.session");show("pair");say("This browser controller has been unpaired.");});
async function start(){if(!config.supabaseUrl||!config.supabaseAnonKey){say("ChurchFlow account service is not configured.",true);return;}supabase=createClient(config.supabaseUrl,config.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});const {data}=await supabase.auth.getSession();if(!data.session){show("auth");setAuthMode("login");return;}if(sessionId){show("dashboard");await refreshStatus();}else{show("pair");say("Signed in. Enter the one-time pairing code from ChurchFlow desktop.");}setInterval(refreshStatus,3000);}
start();