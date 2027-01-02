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
  const previous = $('scripturePreviousVerse');
  const next = $('scriptureNextVerse');
  const currentReference = $('scriptureCurrentReference');
  const backgroundQuery = $('scriptureBackgroundQuery');
  const backgroundKind = $('scriptureBackgroundKind');
  const backgroundSearchButton = $('scriptureBackgroundSearch');
  const backgroundStatus = $('scriptureBackgroundStatus');
  const backgroundResults = $('scriptureBackgroundResults');
  const API = 'https://owbmfwnkkcrkeaxetktc.supabase.co/functions/v1/scripture-service';
  let catalogue = [];
  let selectedLanguage = '';
  let languageFilter = null;
  let selectedReference = '';
  let loadedPassages = [];
  let busy = false;
  let currentServiceItemId = '';
  let backgroundSearchBusy = false;
  let pendingOperatorItem = null;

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
  function cleanVerseText(value, reference) {
    let text=plainText(value);
    const escaped=String(reference||'').replace(/[.*+?^\${}()|[\]\\]/g,'\\$&');
    if(escaped) text=text.replace(new RegExp('^\\s*'+escaped+'\\s*(?:[¶:]\\s*)?','i'),'');
    return text.replace(/^\s*[¶|]+\s*/,'').replace(/\s+/g,' ').trim();
  }
  function scriptureSlideBody(passages) {
    if(!Array.isArray(passages)||!passages.length)return '';
    const reference=String(passages[0].reference||'').trim();
    const blocks=passages.map(passage=>{
      const version=String(passage.version||'').trim();
      const verse=cleanVerseText(passage.text,passage.reference||reference);
      return [version,verse].filter(Boolean).join('\n');
    });
    return [reference,...blocks].filter(Boolean).join('\n\n');
  }
  function selectedVersions() {
    const selected = catalogue.find(item => item.id === primary.value);
    return selected ? [selected] : [];
  }
  function updateControls() {
    search.disabled = busy || !primary.value || query.value.trim().length < 2;
    add.disabled = busy || loadedPassages.length !== 1;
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
  function ensureLanguageFilter() {
    if (languageFilter || !primary?.closest('label')) return;
    const label = document.createElement('label');
    label.className = 'compact-label scripture-language-filter';
    label.textContent = 'Filter versions by language';
    languageFilter = document.createElement('select');
    languageFilter.id = 'scriptureLanguageFilter';
    languageFilter.setAttribute('aria-label', 'Filter Bible versions by language');
    label.append(languageFilter);
    primary.closest('label').before(label);
    languageFilter.addEventListener('change', () => {
      selectedLanguage = languageFilter.value;
      setCatalogueOptions(primary, 'Choose a Bible version', $('scriptureVersionSearch1')?.value || '');
      updateControls();
    });
  }
  function populateLanguageFilter() {
    ensureLanguageFilter();
    if (!languageFilter) return;
    const languages = [...new Set(catalogue.map(item => String(item.language?.nameLocal || item.language?.name || 'Unknown language').trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b));
    languageFilter.replaceChildren();
    const all = document.createElement('option');
    all.value = '';
    all.textContent = 'All languages (' + catalogue.length + ')';
    languageFilter.append(all);
    languages.forEach(language => {
      const option = document.createElement('option');
      option.value = language;
      option.textContent = language + ' (' + catalogue.filter(item => String(item.language?.nameLocal || item.language?.name || 'Unknown language') === language).length + ')';
      languageFilter.append(option);
    });
    languageFilter.value = selectedLanguage;
  }
  function setCatalogueOptions(select, placeholder, searchTerm = '') {
    const old = select.value;
    const term = String(searchTerm || '').trim().toLocaleLowerCase();
    const matches = catalogue.filter(item => {
      const haystack = [item.name, item.nameLocal, item.abbreviation, item.abbreviationLocal, item.language?.name, item.language?.nameLocal, item.id].join(' ').toLocaleLowerCase();
      const languageMatches = !selectedLanguage || language === selectedLanguage;
      const searchMatches = !term || haystack.includes(term) || item.id.toLocaleLowerCase().includes(term);
      return languageMatches && searchMatches;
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
      populateLanguageFilter();
      setCatalogueOptions(primary,'Choose a Bible version',$('scriptureVersionSearch1')?.value || '');
      const languageCount = new Set(catalogue.map(item => item.language?.nameLocal || item.language?.name || 'Unknown language')).size;
      if (catalogue.length) status.textContent = catalogue.length + ' commercially redistributable/open-licence Bible versions are available across ' + languageCount + ' languages. Search by Bible name or abbreviation. One translation is displayed at a time.';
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
    const passage = passages[0];
    if (!passage) return;
    const card = document.createElement('article');
    card.className = 'scripture-parallel-card';
    const heading = document.createElement('header');
    const name = document.createElement('strong');
    name.textContent = passage.version;
    heading.append(name);
    const body = document.createElement('p');
    body.textContent = passage.text;
    card.append(heading,body);
    if (passage.copyright) { const rights=document.createElement('small');rights.textContent=passage.copyright;card.append(rights); }
    preview.append(card);
    preview.classList.remove('has-two','has-three');
  }
  async function loadReference(reference) {
    const version = selectedVersions()[0];
    if (!version) { status.textContent = 'Choose one Bible version first.'; updateControls(); return; }
    busy=true; loadedPassages=[]; add.disabled=true; updateControls();
    status.textContent='Loading '+reference+' in '+(version.nameLocal||version.name||'the selected version')+'…';
    try {
      const result=await request({action:'passage',bibleId:version.id,passageId:reference});
      const passage=result.data||{};
      const text=plainText(passage.content||'');
      if(!text) throw new Error((version.nameLocal||version.name||'The selected version')+' returned no verse text.');
      const response={reference:String(passage.reference||reference),version:String(version.nameLocal||version.name||version.abbreviation||'Bible'),text,copyright:String(version.copyright||passage.copyright||'')};
      selectedReference=reference; loadedPassages=[response];
      if(currentServiceItemId) window.dispatchEvent(new CustomEvent('churchflow:update-scripture-item',{detail:{id:currentServiceItemId,reference:response.reference,title:response.reference,translation:response.version,versionIds:[version.id],body:scriptureSlideBody([response])}}));
      renderPassages([response]); currentReference.textContent=response.reference; status.textContent='Loaded '+response.version+'. Use Previous verse and Next verse to move through the passage.'; query.value=response.reference;
    } catch(error) { selectedReference=reference;loadedPassages=[];preview.textContent=error.message||'Could not load the selected verse.';status.textContent=error.message||'Could not load the selected verse.'; }
    finally {busy=false;updateControls();}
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
      status.textContent=found.length ? 'Choose a result to load it in the selected Bible version.' : (data.notice || 'No results found. Try a direct reference such as John 3:16.');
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
  function stripHtml(value) {
    const node=document.createElement('div'); node.innerHTML=String(value||'');
    return (node.textContent||'').replace(/\s+/g,' ').trim();
  }
  function allowedLicense(value) {
    const license=String(value||'').toLowerCase();
    if (/non.?commercial|no.?derivatives|cc by-nc|cc by-nd|all rights reserved/.test(license)) return false;
    return license === 'public domain' || /^cc0(?:\s|$)/.test(license) || /^cc by(?:-sa)?(?:\s|$)/.test(license) || /^creative commons attribution(?:-sharealike)?/.test(license);
  }
  const unsuitableBackgroundSubject = /\b(nude|nudity|erotic|porn|adult|occult|witchcraft|satanic|demon|horror|gore|blood|torture|flagellation|crucifixion|execution|warfare|weapon|casino|nightclub|alcohol|smoking|vape|gambling|carrying the cross|way to calvary|passion of christ|crown of thorns|scourging|martyrdom|wounds)\b/i;
  const suitableBackgroundSubject = /\b(bible|scripture|church|cathedral|stained glass|cross|christ|jesus|resurrection|empty tomb|nativity|manger|shepherd|lamb|dove|holy spirit|creation|sunrise|sunset|mountain|landscape|nature|forest|ocean|sea|river|water|sky|cloud|star|light|worship|prayer|peace|hope|grace|flower|garden|field|tree|olive|heaven|angel|golden|abstract|background|texture|scenic|calm|serene)\b/i;
  function isSuitableBackground(title, description, artist) {
    const subject=[title,description,artist].map(value=>stripHtml(value||'')).join(' ');
    return Boolean(suitableBackgroundSubject.test(subject) && !unsuitableBackgroundSubject.test(subject));
  }
  async function fetchBackgroundAssets(term, requestedKind) {
    // Wikimedia Commons' API does not use the Google-style filetype:bitmap
    // and filetype:video operators. Search ordinary Commons terms, then classify
    // every result by its actual upload extension and MIME metadata below.
    const searchTokens = term.match(/[a-z0-9]+/gi) || [];
    const searchTerm = [...searchTokens, ...(requestedKind === 'video' ? ['video'] : [])].join(' OR ') || term;
    const params=new URLSearchParams({action:'query',format:'json',origin:'*',generator:'search',gsrnamespace:'6',gsrlimit:'50',gsrsort:'relevance',gsrsearch:searchTerm,prop:'imageinfo',iiprop:'url|mime|size|extmetadata',iiurlwidth:'480',iiextmetadatafilter:'LicenseShortName|LicenseUrl|Artist|Credit|ImageDescription'});
    const response=await fetch('https://commons.wikimedia.org/w/api.php?'+params.toString(),{headers:{Accept:'application/json'}});
    if(!response.ok)throw new Error('The media catalogue returned HTTP '+response.status+'.');
    const payload=await response.json();
    return Object.values(payload.query?.pages||{}).map(page=>{
      const info=page.imageinfo?.[0]; if(!info)return null;
      const mime=String(info.mime||'').toLowerCase();
      const url=String(info.url||'');
      if(!url.startsWith('https://upload.wikimedia.org/wikipedia/commons/'))return null;
      const extension=url.split('?')[0].split('.').pop().toLowerCase();
      const videoExtensions=['mp4','webm','ogv'];
      const imageExtensions=['jpg','jpeg','png','webp'];
      // Commons can label Ogg/WebM video files with application/* MIME types.
      // Trust the verified upload extension first, then use MIME as a fallback.
      const type=videoExtensions.includes(extension)||mime.startsWith('video/')?'video':imageExtensions.includes(extension)||mime.startsWith('image/')?'image':'';
      if(!type||(requestedKind!=='all'&&requestedKind!==type))return null;
      if(type==='video'&&!videoExtensions.includes(extension))return null;
      if(type==='image'&&!imageExtensions.includes(extension))return null;
      const meta=info.extmetadata||{};
      const license=stripHtml(meta.LicenseShortName?.value||'');
      if(!allowedLicense(license))return null;
      const size=Number(info.size||0);
      if(size>250*1024*1024)return null;
      const title=String(page.title||'').replace(/^File:/,'');
      const artist=stripHtml(meta.Artist?.value||meta.Credit?.value||'');
      const description=stripHtml(meta.ImageDescription?.value||'');
      if(!isSuitableBackground(title,description,artist))return null;
      const sourcePage='https://commons.wikimedia.org/wiki/'+encodeURIComponent(String(page.title||'').replace(/ /g,'_'));
      return {name:title,url,thumb:info.thumburl||url,type,license,licenseUrl:stripHtml(meta.LicenseUrl?.value||''),attribution:artist,sourcePage,size};
    }).filter(Boolean);
  }
  async function fetchOpenverseImages(term) {
    const params = new URLSearchParams({
      q: term,
      page_size: '20',
      license: 'cc0,pdm,by,by-sa',
      source: 'flickr',
      mature: 'false'
    });
    const response = await fetch('https://api.openverse.org/v1/images/?' + params.toString(), {
      headers: { Accept: 'application/json' }
    });
    if (!response.ok) throw new Error('Openverse returned HTTP ' + response.status + '.');
    const payload = await response.json();
    const licenseNames = { cc0: 'CC0', pdm: 'Public Domain', by: 'CC BY', 'by-sa': 'CC BY-SA' };
    return (Array.isArray(payload.results) ? payload.results : []).map(item => {
      const id = String(item.id || '');
      const licenseSlug = String(item.license || '').toLowerCase();
      const url = String(item.url || '');
      let parsedUrl;
      try { parsedUrl = new URL(url); } catch { return null; }
      if (!/^[0-9a-f-]{36}$/i.test(id) || parsedUrl.protocol !== 'https:' ||
          parsedUrl.hostname !== 'live.staticflickr.com' ||
          !['cc0','pdm','by','by-sa'].includes(licenseSlug)) return null;
      const extension = parsedUrl.pathname.split('.').pop().toLowerCase();
      if (!['jpg','jpeg','png','webp'].includes(extension)) return null;
      const title = stripHtml(item.title || '');
      const creator = stripHtml(item.creator || '');
      const attribution = stripHtml(item.attribution || [title, creator].filter(Boolean).join(' by '));
      const sourcePage = String(item.foreign_landing_url || '');
      if (!title || !/^https:\/\/(www\.)?flickr\.com\//i.test(sourcePage) ||
          !isSuitableBackground(title, item.description || '', creator)) return null;
      const thumb = String(item.thumbnail || url);
      let parsedThumb;
      try { parsedThumb = new URL(thumb); } catch { parsedThumb = parsedUrl; }
      return {
        id: 'openverse-' + id,
        openverseId: id,
        provider: 'openverse-flickr',
        licenseSlug,
        name: title,
        url,
        thumb: parsedThumb.protocol === 'https:' && parsedThumb.hostname === 'live.staticflickr.com' ? thumb : url,
        type: 'image',
        license: licenseNames[licenseSlug] + (item.license_version ? ' ' + String(item.license_version) : ''),
        licenseUrl: String(item.license_url || ''),
        attribution,
        sourcePage
      };
    }).filter(Boolean);
  }
  async function searchBackgrounds() {
    const term=backgroundQuery.value.trim();
    if(term.length<2||backgroundSearchBusy)return;
    backgroundSearchBusy=true; backgroundSearchButton.disabled=true;
    backgroundStatus.textContent='Finding licensed images and videos for this collection…'; backgroundResults.replaceChildren();
    try {
      const kind=backgroundKind.value;
      const searches = kind === 'video'
        ? [fetchBackgroundAssets(term, 'video')]
        : kind === 'all'
          ? [fetchBackgroundAssets(term, 'image'), fetchOpenverseImages(term), fetchBackgroundAssets(term, 'video')]
          : [fetchBackgroundAssets(term, 'image'), fetchOpenverseImages(term)];
      const settled = await Promise.allSettled(searches);
      const assets = settled.filter(result => result.status === 'fulfilled').flatMap(result => result.value);
      if (!assets.length && settled.every(result => result.status === 'rejected')) {
        throw new Error('Wikimedia Commons and Openverse are temporarily unavailable. Please try again later.');
      }
      const unique=[...new Map(assets.map(asset=>[asset.url,asset])).values()];
      renderBackgroundResults(unique);
      if (!unique.length) {
        backgroundStatus.textContent = 'No verified online backgrounds matched this search. You can still use ChurchFlow’s built-in offline Scripture scenes below.';
        renderBuiltInBackgroundOptions();
      }
      if(kind==='all') {
        const images=unique.filter(asset=>asset.type==='image').length;
        const videos=unique.filter(asset=>asset.type==='video').length;
        const complete=images>=2&&videos>=2;
        backgroundStatus.textContent=complete
          ? 'Collection ready: '+images+' reusable images and '+videos+' reusable videos found for “'+term+'”.'
          : 'Collection incomplete: found '+images+' verified reusable image(s) and '+videos+' verified reusable video(s) for “'+term+'”. You can use any result shown below; more videos may be available with a video-specific search. ChurchFlow never counts an item unless its reuse licence and attribution are verified.';
      } else {
        backgroundStatus.textContent=unique.length?unique.length+' church-appropriate, reusable '+kind+(unique.length===1?'':'s')+' found for “'+term+'”. Choose Preview or Use background.':'No suitable reusable media was found for “'+term+'”. Try another search phrase or choose a Scripture & worship collection.';
      }
      if (!unique.length) backgroundStatus.textContent += ' ChurchFlow’s built-in offline scenes are available below.';
    } catch(error) {
      backgroundStatus.textContent=(error.message||'Could not search the media catalogue.')+' ChurchFlow’s built-in offline scenes are available below.';
      renderBuiltInBackgroundOptions();
    } finally {backgroundSearchBusy=false;backgroundSearchButton.disabled=false;}
  }
  function renderBuiltInBackgroundOptions() {
    backgroundResults.replaceChildren();
    const section=document.createElement('section');section.className='scripture-background-media-group';
    const heading=document.createElement('h4');heading.className='scripture-background-media-heading';heading.textContent='Built-in offline Scripture scenes';
    const grid=document.createElement('div');grid.className='scripture-background-media-grid';
    const scenes=[['creation','Creation'],['still-waters','Still Waters'],['cross','Cross & Resurrection'],['prayer','Prayer Garden']];
    for(const [sceneId,label] of scenes){
      const card=document.createElement('article');card.className='scripture-background-result scripture-background-offline-result';
      const media=document.createElement('img');media.className='scripture-background-result-media';media.alt=label+' background preview';media.loading='lazy';media.src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#243b59"/><stop offset="1" stop-color="#b18a70"/></linearGradient></defs><rect width="16" height="9" fill="url(#g)"/></svg>');
      const content=document.createElement('div');content.className='scripture-background-result-content';
      const title=document.createElement('strong');title.className='scripture-background-result-title';title.textContent=label;
      const meta=document.createElement('span');meta.className='scripture-background-result-meta';meta.textContent='OFFLINE · CHURCHFLOW ORIGINAL ARTWORK';
      const button=document.createElement('button');button.type='button';button.className='btn btn-primary';button.textContent='Use offline scene';
      button.addEventListener('click',async()=>{
        if(button.disabled)return;
        button.disabled=true;button.textContent='Applying…';
        const timeout=new Promise((_,reject)=>setTimeout(()=>reject(new Error('ChurchFlow took too long to save this scene. Please try again.')),15000));
        try{
          if(!window.churchflowDesktop?.generateScriptureMedia)throw new Error('Built-in Scripture backgrounds are unavailable in this app build.');
          const asset=await Promise.race([window.churchflowDesktop.generateScriptureMedia({action:'builtin-save',sceneId}),timeout]);
          await applyBackground(asset,button);
        }catch(error){backgroundStatus.textContent=error.message||'Could not apply this offline scene.';button.disabled=false;button.textContent='Try again';}
      });
      content.append(title,meta,button);card.append(media,content);grid.append(card);
      if(window.churchflowDesktop?.generateScriptureMedia){
        window.churchflowDesktop.generateScriptureMedia({action:'builtin-preview',sceneId}).then(asset=>{if(asset?.previewDataUrl)media.src=asset.previewDataUrl;}).catch(()=>{});
      }
    }
    section.append(heading,grid);backgroundResults.append(section);
  }
  function renderBackgroundResults(assets) {
    backgroundResults.replaceChildren();
    const groups=[{type:'image',title:'Images'},{type:'video',title:'Videos'}];
    groups.forEach(group=>{
      const items=assets.filter(asset=>asset.type===group.type);
      if(!items.length)return;
      const section=document.createElement('section');section.className='scripture-background-media-group';
      const heading=document.createElement('h4');heading.className='scripture-background-media-heading';
      heading.textContent=group.title+' ('+items.length+')';section.append(heading);
      const grid=document.createElement('div');grid.className='scripture-background-media-grid';
      items.forEach(asset=>{
        const card=document.createElement('article');card.className='scripture-background-result';
        const media=document.createElement('img');media.className='scripture-background-result-media';media.src=asset.thumb;media.alt=asset.name;media.loading='lazy';
        const content=document.createElement('div');content.className='scripture-background-result-content';
        const title=document.createElement('strong');title.className='scripture-background-result-title';title.textContent=asset.name;
        const meta=document.createElement('span');meta.className='scripture-background-result-meta';meta.textContent=[asset.type.toUpperCase(),asset.license,asset.attribution].filter(Boolean).join(' · ');
        const actions=document.createElement('div');actions.className='scripture-background-result-actions';
        const previewButton=document.createElement('button');previewButton.type='button';previewButton.className='btn btn-subtle';previewButton.textContent='Preview';
        previewButton.addEventListener('click',()=>{
          const existing=card.querySelector('video');
          if(existing){existing.remove();media.hidden=false;previewButton.textContent='Preview';return;}
          if(asset.type==='video'){
            media.hidden=true;const video=document.createElement('video');video.className='scripture-background-result-preview';video.src=asset.url;video.muted=true;video.loop=true;video.autoplay=true;video.playsInline=true;video.controls=true;card.insertBefore(video,content);previewButton.textContent='Hide preview';
          } else {media.hidden=false;previewButton.textContent='Image preview';backgroundStatus.textContent=asset.name+' is previewed in the result card. Choose Use background to apply it.';}
        });
        const useButton=document.createElement('button');useButton.type='button';useButton.className='btn btn-primary';useButton.textContent='Use background';
        useButton.addEventListener('click',()=>applyBackground(asset,useButton));
        actions.append(previewButton,useButton);content.append(title,meta,actions);card.append(media,content);grid.append(card);
      });
      section.append(grid);backgroundResults.append(section);
    });
  }
  async function applyBackground(asset,button) {
    if(button.disabled)return;
    button.disabled=true;button.textContent='Adding…';
    backgroundStatus.textContent='Preparing '+asset.name+' inside ChurchFlow…';
    try {
      let background={type:asset.type,url:asset.url,name:asset.name,license:asset.license,attribution:asset.attribution,sourcePage:asset.sourcePage,provider:asset.provider||'wikimedia',openverseId:asset.openverseId||'',licenseSlug:asset.licenseSlug||''};
      if(window.churchflowDesktop?.downloadScriptureBackground) {
        background=await window.churchflowDesktop.downloadScriptureBackground(background);
      }
      window.dispatchEvent(new CustomEvent('churchflow:set-scripture-background',{detail:{id:currentServiceItemId,background}}));
      backgroundStatus.textContent=asset.name+' is now applied to the Scripture item'+(background.url.startsWith('file:')?' and saved locally for offline use.':'.');
      button.textContent='Applied';
    } catch(error) {
      backgroundStatus.textContent=error.message||'Could not add this background.';
      button.disabled=false;button.textContent='Try again';
    }
  }
  async function loadOperatorItem(item, openDialog = true) {
    if(!item||item.type!=='scripture')return;
    pendingOperatorItem=item;
    currentServiceItemId=String(item.id||'');
    if(openDialog&&!dialog.open)dialog.showModal();
    if(!catalogue.length)await loadCatalogue();
    if(!catalogue.length)return;
    const ids=Array.isArray(item.versionIds)?item.versionIds:[];
    if(ids.length){ primary.value=ids[0]||''; }
    else {
      const names=String(item.translation||'').split(/\s*\/\s*/);
      const matched=names.map(name=>catalogue.find(entry=>(entry.nameLocal||entry.name||'').toLowerCase()===name.toLowerCase()||(entry.abbreviation||'').toLowerCase()===name.toLowerCase())).filter(Boolean);
      if(matched.length) primary.value=matched[0].id;
    }
    if(item.reference){selectedReference=String(item.reference);query.value=selectedReference;updateControls();await loadReference(selectedReference);}
    else {status.textContent='This Scripture item has no saved reference. Enter a Bible reference to continue verse navigation.';updateControls();}
  }
  function addToService() {
    if (!loadedPassages.length || add.disabled) return;
    const reference=loadedPassages[0].reference;
    const id='scripture-'+Date.now()+'-'+Math.random().toString(36).slice(2,10);
    currentServiceItemId=id;
    const body=scriptureSlideBody(loadedPassages);
    const versions=[loadedPassages[0].version];
    window.dispatchEvent(new CustomEvent('churchflow:add-scripture-to-service',{detail:{
      id,title:reference,reference,translation:versions[0],body,
      source:'ChurchFlow online Bible versions',versions,versionIds:[selectedVersions()[0]?.id].filter(Boolean)
    }}));
    status.textContent=reference+' added to the service order.';
    dialog.close();
  }
  function init() {
    openButton?.addEventListener('click',()=>{dialog.showModal();if(!catalogue.length)loadCatalogue();if(!backgroundResults.childElementCount)renderBuiltInBackgroundOptions();});
    $('closeScriptureDisplay')?.addEventListener('click',()=>dialog.close());
    backgroundSearchButton?.addEventListener('click', searchBackgrounds);
    backgroundQuery?.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); searchBackgrounds(); } });
    $('cancelScriptureDisplay')?.addEventListener('click',()=>dialog.close());
    retry?.addEventListener('click',loadCatalogue);
    renderBuiltInBackgroundOptions();
    window.addEventListener('churchflow:scripture-media-generated', event => {
      const asset = event.detail;
      if (!asset || !['image','video'].includes(asset.type) || typeof asset.url !== 'string') return;
      const applyButton = document.createElement('button');
      applyBackground(asset, applyButton);
    });
    document.querySelectorAll('[data-scripture-background-query]').forEach(button=>button.addEventListener('click',()=>{
      const term=String(button.dataset.scriptureBackgroundQuery||'').trim();
      if(!term)return;
      backgroundQuery.value=term;
      document.querySelectorAll('[data-scripture-background-query]').forEach(preset=>preset.classList.toggle('is-active',preset===button));
      searchBackgrounds();
    }));

    window.addEventListener('churchflow:operator-scripture-navigation',event=>{const direction=Number(event.detail?.direction);if(direction===-1||direction===1)moveVerse(direction);});
    window.addEventListener('churchflow:operator-scripture-context',event=>{if(event.detail)loadOperatorItem(event.detail,false);});
    window.addEventListener('churchflow:operator-scripture-load',event=>{if(event.detail)loadOperatorItem(event.detail,true);});
    primary?.addEventListener('change',()=>{updateControls();if(selectedReference)loadReference(selectedReference);});
    $('scriptureVersionSearch1')?.addEventListener('input',event=>{setCatalogueOptions(primary,'Choose a Bible version',event.target.value);updateControls();});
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
