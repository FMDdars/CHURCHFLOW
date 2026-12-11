const $=s=>document.querySelector(s);
let token='',poll=null,libraryPoll=null,libraryItems=[],serviceIds=[],selectedSlides=[],selectedSongId=null,selectedSongBody='',selectedSongStyle={},onlineResults=[],onlinePreview=null,editorSongId=null,currentRole='',currentName='';
function setConnected(yes,role='',name=''){$('#pairPanel').hidden=yes;$('#controls').hidden=!yes;$('#connection').textContent=yes?'Connected':'Not connected';$('#connection').classList.toggle('online',yes);document.body.dataset.role=yes?role:'';const badge=$('#sessionRole');badge.hidden=!yes;badge.textContent=yes?(role==='admin'?'Administrator':role==='pastor'?'Pastor mode':role==='viewer'?'Monitor only':'Operator'):'';}
async function api(path,options={}){const response=await fetch(path,{...options,headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,...options.headers}});const data=await response.json();if(!response.ok)throw new Error(data.error||'Connection failed');return data;}
async function refresh(){
 try{
  const s=await api('/api/state');
  $('#liveTitle').textContent=s.liveTitle||'Nothing live';
  $('#liveSlide').textContent=s.liveTitle?'Slide '+(s.liveIndex+1)+' of '+(s.slideCount||'?'):'No active slide';
  $('#blankState').textContent=s.liveBlank?'Output is black':'';
  $('#selectedTitle').textContent=s.selectedTitle||'No item selected';
  $('#selectedSlide').textContent=s.slideCount?'Preview slide '+(s.slideIndex+1)+' of '+s.slideCount:'—';
  renderActivity(s.activity||[],s.controllerRole);
  if(s.livePreview&&!s.liveBlank){$('#livePreviewImage').src=s.livePreview;$('#livePreviewImage').hidden=false;$('#livePreviewStatus').hidden=true;}
  else{$('#livePreviewImage').hidden=true;$('#livePreviewStatus').hidden=false;$('#livePreviewStatus').textContent=s.liveBlank?'Audience output is black.':'Live preview will appear when an output is active.';}
  onlineResults=s.onlineResults||[];onlinePreview=s.onlinePreview||null;if(!onlinePreview?.body)$('#remoteOnlineStatus').textContent=s.onlineStatus||'Search online databases by title or artist.';renderOnlineResults();renderOnlinePreview();
 }catch(e){setConnected(false);clearInterval(poll);clearInterval(libraryPoll);$('#pairError').textContent=e.message;}
}
function renderActivity(entries,role){
 const panel=$('#activityPanel'),list=$('#activityList');
 const allowed=['admin','operator'].includes(String(role));
 panel.hidden=!allowed;
 if(!allowed)return;
 list.replaceChildren();
 if(!entries.length){const empty=document.createElement('p');empty.className='muted';empty.textContent='No recent operator activity.';list.append(empty);return;}
 entries.forEach(entry=>{
  const row=document.createElement('div');row.className='activity-row';
  const action=document.createElement('strong');action.textContent=String(entry.command||'Command').replace(/[-/]/g,' ').replace(/\b\w/g,char=>char.toUpperCase());
  const actor=document.createElement('span');actor.textContent=String(entry.operator||'Operator')+' · '+String(entry.role||'');
  const time=document.createElement('time');const date=new Date(entry.issuedAt);time.textContent=Number.isNaN(date.getTime())?'':date.toLocaleTimeString();
  const details=document.createElement('div');details.append(action,actor);row.append(details,time);list.append(row);
 });
}
async function refreshLibrary(){
 try{
  const data=await api('/api/library');
  libraryItems=data.items||[];serviceIds=data.service||[];selectedSlides=data.selectedSlides||[];
  selectedSongId=data.selectedId||null;selectedSongBody=data.selectedSongBody||'';selectedSongStyle=data.selectedSongStyle||{};
  renderLibrary();renderService();renderSelectedSlides();syncSongEditor();
 }catch(e){$('#pairError').textContent=e.message;}
}
function renderLibrary(){
 const q=$('#librarySearch').value.trim().toLowerCase(),list=$('#libraryList');list.replaceChildren();
 const matches=libraryItems.filter(x=>x.title.toLowerCase().includes(q));$('#libraryCount').textContent=matches.length+' items';
 matches.forEach(item=>{
  const row=document.createElement('div');row.className='item-row';
  const title=document.createElement('button');title.className='item-title';title.textContent=item.title;
  title.onclick=()=>api('/api/select',{method:'POST',body:JSON.stringify({id:item.id})}).then(refreshLibrary);
  const add=document.createElement('button');add.className='add-item';add.textContent='+ Service';
  add.onclick=()=>api('/api/service/add',{method:'POST',body:JSON.stringify({id:item.id})}).then(refreshLibrary);
  row.append(title,add);list.append(row);
 });
}
function renderService(){
 const list=$('#serviceList');list.replaceChildren();
 serviceIds.forEach((id,index)=>{
  const item=libraryItems.find(x=>x.id===id);if(!item)return;
  const row=document.createElement('div');row.className='item-row';
  const title=document.createElement('button');title.className='item-title';title.textContent=item.title;
  title.onclick=()=>api('/api/select',{method:'POST',body:JSON.stringify({id})}).then(refreshLibrary);
  const move=document.createElement('span');move.className='move-buttons';
  const up=document.createElement('button');up.textContent='↑';up.disabled=index===0;
  const down=document.createElement('button');down.textContent='↓';down.disabled=index===serviceIds.length-1;
  up.onclick=()=>reorder(index,index-1);down.onclick=()=>reorder(index,index+1);
  move.append(up,down);row.append(title,move);list.append(row);
 });
}
function renderSelectedSlides(){
 const list=$('#selectedSlidesList');list.replaceChildren();
 const song=libraryItems.find(x=>x.id===selectedSongId&&x.type==='song');
 $('#selectedSlidesCount').textContent=song?(selectedSlides.length+' slides'):'Select a song';
 if(!song){list.textContent='Select a song in the library to view its slides.';return;}
 selectedSlides.forEach((slide,index)=>{
  const card=document.createElement('article');card.className='remote-slide-card';
  const number=document.createElement('small');number.textContent='SLIDE '+(index+1);
  const body=document.createElement('p');body.textContent=slide.text||' ';
  const actions=document.createElement('div');actions.className='remote-slide-actions';
  const preview=document.createElement('button');preview.type='button';preview.textContent='Select';
  preview.onclick=()=>api('/api/slide/select',{method:'POST',body:JSON.stringify({index})}).then(refreshLibrary);
  const live=document.createElement('button');live.type='button';live.className='primary';live.textContent='Go live';
  live.onclick=()=>api('/api/slide/live',{method:'POST',body:JSON.stringify({index})}).then(refresh);
  actions.append(preview,live);card.append(number,body,actions);list.append(card);
 });
}
function syncSongEditor(){
 const song=libraryItems.find(x=>x.id===selectedSongId&&x.type==='song');
 $('#songEditorPanel').hidden=!song;
 if(!song){editorSongId=null;return;}
 if(editorSongId===selectedSongId)return;
 editorSongId=selectedSongId;
 $('#remoteSongTitle').value=song.title||'';
 $('#remoteSongBody').value=selectedSongBody;
 const st=selectedSongStyle||{};
 $('#remoteFontFamily').value=st.fontFamily||'Arial';
 $('#remoteFontSize').value=String(st.fontSize||62);
 $('#remoteFontColor').value=st.fontColor||'#ffffff';
 $('#remoteTextAlign').value=st.textAlign||'center';
 $('#remoteVerticalPosition').value=String(st.verticalPosition||50);
 $('#remoteHorizontalPosition').value=String(st.horizontalPosition||50);
 $('#remoteBold').checked=Boolean(st.bold);$('#remoteItalic').checked=Boolean(st.italic);updateStyleLabels();
 $('#remoteSongStatus').textContent='';
}
function updateStyleLabels(){
 $('#remoteFontSizeValue').textContent=$('#remoteFontSize').value+' px';
 $('#remoteVerticalValue').textContent=$('#remoteVerticalPosition').value+'%';
 $('#remoteHorizontalValue').textContent=$('#remoteHorizontalPosition').value+'%';
}
async function reorder(from,to){
 if(to<0||to>=serviceIds.length)return;
 const next=serviceIds.slice(),[id]=next.splice(from,1);next.splice(to,0,id);
 await api('/api/service/reorder',{method:'POST',body:JSON.stringify({ids:next})});serviceIds=next;renderService();
}
function renderOnlineResults(){
 const list=$('#remoteOnlineResults');list.replaceChildren();
 const online=onlineResults.filter(x=>x.provider!=='local');
 online.forEach(item=>{
  const row=document.createElement('div');row.className='item-row';
  const meta=document.createElement('div');meta.className='remote-online-meta';
  const title=document.createElement('strong');title.textContent=item.title;
  const artist=document.createElement('small');artist.textContent=(item.artist||'Unknown artist')+' · '+(item.source||item.provider);
  meta.append(title,artist);
  const button=document.createElement('button');button.textContent='Preview';
  button.onclick=async()=>{button.disabled=true;try{await api('/api/online/select',{method:'POST',body:JSON.stringify({id:item.id,provider:item.provider})});$('#remoteOnlineStatus').textContent='Loading lyrics preview…';}catch(e){$('#remoteOnlineStatus').textContent=e.message;}finally{button.disabled=false;}};
  row.append(meta,button);list.append(row);
 });
 if(!online.length)list.textContent='No online results yet.';
}
function renderOnlinePreview(){
 const box=$('#remoteOnlinePreview');box.hidden=!onlinePreview?.body;
 if(!onlinePreview?.body)return;
 $('#remoteOnlineTitle').textContent=(onlinePreview.title||'Song')+' · '+(onlinePreview.source||'Online lyrics');
 $('#remoteOnlineLyrics').textContent=onlinePreview.body;
 $('#remoteOnlineStatus').textContent='Lyrics preview loaded. Add it to the service when ready.';
}
async function connectWithCode(code,role,name){
 $('#pairError').textContent='Connecting…';
 try{
  const response=await fetch('/api/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,role,name})});
  const result=await response.json();if(!response.ok)throw new Error(result.error||'Pairing failed');
  token=result.token;currentRole=result.role;currentName=result.name;await api('/api/state');setConnected(true,currentRole,currentName);$('#pairError').textContent='';
  history.replaceState({},'',location.pathname);poll=setInterval(refresh,1000);
  if(currentRole!=='viewer'){libraryPoll=setInterval(refreshLibrary,2500);await refreshLibrary();}
  await refresh();
 }catch(e){token='';currentRole='';currentName='';setConnected(false);$('#pairError').textContent=e.message;}
}
$('#connect').onclick=()=>connectWithCode($('#pairCode').value.trim(),$('#operatorRole').value,$('#operatorName').value.trim());
const pairingQuery=new URLSearchParams(location.search),qrCode=pairingQuery.get('code'),qrRole=pairingQuery.get('role');
const allowedRoles=new Set((pairingQuery.get('roles')||'operator').split(',').filter(role=>['admin','operator','pastor','viewer'].includes(role)));
$('#operatorRole').querySelectorAll('option').forEach(option=>{if(!allowedRoles.has(option.value))option.remove();});
if(qrCode){$('#pairCode').value=qrCode;if(allowedRoles.has(qrRole))$('#operatorRole').value=qrRole;}
document.querySelectorAll('[data-command]').forEach(button=>button.addEventListener('click',async()=>{
 button.disabled=true;try{await api('/api/command',{method:'POST',body:JSON.stringify({command:button.dataset.command})});await refresh();}
 catch(e){$('#pairError').textContent=e.message;}finally{button.disabled=false;}
}));
$('#librarySearch').addEventListener('input',renderLibrary);
$('#outputMode').addEventListener('change',saveOutputSettings);$('#lineCount').addEventListener('change',saveOutputSettings);
async function saveOutputSettings(){try{await api('/api/settings',{method:'POST',body:JSON.stringify({outputMode:$('#outputMode').value,lines:Number($('#lineCount').value)})});}catch(e){$('#pairError').textContent=e.message;}}
[['openDisplay','openDisplay'],['chooseBackground','chooseBackground'],['startNdi','startNdi'],['stopNdi','stopNdi'],['importPowerPoint','importPowerPoint']].forEach(([id,action])=>$('#'+id).addEventListener('click',()=>api('/api/action',{method:'POST',body:JSON.stringify({action})}).catch(e=>$('#pairError').textContent=e.message)));
$('#remoteOnlineSearchForm').addEventListener('submit',async event=>{
 event.preventDefault();const query=$('#remoteOnlineQuery').value.trim();if(query.length<2)return;
 $('#remoteOnlineStatus').textContent='Searching online databases…';
 try{await api('/api/online/search',{method:'POST',body:JSON.stringify({query})});}
 catch(e){$('#remoteOnlineStatus').textContent=e.message;}
});
$('#remoteOnlineAdd').addEventListener('click',async()=>{
 try{await api('/api/online/add',{method:'POST',body:'{}'});$('#remoteOnlineStatus').textContent='Song added to the service order.';await refreshLibrary();}
 catch(e){$('#remoteOnlineStatus').textContent=e.message;}
});
['remoteFontSize','remoteVerticalPosition','remoteHorizontalPosition'].forEach(id=>$('#'+id).addEventListener('input',updateStyleLabels));
$('#remoteSaveSong').addEventListener('click',async()=>{
 const style={fontFamily:$('#remoteFontFamily').value,fontSize:Number($('#remoteFontSize').value),fontColor:$('#remoteFontColor').value,textAlign:$('#remoteTextAlign').value,verticalPosition:Number($('#remoteVerticalPosition').value),horizontalPosition:Number($('#remoteHorizontalPosition').value),bold:$('#remoteBold').checked,italic:$('#remoteItalic').checked};
 if(!selectedSongId){$('#remoteSongStatus').textContent='Select a song first.';return;}
 const button=$('#remoteSaveSong');button.disabled=true;
 try{await api('/api/song/save',{method:'POST',body:JSON.stringify({id:selectedSongId,title:$('#remoteSongTitle').value,body:$('#remoteSongBody').value,lyricsStyle:style})});$('#remoteSongStatus').textContent='Saved. The desktop library and any live copy of this song have been updated.';editorSongId=null;await refreshLibrary();}
 catch(e){$('#remoteSongStatus').textContent=e.message;}finally{button.disabled=false;}
});
$('#disconnect').onclick=()=>{clearInterval(poll);clearInterval(libraryPoll);poll=null;libraryPoll=null;token='';currentRole='';currentName='';$('#pairCode').value='';setConnected(false);};
