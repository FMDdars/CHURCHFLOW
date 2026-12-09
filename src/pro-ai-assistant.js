'use strict';
(() => {
  const desktop = window.churchflowDesktop, $ = (id) => document.getElementById(id);
  const keyInput=$('proAiApiKey'), modelInput=$('proAiModel'), saveButton=$('proAiSave'), clearButton=$('proAiClear');
  const actionSelect=$('proAiAction'), contextInput=$('proAiContext'), runButton=$('proAiRun'), copyButton=$('proAiCopy');
  const resultNode=$('proAiResult'), statusNode=$('proAiStatus');
  if (!desktop?.proAiGetConfig || !keyInput || !modelInput || !saveButton || !actionSelect || !contextInput || !runButton || !resultNode || !statusNode) return;
  const features={slides:'ai-slide-designer',scripture:'scripture-assistant',song:'song-assistant'};
  let proAllowed=false,keyConfigured=false,busy=false;
  function status(message,error=false){statusNode.textContent=message;statusNode.dataset.state=error?'error':'info';}
  function updateControls(){
    const ready=proAllowed&&keyConfigured&&!busy;
    saveButton.disabled=busy||!proAllowed||keyInput.value.trim().length<12;
    clearButton.disabled=busy||!proAllowed||!keyConfigured;
    runButton.disabled=!ready||contextInput.value.trim().length<8;
    if(copyButton)copyButton.disabled=!resultNode.textContent.trim();
  }
  async function refresh(){
    try{
      const [account,config,access]=await Promise.all([desktop.getProAccountStatus(),desktop.proAiGetConfig(),desktop.checkProFeatureAccess(features[actionSelect.value])]);
      proAllowed=account?.hasProAccess===true&&access?.allowed===true;
      keyConfigured=config?.configured===true;modelInput.value=config?.model||'gpt-4o-mini';
      status(keyConfigured?'AI provider is configured. Your API key remains encrypted on this computer.':'Add your own OpenAI API key. It is encrypted locally and never shown again after saving.');
    }catch(error){proAllowed=false;keyConfigured=false;status(error.message||'Could not verify AI access.',true);}
    updateControls();
  }
  actionSelect.addEventListener('change',async()=>{
    try{const access=await desktop.checkProFeatureAccess(features[actionSelect.value]);proAllowed=access?.allowed===true;status(proAllowed?'This Pro assistant is available.':'An active ChurchFlow Pro licence is required for this assistant.',!proAllowed);}
    catch(error){proAllowed=false;status(error.message||'Could not verify access.',true);}updateControls();
  });
  keyInput.addEventListener('input',updateControls);contextInput.addEventListener('input',updateControls);
  saveButton.addEventListener('click',async()=>{
    if(!proAllowed||keyInput.value.trim().length<12||busy)return;
    busy=true;updateControls();status('Encrypting and saving provider credentials…');
    try{const result=await desktop.proAiSaveConfig({apiKey:keyInput.value.trim(),model:modelInput.value.trim()});keyInput.value='';keyConfigured=result.configured===true;status('AI provider saved securely. The key is not retained in this form or returned to the app.');}
    catch(error){status(error.message||'Could not save AI provider settings.',true);}finally{busy=false;updateControls();}
  });
  clearButton.addEventListener('click',async()=>{
    if(!proAllowed||busy||!window.confirm('Remove the encrypted AI provider key from this computer?'))return;
    busy=true;updateControls();
    try{await desktop.proAiClearConfig();keyConfigured=false;keyInput.value='';status('AI provider credentials removed from this computer.');}
    catch(error){status(error.message||'Could not remove AI credentials.',true);}finally{busy=false;updateControls();}
  });
  runButton.addEventListener('click',async()=>{
    const context=contextInput.value.trim();if(!proAllowed||!keyConfigured||context.length<8||busy)return;
    const actionName = actionSelect.selectedOptions[0]?.textContent || 'AI assistant';
    const modelName = modelInput.value.trim() || 'configured OpenAI model';
    const approved = window.confirm(`Send this ${actionName} request to OpenAI using ${modelName}? OpenAI API usage may incur charges on your account. No price is guaranteed by ChurchFlow. Continue only if you approve this request and the information you entered.`);
    if (!approved) { status('AI request cancelled. No request was sent.'); return; }
    busy=true;updateControls();resultNode.textContent='';status('ChurchFlow AI is preparing your response…');
    try{const result=await desktop.proAiRun({action:actionSelect.value,context});resultNode.textContent=result.text||'The AI provider returned an empty response.';status('Completed. Review the response before using it in a live service.');}
    catch(error){status(error.message||'The AI request failed.',true);}finally{busy=false;updateControls();}
  });
  copyButton?.addEventListener('click',async()=>{
    const value=resultNode.textContent.trim();if(!value)return;
    try{await navigator.clipboard.writeText(value);status('AI response copied.');}
    catch{status('Clipboard access is unavailable. Select the response to copy it manually.',true);}
  });
  refresh();document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
})();