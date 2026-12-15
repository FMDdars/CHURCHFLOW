'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const dialog = $('scriptureDisplayDialog');
  const openButton = $('openScriptureDisplay');
  const primary = $('scriptureOnlineTranslation');
  const query = $('scriptureOnlineQuery');
  const search = $('scriptureOnlineSearch');
  const status = $('scriptureOnlineStatus');
  const results = $('scriptureOnlineResults');
  const preview = $('scriptureOnlinePreview');
  const add = $('addOnlineScriptureToService');
  const retry = $('scriptureOnlineRetry');
  const count = $('scriptureCompareCount');
  const compare2 = $('scriptureCompareVersion2');
  const compare3 = $('scriptureCompareVersion3');
  const versionSearches = [ $('scriptureVersionSearch1'), $('scriptureVersionSearch2'), $('scriptureVersionSearch3') ];
  const slot2 = $('scriptureCompareSlot2');
  const slot3 = $('scriptureCompareSlot3');
  const previous = $('scripturePreviousVerse');
  const next = $('scriptureNextVerse');
  const currentReference = $('scriptureCurrentReference');
  const API = 'https://owbmfwnkkcrkeaxetktc.supabase.co/functions/v1/scripture-service';
  let catalogue = [];
  let selectedReference = '';
  let loadedPassages = [];
  let busy = false;

  async function request(payload) {
    const response = await fetch(API, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'The Scripture service request failed.');
    return data;
  }
  function plainText(value) {
    const parsed = new DOMParser().parseFromString(String(value || ''), 'text/html');
    return (parsed.body.textContent || '').replace(/\s+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
  }
  function selectedVersions() {
    const ids = [primary.value];
    if (Number(count.value) >= 2) ids.push(compare2.value);
    if (Number(count.value) >= 3) ids.push(compare3.value);
    return [...new Set(ids.filter(Boolean))].map(id => catalogue.find(item => item.id === id)).filter(Boolean);
  }
  function updateControls() {
    const amount = Number(count.value || 1);
    slot2.hidden = amount < 2;
    slot3.hidden = amount < 3;
    const valid = selectedVersions().length === amount;
    search.disabled = busy || !primary.value || query.value.trim().length < 2;
    add.disabled = busy || !loadedPassages.length || !valid;
    const parsedReference = parseReference(selectedReference);
    previous.disabled = busy || !parsedReference;
    next.disabled = busy || !parsedReference;
  }
  function isSingleVerse(ref) {
    return /^(?:[1-3]\s*)?[A-Za-z][A-Za-z .'-]*\s+\d+:\d+$/.test(ref.trim());
  }
  function parseReference(ref) {
    const match = String(ref).trim().match(/^(.*?)\s+(\d+):(\d+)$/);
    return match ? {book:match[1].trim(),chapter:Number(match[2]),verse:Number(match[3])} : null;
  }
  function setCatalogueOptions(select, placeholder, searchTerm = '') {
    const old = select.value;
    const term = String(searchTerm || '').trim().toLocaleLowerCase();
    const matches = catalogue.filter(item => {
      const haystack = [item.name, item.nameLocal, item.abbreviation, item.abbreviationLocal, item.language?.name, item.language?.nameLocal, item.id].join(' ').toLocaleLowerCase();
      return !term || haystack.includes(term) || item.id.toLocaleLowerCase().includes(term);
    });
    const selectedItem = catalogue.find(item => item.id === old);
    if (selectedItem && !matches.some(item => item.id === old)) matches.unshift(selectedItem);
    select.replaceChildren();
    const first = document.createElement('option'); first.value=''; first.textContent=term && !matches.length ? 'No matching Bible versions' : placeholder; select.append(first);
    matches.forEach(item => {
      const option = document.createElement('option');
      option.value = item.id;
      const abbr = item.abbreviationLocal || item.abbreviation || '';
      option.textContent = (item.nameLocal || item.name || abbr || 'Bible') + (abbr ? ' ('+abbr+')' : '') + ' · ' + (item.language?.nameLocal || item.language?.name || 'Unknown language');
      select.append(option);
    });
    if ([...select.options].some(option => option.value === old)) select.value = old;
  }
  async function loadCatalogue() {
    status.textContent = 'Loading available Bible versions…';
    try {
      const response = await request({action:'list-bibles'});
      catalogue = Array.isArray(response.data) ? response.data : [];
      [primary,compare2,compare3].forEach((select,index) => setCatalogueOptions(select,index===0?'Choose a Bible version':'Choose another Bible version',versionSearches[index]?.value || ''));
      if (catalogue.length) status.textContent = catalogue.length + ' eligible Bible versions are available. Select one, two or three editions.';
      else status.textContent = 'No eligible Bible versions were returned by the provider.';
      retry.hidden = true;
    } catch (error) {
      status.textContent = error.message || 'Could not load Bible versions. Try again.';
      retry.hidden = false;
    }
    updateControls();
  }
  function renderPassages(passages) {
    preview.replaceChildren();
    passages.forEach((passage,index) => {
      const card = document.createElement('article');
      card.className = 'scripture-parallel-card';
      const heading = document.createElement('header');
      const name = document.createElement('strong');
      name.textContent = passage.version;
      const ref = document.createElement('span');
      ref.textContent = passage.reference;
      heading.append(name,ref);
      const body = document.createElement('p');
      body.textContent = passage.text;
      card.append(heading,body);
      if (passage.copyright) {
        const rights = document.createElement('small');
        rights.textContent = passage.copyright;
        card.append(rights);
      }
      preview.append(card);
    });
    preview.classList.toggle('has-two',passages.length===2);
    preview.classList.toggle('has-three',passages.length===3);
  }
  async function loadReference(reference) {
    const versions = selectedVersions();
    if (!versions.length || versions.length !== Number(count.value)) {
      status.textContent = 'Choose a different Bible version for each comparison column.';
      updateControls();
      return;
    }
    busy = true; loadedPassages=[]; add.disabled=true; updateControls();
    status.textContent = 'Loading ' + reference + ' in ' + versions.length + ' Bible version(s)…';
    try {
      const responses = await Promise.all(versions.map(async version => {
        const result = await request({action:'passage',bibleId:version.id,passageId:reference});
        const passage = result.data || {};
        const text = plainText(passage.content || '');
        if (!text) throw new Error((version.nameLocal || version.name || 'A selected version') + ' returned no verse text.');
        return {
          reference:String(passage.reference || reference),
          version:String(version.nameLocal || version.name || version.abbreviation || 'Bible'),
          text,
          copyright:String(version.copyright || passage.copyright || '')
        };
      }));
      selectedReference = reference;
      loadedPassages = responses;
      renderPassages(responses);
      currentReference.textContent = responses[0].reference;
      status.textContent = 'Loaded ' + responses.length + ' version(s). Use Previous verse and Next verse to move through the passage.';
      query.value = responses[0].reference;
    } catch (error) {
      selectedReference = reference;
      loadedPassages = [];
      preview.textContent = error.message || 'Could not load the selected verse in every chosen version.';
      status.textContent = error.message || 'Could not load the selected verse.';
    } finally {
      busy=false; updateControls();
    }
  }
  function renderSearchResults(items) {
    results.replaceChildren();
    if (!items.length) { results.textContent='No matching passages were found.'; return; }
    items.forEach(item => {
      const button=document.createElement('button');
      button.type='button'; button.className='scripture-online-result';
      const title=document.createElement('strong'); title.textContent=String(item.reference || 'Scripture result');
      const excerpt=document.createElement('span'); excerpt.textContent=plainText(item.content || item.text || '').slice(0,200);
      button.append(title,excerpt);
      button.addEventListener('click',()=>loadReference(String(item.reference || '')));
      results.append(button);
    });
  }
  async function searchScripture() {
    const value=query.value.trim();
    if (!value || busy) return;
    if (isSingleVerse(value) || /^(?:[1-3]\s*)?[A-Za-z][A-Za-z .'-]*\s+\d+:\d+(?:\s*[-–]\s*\d+(?::\d+)?)?$/.test(value)) {
      await loadReference(value); return;
    }
    if (!primary.value) return;
    busy=true; updateControls(); results.textContent='Searching the primary Bible version…';
    try {
      const response=await request({action:'search',bibleId:primary.value,query:value});
      const data=response.data || {};
      const found=Array.isArray(data.passages) && data.passages.length ? data.passages : (Array.isArray(data.verses)?data.verses:[]);
      renderSearchResults(found);
      status.textContent=found.length ? 'Choose a result to compare it across your selected versions.' : (data.notice || 'No results found. Try a direct reference such as John 3:16.');
    } catch(error) { results.textContent=error.message || 'Scripture search failed.'; status.textContent=error.message || 'Scripture search failed.'; }
    finally { busy=false; updateControls(); }
  }
  async function moveVerse(direction) {
    if (!selectedReference || !primary.value || busy) return;
    busy = true;
    updateControls();
    try {
      const result = await request({action:'navigate-verse',bibleId:primary.value,passageId:selectedReference,direction});
      const target = result.data?.reference;
      if (!target || result.data?.boundary) {
        status.textContent = direction > 0 ? 'You have reached the end of this Bible.' : 'You have reached the beginning of this Bible.';
        return;
      }
      await loadReference(target);
    } catch (error) {
      status.textContent = error.message || 'Could not move to the adjacent verse.';
    } finally {
      busy = false;
      updateControls();
    }
  }
  function addToService() {
    if (!loadedPassages.length || add.disabled) return;
    const reference=loadedPassages[0].reference;
    const body=loadedPassages.map(item => item.reference+' · '+item.version+'\n'+item.text+(item.copyright?'\n'+item.copyright:'')).join('\n\n──────────\n\n');
    const versions=loadedPassages.map(item=>item.version);
    window.dispatchEvent(new CustomEvent('churchflow:add-scripture-to-service',{detail:{
      title:reference+' · '+versions.join(' / '),reference,translation:versions.join(' / '),body,
      source:'ChurchFlow online Bible versions',versions
    }}));
    status.textContent=reference+' added to the service order.';
    dialog.close();
  }
  function init() {
    openButton?.addEventListener('click',()=>{dialog.showModal();if(!catalogue.length)loadCatalogue();});
    $('closeScriptureDisplay')?.addEventListener('click',()=>dialog.close());
    $('cancelScriptureDisplay')?.addEventListener('click',()=>dialog.close());
    retry?.addEventListener('click',loadCatalogue);
    [primary,compare2,compare3,count].forEach(el=>el?.addEventListener('change',()=>{updateControls();if(selectedReference)loadReference(selectedReference);}));
    versionSearches.forEach((input,index)=>input?.addEventListener('input',()=>{
      const selects=[primary,compare2,compare3];
      const placeholders=['Choose a Bible version','Choose another Bible version','Choose another Bible version'];
      setCatalogueOptions(selects[index],placeholders[index],input.value);
      updateControls();
    }));
    query?.addEventListener('input',updateControls);
    query?.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();searchScripture();}});
    search?.addEventListener('click',searchScripture);
    previous?.addEventListener('click',()=>moveVerse(-1));
    next?.addEventListener('click',()=>moveVerse(1));
    add?.addEventListener('click',addToService);
    updateControls();
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init,{once:true}); else init();
})();
