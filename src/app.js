const $ = (selector) => document.querySelector(selector);

const starter = [
  { id: 's1', type: 'song', title: 'Great Is Thy Faithfulness', body: 'Great is Thy faithfulness, O God my Father\nThere is no shadow of turning with Thee\n---\nThou changest not, Thy compassions, they fail not\nAs Thou hast been, Thou forever wilt be' },
  { id: 's2', type: 'song', title: 'How Great Thou Art', body: 'O Lord my God, when I in awesome wonder\nConsider all the worlds Thy hands have made\n---\nThen sings my soul, my Saviour God, to Thee\nHow great Thou art, how great Thou art' },
  { id: 'p1', type: 'slide', title: 'Welcome & Announcements', body: "WELCOME TO WORSHIP\nWe are glad you are here.\n---\nCHURCH ANNOUNCEMENTS\nPlease take note of this week's activities." }
];

let data = load();
let tab = 'songs';
let draggedServiceId = null;
let searchOpen = false;
let selected = null;
let slideIndex = 0;
let slidePreviewZoom = Math.max(140, Math.min(320, Number(localStorage.getItem('churchflow-slide-preview-zoom')) || 190));
let liveIndex = 0;
let liveBlank = false;
let liveCleared = false;
let beforeBlack = null;
let restoringLiveSession = false;
let liveItem = null;
let displayWindows = [];
let nextDisplayNumber = 1;
let displayOpenPending = false;
let editingId = null;
let onlineResults = [];
let showMyLyricsLibrary = false;
let onlineSearchTimer = null;
let onlineSearchRequest = 0;
let loadedOnlineHymn = null;
let controllerPreviewDataUrl = '';
let controllerPreviewBusy = false;
let animatedBackgroundBusy = false;
let ndiFrameBusy = false;
let ndiFrameCanvas = null;
let ndiFrameContext = null;
let ndiFrameCanvasWidth = 0;
let ndiFrameCanvasHeight = 0;
let ndiRefreshFrameTick = 0;
let backgroundRefreshUrl = '';
let cameraStream = null;
let cameraInputAllowed = false;
let liveCaptionText = '';
let liveCaptionVisible = false;
let pdfjsPromise = null;
const presentationDocs = new Map();
let presenterItemId = null;
let presenterSelectedIndex = 0;
let ndiActive = false;
let ndiReceiverMonitorTimer = null;
let commandCentreAllowed = false;
let commandCentreAccessCheckAt = 0;
let commandCentreAccessCheckInFlight = false;
let commandCentreControllerRunning = false;
let commandCentreControllerSessions = [];
let backgroundImageCache = null;
let backgroundVideoReadyUrl = null;
let programMediaVideo = null;
let programMediaImage = null;
let programMediaImageUrl = '';
let presentationFrameCache = null;
let backgroundRefreshTimer = null;
let backgroundFrameSource = null;
let backgroundVideoFrameCallback = null;
let backgroundOutputCanvas = null;
let backgroundScheduleTimer = null;
let activeBackgroundScheduleId = null;
let motionBackgroundAllowed = false;
// On while the tour runs: nothing is saved and nothing leaves this window.
let practiceMode = false;

function defaultData() {
  return { items: starter, service: ['s1', 'p1'], outputMode: 'full', lyricsLinesPerSlide: 2, lyricsStyle: { fontFamily: 'Arial', fontSize: 62, fontColor: '#ffffff', outlineColor: '#000000', outlineWidth: 0, textAlign: 'center', verticalPosition: 50, horizontalPosition: 50, bold: false, italic: false }, transition: 'fade', transitionDuration: 320, background: null, backgroundSchedule: [], lowerThird: { enabled: false, title: '', subtitle: '', accentColor: '#d6b36a' }, branding: { churchName: '', accentColor: '#526fe5', logoDataUrl: '', showOnAnnouncements: false }, camera: { deviceId:'', enabled:false, overlay:false, position:'bottom-right', size:'medium' }, shortcuts: { next: 'ArrowRight', previous: 'ArrowLeft', blackout: 'b', clear: 'Escape', save: 'Ctrl+S', search: 'Ctrl+F', goLive: 'F5', focus: 'F6', first: 'Home', last: 'End' }, ndi: { name: 'ChurchFlow - Main Output', profile: '1080p · 60 fps' } };
}

function load() {
  try {
    const stored = JSON.parse(localStorage.getItem('churchflow-data'));
    if (!stored || !Array.isArray(stored.items)) return defaultData();
    const defaults = defaultData();
    const legacyLyricsStyle = stored.lyricsStyle || stored.items.find((item) => item?.type === 'song' && item.lyricsStyle && typeof item.lyricsStyle === 'object')?.lyricsStyle;
    return { ...defaults, ...stored, lyricsStyle: { ...defaults.lyricsStyle, ...(legacyLyricsStyle || {}) }, transition: ['none','fade','slide-left','slide-right','zoom'].includes(stored.transition) ? stored.transition : 'fade', transitionDuration: Math.max(100, Math.min(1200, Number(stored.transitionDuration) || 320)), items: stored.items, service: Array.isArray(stored.service) ? stored.service : [], backgroundSchedule: Array.isArray(stored.backgroundSchedule) ? stored.backgroundSchedule.filter((entry) => entry && typeof entry.id === 'string' && typeof entry.url === 'string' && ['image','video'].includes(entry.type) && /^([01]\d|2[0-3]):[0-5]\d$/.test(entry.start) && /^([01]\d|2[0-3]):[0-5]\d$/.test(entry.end) && entry.start !== entry.end).slice(0, 20) : [], camera: { ...defaultData().camera, ...(stored.camera || {}) }, lowerThird: { ...defaultData().lowerThird, ...(stored.lowerThird || {}) }, branding: { ...defaultData().branding, ...(stored.branding || {}) }, shortcuts: { ...defaultData().shortcuts, ...(stored.shortcuts || {}) } };
  } catch { return defaultData(); }
}

function scheduleWindowContains(entry, date = new Date()) {
  const start = String(entry?.start || ''), end = String(entry?.end || '');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end) || start === end) return false;
  const current = date.getHours() * 60 + date.getMinutes();
  const minutes = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
  const from = minutes(start), until = minutes(end);
  return from < until ? current >= from && current < until : current >= from || current < until;
}
function getActiveBackground(date = new Date()) {
  if (motionBackgroundAllowed) {
    const active = (data.backgroundSchedule || []).find((entry) => scheduleWindowContains(entry, date));
    if (active) return active;
  }
  return data.background || null;
}
async function refreshScheduledBackground(force = false) {
  try {
    const access = await window.churchflowDesktop?.checkProFeatureAccess?.('motion-backgrounds');
    motionBackgroundAllowed = access?.allowed === true;
  } catch { motionBackgroundAllowed = false; }
  const active = motionBackgroundAllowed ? (data.backgroundSchedule || []).find((entry) => scheduleWindowContains(entry)) : null;
  const nextId = active?.id || '';
  if (!force && nextId === activeBackgroundScheduleId) return;
  activeBackgroundScheduleId = nextId;
  backgroundImageCache = null;
  backgroundVideoReadyUrl = null;
  startBackgroundRefreshLoop();
  refreshBackgroundControls();
  if (liveItem && !liveBlank) await sendDisplays().catch(console.warn);
}
function getDisplayTransition(display, routeKey) {
  const changed = display.__churchflowLastTransitionKey !== routeKey;
  display.__churchflowLastTransitionKey = routeKey;
  if (!changed) return null;
  const selected = display.__churchflowTransition || data.transition || 'fade';
  return { transition: ['none','fade','slide-left','slide-right','zoom'].includes(selected) ? selected : 'none', transitionDuration: Math.max(100, Math.min(1200, Number(data.transitionDuration) || 320)) };
}

function save() {
  if (practiceMode) return;
  localStorage.setItem('churchflow-data', JSON.stringify(data));
  window.dispatchEvent(new CustomEvent('churchflow:data-saved'));
  $('#saveStatus').textContent = 'Saved locally';
}

function getLyricsStyle() {
 const style=data.lyricsStyle&&typeof data.lyricsStyle==='object'?data.lyricsStyle:{};
 return {fontFamily:['Arial','Inter','Georgia','Verdana','Tahoma','Trebuchet MS'].includes(style.fontFamily)?style.fontFamily:'Arial',
 fontSize:Math.max(28,Math.min(100,Number(style.fontSize)||62)),fontColor:/^#[0-9a-f]{6}$/i.test(String(style.fontColor||''))?style.fontColor:'#ffffff',
 outlineColor:/^#[0-9a-f]{6}$/i.test(String(style.outlineColor||''))?style.outlineColor:'#000000',outlineWidth:Math.max(0,Math.min(8,Number(style.outlineWidth)||0)),
 textAlign:['left','center','right'].includes(style.textAlign)?style.textAlign:'center',
 verticalPosition:Math.max(10,Math.min(90,Number(style.verticalPosition)||50)),
 horizontalPosition:Math.max(10,Math.min(90,Number(style.horizontalPosition)||50)),bold:Boolean(style.bold),italic:Boolean(style.italic)};
}
function lyricsFont(style){return `${style.italic?'italic ':''}${style.bold?'700':'400'} ${style.fontSize}px "${style.fontFamily}"`;}

function songSlideLayout(item, outputMode = data.outputMode) {
 const maxLines=Math.max(1,Math.min(8,Number(data.lyricsLinesPerSlide)||2)),lowerThird=outputMode==='lower-third',style=getLyricsStyle(item);
 const measure=document.createElement('canvas').getContext('2d');measure.font=lyricsFont(style);const maxWidth=lowerThird?1720:1560;
 const normalizedBody=String(item?.body||'').replace(/\r\n?/g,'\n').replace(/[\u2028\u2029]/g,'\n');
 const lyricLines=normalizedBody.split('\n').filter(line=>!/^\s*(?:-{3,}|={3,}|\*{3,})\s*$/.test(line)).flatMap(line=>wrapCanvasText(measure,line.trim(),maxWidth)).map(line=>line.trim()).filter(Boolean);
 const pages=[];for(let index=0;index<lyricLines.length;index+=maxLines){const page=lyricLines.slice(index,index+maxLines);if(page.length)pages.push(page);}
 return {pages:pages.length?pages:[[]],fontSize:style.fontSize,maxWidth,lowerThird};
}

function slides(item, outputMode = data.outputMode) {
  if (item?.type === 'media') return [item.title || 'Media'];
  if (item?.type === 'presentation') return Array.from({ length: Math.max(1, Number(item.slideCount) || 1) }, (_, index) => `Slide ${index + 1}`);
  if (item?.type === 'song') {
    const layout = songSlideLayout(item, outputMode);
    return layout.pages.map((lines) => lines.join('\n'));
  }
  return (item?.body || '').split(/\n---\n/g).map((part) => part.trim()).filter(Boolean);
}
function current() { return data.items.find((item) => item.id === selected) || null; }
function normalize(value) {
  return (value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function editDistance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const old = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = old;
    }
  }
  return row[b.length];
}

function searchWordMatches(queryWord, candidate) {
  if (!queryWord || !candidate) return false;
  if (candidate.includes(queryWord)) return true;
  if (candidate.length >= 4 && queryWord.length >= 4
      && queryWord.includes(candidate) && queryWord.length - candidate.length <= 1) return true;
  if (queryWord.length < 4) return false;
  const maxDistance = queryWord.length >= 8 ? 2 : 1;
  return Math.abs(queryWord.length - candidate.length) <= maxDistance
    && editDistance(queryWord, candidate) <= maxDistance;
}

function searchScore(item, queryText) {
  const query = normalize(queryText);
  if (!query) return 1;
  const title = normalize(item.title);
  const body = normalize(item.body);
  if (title === query) return 120;
  if (title.includes(query)) return 115;
  if (body.includes(query)) return 105;
  const words = query.split(' ').filter(Boolean);
  const titleWords = title.split(' ').filter(Boolean);
  const bodyWords = body.split(' ').filter(Boolean);
  if (!words.length) return 1;
  const matchedCount = (candidates) => words.reduce((count, word) =>
    count + (candidates.some((candidate) => searchWordMatches(word, candidate)) ? 1 : 0), 0);
  const titleHits = matchedCount(titleWords);
  const lyricHits = matchedCount(bodyWords);
  const titleScore = titleHits / words.length;
  const lyricScore = lyricHits / words.length;
  const titleBonus = titleHits === words.length && titleHits > 0 ? 8 : 0;
  const lyricBonus = lyricHits === words.length && lyricHits > 0 ? 6 : 0;
  return Math.max(titleScore * 82 + titleBonus, lyricScore * 96 + lyricBonus,
    (titleScore * 0.35 + lyricScore * 0.65) * 90);
}

function renderLibrary() {
  const query = $('#search').value;
  const library = $('#libraryList');
  library.innerHTML = '';
  const online = tab === 'online';
  // Online catalogue results belong in the Library flow, not the song-search popover.
  library.classList.toggle('search-history-popover', !online);
  library.hidden = online ? false : !searchOpen;
  const serviceOrder = document.querySelector('.service-order-panel');
  if (serviceOrder) serviceOrder.hidden = online;
  $('#onlineStatus').hidden = !online;
  $('#onlineSearchButton').hidden = true;
  $('#editSelectedSong').hidden = current()?.type !== 'song';
  $('#onlineProviderTools').hidden = !online;
  $('#libraryFooter').hidden = online;
  $('#search').placeholder = online ? 'Search online lyrics…' : tab === 'presentations' ? 'Search imported presentations…' : 'Search songs and announcements…';
  if (online) { renderOnlineResults(); return; }

  const typeForTab = { songs: 'song', presentations: 'presentation' }[tab] || 'song';
  data.items
    .filter((item) => tab === 'songs' ? ['song', 'slide', 'media'].includes(item.type) : item.type === typeForTab)
    .map((item) => ({ item, score: searchScore(item, query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .forEach(({ item }) => {
      const element = document.createElement('div');
      element.className = `library-item${item.id === selected ? ' selected' : ''}`;
      const title = document.createElement('div'); title.className = 'item-title'; title.textContent = item.title;
      const meta = document.createElement('div'); meta.className = 'item-sub';
      if (item.type === 'presentation') meta.textContent = `POWERPOINT / PDF · ${item.slideCount || '…'} slides`;
      else if (item.type === 'media') meta.textContent = `${String(item.mediaType || 'media').toUpperCase()} · DIRECT DISPLAY`;
      else meta.textContent = `${item.type === 'song' ? 'SONG' : 'ANNOUNCEMENT'} · ${slides(item).length} slides`;
      element.append(title, meta);
      if (item.type === 'slide') {
        const editSlides = document.createElement('button');
        editSlides.type = 'button';
        editSlides.className = 'search-add-service';
        editSlides.textContent = 'Edit slides';
        editSlides.addEventListener('click', (event) => {
          event.stopPropagation();
          editingId = item.id;
          $('#editorTitle').textContent = 'Edit announcement slides';
          $('#itemTitle').value = item.title || '';
          $('#itemBody').value = item.body || '';
          $('#editor').dataset.type = 'slide';
          setEditorHint('slide');
          $('#editor').showModal();
        });
        element.append(editSlides);
      }
      const inService = data.service.includes(item.id);
      if (item.type === 'media') {
        const removeMedia = document.createElement('button');
        removeMedia.type = 'button';
        removeMedia.className = 'icon-btn remove';
        removeMedia.textContent = '×';
        removeMedia.title = 'Remove image or video from library';
        removeMedia.setAttribute('aria-label', `Remove ${item.title} from library`);
        removeMedia.addEventListener('click', async (event) => {
          event.stopPropagation();
          if (!window.confirm(`Remove "${item.title}" from the media library and service?`)) return;
          try {
            if (!window.churchflowDesktop?.deleteMedia) throw new Error('Media-file cleanup is available in the ChurchFlow desktop app.');
            if (liveItem?.id === item.id && programMediaVideo) {
              programMediaVideo.pause();
              programMediaVideo.removeAttribute('src');
              programMediaVideo.load();
            }
            await window.churchflowDesktop.deleteMedia(item.url);
          } catch (error) {
            alert(error.message || 'Could not remove the imported media file.');
            return;
          }
          data.items = data.items.filter((entry) => entry.id !== item.id);
          data.service = data.service.filter((serviceId) => serviceId !== item.id);
          if (liveItem?.id === item.id) {
            programMediaVideo?.pause();
            liveItem = null; liveIndex = 0; liveBlank = false; liveCleared = false;
          }
          if (selected === item.id) selected = null;
          save(); render();
          await sendDisplays().catch((error) => console.warn('Could not refresh displays after removing media:', error));
        });
        element.append(removeMedia);
      }
      if (['song', 'slide', 'presentation', 'media'].includes(item.type)) {
        const serviceAction = document.createElement('button');
        serviceAction.type = 'button';
        serviceAction.className = 'search-add-service';
        serviceAction.textContent = inService ? '✓ In service' : '＋ Add to service';
        serviceAction.disabled = inService;
        serviceAction.addEventListener('click', (event) => {
          event.stopPropagation();
          if (data.service.includes(item.id)) return;
          data.service.push(item.id); save(); renderService();
          serviceAction.textContent = '✓ In service'; serviceAction.disabled = true;
        });
        element.append(serviceAction);
      }
      element.onclick = (event) => {
        if (event.target.closest('.search-add-service')) return;
        searchOpen = false; selected = item.id; slideIndex = 0; render();
      };
      library.append(element);
    });
  if (!library.children.length && tab === 'presentations') {
    const empty = document.createElement('p'); empty.className = 'empty-library';
    empty.textContent = 'No PowerPoint or PDF presentations imported yet. Use Import PowerPoint to add a deck.';
    library.append(empty);
  } else if (!library.children.length && tab === 'songs' && query.trim()) {
    const empty = document.createElement('p'); empty.className = 'empty-library';
    empty.textContent = 'No saved song or matching lyric line found. To search online catalogues, choose the Online lyrics tab.';
    library.append(empty);
  }
}

function renderOnlineResults() {
  const library = $('#libraryList'); library.replaceChildren();
  if (showMyLyricsLibrary) {
    const savedSongs = data.items.filter((item) => item.type === 'song')
      .sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
    if (!savedSongs.length) {
      const hint = document.createElement('p'); hint.className = 'empty-library';
      hint.textContent = 'Your library does not contain any saved songs yet. Search online or import an OpenLyrics collection to add lyrics.';
      library.append(hint); return;
    }
    savedSongs.forEach((item) => {
      const element = document.createElement('button'); element.type = 'button';
      element.className = 'library-item online-result';
      const title = document.createElement('div'); title.className = 'item-title'; title.textContent = item.title;
      const meta = document.createElement('div'); meta.className = 'item-sub';
      meta.textContent = `SAVED IN MY LIBRARY · ${slides(item).length} slides`;
      element.append(title, meta);
      element.onclick = () => {
        showMyLyricsLibrary = false;
        searchOpen = false;
        selected = item.id;
        slideIndex = 0;
        tab = 'songs';
        document.querySelectorAll('.tab').forEach((other) => other.classList.toggle('active', other.dataset.tab === tab));
        render();
      };
      library.append(element);
    });
    return;
  }
  if (!onlineResults.length) {
    const hint = document.createElement('p'); hint.className = 'empty-library';
    hint.textContent = 'Search online catalogues by song title or artist. Lyric-line searches are available in the Songs tab. Matching songs will appear here; select one to preview lyrics.';
    library.append(hint); return;
  }
  onlineResults.forEach((result) => {
    const element = document.createElement('button'); element.type = 'button'; element.className = 'library-item online-result';
    const title = document.createElement('div'); title.className = 'item-title'; title.textContent = result.title || 'Untitled song';
    const meta = document.createElement('div'); meta.className = 'item-sub';
    const sources = [...new Set([result, ...(Array.isArray(result.alternates) ? result.alternates : [])]
      .map((item) => lyricsProviderInfo(item).label))];
    meta.textContent = `${result.artist || 'Unknown artist'} · ${sources.join(' + ')}`;
    const action = document.createElement('span'); action.className = 'online-result-action'; action.textContent = 'Preview lyrics →';
    element.append(title, meta, action);
    element.addEventListener('click', () => { searchOpen = false; openOnlineHymn(result); });
    library.append(element);
  });
}

function onlineTitleGroupKey(value) {
  return normalize(String(value || '')
    .replace(/\s*[\[(]\s*(?:feat(?:uring)?|ft\.?)\b.*?[\])]\s*$/i, '')
    .replace(/\s+(?:feat(?:uring)?|ft\.?|with)\b.*$/i, ''));
}

function onlineTitleMatchesCandidate(candidate, targetTitle) {
  const candidateTitle = onlineTitleGroupKey(candidate?.title || '');
  if (!candidateTitle || !targetTitle) return false;
  if (candidateTitle === targetTitle) return true;
  const targetWords = targetTitle.split(' ').filter((word) => word.length > 1);
  const candidateWords = candidateTitle.split(' ').filter((word) => word.length > 1);
  if (!targetWords.length || targetWords.length > candidateWords.length) return false;
  // Allow punctuation, accents, small spelling variations and suffixes such as
  // "Live" without accepting unrelated songs that share only one word.
  return targetWords.every((word) => candidateWords.some((candidateWord) => searchWordMatches(word, candidateWord)));
}

function onlineArtistGroupKey(value) {
  const primary = String(value || '').split(/\b(?:feat(?:uring)?|ft\.?|with)\b|[,&]/i)[0];
  return normalize(primary);
}

function deduplicateOnlineResults(items) {
  const groups = new Map();
  for (const item of items) {
    const title = onlineTitleGroupKey(item?.title || '');
    if (!title) continue;
    const artist = onlineArtistGroupKey(item?.artist);
    const key = title + '::' + (artist || item.provider || 'unknown');
    const existing = groups.get(key);
    if (!existing) groups.set(key, { ...item, alternates: [] });
    else if (existing.provider !== item.provider || String(existing.id) !== String(item.id)) {
      existing.alternates.push(item);
    }
  }
  return [...groups.values()].map((item) => ({
    ...item,
    alternates: item.alternates.filter((candidate, index, all) =>
      all.findIndex((other) => other.provider === candidate.provider && String(other.id) === String(candidate.id)) === index)
  }));
}

function getServiceItemTitle(item) {
  const candidates = [item?.title, item?.name, item?.songTitle, item?.hymnTitle, item?.metadata?.title, item?.song?.title, item?.reference, item?.fileName, item?.originalName];
  const title = candidates.find((value) => typeof value === 'string' && value.trim());
  if (title) return title.trim();
  if (item?.type === 'song') return 'Untitled song';
  if (item?.type === 'scripture') return 'Scripture passage';
  if (item?.type === 'presentation') return 'Presentation';
  if (item?.type === 'media') return item?.mediaType === 'video' ? 'Video' : 'Media item';
  return 'Untitled service item';
}

function renderService() {
  const box = $('#serviceList');
  box.replaceChildren();
  const entries = data.service.map((id) => ({ id, item: data.items.find((entry) => entry.id === id) })).filter((entry) => entry.item);
  const count = $('#serviceOrderCount');
  if (count) {
    count.hidden = entries.length === 0;
    count.textContent = `${entries.length} ${entries.length === 1 ? 'ITEM' : 'ITEMS'}`;
  }

  if (!entries.length) {
    const empty = document.createElement('div');
    empty.className = 'service-order-empty';
    const title = document.createElement('strong');
    title.textContent = 'Your service is empty';
    const hint = document.createElement('span');
    hint.textContent = 'Add songs, announcements or presentations from your library to build the running order.';
    empty.append(title, hint);
    box.append(empty);
    return;
  }

  const typeLabels = { song: 'LYRICS', slide: 'ANNOUNCEMENT', scripture: 'SCRIPTURE', presentation: 'PRESENTATION', media: 'MEDIA' };
  entries.forEach(({ id, item }, index) => {
    const titleText = getServiceItemTitle(item);
    const element = document.createElement('div');
    const isSelected = id === selected;
    const isLive = !liveBlank && !liveCleared && id === liveItem?.id;
    element.className = `service-item${isSelected ? ' selected' : ''}${isLive ? ' is-live' : ''}`;
    element.draggable = true;
    element.dataset.serviceId = id;
    element.title = 'Drag to reorder this service item';
    element.addEventListener('dragstart', (event) => {
      draggedServiceId = id;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', id);
      element.classList.add('dragging');
    });
    element.addEventListener('dragover', (event) => {
      if (!draggedServiceId || draggedServiceId === id) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      const bounds = element.getBoundingClientRect();
      element.dataset.dropPosition = event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after';
      box.querySelectorAll('.drag-over').forEach((node) => node.classList.remove('drag-over'));
      element.classList.add('drag-over');
    });
    element.addEventListener('dragleave', () => element.classList.remove('drag-over'));
    element.addEventListener('drop', (event) => {
      event.preventDefault();
      const from = data.service.indexOf(draggedServiceId || event.dataTransfer.getData('text/plain'));
      const target = data.service.indexOf(id);
      if (from < 0 || target < 0 || from === target) return;
      let insertAt = target + (element.dataset.dropPosition === 'after' ? 1 : 0);
      if (from < insertAt) insertAt -= 1;
      const [moved] = data.service.splice(from, 1);
      data.service.splice(Math.max(0, Math.min(data.service.length, insertAt)), 0, moved);
      draggedServiceId = null;
      save();
      renderService();
    });
    element.addEventListener('dragend', () => {
      draggedServiceId = null;
      box.querySelectorAll('.dragging, .drag-over').forEach((node) => {
        node.classList.remove('dragging', 'drag-over');
        delete node.dataset.dropPosition;
      });
    });

    const drag = document.createElement('span');
    drag.className = 'drag';
    drag.textContent = '⠿';
    drag.title = 'Drag to reorder';
    drag.setAttribute('aria-hidden', 'true');

    const step = document.createElement('span');
    step.className = 'service-step-number';
    step.textContent = String(index + 1).padStart(2, '0');
    step.setAttribute('aria-hidden', 'true');

    const content = document.createElement('div');
    content.className = 'service-item-content';
    const type = document.createElement('div');
    type.className = 'service-type';
    type.textContent = typeLabels[item.type] || String(item.type || 'ITEM').replace(/[_-]+/g, ' ').toUpperCase();
    const name = document.createElement('div');
    name.className = 'service-name';
    name.textContent = titleText;
    name.title = titleText;
    const state = document.createElement('span');
    state.className = 'service-item-state';
    state.textContent = isLive ? 'ON AIR' : isSelected ? 'SELECTED' : 'READY';
    content.append(type, name, state);

    const tools = document.createElement('div');
    tools.className = 'service-item-tools';
    const moveButton = (direction, label, disabled) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'service-move-button';
      button.textContent = direction === 'up' ? '↑' : '↓';
      button.title = label;
      button.setAttribute('aria-label', label);
      button.disabled = disabled;
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        const from = data.service.indexOf(id);
        const to = from + (direction === 'up' ? -1 : 1);
        if (from < 0 || to < 0 || to >= data.service.length) return;
        [data.service[from], data.service[to]] = [data.service[to], data.service[from]];
        save();
        renderService();
      });
      return button;
    };
    tools.append(
      moveButton('up', `Move ${titleText} up`, index === 0),
      moveButton('down', `Move ${titleText} down`, index === entries.length - 1)
    );

    const remove = document.createElement('button');
    remove.className = 'icon-btn remove service-remove-button';
    remove.type = 'button';
    remove.title = 'Remove from service';
    remove.setAttribute('aria-label', `Remove ${titleText} from service`);
    remove.textContent = '×';
    remove.onclick = (event) => {
      event.stopPropagation();
      const currentIndex = data.service.indexOf(id);
      if (currentIndex >= 0) data.service.splice(currentIndex, 1);
      save();
      renderService();
    };
    tools.append(remove);

    element.setAttribute('aria-label', `${index + 1}. ${titleText}, ${type.textContent.toLowerCase()}${isLive ? ', on air' : isSelected ? ', selected' : ''}`);
    element.append(drag, step, content, tools);
    element.onclick = () => { selected = id; slideIndex = 0; render(); };
    box.append(element);
  });
}

async function getPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = window.churchflowDesktop.getPdfJsPaths().then(async (paths) => {
      const pdfjs = await import(paths.moduleUrl);
      pdfjs.GlobalWorkerOptions.workerSrc = paths.workerUrl;
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

async function getPresentationDoc(item) {
  if (presentationDocs.has(item.presentationId)) return presentationDocs.get(item.presentationId);
  if (!window.churchflowDesktop?.getPresentationPdf) throw new Error('PowerPoint preview is available in the ChurchFlow desktop app.');
  const [pdfjs, payload] = await Promise.all([getPdfJs(), window.churchflowDesktop.getPresentationPdf(item.presentationId)]);
  const binary = atob(payload.data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const documentTask = pdfjs.getDocument({ data: bytes });
  const pdf = await documentTask.promise;
  presentationDocs.set(item.presentationId, pdf);
  if (item.slideCount !== pdf.numPages) {
    item.slideCount = pdf.numPages;
    save();
    if (selected === item.id) $('#slideCounter').textContent = `Slide ${slideIndex + 1} of ${pdf.numPages}`;
    if (tab === 'presentations') renderLibrary();
  }
  return pdf;
}

async function renderPdfPageToCanvas(item, index, canvas, targetWidth, targetHeight) {
  const pdf = await getPresentationDoc(item);
  const safeIndex = Math.min(Math.max(0, index), pdf.numPages - 1);
  const page = await pdf.getPage(safeIndex + 1);
  const base = page.getViewport({ scale: 1 });
  const width = Math.max(1, targetWidth || canvas.clientWidth || 800);
  const height = Math.max(1, targetHeight || canvas.clientHeight || 450);
  const scale = Math.min(width / base.width, height / base.height);
  const viewport = page.getViewport({ scale });
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  canvas.style.aspectRatio = `${canvas.width} / ${canvas.height}`;
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = '#050914'; context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport }).promise;
  return canvas;
}

function paint(element, item, index, blank = false) {
  element.innerHTML = '';
  if (blank) return;
  if (item?.type === 'media') {
    if (item.mediaType === 'video' && item.id !== liveItem?.id) {
      const previewVideo = document.createElement('video');
      previewVideo.className = 'preview-media-video';
      previewVideo.src = item.url;
      previewVideo.muted = true;
      previewVideo.autoplay = true;
      previewVideo.loop = true;
      previewVideo.controls = true;
      previewVideo.playsInline = true;
      previewVideo.preload = 'auto';
      previewVideo.setAttribute('playsinline', '');
      previewVideo.addEventListener('loadedmetadata', () => previewVideo.play().catch(() => {}), { once: true });
      previewVideo.addEventListener('error', () => {
        if (element.isConnected) element.textContent = 'Video preview unavailable. Check that the file uses a video format supported by this computer.';
      }, { once: true });
      element.append(previewVideo);
      return;
    }
    const canvas = document.createElement('canvas'); canvas.className = 'preview-output-canvas'; canvas.width = 1920; canvas.height = 1080; element.append(canvas);
    createOutputCanvas(item, index).then((frame) => { if (element.isConnected && canvas.isConnected) canvas.getContext('2d', { alpha: true }).drawImage(frame, 0, 0); }).catch((error) => { element.textContent = `Could not render media: ${error.message}`; });
    return;
  }
  if (item?.type === 'presentation') {
    const canvas = document.createElement('canvas'); canvas.className = 'pdf-slide-canvas';
    element.append(canvas);
    renderPdfPageToCanvas(item, index, canvas, element.clientWidth - 24, element.clientHeight - 24)
      .catch((error) => { element.textContent = `Could not render this slide: ${error.message}`; });
    return;
  }
  if (item) {
    const canvas = document.createElement('canvas');
    canvas.className = 'preview-output-canvas';
    canvas.width = 1920; canvas.height = 1080;
    element.append(canvas);
    createOutputCanvas(item, index).then((frame) => {
      if (!element.isConnected || !canvas.isConnected) return;
      canvas.getContext('2d', { alpha: true }).drawImage(frame, 0, 0, canvas.width, canvas.height);
    }).catch((error) => { element.textContent = `Could not render this slide: ${error.message}`; });
    return;
  }
  const wrap = document.createElement('div'); wrap.className = 'preview-content';
  const heading = document.createElement('h2'); heading.textContent = 'ChurchFlow';
  const paragraph = document.createElement('p'); paragraph.textContent = 'Click a slide to show it.';
  wrap.append(heading, paragraph); element.append(wrap);
}

function drawSongThumbnail(canvas,item,content){
 const context=canvas.getContext('2d',{alpha:true});if(!context)return;
 const width=canvas.width,height=canvas.height,lowerThird=data.outputMode==='lower-third';context.clearRect(0,0,width,height);
 if(!lowerThird){context.fillStyle='#000';context.fillRect(0,0,width,height);}
 const lines=String(content||'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean);if(!lines.length)return;
 const style=getLyricsStyle(item),fontSize=Math.max(8,Math.min(18,Math.round(style.fontSize*width/1920))),lineHeight=fontSize*1.28;
 context.textAlign=style.textAlign;context.textBaseline='middle';context.fillStyle=style.fontColor;context.font=`${style.italic?'italic ':''}${style.bold?'700':'400'} ${fontSize}px "${style.fontFamily}"`;context.lineJoin='round';context.lineWidth=style.outlineWidth*(width/1920);context.strokeStyle=style.outlineColor;
 const wrapped=lines.flatMap(line=>wrapCanvasText(context,line,width*.82)),x=width*style.horizontalPosition/100,outputMode=data.outputMode==='lower-third'?'lower-third':'full',resolvedVerticalPosition=window.churchflowOutputRouting?.resolveLyricsVerticalPosition?.(style.verticalPosition,outputMode)??style.verticalPosition,yStart=height*resolvedVerticalPosition/100-(wrapped.length*lineHeight)/2+lineHeight/2;
 wrapped.forEach((line,index)=>{const y=yStart+index*lineHeight;if(context.lineWidth>0)context.strokeText(line,x,y);context.fillText(line,x,y);});
}

function scrollSlideCardIntoView(list, card) {
  if (!list || !card || !list.clientHeight) return;
  const listRect = list.getBoundingClientRect();
  const cardRect = card.getBoundingClientRect();
  const cardTop = cardRect.top - listRect.top + list.scrollTop;
  const cardBottom = cardTop + cardRect.height;
  if (cardTop < list.scrollTop) list.scrollTop = Math.max(0, cardTop);
  else if (cardBottom > list.scrollTop + list.clientHeight) list.scrollTop = cardBottom - list.clientHeight;
}

function renderSongSlideStrip(item) {
  const strip = $('#songSlideStrip');
  if (!strip) return;
  strip.innerHTML = '';
  // Show the slide strip for songs, imported PowerPoint/PDF files, and ordinary slides.
  // Clearing or blacking out affects only the audience, so the operator can always prepare the next slide.
  strip.hidden = !item;
  if (strip.hidden) return;

  const pages = slides(item);
  const status = document.createElement('div');
  status.className = 'song-slide-status';
  if (liveCleared) status.textContent = 'AUDIENCE SCREEN CLEARED · Click a slide to show it';
  else if (liveBlank) status.textContent = 'AUDIENCE SCREEN IS BLACK';
  else if (liveItem?.id === item.id) status.textContent = `LIVE · Slide ${liveIndex + 1} of ${pages.length}`;
  else if (liveItem) status.textContent = `Currently live: ${liveItem.title} · Slide ${liveIndex + 1}`;
  else status.textContent = 'Nothing is live';
  strip.append(status);

  const list = document.createElement('div');
  list.className = 'song-slide-list';
  list.style.setProperty('--slide-card-min-width', `${slidePreviewZoom}px`);
  pages.forEach((content, index) => {
    const isLive = !liveBlank && !liveCleared && liveItem?.id === item.id && liveIndex === index;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `song-slide-card${slideIndex === index ? ' is-selected' : ''}${isLive ? ' is-live' : ''}`;
    card.setAttribute('aria-label', `Send ${item.title || 'presentation'} slide ${index + 1} live`);
    if (isLive) card.setAttribute('aria-current', 'true');
    const number = document.createElement('span');
    number.className = 'song-slide-number';
    number.textContent = `SLIDE ${index + 1}`;
    const thumbnail = document.createElement('canvas');
    thumbnail.className = 'song-slide-thumbnail';
    thumbnail.width = 480;
    thumbnail.height = 270;
    const marker = document.createElement('span');
    marker.className = 'song-slide-live-marker';
    marker.textContent = isLive ? '● LIVE NOW' : slideIndex === index ? 'PREVIEW' : '';
    card.append(number, thumbnail, marker);
    if (item.type === 'song') {
      // Draw the thumbnail directly from the already-paginated lyric text.
      // This avoids transparent/empty intermediate output canvases leaving
      // an apparently black thumbnail in the slide overview.
      drawSongThumbnail(thumbnail, item, content);
    } else if (item.type === 'media' && liveItem?.id !== item.id) {
      // A library preview must never start the programme video before Go Live.
      const context = thumbnail.getContext('2d', { alpha: true });
      if (context) {
        context.fillStyle = '#050914'; context.fillRect(0, 0, thumbnail.width, thumbnail.height);
        if (item.mediaType === 'image') {
          const image = new Image();
          image.onload = () => {
            if (!card.isConnected) return;
            const scale = Math.min(thumbnail.width / image.width, thumbnail.height / image.height);
            const width = image.width * scale, height = image.height * scale;
            context.drawImage(image, (thumbnail.width - width) / 2, (thumbnail.height - height) / 2, width, height);
          };
          image.src = item.url;
        } else {
          context.fillStyle = '#ffffff'; context.font = '600 20px Arial'; context.textAlign = 'center'; context.textBaseline = 'middle';
          context.fillText('VIDEO · GO LIVE TO PLAY', thumbnail.width / 2, thumbnail.height / 2);
        }
      }
    } else {
      // The live copy of a video knows whether it is paused and where to resume; the library copy does not.
      createOutputCanvas(item.type === 'media' ? liveItem : item, index).then((frame) => {
        if (!card.isConnected) return;
        const context = thumbnail.getContext('2d', { alpha: true });
        if (context) context.drawImage(frame, 0, 0, thumbnail.width, thumbnail.height);
      }).catch((error) => {
        marker.textContent = error.message || 'Preview unavailable';
      });
    }
    card.addEventListener('click', async () => {
      // A thumbnail click selects the slide and immediately sends that exact
      // slide to every audience output, including secondary displays and NDI.
      slideIndex = index;
      liveItem = JSON.parse(JSON.stringify(item));
      liveIndex = index;
      liveBlank = false;
      liveCleared = false;
      render();
      try { await sendDisplays(); }
      catch (error) { console.error('Could not send the selected slide to the audience output:', error); }
    });
    list.append(card);
  });
  strip.append(list);
  // Re-rendering the slide strip recreates its scroll container. Bring the
  // currently selected slide back into view instead of leaving the list at
  // the top after navigation or a black-screen toggle.
  const activeSlideIndex = liveItem?.id === item.id ? liveIndex : slideIndex;
  const activeCard = list.children[Math.max(0, Math.min(pages.length - 1, activeSlideIndex))];
  scrollSlideCardIntoView(list, activeCard);
}

function setSlidePreviewZoom(nextValue) {
  slidePreviewZoom = Math.max(140, Math.min(320, Math.round(Number(nextValue) / 10) * 10));
  localStorage.setItem('churchflow-slide-preview-zoom', String(slidePreviewZoom));
  const value = $('#slideZoomValue'); if (value) value.textContent = slidePreviewZoom + ' px';
  const slider = $('#slideZoomRange'); if (slider) slider.value = String(slidePreviewZoom);
  const list = $('.song-slide-list'); if (list) list.style.setProperty('--slide-card-min-width', slidePreviewZoom + 'px');
}
$('#slideZoomRange')?.addEventListener('input', (event) => setSlidePreviewZoom(event.currentTarget.value));
setSlidePreviewZoom(slidePreviewZoom);

window.addEventListener('message', (event) => {
  const display = displayWindows.find((candidate) => candidate === event.source);
  if (!display || !event.data) return;
  if (event.data.type === 'health-sync-request') {
    syncDisplayWindow(display).catch((error) => console.warn('Display recovery sync failed:', error));
    return;
  }
  if (event.data.type !== 'health-pong' || !display.__healthNonce || event.data.nonce !== display.__healthNonce) return;
  display.__healthAckAt = Date.now();
  display.__healthUnresponsiveSince = 0;
});

function renderCommandCentre() {
  const panel = $('#commandCentrePanel');
  if (!panel || !commandCentreAllowed) return;
  const activeItem = liveItem;
  const slideTotal = activeItem ? slides(activeItem).length : 0;
  const state = liveCleared ? 'Interface cleared' : liveBlank ? 'Black screen' : activeItem ? 'Live output active' : 'Waiting for presentation';
  $('#commandCentreLiveState').textContent = state;
  $('#commandCentreLiveItem').textContent = liveCleared ? 'No item on air · output cleared' : activeItem ? String(activeItem.title || activeItem.originalName || 'Untitled item') : 'No item on air';
  $('#commandCentreSlide').textContent = activeItem && !liveBlank && !liveCleared ? `Slide ${Math.min(liveIndex + 1, slideTotal)} of ${slideTotal}` : '—';
  const serviceIndex = activeItem ? data.service.indexOf(activeItem.id) : -1;
  const serviceCount = data.service.length;
  const progressCount = serviceIndex >= 0 ? serviceIndex + (liveBlank ? 0 : 1) : 0;
  const nextId = serviceIndex >= 0 ? data.service[serviceIndex + 1] : data.service[0];
  const nextItem = data.items.find((item) => item.id === nextId);
  $('#commandCentreServiceProgress').textContent = serviceCount ? progressCount + ' of ' + serviceCount + ' items on air' : 'No prepared service';
  $('#commandCentreNextItem').textContent = nextItem ? String(nextItem.title || nextItem.originalName || 'Untitled item') : 'End of service';
  const progress = serviceCount ? Math.round((progressCount / serviceCount) * 100) : 0;
  const progressBar = $('#commandCentreProgressBar');
  if (progressBar) { progressBar.style.width = progress + '%'; progressBar.parentElement?.setAttribute('aria-valuenow', String(progress)); }
  const prepareNext = $('#commandCentrePrepareNext');
  if (prepareNext) prepareNext.disabled = !nextItem;
  const activeDisplays = displayWindows.filter((display) => !display.closed);
  const responding = activeDisplays.filter((display) => display.__healthAckAt && Date.now() - display.__healthAckAt < 8000).length;
  const unresponsive = activeDisplays.length - responding;
  const operatorList = $('#commandCentreOperatorList');
  if (operatorList) {
    operatorList.replaceChildren();
    const roleNames = { admin: 'Administrator', operator: 'Operator', pastor: 'Pastor mode', viewer: 'Monitor only' };
    $('#commandCentreOperators').textContent = commandCentreControllerRunning ? commandCentreControllerSessions.length + ' paired device' + (commandCentreControllerSessions.length === 1 ? '' : 's') : 'Controller off';
    if (!commandCentreControllerSessions.length) {
      const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = commandCentreControllerRunning ? 'No devices paired yet.' : 'Enable the LAN controller to pair operators.'; operatorList.append(empty);
    } else commandCentreControllerSessions.forEach((session) => {
      const row = document.createElement('div'); row.className = 'command-centre-activity-entry';
      const title = document.createElement('strong'); title.textContent = session.name || 'Unnamed device';
      const meta = document.createElement('small'); meta.textContent = (roleNames[session.role] || session.role) + ' · Active ' + new Date(session.lastSeenAt).toLocaleTimeString();
      row.append(title, meta); operatorList.append(row);
    });
  }
  const routeList = $('#commandCentreDisplayRoutes');
  if (routeList) {
    routeList.replaceChildren();
    if (!activeDisplays.length) {
      const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'No external screens are open.'; routeList.append(empty);
    } else activeDisplays.forEach((display, index) => {
      const row = document.createElement('div'); row.className = 'command-centre-activity-entry';
      const routedItem = display.__churchflowRoutedItemId ? data.items.find((item) => item.id === display.__churchflowRoutedItemId) : null;
      const titleText = display.__churchflowOutputRole === 'confidence' ? 'Confidence monitor' : routedItem ? String(routedItem.title || routedItem.originalName || 'Assigned item') : 'Follow main audience output';
      const title = document.createElement('strong'); title.textContent = 'Display ' + (index + 1) + ' · ' + titleText;
      const mode = display.__churchflowOutputMode || data.outputMode;
      const slideCount = routedItem ? slides(routedItem, mode).length : 0;
      const slideIndex = routedItem ? Math.min(display.__churchflowRoutedIndex || 0, Math.max(0, slideCount - 1)) : liveIndex;
      const meta = document.createElement('small'); meta.textContent = display.__churchflowOutputRole === 'confidence' ? 'Operator-only confidence view' : (mode === 'lower-third' ? 'Transparent lower thirds' : 'Full-screen') + (routedItem ? ' · Slide ' + (slideIndex + 1) + ' of ' + slideCount : ' · Mirroring main slide ' + (liveIndex + 1));
      row.append(title, meta); routeList.append(row);
    });
  }
  $('#commandCentreDisplays').textContent = activeDisplays.length
    ? responding + ' of ' + activeDisplays.length + ' display' + (activeDisplays.length === 1 ? '' : 's') + ' responding' + (unresponsive ? ' · ' + unresponsive + ' not responding' : '')
    : 'No external display window open';
  $('#commandCentreNdi').textContent = ndiActive ? 'Sending' : 'Stopped';
  $('#commandCentreCamera').textContent = cameraStream ? (data.camera?.overlay ? 'Connected · on air' : 'Connected · overlay off') : 'Stopped';
  $('#commandCentreController').textContent = commandCentreControllerRunning ? 'Enabled on local network' : 'Disabled';
  const timer = window.churchflowServiceAutomation?.getTimerStatus?.();
  $('#commandCentreTimer').textContent = timer?.running ? (timer.remaining || 'Running') + (timer.item ? ' · ' + timer.item : '') : 'Stopped';
  const activityList = $('#commandCentreActivity');
  if (activityList) {
    activityList.replaceChildren();
    const activity = window.churchflowServiceAutomation?.getRecentActivity?.() || [];
    if (!activity.length) {
      const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'No recent operator activity recorded.'; activityList.append(empty);
    } else activity.forEach((entry) => {
      const row = document.createElement('div'); row.className = 'command-centre-activity-entry';
      const title = document.createElement('strong'); title.textContent = entry.item || entry.action || 'Service activity';
      const meta = document.createElement('small'); meta.textContent = [entry.action, entry.time].filter(Boolean).join(' · ');
      row.append(title, meta); activityList.append(row);
    });
  }
  $('#commandCentreLivePill').textContent = liveBlank ? 'BLACK' : activeItem ? 'ON AIR' : 'STANDBY';
  $('#commandCentreLivePill').className = `state-pill ${liveBlank || activeItem ? 'ready' : 'pending'}`;
}
async function refreshCommandCentre() {
  displayWindows = displayWindows.filter((display) => !display.closed);

  // Revalidate periodically so a revoked/expired licence or deactivated device
  // cannot leave the Command Centre unlocked for the rest of the app session.
  const accessCheckDue = !commandCentreAccessCheckAt || Date.now() - commandCentreAccessCheckAt >= 30000;
  if (accessCheckDue && !commandCentreAccessCheckInFlight) {
    commandCentreAccessCheckInFlight = true;
    try {
      const access = await window.churchflowDesktop?.checkProFeatureAccess?.('command-centre');
      commandCentreAllowed = access?.allowed === true;
    } catch { commandCentreAllowed = false; }
    finally {
      commandCentreAccessCheckAt = Date.now();
      commandCentreAccessCheckInFlight = false;
    }
    $('#commandCentrePanel').hidden = !commandCentreAllowed;
  }
  if (!commandCentreAllowed) return;
  for (const display of displayWindows) {
    const now = Date.now();
    display.__healthFirstPingAt ||= now;
    const stale = display.__healthAckAt ? now - display.__healthAckAt > 8000 : now - display.__healthFirstPingAt > 10000;
    if (stale) {
      display.__healthUnresponsiveSince ||= now;
      if (now - display.__healthUnresponsiveSince > 5000 && (!display.__healthReloadAt || now - display.__healthReloadAt > 20000)) {
        display.__healthReloadAt = now;
        try { display.location.reload(); } catch (error) { console.warn('Could not recover an unresponsive display window:', error); }
      }
    } else display.__healthUnresponsiveSince = 0;
    const nonce = (globalThis.crypto && globalThis.crypto.randomUUID) ? globalThis.crypto.randomUUID() : String(now) + Math.random();
    display.__healthNonce = nonce;
    display.__healthPingAt = now;
    try { display.postMessage({ type: 'health-ping', nonce }, '*'); } catch { /* missing acknowledgement marks it unhealthy */ }
  }
  try {
    const status = await window.churchflowDesktop?.getWebControllerStatus?.();
    commandCentreControllerRunning = status?.running === true;
    commandCentreControllerSessions = Array.isArray(status?.sessions) ? status.sessions : [];
  } catch { commandCentreControllerRunning = false; }
  renderCommandCentre();
}
function prepareNextServiceItem() {
  const anchor = liveItem?.id || selected;
  const index = data.service.indexOf(anchor);
  const nextId = index >= 0 ? data.service[index + 1] : data.service[0];
  if (!nextId) return;
  selected = nextId;
  slideIndex = 0;
  render();
}
$('#commandCentrePrepareNext')?.addEventListener('click', prepareNextServiceItem);
$('#commandCentreNextSlide')?.addEventListener('click', () => $('#nextSlide')?.click());
$('#commandCentreRefresh')?.addEventListener('click', refreshCommandCentre);
window.setInterval(refreshCommandCentre, 2500);


$('#scriptureOperatorPrevious')?.addEventListener('click', () => window.dispatchEvent(new CustomEvent('churchflow:operator-scripture-navigation',{detail:{direction:-1}})));
$('#scriptureOperatorNext')?.addEventListener('click', () => window.dispatchEvent(new CustomEvent('churchflow:operator-scripture-navigation',{detail:{direction:1}})));
$('#scriptureOperatorStudio')?.addEventListener('click', () => window.dispatchEvent(new CustomEvent('churchflow:operator-scripture-load',{detail:liveItem?.type==='scripture'?liveItem:current()?.type==='scripture'?current():null})));

function renderLiveStatus() {
  const state = liveBlank ? 'BLACK' : liveCleared ? 'CLEARED' : liveItem ? 'LIVE' : 'NOTHING LIVE';
  const status = $('#liveStatus');
  if (status.textContent !== state) status.textContent = state;
  status.dataset.state = state;
  $('#livePreview').classList.toggle('is-dark', liveBlank || liveCleared);
  $('#blackout').textContent = liveBlank ? 'Turn off black screen' : 'Black screen';
  $('#blackout').setAttribute('aria-pressed', String(liveBlank));
  paint($('#livePreview'), liveItem, liveIndex, liveBlank || liveCleared);
}

function render() {
  renderLibrary(); renderService();
  const scriptureControls=$('#scriptureOperatorControls');
  const activeScripture=(liveItem?.type==='scripture'?liveItem:null)||(current()?.type==='scripture'?current():null);
  if(scriptureControls) scriptureControls.hidden=!activeScripture;
  if(scriptureControls&&activeScripture){
    $('#scriptureOperatorReference').textContent=(activeScripture.reference||activeScripture.title||'Scripture passage')+(liveItem?.id===activeScripture.id?' · LIVE':' · SELECTED');
    if(scriptureControls.dataset.scriptureId!==activeScripture.id){
      scriptureControls.dataset.scriptureId=activeScripture.id;
      window.dispatchEvent(new CustomEvent('churchflow:operator-scripture-context',{detail:activeScripture}));
    }
  }
  const mediaControls=$('#mediaPlaybackControls');
  if(mediaControls)mediaControls.hidden=!(liveItem?.type==='media'&&liveItem.mediaType==='video'&&!liveBlank&&!liveCleared);
  if(mediaControls&&liveItem?.type==='media'){ $('#mediaMute').checked=Boolean(liveItem.muted); $('#mediaLoop').checked=liveItem.loop!==false; $('#mediaPlayPause').textContent=liveItem.paused?'Play':'Pause'; $('#mediaVolume').value=String(Math.max(0,Math.min(1,Number(liveItem.volume ?? 1)))); }
  const item = current(); const count = item ? slides(item).length : 0;
  $('#previewItemTitle').textContent = item?.title || '';
  $('#previewItemTitle').hidden = !item?.title;
  $('#slideCounter').textContent = `Slide ${item ? slideIndex + 1 : 0} of ${count}`;
  $('#presenterViewButton').hidden = item?.type !== 'presentation' && liveItem?.type !== 'presentation';
  renderSongSlideStrip(item);
  $('#workspaceEmptyState').hidden = Boolean(item);
  renderLiveStatus();
  rememberLiveSession();
  startBackgroundRefreshLoop();
  renderCommandCentre();
  if ($('#presenterDialog').open) updatePresenterView().catch(console.error);
}

function wrapCanvasText(ctx, text, maxWidth) {
  const lines = [];
  String(text || '').split('\n').forEach((paragraph) => {
    if (!paragraph) { lines.push(''); return; }
    const words = paragraph.split(/\s+/); let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(candidate).width > maxWidth) { lines.push(line); line = word; }
      else line = candidate;
    }
    if (line) lines.push(line);
  });
  return lines;
}

function drawCameraOverlay(ctx) {
  const video=$('#cameraInputVideo');
  if(!cameraStream||!data.camera?.overlay||!video||video.readyState<2||!video.videoWidth||!video.videoHeight)return;
  const sizeMap={small:360,medium:520,large:700};
  const width=sizeMap[data.camera.size]||520;
  const height=width*(video.videoHeight/video.videoWidth);
  const margin=44;
  const positions={
    'top-left':[margin,margin],'top-right':[1920-width-margin,margin],
    'bottom-left':[margin,1080-height-margin],'bottom-right':[1920-width-margin,1080-height-margin]
  };
  const [x,y]=positions[data.camera.position]||positions['bottom-right'];
  // Preserve fine detail when the camera is scaled into the 1080p programme frame.
  ctx.imageSmoothingEnabled=true;
  ctx.imageSmoothingQuality='high';
  ctx.save();
  ctx.shadowColor='rgba(0,0,0,.55)';ctx.shadowBlur=22;ctx.shadowOffsetY=6;
  ctx.drawImage(video,x,y,width,height);
  ctx.shadowColor='transparent';ctx.lineWidth=5;ctx.strokeStyle='rgba(255,255,255,.88)';ctx.strokeRect(x,y,width,height);
  ctx.restore();
}

function drawCaptionOverlay(ctx) {
  const text = String(liveCaptionText || '').trim();
  if (!liveCaptionVisible || !text) return;
  ctx.save();
  ctx.font = '600 44px Inter, Arial, sans-serif';
  const lines = wrapCanvasText(ctx, text, 1600).slice(-2);
  if (!lines.length) { ctx.restore(); return; }
  const lineHeight = 56;
  const height = lines.length * lineHeight + 34;
  const top = 1080 - height - 54;
  ctx.fillStyle = 'rgba(0,0,0,0.78)';
  ctx.fillRect(120, top, 1680, height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  lines.forEach((line, index) => ctx.fillText(line, 960, top + 17 + lineHeight * index + lineHeight / 2, 1600));
  ctx.restore();
}

function drawLowerThirdOverlay(ctx) {
  const overlay = data.lowerThird || {};
  if (!lowerThirdsAllowed || overlay.enabled !== true) return;
  const title = String(overlay.title || '').trim().slice(0, 90);
  const subtitle = String(overlay.subtitle || '').trim().slice(0, 140);
  if (!title && !subtitle) return;
  const accent = /^#[0-9a-f]{6}$/i.test(String(overlay.accentColor || '')) ? overlay.accentColor : '#d6b36a';
  ctx.save();
  const x = 110, y = 850, width = 1700, height = 150;
  ctx.fillStyle = 'rgba(5, 10, 20, 0.86)'; ctx.fillRect(x, y, width, height);
  ctx.fillStyle = accent; ctx.fillRect(x, y, 10, height);
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffffff';
  if (title) { ctx.font = '700 48px Inter, Arial, sans-serif'; ctx.fillText(title, x + 48, y + (subtitle ? 55 : 76), width - 90); }
  if (subtitle) { ctx.font = '400 30px Inter, Arial, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.fillText(subtitle, x + 48, y + 112, width - 90); }
  ctx.restore();
}

function refreshCaptionOutput() {
  render();
  sendDisplays().catch((error) => console.warn('Could not refresh live caption output:', error));
}
window.churchflowLiveCaptions = Object.freeze({
  setText(value) { liveCaptionText = String(value || '').trim().slice(0, 1200); refreshCaptionOutput(); },
  setVisible(value) { liveCaptionVisible = Boolean(value); refreshCaptionOutput(); },
  clear() { liveCaptionText = ''; refreshCaptionOutput(); }
});

let brandingLogoCache = null;
let churchBrandingEntitled = false;
let lowerThirdsAllowed = false;
async function drawChurchBranding(ctx, item) {
  const branding = data.branding || {};
  if (!churchBrandingEntitled || item?.type !== 'slide' || !branding.showOnAnnouncements) return;
  const churchName = String(branding.churchName || '').trim().slice(0, 80);
  const logoUrl = typeof branding.logoDataUrl === 'string' && branding.logoDataUrl.startsWith('data:image/') ? branding.logoDataUrl : '';
  if (!churchName && !logoUrl) return;
  ctx.save();
  ctx.fillStyle = 'rgba(5,9,20,.76)';
  ctx.fillRect(64, 958, 1792, 64);
  const accent = /^#[0-9a-f]{6}$/i.test(String(branding.accentColor || '')) ? branding.accentColor : '#526fe5';
  ctx.fillStyle = accent;
  ctx.fillRect(64, 958, 7, 64);
  let textX = 94;
  if (logoUrl) {
    try {
      if (!brandingLogoCache || brandingLogoCache.src !== logoUrl) {
        const image = new Image();
        image.src = logoUrl;
        await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; });
        brandingLogoCache = image;
      }
      const logoScale = Math.min(48 / brandingLogoCache.naturalWidth, 48 / brandingLogoCache.naturalHeight);
      const logoWidth = brandingLogoCache.naturalWidth * logoScale;
      const logoHeight = brandingLogoCache.naturalHeight * logoScale;
      ctx.drawImage(brandingLogoCache, 88 + (48 - logoWidth) / 2, 966 + (48 - logoHeight) / 2, logoWidth, logoHeight);
      textX = 154;
    } catch (error) {
      console.warn('Church branding logo could not be rendered:', error);
    }
  }
  if (churchName) {
    ctx.font = '600 26px Inter, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(churchName, textX, 990, 1640);
  }
  ctx.restore();
}

function ensureProgramMediaVideo(item) {
  if (!programMediaVideo) {
    programMediaVideo = document.createElement('video');
    programMediaVideo.muted = Boolean(item.muted);
    programMediaVideo.volume = Math.max(0, Math.min(1, Number(item.volume ?? 1)));
    programMediaVideo.playsInline = true;
    programMediaVideo.preload = 'auto';
    programMediaVideo.loop = item.loop !== false;
    programMediaVideo.disablePictureInPicture = true;
    programMediaVideo.setAttribute('playsinline', '');
  }
  if (programMediaVideo.dataset.mediaUrl !== item.url) {
    programMediaVideo.pause();
    programMediaVideo.src = item.url;
    programMediaVideo.dataset.mediaUrl = item.url;
    programMediaVideo.loop = item.loop !== false;
    programMediaVideo.muted = Boolean(item.muted);
    programMediaVideo.volume = Math.max(0, Math.min(1, Number(item.volume ?? 1)));
    programMediaVideo.load();
    if (item.startAt) programMediaVideo.currentTime = item.startAt;
  }
  programMediaVideo.loop = item.loop !== false;
  programMediaVideo.muted = Boolean(item.muted);
  programMediaVideo.volume = Math.max(0, Math.min(1, Number(item.volume ?? 1)));
  return programMediaVideo;
}

async function createOutputCanvas(item, index, blank = false, outputMode = data.outputMode, targetCanvas = null, skipVideoSource = false) {
  const canvas = targetCanvas || document.createElement('canvas');
  if (canvas.width !== 1920 || canvas.height !== 1080) { canvas.width = 1920; canvas.height = 1080; }
  // Keep alpha enabled so the lower-third overlay can be composited by vMix / NDI.
  const ctx = canvas.getContext('2d', { alpha: true });
  ctx.clearRect(0, 0, 1920, 1080);
  if (blank) return canvas;
  if (item?.type === 'media') {
    try {
      if (item.mediaType === 'video') {
        const mediaVideo = ensureProgramMediaVideo(item);
        if (mediaVideo.paused && !item.paused) mediaVideo.play().catch((error) => console.warn('Direct video playback could not start:', error));
        if (!skipVideoSource) {
          ctx.fillStyle = '#050914'; ctx.fillRect(0, 0, 1920, 1080);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          if (mediaVideo.readyState >= 2 && mediaVideo.videoWidth && mediaVideo.videoHeight) {
            const scale = Math.min(1920 / mediaVideo.videoWidth, 1080 / mediaVideo.videoHeight);
            const width = mediaVideo.videoWidth * scale, height = mediaVideo.videoHeight * scale;
            ctx.drawImage(mediaVideo, (1920 - width) / 2, (1080 - height) / 2, width, height);
          }
        }
      } else {
        if (!programMediaImage || programMediaImageUrl !== item.url) {
          const image = new Image(); image.src = item.url;
          await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; });
          programMediaImage = image; programMediaImageUrl = item.url;
        }
        const scale = Math.min(1920 / programMediaImage.width, 1080 / programMediaImage.height);
        const width = programMediaImage.width * scale, height = programMediaImage.height * scale;
        ctx.drawImage(programMediaImage, (1920 - width) / 2, (1080 - height) / 2, width, height);
      }
    } catch (error) { console.warn('Direct media could not be rendered:', error); }
    drawCameraOverlay(ctx); drawCaptionOverlay(ctx); drawLowerThirdOverlay(ctx); return canvas;
  }

  if (item?.type === 'presentation') {
    // Keep the PDF page cached and transparent outside its own artwork so the
    // continuously playing programme background remains visible underneath.
    const presentationBackground = getActiveBackground();
    if (presentationBackground?.url) {
      if (presentationBackground.type === 'video') {
        const video = $('#backgroundVideo');
        // Audience windows render the video source in their own persistent
        // element; this canvas carries only the transparent slide/overlay.
        if (!skipVideoSource && video?.readyState >= 2 && video.videoWidth && video.videoHeight) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(video, 0, 0, 1920, 1080);
        }
      } else {
        if (!backgroundImageCache || backgroundImageCache.src !== presentationBackground.url) {
          const image = new Image();
          image.src = presentationBackground.url;
          await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; });
          backgroundImageCache = image;
        }
        ctx.drawImage(backgroundImageCache, 0, 0, 1920, 1080);
      }
    } else {
      ctx.fillStyle = '#050914';
      ctx.fillRect(0, 0, 1920, 1080);
    }
    // Rasterise a PDF slide once, then composite live camera/captions over the cached frame.
    // This keeps camera refresh smooth without re-rendering the PDF 25 times per second.
    const cacheKey = String(item.id || item.presentationId) + ':' + index;
    if (!presentationFrameCache || presentationFrameCache.key !== cacheKey) {
      const pdf = await getPresentationDoc(item);
      const page = await pdf.getPage(Math.min(Math.max(0, index), pdf.numPages - 1) + 1);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(1920 / base.width, 1080 / base.height);
      const viewport = page.getViewport({ scale });
      const baseCanvas = document.createElement('canvas'); baseCanvas.width = 1920; baseCanvas.height = 1080;
      const baseContext = baseCanvas.getContext('2d', { alpha: true });
      const left = (1920 - viewport.width) / 2; const top = (1080 - viewport.height) / 2;
      await page.render({ canvasContext: baseContext, viewport, transform: [1, 0, 0, 1, left, top] }).promise;
      presentationFrameCache = { key: cacheKey, canvas: baseCanvas };
    }
    ctx.drawImage(presentationFrameCache.canvas, 0, 0, 1920, 1080);
    drawCameraOverlay(ctx);
    drawCaptionOverlay(ctx);
    drawLowerThirdOverlay(ctx);
    return canvas;
  }

  const isSong = item?.type === 'song';
  const songLayout = isSong ? songSlideLayout(item, outputMode) : null;
  const body = isSong ? (songLayout.pages[index] || []).join('\n') : (slides(item)[index] || '');
  const activeBackground = item?.type === 'scripture' && item.background?.url ? item.background : getActiveBackground();
  let backgroundDrawn = false;
  if (item?.type !== 'presentation' && activeBackground?.url) {
    try {
      // Audience windows play a video background in their own element, behind this canvas.
      if (activeBackground.type === 'video' && skipVideoSource) backgroundDrawn = true;
      if (activeBackground.type === 'video') {
        if (!skipVideoSource) {
          const video = $('#backgroundVideo');
          if (video && video.dataset.churchflowSourceUrl !== activeBackground.url) {
            video.pause();video.src=activeBackground.url;video.loop=true;video.muted=true;video.playsInline=true;video.preload='auto';video.load();
            backgroundVideoReadyUrl=activeBackground.url;
            video.dataset.churchflowSourceUrl=activeBackground.url;
            await video.play().catch(()=>{});
          }
          if(video?.paused)video.play().catch(()=>{});
          if(video?.readyState>=2){ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(video,0,0,1920,1080);backgroundDrawn=true;}
        }
      } else {
        if (!backgroundImageCache || backgroundImageCache.src !== activeBackground.url) {
          const image = new Image(); image.src = activeBackground.url;
          await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; });
          backgroundImageCache = image;
        }
        ctx.drawImage(backgroundImageCache, 0, 0, 1920, 1080);
        backgroundDrawn = true;
      }
    } catch (error) { console.warn('Custom background could not be rendered:', error); }
  }
  // Lyrics never get a background of their own, so NDI receivers can lay them over video.
  // Audience windows put plain black behind full-screen lyrics instead (see displayBackdrop).
  if (!isSong && !backgroundDrawn) {
    const gradient = ctx.createRadialGradient(1320, 250, 30, 1000, 540, 1250);
    gradient.addColorStop(0, '#263a65'); gradient.addColorStop(1, '#050914');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, 1920, 1080);
  }
  drawCameraOverlay(ctx);
  if(outputMode==='lower-third'&&item?.type==='song'){
   const style=getLyricsStyle(item),lines=songLayout.pages[index]||[],lineHeight=style.fontSize*1.28;
   ctx.textAlign=style.textAlign;ctx.textBaseline='middle';ctx.fillStyle=style.fontColor;ctx.font=lyricsFont(style);ctx.lineJoin='round';ctx.lineWidth=style.outlineWidth;ctx.strokeStyle=style.outlineColor;
   const verticalPosition=window.churchflowOutputRouting.resolveLyricsVerticalPosition(style.verticalPosition,outputMode);let y=1080*verticalPosition/100-(lines.length*lineHeight)/2+lineHeight/2;const x=1920*style.horizontalPosition/100;
   lines.forEach(line=>{if(ctx.lineWidth>0)ctx.strokeText(line,x,y);ctx.fillText(line,x,y);y+=lineHeight;});drawCaptionOverlay(ctx);drawLowerThirdOverlay(ctx);return canvas;
  }

  const style=isSong?getLyricsStyle(item):{fontFamily:'Arial',fontSize:62,fontColor:'#ffffff',outlineColor:'#000000',outlineWidth:0,textAlign:'center',verticalPosition:50,horizontalPosition:50,bold:false,italic:false};
  ctx.textAlign=style.textAlign;ctx.textBaseline='middle';ctx.fillStyle=style.fontColor;ctx.font=lyricsFont(style);
  const lines=isSong?(songLayout.pages[index]||[]):wrapCanvasText(ctx,body,1560).filter(line=>line.trim()).slice(0,item?.type==='scripture'?8:(Number(data.lyricsLinesPerSlide)||2));
  if(item?.type==='scripture'){style.fontSize=48;ctx.font='400 48px Arial';}
  const lineHeight=Math.min(style.fontSize*1.28,760/Math.max(1,lines.length));let y=1080*style.verticalPosition/100-(lines.length*lineHeight)/2+lineHeight/2;const x=1920*style.horizontalPosition/100;
  lines.forEach(line=>{ctx.fillText(line,x,y);y+=lineHeight;});
  await drawChurchBranding(ctx, item);
  drawCaptionOverlay(ctx);
  drawLowerThirdOverlay(ctx);
  return canvas;
}

async function refreshCameraInputs(requestPermission=false) {
 const select=$('#cameraInputSelect');if(!select||!navigator.mediaDevices?.enumerateDevices)return;
 try{
  if(requestPermission&&!cameraStream){
   const permissionStream=await navigator.mediaDevices.getUserMedia({video:true,audio:false});
   permissionStream.getTracks().forEach(track=>track.stop());
  }
  const devices=(await navigator.mediaDevices.enumerateDevices()).filter(device=>device.kind==='videoinput');
  const previous=data.camera?.deviceId||select.value;
  select.replaceChildren(new Option('Choose a camera',''));
  devices.forEach((device,index)=>select.add(new Option(device.label||('Camera '+(index+1)),device.deviceId)));
  if(previous&&devices.some(device=>device.deviceId===previous))select.value=previous;
  if(!devices.length)$('#cameraInputStatus').textContent='No camera input was detected. Connect a webcam or camera capture device and refresh.';
  else if(!cameraStream)$('#cameraInputStatus').textContent=devices.length+' camera input'+(devices.length===1?'':'s')+' detected. Choose one and press Start camera.';
 }catch(error){$('#cameraInputStatus').textContent=error.message||'Camera permission was not granted or no camera is available.';}
}
async function refreshCameraInputAccess(){
 const panel=$('#cameraInputSection');if(!panel)return;
 try{const access=await window.churchflowDesktop?.checkProFeatureAccess?.('livestream-outputs');cameraInputAllowed=access?.allowed===true;panel.hidden=!cameraInputAllowed;
  if(cameraInputAllowed){
   $('#cameraProgramOverlay').checked=Boolean(data.camera?.overlay);
   $('#cameraOverlayPosition').value=data.camera?.position||'bottom-right';
   $('#cameraOverlaySize').value=data.camera?.size||'medium';
   await refreshCameraInputs(false);
  }
 }catch{cameraInputAllowed=false;panel.hidden=true;}
}
refreshCameraInputAccess();
async function startCameraInput(){
 if(!cameraInputAllowed)throw new Error('An active ChurchFlow Pro licence is required for camera production inputs.');
 if(!navigator.mediaDevices?.getUserMedia)throw new Error('Camera capture is not available in this Windows environment.');
 if(cameraStream)stopCameraInput();
 const deviceId=$('#cameraInputSelect').value;
 const video=deviceId?{deviceId:{exact:deviceId},width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:30}}:{width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:30}};
 const stream=await navigator.mediaDevices.getUserMedia({video,audio:false});
 try{
  const preview=$('#cameraInputVideo');preview.srcObject=stream;await preview.play();
  cameraStream=stream;
  const track=stream.getVideoTracks()[0],settings=track?.getSettings?.()||{};
  // Tell Chromium this is a motion source so camera frames are prioritised over still-image quality.
  if(track&&'contentHint' in track){try{track.contentHint='motion';}catch{}}
  preview.muted=true;preview.autoplay=true;preview.playsInline=true;
  track?.addEventListener('ended',()=>{
   if(cameraStream!==stream)return;
   stopCameraInput();
   $('#cameraInputStatus').textContent='Camera connection was lost. Reconnect the camera, refresh the device list, then start it again.';
   refreshCameraInputs(false);
  },{once:true});
  data.camera={...(data.camera||{}),deviceId:settings.deviceId||deviceId,enabled:true};
  $('#cameraInputPill').textContent='Running';$('#cameraInputPill').className='state-pill ready';
  $('#stopCameraInput').disabled=false;$('#startCameraInput').disabled=true;
  $('#cameraInputStatus').textContent='Camera connected'+(settings.width&&settings.height?' · '+settings.width+'×'+settings.height:'')+'. Audio is not captured by this camera input; configure audio separately in your streaming workflow.';
  await refreshCameraInputs(false);save();render();startBackgroundRefreshLoop();
 }catch(error){
  stream.getTracks().forEach(track=>track.stop());
  const preview=$('#cameraInputVideo');if(preview)preview.srcObject=null;
  cameraStream=null;
  throw error;
 }
}
function stopCameraInput(){
 const stream=cameraStream;cameraStream=null;
 if(stream)stream.getTracks().forEach(track=>track.stop());
 const preview=$('#cameraInputVideo');if(preview)preview.srcObject=null;
 data.camera={...(data.camera||{}),enabled:false};
 $('#cameraInputPill').textContent='Stopped';$('#cameraInputPill').className='state-pill pending';
 $('#stopCameraInput').disabled=true;$('#startCameraInput').disabled=false;
 $('#cameraInputStatus').textContent='Camera stopped. No camera frames are being captured.';
 save();startBackgroundRefreshLoop();render();
}
async function handleCameraDeviceChange(){
 await refreshCameraInputs(false);
 if(cameraStream&&cameraStream.getVideoTracks().every(track=>track.readyState==='ended')){
  stopCameraInput();
  $('#cameraInputStatus').textContent='Camera device disconnected. Reconnect it, refresh the device list, and start the camera again.';
 }
}
navigator.mediaDevices?.addEventListener?.('devicechange',handleCameraDeviceChange);
$('#refreshCameraInputs')?.addEventListener('click',()=>refreshCameraInputs(true));
$('#startCameraInput')?.addEventListener('click',async()=>{const button=$('#startCameraInput');button.disabled=true;try{await startCameraInput();}catch(error){$('#cameraInputStatus').textContent=error.message||'Could not start camera input.';button.disabled=false;}});
$('#stopCameraInput')?.addEventListener('click',stopCameraInput);
$('#cameraInputSelect')?.addEventListener('change',()=>{if(data.camera)data.camera.deviceId=$('#cameraInputSelect').value;});
$('#cameraProgramOverlay')?.addEventListener('change',()=>{data.camera={...(data.camera||{}),overlay:$('#cameraProgramOverlay').checked};save();render();startBackgroundRefreshLoop();});
$('#cameraOverlayPosition')?.addEventListener('change',()=>{data.camera={...(data.camera||{}),position:$('#cameraOverlayPosition').value};save();render();startBackgroundRefreshLoop();});
$('#cameraOverlaySize')?.addEventListener('change',()=>{data.camera={...(data.camera||{}),size:$('#cameraOverlaySize').value};save();render();startBackgroundRefreshLoop();});
window.addEventListener('beforeunload',()=>{stopBackgroundFramePump();if(cameraStream)cameraStream.getTracks().forEach(track=>track.stop());});

function stopBackgroundFramePump(){
 if(backgroundRefreshTimer!==null){window.clearTimeout(backgroundRefreshTimer);backgroundRefreshTimer=null;}
 if(backgroundFrameSource&&backgroundVideoFrameCallback!==null&&typeof backgroundFrameSource.cancelVideoFrameCallback==='function'){
  try{backgroundFrameSource.cancelVideoFrameCallback(backgroundVideoFrameCallback);}catch{}
 }
 backgroundVideoFrameCallback=null;backgroundFrameSource=null;
}
function startBackgroundRefreshLoop(){
 const activeBackground=liveItem?.type==='scripture'&&liveItem.background?.url?liveItem.background:getActiveBackground();
 const video=$('#backgroundVideo'),videoUrl=activeBackground?.type==='video'?activeBackground.url:'';
 const cameraOverlay=Boolean(cameraStream&&data.camera?.overlay);
 const directVideo=Boolean(liveItem?.type==='media'&&liveItem.mediaType==='video');
 const directVideoPlaying=directVideo&&!liveItem?.paused;
 const shouldRun=Boolean(videoUrl||cameraOverlay||directVideoPlaying);
 if(!shouldRun){
  stopBackgroundFramePump();backgroundRefreshUrl='';backgroundOutputCanvas=null;
  if(video?.src){video.pause();video.removeAttribute('src');video.dataset.churchflowSourceUrl='';video.load();}
  if(programMediaVideo){programMediaVideo.pause();programMediaVideo.removeAttribute('src');programMediaVideo.load();programMediaVideo.dataset.mediaUrl='';}
  backgroundVideoReadyUrl=null;return;
 }
 if(!directVideoPlaying&&programMediaVideo&&!programMediaVideo.paused)programMediaVideo.pause();
 if(!videoUrl&&video?.src){video.pause();video.removeAttribute('src');video.dataset.churchflowSourceUrl='';video.load();backgroundVideoReadyUrl=null;}
 if(directVideoPlaying)ensureProgramMediaVideo(liveItem);
 const key=[videoUrl,cameraOverlay?String(data.camera.deviceId||'camera'):'',data.camera?.position||'',data.camera?.size||'',directVideoPlaying?String(liveItem.url||''):''].join('|');
 if(backgroundRefreshUrl===key&&(backgroundRefreshTimer!==null||backgroundFrameSource))return;
 stopBackgroundFramePump();
 backgroundRefreshUrl=key;
 if(videoUrl&&video&&video.dataset.churchflowSourceUrl!==videoUrl){video.pause();video.src=videoUrl;video.dataset.churchflowSourceUrl=videoUrl;video.loop=true;video.muted=true;video.playsInline=true;video.preload='auto';video.setAttribute('playsinline','');video.load();}
 if(videoUrl&&video?.paused)video.play().catch((error)=>console.warn('Background video playback could not start:',error));
 if(directVideoPlaying&&programMediaVideo?.paused)programMediaVideo.play().catch((error)=>console.warn('Direct video playback could not start:',error));
 const cameraVideo=$('#cameraInputVideo');
 const frameSource=directVideoPlaying?programMediaVideo:(videoUrl?video:(cameraOverlay?cameraVideo:null));
 backgroundFrameSource=frameSource;
 backgroundOutputCanvas=document.createElement('canvas');
 backgroundOutputCanvas.width=1920;backgroundOutputCanvas.height=1080;
 const renderFrame=async()=>{
  if(backgroundRefreshUrl!==key||!liveItem||liveBlank||liveCleared)return;
  if(videoUrl&&video?.paused)video.play().catch(()=>{});
  if(directVideoPlaying&&programMediaVideo?.paused&&!liveItem.paused)programMediaVideo.play().catch(()=>{});
  if(videoUrl&&(!video||video.readyState<2)&&!cameraOverlay&&!directVideoPlaying)return;
  if(directVideoPlaying&&(!programMediaVideo||programMediaVideo.readyState<2)&&!cameraOverlay)return;
  if(cameraOverlay&&cameraVideo?.readyState<2&&!videoUrl&&!directVideoPlaying)return;
  if(!ndiActive&&!displayWindows.some(display=>!display.closed)&&!$('#livePreview'))return;
  if(animatedBackgroundBusy)return;
  animatedBackgroundBusy=true;
  try{
   const frame=await createOutputCanvas(liveItem,liveIndex,false,data.outputMode,backgroundOutputCanvas);
   const preview=$('#livePreview');
   if(preview){let previewCanvas=preview.querySelector('canvas');if(!previewCanvas){preview.replaceChildren();previewCanvas=document.createElement('canvas');previewCanvas.className='preview-output-canvas';preview.append(previewCanvas);}if(previewCanvas.width!==frame.width||previewCanvas.height!==frame.height){previewCanvas.width=frame.width;previewCanvas.height=frame.height;}const previewContext=previewCanvas.getContext('2d',{alpha:true});previewContext.clearRect(0,0,previewCanvas.width,previewCanvas.height);previewContext.drawImage(frame,0,0);}
   // Video sources decode in each audience window. When a camera overlay is
   // active, transfer only the transparent slide/camera layer so the camera
   // remains live without re-encoding or replacing the audience video element.
   const targets=displayWindows.filter(display=>!display.closed&&display.__churchflowOutputRole!=='confidence');
   if((videoUrl||directVideoPlaying)&&cameraOverlay&&targets.length){
    try{
     const overlay=await createOutputCanvas(liveItem,liveIndex,false,data.outputMode,null,true);
     const bitmap=await createImageBitmap(overlay);
     for(const display of targets){
      try{display.postMessage({type:'renderVideoOverlayFrame',bitmap},'*');}
      catch(error){console.warn('Audience camera overlay transfer failed:',error);}
     }
     bitmap.close?.();
    }catch(error){console.warn('Audience camera overlay preparation failed:',error);}
   }else if(!videoUrl&&!directVideoPlaying&&targets.length){
    try{
     const bitmap=await createImageBitmap(frame);
     for(const display of targets){
      try{display.postMessage({type:'renderVideoFrame',bitmap,backdrop:displayBackdrop(display.__churchflowOutputMode||data.outputMode)},'*');}
      catch(error){console.warn('Audience video frame transfer failed:',error);}
     }
     bitmap.close?.();
    }catch(error){console.warn('Audience video frame preparation failed:',error);}
   }
   // A slow native NDI send must never stall the audience frame loop.
   if(ndiActive&&!ndiFrameBusy){
    ndiFrameBusy=true;
    publishNdiFrame(frame).catch(error=>console.warn('NDI frame publish failed:',error)).finally(()=>{ndiFrameBusy=false;});
   }
  }catch(error){console.warn('Production frame update failed:',error);}
  finally{animatedBackgroundBusy=false;}
 };
 const scheduleNextFrame=()=>{
  if(backgroundRefreshUrl!==key)return;
  if(frameSource&&typeof frameSource.requestVideoFrameCallback==='function'&&!frameSource.paused){
   backgroundVideoFrameCallback=frameSource.requestVideoFrameCallback(()=>{
    backgroundVideoFrameCallback=null;
    // Keep the decoder callback pump running at source cadence. Rendering is
    // best-effort: if a previous composite is still in flight, renderFrame's
    // busy guard skips this frame and the next decoded frame is already queued.
    scheduleNextFrame();
    renderFrame().catch(error=>console.warn('Video frame render failed:',error));
   });
   return;
  }
  const refreshDelay = ndiActive ? ([16,17,17][ndiRefreshFrameTick++ % 3]) : 33;
  backgroundRefreshTimer=window.setTimeout(()=>{
   backgroundRefreshTimer=null;
   scheduleNextFrame();
   renderFrame().catch(error=>console.warn('Video frame render failed:',error));
  },refreshDelay);
 };
 scheduleNextFrame();
}

async function renderDisplayPayload() {
  if (liveBlank) return blankDisplayPayload(data.outputMode);
  const canvas = await createOutputCanvas(liveItem, liveIndex, false);
  return { type: 'renderImage', dataUrl: canvas.toDataURL('image/png'), blank: false };
}

async function publishNdiFrame(canvas) {
  if (!ndiActive || !window.churchflowDesktop?.ndiSendFrame) return;
  try {
    const outputWidth = data.ndi?.profile?.includes('720p') ? 1280 : 1920;
    const outputHeight = data.ndi?.profile?.includes('720p') ? 720 : 1080;
    let frameCanvas = canvas;
    if (canvas.width !== outputWidth || canvas.height !== outputHeight) {
      if (!ndiFrameCanvas || ndiFrameCanvasWidth !== outputWidth || ndiFrameCanvasHeight !== outputHeight) {
        ndiFrameCanvas = document.createElement('canvas');
        ndiFrameCanvas.width = outputWidth;
        ndiFrameCanvas.height = outputHeight;
        ndiFrameCanvasWidth = outputWidth;
        ndiFrameCanvasHeight = outputHeight;
        ndiFrameContext = ndiFrameCanvas.getContext('2d', { alpha: true, desynchronized: true });
      }
      frameCanvas = ndiFrameCanvas;
      ndiFrameContext.clearRect(0, 0, outputWidth, outputHeight);
      ndiFrameContext.drawImage(canvas, 0, 0, outputWidth, outputHeight);
    }
    const image = frameCanvas.getContext('2d').getImageData(0, 0, frameCanvas.width, frameCanvas.height);
    await window.churchflowDesktop.ndiSendFrame(new Uint8Array(image.data.buffer), frameCanvas.width, frameCanvas.height);
  } catch (error) {
    $('#ndiStatus').textContent = `NDI frame error: ${error.message}`;
  }
}

async function confidenceDisplayPayload() {
  const item = liveItem;
  const pages = item ? slides(item) : [];
  const currentText = item?.type === 'presentation'
    ? `PowerPoint / PDF slide ${liveIndex + 1}`
    : (pages[liveIndex] || '');
  const nextText = item?.type === 'presentation'
    ? (liveIndex + 1 < pages.length ? `PowerPoint / PDF slide ${liveIndex + 2}` : 'End of presentation')
    : (pages[liveIndex + 1] || 'End of item');
  const serviceIndex = item ? data.service.indexOf(item.id) : -1;
  const progress = serviceIndex >= 0
    ? `SERVICE ITEM ${serviceIndex + 1} OF ${data.service.length}`
    : 'LIVE SERVICE MONITOR';
  const notes = item?.notes?.[String(liveIndex)] || item?.notes?.[liveIndex] || item?.operatorNotes || '';
  let currentImage = null;
  let nextImage = null;
  // Imported PowerPoint/PDF slides are rendered as images so the confidence
  // monitor shows the actual slide artwork, not only a slide number.
  if (!liveBlank && item?.type === 'presentation') {
    try {
      const currentCanvas = await createOutputCanvas(item, liveIndex, false, 'full');
      currentImage = currentCanvas.toDataURL('image/jpeg', 0.82);
      if (liveIndex + 1 < pages.length) {
        const nextCanvas = await createOutputCanvas(item, liveIndex + 1, false, 'full');
        nextImage = nextCanvas.toDataURL('image/jpeg', 0.82);
      }
    } catch (error) {
      console.warn('Could not render confidence-monitor slide previews:', error);
    }
  }
  return {
    type: 'renderConfidence',
    title: item?.title || item?.originalName || 'ChurchFlow Confidence Monitor',
    currentText,
    nextText,
    currentImage,
    nextImage,
    notes,
    progress,
    blank: liveBlank
  };
}

let displayRoutingAllowed = false;
async function refreshDisplayRoutingControls() {
  if (!displayRoutingAllowed) {
    try {
      const access = await window.churchflowDesktop?.checkProFeatureAccess?.('advanced-screen-layouts');
      displayRoutingAllowed = access?.allowed === true;
    } catch { displayRoutingAllowed = false; }
  }
  renderDisplayRoutingControls();
}
function renderDisplayRoutingControls() {
  const panel = $('#displayRoutingPanel');
  const list = $('#displayRoutingList');
  if (!panel || !list) return;
  displayWindows = displayWindows.filter((display) => !display.closed);
  syncDisplayOpenLabels();
  rememberLiveSession();
  const routable = displayWindows.filter((display) => display.__churchflowOutputRole !== 'confidence');
  panel.hidden = !displayRoutingAllowed || !routable.length;
  list.replaceChildren();
  if (!displayRoutingAllowed) return;
  displayWindows.forEach((display, index) => {
    const row = document.createElement('div'); row.className = 'display-routing-row';
    const heading = document.createElement('strong'); heading.textContent = display.__churchflowOutputRole === 'confidence' ? 'Confidence monitor · Display ' + (display.__churchflowDisplayNumber || index + 1) : 'Display ' + (display.__churchflowDisplayNumber || index + 1);
    row.append(heading);
    if (display.__churchflowOutputRole === 'confidence') {
      const note = document.createElement('small'); note.textContent = 'Operator-only current/next slide and notes.'; row.append(note); list.append(row); return;
    }
    const itemSelect = document.createElement('select'); itemSelect.setAttribute('aria-label', 'Content assigned to display ' + (display.__churchflowDisplayNumber || index + 1));
    const follow = document.createElement('option'); follow.value = ''; follow.textContent = 'Follow main live output'; itemSelect.append(follow);
    data.items.forEach((item) => { const option = document.createElement('option'); option.value = item.id; option.textContent = item.title || item.originalName || 'Untitled item'; itemSelect.append(option); });
    itemSelect.value = display.__churchflowRoutedItemId || '';
    itemSelect.addEventListener('change', () => {
      display.__churchflowRoutedItemId = itemSelect.value || null;
      display.__churchflowRoutedIndex = 0;
      syncDisplayWindow(display).catch((error) => console.warn('Display route update failed:', error));
      renderDisplayRoutingControls();
    });
    const modeSelect = document.createElement('select'); modeSelect.setAttribute('aria-label', 'Layout for display ' + (display.__churchflowDisplayNumber || index + 1));
    [['inherit','Follow main layout'],['full','Full-screen'],['lower-third','Transparent lower thirds']].forEach(([value,label]) => { const option = document.createElement('option'); option.value = value; option.textContent = label; modeSelect.append(option); });
    modeSelect.value = display.__churchflowOutputMode || 'inherit';
    modeSelect.addEventListener('change', () => {
      display.__churchflowOutputMode = modeSelect.value === 'inherit' ? null : modeSelect.value;
      syncDisplayWindow(display).catch((error) => console.warn('Display layout update failed:', error));
    });
    const transitionSelect = document.createElement('select'); transitionSelect.setAttribute('aria-label', 'Slide transition for display ' + (display.__churchflowDisplayNumber || index + 1));
    [['inherit','Use global transition'],['none','No transition'],['fade','Fade'],['slide-left','Slide left'],['slide-right','Slide right'],['zoom','Zoom']].forEach(([value,label]) => { const option = document.createElement('option'); option.value = value; option.textContent = label; transitionSelect.append(option); });
    transitionSelect.value = display.__churchflowTransition || 'inherit';
    transitionSelect.addEventListener('change', () => { display.__churchflowTransition = transitionSelect.value === 'inherit' ? null : transitionSelect.value; syncDisplayWindow(display).catch((error) => console.warn('Display transition update failed:', error)); });
    const assigned = display.__churchflowRoutedItemId ? data.items.find((item) => item.id === display.__churchflowRoutedItemId) : null;
    const slideCount = assigned ? slides(assigned, display.__churchflowOutputMode || data.outputMode).length : 0;
    const position = document.createElement('small'); position.textContent = assigned ? 'Assigned item · Slide ' + (Math.min(display.__churchflowRoutedIndex || 0, slideCount - 1) + 1) + ' of ' + slideCount : 'Mirroring main audience content';
    const controls = document.createElement('div'); controls.className = 'display-routing-actions';
    const previous = document.createElement('button'); previous.type = 'button'; previous.className = 'btn btn-subtle'; previous.textContent = '← Previous'; previous.disabled = !assigned || display.__churchflowRoutedIndex <= 0;
    previous.addEventListener('click', () => { display.__churchflowRoutedIndex = Math.max(0, (display.__churchflowRoutedIndex || 0) - 1); syncDisplayWindow(display).catch(() => {}); renderDisplayRoutingControls(); });
    const next = document.createElement('button'); next.type = 'button'; next.className = 'btn btn-subtle'; next.textContent = 'Next →'; next.disabled = !assigned || display.__churchflowRoutedIndex >= slideCount - 1;
    next.addEventListener('click', () => { display.__churchflowRoutedIndex = Math.min(slideCount - 1, (display.__churchflowRoutedIndex || 0) + 1); syncDisplayWindow(display).catch(() => {}); renderDisplayRoutingControls(); });
    controls.append(previous, next);
    row.append(itemSelect, modeSelect, transitionSelect, position, controls); list.append(row);
  });
}
function getOutputVideoSource(item) {
  if (item?.type === 'media') {
    if (item.mediaType === 'video' && !item.paused && item.url) return { url: item.url, loop: item.loop !== false, fit: 'contain', startAt: item.startAt || 0 };
    return null;
  }
  const background = item?.type === 'scripture' && item.background?.url ? item.background : getActiveBackground();
  if (background?.type === 'video' && background.url) return { url: background.url, loop: true, fit: 'fill' };
  return null;
}

// Display windows are transparent, so full-screen lyrics and hidden slides need a black backdrop
// or the Windows desktop shows through. Lower thirds stay transparent for overlays.
function displayBackdrop(mode) {
  return mode === 'lower-third' ? 'transparent' : 'black';
}
function blankDisplayPayload(mode) {
  return { type: 'renderImage', blank: true, backdrop: displayBackdrop(mode) };
}
async function syncDisplayWindow(display) {
  if (!display || display.closed) return;
  rememberLiveSession();
  if (display.__churchflowOutputRole === 'confidence') {
    try {
      const payload = await confidenceDisplayPayload();
      if (!display.closed) display.postMessage(payload, '*');
    } catch (error) { console.warn('Confidence monitor update failed:', error); }
    return;
  }
  const route = window.churchflowOutputRouting.resolveDisplayRoute(display, data.items, liveItem, liveIndex, liveBlank || liveCleared, data.outputMode, (item) => slides(item, display.__churchflowOutputMode || data.outputMode).length);
  const videoSource = route.blank ? null : getOutputVideoSource(route.item);
  if (videoSource) {
    const sourceKey = [videoSource.url, videoSource.loop, videoSource.fit].join('|');
    if (display.__churchflowVideoSourceKey !== sourceKey) {
      display.postMessage({ type: 'renderVideoSource', url: videoSource.url, loop: videoSource.loop, fit: videoSource.fit, startAt: videoSource.startAt }, '*');
      display.__churchflowVideoSourceKey = sourceKey;
    }
    const overlay = await createOutputCanvas(route.item, route.index, false, route.mode, null, true);
    if (!display.closed) display.postMessage({ type: 'renderVideoOverlay', dataUrl: overlay.toDataURL('image/png') }, '*');
    return;
  }
  display.__churchflowVideoSourceKey = '';
  const canvas = await createOutputCanvas(route.item, route.index, route.blank, route.mode);
  const routeKey = [route.item?.id || '', route.index, route.blank ? 'blank' : 'visible', route.mode].join(':');
  const transition = route.blank ? null : getDisplayTransition(display, routeKey);
  const payload = route.blank ? blankDisplayPayload(route.mode) : { type: 'renderImage', dataUrl: canvas.toDataURL('image/png'), blank: false, backdrop: displayBackdrop(route.mode), ...(transition || {}) };
  try { display.postMessage(payload, '*'); } catch (error) { console.warn('Display update failed:', error); }
}

function syncDisplayOpenLabels() {
  displayWindows = displayWindows.filter((display) => !display.closed);
  const count = displayWindows.length;
  const primaryButton = $('#openDisplay');
  const closeButton = $('#closeDisplay');
  const addButton = $('#addDisplay');
  const countLabel = $('#displayCount');
  if (primaryButton) { primaryButton.textContent = 'Open display'; primaryButton.disabled = displayOpenPending; }
  if (closeButton) { closeButton.hidden = count === 0; closeButton.disabled = displayOpenPending || count === 0; }
  if (addButton) { addButton.disabled = displayOpenPending; addButton.hidden = count === 0; }
  if (countLabel) countLabel.textContent = count + (count === 1 ? ' display open' : ' displays open');
}

function closeDisplay() {
  if (practiceMode || displayOpenPending) return;
  displayWindows = displayWindows.filter((display) => !display.closed);
  const display = displayWindows[displayWindows.length - 1];
  if (!display) { syncDisplayOpenLabels(); return; }
  try {
    display.close();
  } catch (error) {
    console.warn('Could not close the audience display:', error);
    $('#displayLayoutStatus').textContent = 'ChurchFlow could not close that display. Close its window directly and try again.';
  }
  window.setTimeout(() => {
    displayWindows = displayWindows.filter((entry) => !entry.closed);
    renderDisplayRoutingControls();
    syncDisplayOpenLabels();
    rememberLiveSession();
  }, 0);
}

function trackDisplay(display) {
  displayWindows.push(display);
  display.addEventListener('pagehide', () => {
    window.setTimeout(() => {
      displayWindows = displayWindows.filter((entry) => !entry.closed);
      renderDisplayRoutingControls();
      syncDisplayOpenLabels();
    }, 0);
  });
}

// Reloading (Ctrl+R) must not interrupt a service. What is live is kept for this window only, and is
// forgotten when ChurchFlow closes.
const displaySettings = ['DisplayNumber', 'OutputRole', 'DisplayId', 'RoutedItemId', 'RoutedIndex', 'OutputMode', 'Transition'].map((name) => '__churchflow' + name);
function rememberLiveSession() {
  if (practiceMode || restoringLiveSession) return;
  const displays = displayWindows.filter((display) => !display.closed).map((display) => Object.fromEntries(displaySettings.map((name) => [name, display[name]])));
  try {
    sessionStorage.setItem('churchflow-live-session', JSON.stringify({ selected, slideIndex, liveItem, liveIndex, liveBlank, liveCleared, beforeBlack, nextDisplayNumber, ndiActive, displays }));
  } catch (error) { console.warn('The live session could not be kept for a reload:', error); }
}
async function restoreLiveSession(session) {
  try {
    for (const settings of session.displays) {
      const name = 'churchflow-display-' + settings.__churchflowDisplayNumber;
      // After an ordinary reload the audience window is still open with its slide showing, and this finds it again.
      const stillOpen = window.open('', name);
      const display = stillOpen || window.open('display.html', name, 'popup,width=1280,height=720');
      if (!display) continue;
      trackDisplay(display);
      // A window that had to be reopened asks for its slide as soon as it has loaded.
      if (!stillOpen) { Object.assign(display, settings); continue; }
      const playing = display.document.querySelector('video.churchflow-live-video');
      if (playing && programMediaVideo && liveItem?.type === 'media') programMediaVideo.currentTime = playing.currentTime;
      await syncDisplayWindow(display);
    }
  } catch (error) { console.warn('An audience display could not be restored:', error); }
  restoringLiveSession = false;
  render();
  refreshDisplayRoutingControls().catch((error) => console.warn('Display routing controls unavailable:', error));
  if (session.ndiActive) { await stopNdi(); await startNdi(); }
  publishWebControllerState();
}

async function openDisplay() {
  if (practiceMode) return;
  if (displayOpenPending) return;
  displayOpenPending = true;
  syncDisplayOpenLabels();
  const displayNumber = nextDisplayNumber;
  const requestedMode = $('#displayOutputMode')?.value || 'inherit';
  const confidence = requestedMode === 'confidence';
  const independent = requestedMode !== 'inherit';
  const display = window.open('display.html', 'churchflow-display-' + displayNumber, 'popup,width=1280,height=720');
  try {
    if (!display) { alert('ChurchFlow could not open the display window. Check whether Windows security settings are blocking it.'); return; }
    if (independent) {
      const feature = confidence ? 'confidence-monitor' : 'advanced-screen-layouts';
      let access = { allowed: false };
      try { access = await window.churchflowDesktop?.checkProFeatureAccess?.(feature) || access; } catch (error) { access = { allowed: false, message: error.message }; }
      if (!access.allowed) {
        display.close();
        $('#displayLayoutStatus').textContent = access.message || 'An active ChurchFlow Pro licence and activated computer are required for this output.';
        $('#displayOutputMode').value = 'inherit';
        return;
      }
    }
    display.__churchflowDisplayNumber = displayNumber;
    nextDisplayNumber = displayNumber + 1;
    display.__churchflowOutputRole = confidence ? 'confidence' : 'audience';
    display.__churchflowDisplayId = (globalThis.crypto?.randomUUID?.() || String(Date.now()) + '-' + Math.random());
    display.__churchflowRoutedItemId = null;
    display.__churchflowRoutedIndex = 0;
    display.__churchflowOutputMode = requestedMode === 'inherit' || confidence ? null : requestedMode;
    trackDisplay(display);
    refreshDisplayRoutingControls().catch((error) => console.warn('Display routing controls unavailable:', error));
    $('#displayLayoutStatus').textContent = confidence
      ? 'Pro confidence monitor active: current slide, next slide, service position and notes.'
      : independent ? 'Pro layout active: ' + (display.__churchflowOutputMode === 'lower-third' ? 'transparent lower thirds' : 'full-screen') + ' on the new display.'
      : 'The new display will mirror the main output.';
    setTimeout(() => syncDisplayWindow(display).catch((error) => console.error(error)), 400);
  } finally {
    displayOpenPending = false;
    syncDisplayOpenLabels();
  }
}

async function sendDisplays() {
  if (practiceMode) return;
  const previousCount = displayWindows.length;
  displayWindows = displayWindows.filter((display) => !display.closed);
  syncDisplayOpenLabels();
  if (displayWindows.length !== previousCount) renderDisplayRoutingControls();
  if (!displayWindows.length && !ndiActive) return;
  const outputBlank = liveBlank || liveCleared;
  const mainCanvas = await createOutputCanvas(liveItem, liveIndex, outputBlank, data.outputMode);
  await Promise.all(displayWindows.map(async (display) => {
    if (display.__churchflowOutputRole === 'confidence') return syncDisplayWindow(display);
    const route = window.churchflowOutputRouting.resolveDisplayRoute(display, data.items, liveItem, liveIndex, liveBlank || liveCleared, data.outputMode, (item) => slides(item, display.__churchflowOutputMode || data.outputMode).length);
    const videoSource = route.blank ? null : getOutputVideoSource(route.item);
    if (videoSource) {
      const sourceKey = [videoSource.url, videoSource.loop, videoSource.fit].join('|');
      if (display.__churchflowVideoSourceKey !== sourceKey) {
        display.postMessage({ type: 'renderVideoSource', url: videoSource.url, loop: videoSource.loop, fit: videoSource.fit, startAt: videoSource.startAt }, '*');
        display.__churchflowVideoSourceKey = sourceKey;
      }
      const overlay = await createOutputCanvas(route.item, route.index, false, route.mode, null, true);
      if (!display.closed) display.postMessage({ type: 'renderVideoOverlay', dataUrl: overlay.toDataURL('image/png') }, '*');
      return;
    }
    display.__churchflowVideoSourceKey = '';
    const canvas = route.mode === data.outputMode && !route.independent ? mainCanvas : await createOutputCanvas(route.item, route.index, route.blank, route.mode);
    const routeKey = [route.item?.id || '', route.index, route.blank ? 'blank' : 'visible', route.mode].join(':');
    const transition = route.blank ? null : getDisplayTransition(display, routeKey);
    const payload = route.blank ? blankDisplayPayload(route.mode) : { type: 'renderImage', dataUrl: canvas.toDataURL('image/png'), blank: false, backdrop: displayBackdrop(route.mode), ...(transition || {}) };
    try { display.postMessage(payload, '*'); } catch (error) { /* display may be closing */ }
  }));
  if (ndiActive) await publishNdiFrame(mainCanvas);
}
function setEditorHint(type) {
  const lines = Math.max(1, Math.min(8, Number(data.lyricsLinesPerSlide) || 2));
  $('#itemBody').placeholder = type === 'song'
    ? `Enter the lyrics. ChurchFlow makes the slides for you, with up to ${lines} ${lines === 1 ? 'line' : 'lines'} on each.`
    : 'Enter the slide text. Separate slides with a line containing ---';
}
function addItem(type) {
  editingId = null;
  setEditorHint(type);
  $('#editorTitle').textContent = type === 'song' ? 'Add song' : 'Add announcement slide';
  $('#itemTitle').value = ''; $('#itemBody').value = '';
  $('#editor').dataset.type = type; $('#editor').showModal();
}

function lyricsProviderInfo(summary) {
  const providers = {
    local: { label: summary.source || 'OpenLyrics / Local library', url: 'https://docs.openlyrics.org/' },
    lrclib: { label: 'LRCLIB', url: 'https://lrclib.net/' },
    'lrc-red': { label: 'lrc.red', url: 'https://lrc.red/' },
    'lyrics-ovh': { label: 'Lyrics.ovh', url: 'https://lyrics.ovh/' },
    'better-lyrics': { label: 'Better Lyrics', url: 'https://betterlyrics.org/' },
    'gospel-hymns': { label: 'Gospel Hymns & Songs', url: 'https://gospel-hymns.onrender.com/' },
    seraphmedia: { label: 'Seraphmedia C&S Hymnary', url: 'https://www.seraphmedia.com.ng/developers' },
    'music-utils': { label: 'Music Utils (multi-source)', url: 'https://github.com/sillygru/music-utils/blob/main/API.md' }
  };
  return providers[summary.provider] || { label: summary.source || summary.provider || 'Lyrics source', url: summary.sourceUrl || 'https://github.com/FMDdars/CHURCHFLOW' };
}

async function fetchOnlineHymnCandidate(candidate) {
  if (candidate.provider === 'local') return { ...candidate, body: candidate.body || '' };
  if (candidate.provider === 'lrclib') return window.churchflowDesktop.getLrclibLyrics(candidate.id);
  if (candidate.provider === 'lrc-red') return window.churchflowDesktop.getLrcRedLyrics(candidate.isrc || candidate.id);
  if (candidate.provider === 'lyrics-ovh') return window.churchflowDesktop.getLyricsOvhLyrics(candidate.artist, candidate.title);
  if (candidate.provider === 'better-lyrics') return window.churchflowDesktop.getBetterLyrics(candidate);
  if (candidate.provider === 'gospel-hymns') return window.churchflowDesktop.getGospelHymn(candidate.number);
  if (candidate.provider === 'seraphmedia') return window.churchflowDesktop.getSeraphmediaHymn(candidate.language, candidate.number);
  if (candidate.provider === 'music-utils') return candidate.body ? candidate : window.churchflowDesktop.getMusicUtilsLyrics(candidate);
  throw new Error('This lyrics provider is not supported.');
}

function onlineProviderMatchesQuery(result, queryText) {
  if (result?.provider === 'music-utils') {
    const lyricText = normalize(result.matchedLyrics || '');
    const query = normalize(queryText);
    return onlineMetadataMatchesQuery(result, queryText) || Boolean(lyricText && query.length >= 4 && lyricText.includes(query));
  }
  if (result?.provider === 'seraphmedia') {
    return onlineMetadataMatchesQuery(result, queryText)
      || onlineMetadataMatchesQuery({ title: result.snippet || '', artist: '' }, queryText);
  }
  return onlineMetadataMatchesQuery(result, queryText);
}

async function openOnlineHymn(summary) {
  loadedOnlineHymn = null;
  $('#onlineHymnTitle').textContent = summary.title;
  const initialInfo = lyricsProviderInfo(summary);
  $('#onlineHymnMeta').textContent = summary.provider === 'gospel-hymns'
    ? `Hymn ${summary.number} · ${summary.category} · ${initialInfo.label}`
    : `${summary.artist || 'Unknown artist'} · ${initialInfo.label}`;
  const sourceLink = $('#onlineSourceLink');
  sourceLink.href = summary.sourceUrl || initialInfo.url;
  sourceLink.textContent = `Lyrics source: ${initialInfo.label}`;
  $('#onlineHymnLyrics').textContent = 'Loading lyrics…';
  $('#importOnlineHymn').disabled = true;
  $('#addOnlineHymnToService').disabled = true;
  $('#onlineHymnDialog').showModal();

  // A catalogue search hit is metadata, not proof that lyric text exists.
  // Try the selected record, then exact-title matches from other providers.
  const targetTitle = onlineTitleGroupKey(summary.title);
  const targetArtist = normalize(summary.artist || '');
  const allCandidates = onlineResults.flatMap((item) => [item, ...(Array.isArray(item.alternates) ? item.alternates : [])]);
  let alternatives = allCandidates
    .filter((candidate) => candidate !== summary && onlineTitleGroupKey(candidate.title) === targetTitle)
    .sort((a, b) => {
      const aArtist = targetArtist && normalize(a.artist || '') === targetArtist ? 1 : 0;
      const bArtist = targetArtist && normalize(b.artist || '') === targetArtist ? 1 : 0;
      const aDifferentProvider = a.provider !== summary.provider ? 1 : 0;
      const bDifferentProvider = b.provider !== summary.provider ? 1 : 0;
      return (bArtist - aArtist) || (bDifferentProvider - aDifferentProvider);
    });
  // The first query may have been a remembered lyric fragment rather than
  // the selected track title. Retry every source using exact title + artist.
  if (alternatives.length < 2) {
    // Lyrics.ovh and several catalogue APIs search more reliably by the song
    // title alone than by a combined "title + artist" string. Try that first,
    // then broaden to the artist-qualified form if the title search is sparse.
    const titleQuery = String(summary.title || '').trim().slice(0, 100);
    const exactQuery = [summary.title, summary.artist].filter(Boolean).join(' ').slice(0, 100);
    const searchFallback = async (query) => {
      if (!query || query.length < 2) return [];
      const lookups = await Promise.allSettled([
        window.churchflowDesktop.searchGospelHymns(query),
        window.churchflowDesktop.searchLrclib(query),
        window.churchflowDesktop.searchLrcRed(query),
        window.churchflowDesktop.searchLyricsOvh(query),
        window.churchflowDesktop.searchSeraphmediaHymns(query),
        window.churchflowDesktop.searchMusicUtilsLyrics(query)
      ]);
      return lookups.flatMap((entry) => entry.status === 'fulfilled' && Array.isArray(entry.value) ? entry.value : [])
        .filter((candidate) => candidate && (
          onlineTitleMatchesCandidate(candidate, targetTitle)
          || (candidate.provider === 'seraphmedia' && onlineTitleMatchesCandidate({ title: candidate.snippet || '' }, targetTitle))
        ));
    };
    // Search the title first, then the full credit, then the artist alone.
    // Some catalogues index alternate/cover recordings under a different
    // performer credit; title matching below still prevents unrelated songs
    // from being treated as this recording.
    const fallbackQueries = [...new Set([
      titleQuery,
      exactQuery,
      String(summary.artist || '').trim().slice(0, 100)
    ].filter((query) => query.length >= 2))];
    let fallbackCandidates = [];
    for (const query of fallbackQueries) {
      const found = await searchFallback(query);
      fallbackCandidates.push(...found);
      if (fallbackCandidates.length >= 12) break;
    }
    const localFallbacks = data.items.filter((item) => item.type === 'song' && onlineTitleMatchesCandidate({ title: item.title }, targetTitle))
      .map((item) => ({ id: item.id, title: item.title, artist: summary.artist || 'Saved on this computer', body: item.body, source: item.source || 'Local library', provider: 'local', sourceUrl: 'https://docs.openlyrics.org/' }));
    const betterFallbacks = await window.churchflowDesktop.searchBetterLyrics([{
      title: summary.title, artist: summary.artist || '', album: summary.album || '', duration: Number(summary.duration || 0)
    }]).catch(() => []);
    const seen = new Set([summary, ...alternatives].map((candidate) => `${candidate.provider}:${candidate.id || candidate.number || candidate.title}`));
    alternatives = [...alternatives, ...fallbackCandidates, ...localFallbacks, ...(Array.isArray(betterFallbacks) ? betterFallbacks : [])]
      .filter((candidate) => {
        const key = `${candidate.provider}:${candidate.id || candidate.number || candidate.title}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }
  const attempted = new Set();
  const errors = [];

  for (const candidate of [summary, ...alternatives]) {
    const key = `${candidate.provider}:${candidate.id || candidate.number || candidate.title}`;
    if (attempted.has(key)) continue;
    attempted.add(key);
    try {
      const hymn = await fetchOnlineHymnCandidate(candidate);
      if (!hymn || typeof hymn.body !== 'string' || !hymn.body.trim()) {
        errors.push(`${lyricsProviderInfo(candidate).label}: no lyric text`);
        continue;
      }
      const actualInfo = lyricsProviderInfo(candidate);
      loadedOnlineHymn = {
        ...candidate, ...hymn,
        title: candidate.title || hymn.title,
        artist: candidate.artist || hymn.artist || '',
        source: hymn.source || candidate.source || actualInfo.label,
        provider: candidate.provider,
        sourceUrl: candidate.sourceUrl || hymn.sourceUrl || actualInfo.url
      };
      $('#onlineHymnTitle').textContent = loadedOnlineHymn.title;
      $('#onlineHymnMeta').textContent = candidate.provider === 'gospel-hymns'
        ? `Hymn ${hymn.number || candidate.number} · ${hymn.category || candidate.category} · ${actualInfo.label}`
        : `${loadedOnlineHymn.artist || 'Unknown artist'} · ${actualInfo.label}`;
      sourceLink.href = loadedOnlineHymn.sourceUrl;
      sourceLink.textContent = `Lyrics source: ${actualInfo.label}`;
      $('#onlineHymnLyrics').textContent = hymn.body.trim();
      publishWebControllerState();
      $('#importOnlineHymn').disabled = false;
      $('#addOnlineHymnToService').disabled = false;
      if (candidate !== summary) {
        $('#onlineStatus').textContent = `${summary.title}: lyrics were unavailable from ${initialInfo.label}; ChurchFlow found a matching record from ${actualInfo.label} instead.`;
      }
      return;
    } catch (error) {
      const reason = String(error?.message || 'lookup failed');
      const summary = /429|rate.?limit|too many requests/i.test(reason)
        ? 'rate limited'
        : /404|not found|no lyrics/i.test(reason) ? 'lyrics not found' : 'temporarily unavailable';
      errors.push(`${lyricsProviderInfo(candidate).label}: ${summary}`);
    }
  }

  // Keep this as an availability notice, not a scary error. A catalogue
  // result can confirm a recording exists without providing its lyric text.
  $('#onlineHymnLyrics').textContent = 'Lyrics have not been published by the connected catalogues for this recording yet. The song result is still available above; you can retry later or add text you have permission to use.';
  const failureSummary = [...new Set(errors)].slice(0, 6).join(' · ');
  $('#onlineStatus').textContent = `No verified lyric text is available yet for “${summary.title}”. ChurchFlow checked ${attempted.size} matching records across its connected catalogues.${failureSummary ? ` Source availability: ${failureSummary}.` : ''}`;
  publishWebControllerState();
}
function onlineMetadataMatchesQuery(result, queryText) {
  const query = normalize(queryText);
  const metadata = normalize(`${result?.title || ''} ${result?.artist || ''}`);
  if (!query || !metadata) return false;
  if (metadata.includes(query)) return true;
  // Require every meaningful query word to match the title or artist.
  // This prevents a lyric sentence from matching merely because one common
  // word happens to appear in a song title.
  const words = query.split(' ').filter((word) => word.length > 1);
  const metadataWords = metadata.split(' ');
  return words.length > 0 && words.every((word) => metadataWords.some((candidate) =>
    candidate.includes(word)
    || (word.length >= 4 && editDistance(word, candidate) <= Math.max(1, Math.floor(word.length * 0.25)))
  ));
}

async function searchOnline(queryOverride = '') {
  const query = String(queryOverride || $('#search').value).trim();
  const requestId = ++onlineSearchRequest;
  if (query.length < 2) { $('#onlineStatus').textContent = 'Enter at least two characters to search.'; return; }
  $('#onlineSearchButton').disabled = true;
  const progress = $('#onlineSearchProgress');
  if (progress) { progress.hidden = false; progress.setAttribute('aria-label', 'Searching online lyrics catalogues'); }
  $('#onlineStatus').setAttribute('aria-busy', 'true');
  $('#onlineStatus').textContent = 'Searching Gospel Hymns & Songs, LRCLIB, lrc.red, Lyrics.ovh, Seraphmedia’s English/Yoruba hymnary and the Music Utils multi-source catalogue…';
  try {
    const settled = await Promise.allSettled([
      window.churchflowDesktop.searchGospelHymns(query),
      window.churchflowDesktop.searchLrclib(query),
      window.churchflowDesktop.searchLrcRed(query),
      window.churchflowDesktop.searchLyricsOvh(query),
      window.churchflowDesktop.searchSeraphmediaHymns(query),
      window.churchflowDesktop.searchMusicUtilsLyrics(query)
    ]);
    const names = ['Gospel Hymns & Songs', 'LRCLIB', 'lrc.red', 'Lyrics.ovh', 'Seraphmedia C&S Hymnary', 'Music Utils multi-source'];
    const results = [];
    const sourceStatus = [];
    settled.forEach((entry, index) => {
      if (entry.status === 'fulfilled') {
        const providerResults = Array.isArray(entry.value) ? entry.value : [];
        // Only show results whose title or artist actually matches the query.
        // Suggestion endpoints can return unrelated tracks for lyric-line
        // searches; presenting those as matches leads to metadata-only previews.
        const matches = providerResults.filter((item) => onlineProviderMatchesQuery(item, query));
        results.push(...matches);
        sourceStatus.push(`${names[index]}: ${matches.length}`);
      } else {
        const reason = String(entry.reason?.message || 'connection failed');
        sourceStatus.push(`${names[index]}: ${/429|rate.?limit|too many requests/i.test(reason) ? 'rate limited' : 'temporarily unavailable'}`);
      }
    });
    const localMatches = data.items.filter((item) => item.type === 'song' && onlineMetadataMatchesQuery(item, query))
      .slice(0, 20)
      .map((item) => ({ id: item.id, title: item.title, artist: 'Saved on this computer', body: item.body, source: item.source || 'Local library', provider: 'local', sourceUrl: 'https://docs.openlyrics.org/' }));
    results.push(...localMatches);
    const betterCandidates = results.filter((item) => item.provider === 'lyrics-ovh' || item.provider === 'lrclib' || item.provider === 'lrc-red')
      .sort((a, b) => (b.provider === 'lyrics-ovh' ? 1 : 0) - (a.provider === 'lyrics-ovh' ? 1 : 0))
      .slice(0, 10).map((item) => ({ title: item.title, artist: item.artist || '', album: item.album || '', duration: Number(item.duration || 0) }));
    if (betterCandidates.length) {
      try {
        const better = await window.churchflowDesktop.searchBetterLyrics(betterCandidates);
        const titleArtistMatches = better.filter((item) => onlineMetadataMatchesQuery(item, query));
        results.push(...titleArtistMatches);
        sourceStatus.push(`Better Lyrics cached: ${titleArtistMatches.length}`);
      } catch { sourceStatus.push('Better Lyrics: unavailable'); }
    }
    if (requestId !== onlineSearchRequest) return;
    onlineResults = deduplicateOnlineResults(results);
    const onlineMatchCount = onlineResults.filter((item) => item.provider !== 'local').length;
    const localSummary = localMatches.length ? ` · ${localMatches.length} saved locally` : '';
    const allProvidersFailed = settled.every((entry) => entry.status === 'rejected');
    if (allProvidersFailed) {
      const unavailable = names.join(', ');
      $('#onlineStatus').textContent = `Online lyrics are temporarily unavailable (${unavailable}).${localSummary} Your saved songs are still available. Check this computer’s internet connection, DNS or firewall settings, then try Search again.`;
    } else if (!onlineMatchCount) {
      const providerSummary = sourceStatus.map((status) => /: 0$/.test(status) || /: rate limited$/.test(status) ? status : `${status.split(':')[0]}: unavailable`).join(' · ');
      $('#onlineStatus').textContent = `No online title/artist matches were found.${localSummary} ${providerSummary}.`;
    } else {
      $('#onlineStatus').textContent = `${onlineMatchCount} online matches${localSummary} · ${sourceStatus.filter((status) => !/unavailable|failed|Could not connect/i.test(status)).join(' · ')}. Choose a result to preview its lyrics.`;
    }
    publishWebControllerState();
    renderOnlineResults();
  } catch (error) {
    if (requestId !== onlineSearchRequest) return;
    onlineResults = [];
    $('#onlineStatus').textContent = error.message || 'The online lyrics services could not be reached.';
    renderOnlineResults();
  } finally {
    if (requestId === onlineSearchRequest) {
      $('#onlineSearchButton').disabled = false;
      $('#onlineStatus').removeAttribute('aria-busy');
      const progress = $('#onlineSearchProgress');
      if (progress) progress.hidden = true;
    }
  }
}

async function importOpenLyrics() {
  if (!window.churchflowDesktop?.importOpenLyrics) { alert('OpenLyrics import requires the ChurchFlow desktop application.'); return; }
  $('#onlineStatus').textContent = 'Choose OpenLyrics XML files or a ZIP collection…';
  try {
    const result = await window.churchflowDesktop.importOpenLyrics();
    if (!result?.songs?.length) { $('#onlineStatus').textContent = 'No OpenLyrics songs were imported.'; return; }
    let added = 0;
    for (const song of result.songs) {
      const duplicate = data.items.some((item) => item.type === 'song' && normalize(item.title) === normalize(song.title) && normalize(item.body) === normalize(song.body));
      if (duplicate) continue;
      const id = `openlyrics-${Date.now()}-${added}`;
      data.items.push({ id, type: 'song', title: song.title, body: song.body, source: 'OpenLyrics import', originalName: song.originalName });
      added += 1;
    }
    save();
    $('#onlineStatus').textContent = `Imported ${added} OpenLyrics song${added === 1 ? '' : 's'} into your offline library${result.skipped ? ` · ${result.skipped} unsupported or empty files skipped` : ''}.`;
    renderOnlineResults();
  } catch (error) {
    $('#onlineStatus').textContent = error.message || 'OpenLyrics import failed.';
  }
}

async function importPowerPoint() {
  if (!window.churchflowDesktop?.importPresentation) { alert('PowerPoint import requires the ChurchFlow desktop application.'); return; }
  $('#saveStatus').textContent = 'Importing presentation…';
  try {
    const result = await window.churchflowDesktop.importPresentation();
    if (!result) { $('#saveStatus').textContent = 'Saved locally'; return; }
    const id = result.id;
    const item = {
      id: `pptx-${id}`, type: 'presentation', title: result.title, body: '',
      presentationId: id, originalName: result.originalName, notes: result.notes || {}, slideCount: 0
    };
    data.items.push(item); data.service.push(item.id); selected = item.id; slideIndex = 0; tab = 'presentations';
    document.querySelectorAll('.tab').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
    save(); render();
    getPresentationDoc(item).then(() => render()).catch((error) => { $('#saveStatus').textContent = error.message; });
  } catch (error) {
    $('#saveStatus').textContent = 'Import failed';
    alert(error.message || 'ChurchFlow could not import this presentation.');
  }
}

async function updatePresenterView() {
  const selectedItem = presenterItemId ? data.items.find((entry) => entry.id === presenterItemId) : current();
  const isLivePresentation = liveItem?.type === 'presentation' && liveItem.id === presenterItemId;
  const item = isLivePresentation ? liveItem : selectedItem;
  if (item?.type !== 'presentation') return;
  const pdf = await getPresentationDoc(item);
  const count = pdf.numPages;
  presenterSelectedIndex = Math.max(0, Math.min(presenterSelectedIndex, count - 1));
  const currentCanvas = $('#presenterCurrent'); const nextCanvas = $('#presenterNextCanvas');
  await renderPdfPageToCanvas(item, presenterSelectedIndex, currentCanvas, currentCanvas.clientWidth || 760, 480);
  const nextIndex = presenterSelectedIndex + 1;
  if (nextIndex < count) await renderPdfPageToCanvas(item, nextIndex, nextCanvas, nextCanvas.clientWidth || 380, 240);
  else { const ctx = nextCanvas.getContext('2d'); nextCanvas.width = 760; nextCanvas.height = 428; ctx.fillStyle = '#050914'; ctx.fillRect(0, 0, 760, 428); ctx.fillStyle = '#aab5c8'; ctx.font = '24px Arial'; ctx.textAlign = 'center'; ctx.fillText('End of presentation', 380, 218); }
  const isSameSlideLive = isLivePresentation && !liveBlank && !liveCleared && liveIndex === presenterSelectedIndex;
  const liveLabel = isSameSlideLive ? ' · CURRENTLY LIVE' : ' · PREVIEW — NOT LIVE';
  $('#presenterStatus').textContent = `Slide ${presenterSelectedIndex + 1} of ${count} · ${item.originalName || item.title}${liveLabel}`;
  $('#presenterNotes').textContent = item.notes?.[String(presenterSelectedIndex)] || 'No speaker notes were found for this slide.';
}

async function updateNdiReceiverStatus() {
  if (!ndiActive) return;
  const status = $('#ndiReceiverStatus');
  if (!status) return;
  try {
    const result = await window.churchflowDesktop.ndiGetConnections();
    if (!result?.active) {
      status.textContent = 'Receiver status is unavailable while NDI is stopped.';
      return;
    }
    const count = Math.max(0, Number(result.receivers) || 0);
    const submittedFps = Math.max(0, Number(result.submittedFps) || 0);
    const targetFps = Math.max(0, Number(result.targetFps) || 0);
    const fpsStatus = submittedFps
      ? 'Sender ' + submittedFps + '/' + targetFps + ' FPS submitted. '
      : 'Sender warming up toward ' + targetFps + ' FPS. ';
    status.textContent = count
      ? fpsStatus + count + ' NDI receiver' + (count === 1 ? '' : 's') + ' connected. Confirm picture and audio on the receiving device.'
      : fpsStatus + 'No receivers connected yet. Open NDI Studio Monitor on the receiving computer and look for this source.';
  } catch (error) {
    status.textContent = error.message || 'Could not read the NDI receiver connection count.';
  }
}

function syncNdiMainControls() {
  const startButton = $('#startNdi');
  const stopButton = $('#stopNdi');
  const indicator = $('#ndiMainIndicator');
  if (startButton) {
    startButton.hidden = ndiActive;
    startButton.disabled = ndiActive;
  }
  if (stopButton) {
    stopButton.hidden = !ndiActive;
    stopButton.disabled = !ndiActive;
  }
  if (indicator) {
    indicator.textContent = ndiActive ? 'NDI enabled' : 'NDI off';
    indicator.classList.toggle('is-active', ndiActive);
    indicator.setAttribute('aria-label', ndiActive ? 'NDI output enabled' : 'NDI output disabled');
  }
}

async function startNdi() {
  if (practiceMode) return;
  if (ndiActive) return;
  const startButton = $('#startNdi');
  if (startButton) startButton.disabled = true;
  data.ndi = { name: $('#ndiName').value.trim() || 'ChurchFlow - Main Output', profile: $('#ndiProfile').value };
  save();
  try {
    const result = await window.churchflowDesktop.ndiStart(data.ndi);
    ndiActive = true;
    syncNdiMainControls();
    $('#ndiStatus').textContent = `NDI sending as “${result.sourceName}” at ${result.fps} fps.`;
    $('#ndiState').textContent = 'Active'; $('#ndiState').className = 'state-pill ready';
    // Publish an initial slate immediately so NDI receivers can discover the source.
    await sendDisplays();
    rememberLiveSession();
    if (ndiReceiverMonitorTimer) clearInterval(ndiReceiverMonitorTimer);
    await updateNdiReceiverStatus();
    ndiReceiverMonitorTimer = setInterval(updateNdiReceiverStatus, 2000);
  } catch (error) {
    if (ndiReceiverMonitorTimer) clearInterval(ndiReceiverMonitorTimer);
    ndiReceiverMonitorTimer = null;
    ndiActive = false;
    syncNdiMainControls();
    if (startButton) startButton.disabled = false;
    $('#ndiState').textContent = 'SDK required'; $('#ndiState').className = 'state-pill pending';
    $('#ndiStatus').textContent = error.message || 'Could not start NDI output.';
  }
}

async function stopNdi() {
  const stopButton = $('#stopNdi');
  if (stopButton) stopButton.disabled = true;
  if (ndiReceiverMonitorTimer) clearInterval(ndiReceiverMonitorTimer);
  ndiReceiverMonitorTimer = null;
  try { await window.churchflowDesktop.ndiStop(); } catch (error) { console.error(error); }
  ndiActive = false;
  syncNdiMainControls();
  $('#ndiState').textContent = 'Stopped'; $('#ndiState').className = 'state-pill pending';
  $('#ndiStatus').textContent = 'NDI output stopped. Clean capture window remains available.';
  rememberLiveSession();
}

$('#search').addEventListener('focus', () => {
  searchOpen = true;
  renderLibrary();
});
$('#search').addEventListener('click', () => {
  searchOpen = true;
  renderLibrary();
});
$('#search').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    searchOpen = false;
    $('#libraryList').hidden = true;
    $('#search').blur();
  }
});
document.addEventListener('pointerdown', (event) => {
  // Online catalogue results are an in-flow search view, not a dismissible
  // popover. Keep them visible while the operator clicks elsewhere to inspect
  // a result, read its preview, or use another part of the presentation UI.
  if (tab === 'online') return;
  if (!event.target.closest('.search-row') && !event.target.closest('#libraryList')) {
    searchOpen = false;
    $('#libraryList').hidden = true;
  }
});
$('#search').addEventListener('input', () => {
  clearTimeout(onlineSearchTimer);
  const query = $('#search').value.trim();
  if (tab === 'online') {
    showMyLyricsLibrary = false;
    onlineSearchRequest += 1; // Ignore any older search while the user is still typing.
    if (query.length < 2) {
      onlineResults = [];
      $('#onlineSearchButton').disabled = false;
      $('#onlineStatus').textContent = 'Type at least two characters. Search will start automatically.';
      renderOnlineResults();
      return;
    }
    $('#onlineStatus').textContent = 'Searching automatically…';
    onlineSearchTimer = setTimeout(() => searchOnline(), 650);
    return;
  }

  // Local song search is offline-first. Online providers run only when
  // the operator explicitly selects the Online lyrics tab.
  renderLibrary();
});
$('#search').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && tab === 'online') {
    event.preventDefault();
    clearTimeout(onlineSearchTimer);
    searchOnline();
  }
});
$('#onlineSearchButton').onclick = searchOnline;
$('#importOpenLyrics').onclick = importOpenLyrics;
$('#viewMyLyrics').onclick = () => {
  clearTimeout(onlineSearchTimer);
  onlineSearchRequest += 1;
  showMyLyricsLibrary = true;
  onlineResults = [];
  $('#onlineStatus').textContent = 'Showing all songs saved in your ChurchFlow library.';
  renderOnlineResults();
};

document.querySelectorAll('.tab').forEach((button) => {
  button.onclick = () => {
    tab = button.dataset.tab;
    // The Online lyrics tab is a search view: reveal its results immediately
    // and run every configured provider against the text already in the search box.
    searchOpen = tab === 'online';
    clearTimeout(onlineSearchTimer);
    onlineSearchRequest += 1;
    document.querySelectorAll('.tab').forEach((other) => other.classList.toggle('active', other === button));
    renderLibrary();
    if (tab === 'online') {
      const query = $('#search').value.trim();
      if (query.length >= 2) {
        searchOnline();
      } else {
        onlineResults = [];
        $('#onlineStatus').textContent = 'Enter a song title or artist. Online lyrics search does not search inside song lyrics.';
        renderOnlineResults();
        $('#search').focus();
      }
    }
  };
});

$('#addSong').onclick = () => addItem('song');
$('#editSelectedSong').onclick = () => {
  const item = current();
  if (!item || item.type !== 'song') return;
  editingId = item.id;
  $('#inlineSongTitle').value = item.title || '';
  $('#inlineSongBody').value = item.body || '';
  $('#inlineSongEditor').hidden = false;
  $('#inlineSongEditor').classList.add('is-open');
  $('#inlineSongTitle').focus();
  renderSongSlideStrip(item);
};
function closeInlineSongEditor() {
  $('#inlineSongEditor').hidden = true;
  $('#inlineSongEditor').classList.remove('is-open');
  editingId = null;
  render();
}
$('#closeInlineSongEditor').onclick = closeInlineSongEditor;
$('#cancelInlineSongEdit').onclick = closeInlineSongEditor;
$('#saveInlineSongEdit').onclick = async () => {
  const item = data.items.find((entry) => entry.id === editingId);
  const title = $('#inlineSongTitle').value.trim();
  if (!item || item.type !== 'song' || !title) {
    $('#inlineSongTitle').focus();
    return;
  }
  item.title = title;
  item.body = $('#inlineSongBody').value;
  // Save to the library only. The on-air snapshot changes only after Go Live.
  if (selected === item.id) slideIndex = Math.min(slideIndex, Math.max(0, slides(item).length - 1));
  save();
  $('#inlineSongEditor').hidden = true;
  $('#inlineSongEditor').classList.remove('is-open');
  editingId = null;
  render();
};
window.addEventListener('churchflow:add-scripture-to-service', (event) => {
  const passage = event.detail;
  if (!passage || typeof passage.title !== 'string' || typeof passage.body !== 'string' || !passage.body.trim()) return;
  const id = typeof passage.id === 'string' && /^scripture-[a-z0-9-]{8,80}$/i.test(passage.id) ? passage.id : 'scripture-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  data.items.push({ id, type: 'scripture', title: passage.title.slice(0, 160), body: passage.body.slice(0, 20000), translation: String(passage.translation || '').slice(0, 80), reference: String(passage.reference || '').slice(0, 120), source: String(passage.source || 'ChurchFlow online Bible versions').slice(0, 160), versionIds: Array.isArray(passage.versionIds) ? passage.versionIds.slice(0,3).map((value)=>String(value).slice(0,32)) : [] });
  data.service.push(id);
  selected = id; slideIndex = 0; tab = 'songs';
  document.querySelectorAll('.tab').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
  save(); render();
});
window.addEventListener('churchflow:update-scripture-item', (event) => {
  const update = event.detail || {};
  const item = data.items.find((entry) => entry.id === update.id && entry.type === 'scripture');
  if (!item || typeof update.body !== 'string' || !update.body.trim()) return;
  item.body = update.body.slice(0, 20000);
  if (typeof update.reference === 'string') item.reference = update.reference.slice(0, 120);
  if (typeof update.title === 'string') item.title = update.title.slice(0, 160);
  if (typeof update.translation === 'string') item.translation = update.translation.slice(0, 80);
  if (Array.isArray(update.versionIds)) item.versionIds = update.versionIds.slice(0,3).map((value)=>String(value).slice(0,32));
  selected = item.id;
  slideIndex = 0;
  if (liveItem?.id === item.id) { liveItem = item; liveIndex = 0; }
  save(); render();
  if (liveItem?.id === item.id && !liveBlank && !liveCleared) sendDisplays().catch(console.warn);
});
window.addEventListener('churchflow:set-scripture-background', (event) => {
  const detail = event.detail || {};
  const item = data.items.find((entry) => entry.id === detail.id && entry.type === 'scripture')
    || (liveItem?.type === 'scripture' ? liveItem : current()?.type === 'scripture' ? current() : null);
  if (!item || !detail.background || !['image','video'].includes(detail.background.type) || typeof detail.background.url !== 'string') return;
  item.background = {
    type: detail.background.type,
    url: detail.background.url,
    name: String(detail.background.name || 'Scripture background').slice(0,180),
    license: String(detail.background.license || '').slice(0,120),
    attribution: String(detail.background.attribution || '').slice(0,500),
    sourcePage: String(detail.background.sourcePage || '').slice(0,500)
  };
  selected = item.id;
  save(); render();
  if (liveItem?.id === item.id && !liveBlank && !liveCleared) sendDisplays().catch(console.warn);
});

$('#addSlide').onclick = () => addItem('slide');
$('#addMedia')?.addEventListener('click', async () => {
  try {
    if (!window.churchflowDesktop?.importMedia) {
      alert('Adding direct images and videos is available in the ChurchFlow desktop app. Open the desktop app to import local media.');
      return;
    }
    const media = await window.churchflowDesktop.importMedia();
    if (!media) return;
    const item = { id: `media-${crypto.randomUUID()}`, type: 'media', mediaType: media.type, url: media.url, mediaName: media.name, title: media.name.replace(/\.[^.]+$/, ''), loop: media.type === 'video', muted: true, paused: false, volume: 1 };
    data.items.push(item); data.service.push(item.id); selected = item.id; slideIndex = 0; tab = 'songs';
    document.querySelectorAll('.tab').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
    save(); render();
  } catch (error) { alert(error.message || 'Could not import the image or video.'); }
});
$('#importPowerPoint').onclick = importPowerPoint;
$('#importPowerPointLibrary').onclick = importPowerPoint;
$('#saveItem').onclick = async (event) => {
  event.preventDefault();
  const title = $('#itemTitle').value.trim();
  if (!title) return;
  if (editingId) {
    const item = data.items.find((entry) => entry.id === editingId);
    if (item) {
      // The editor fields are only a draft. Persist them to the library here,
      // after the operator explicitly clicks Save.
      item.title = title;
      item.body = $('#itemBody').value;
      if (selected === item.id) slideIndex = Math.min(slideIndex, Math.max(0, slides(item).length - 1));
      // Keep the on-air snapshot isolated until the operator chooses Go Live.
    }
  } else {
    const id = `item-${Date.now()}`;
    data.items.push({ id, type: $('#editor').dataset.type, title, body: $('#itemBody').value });
    selected = id; data.service.push(id);
  }
  save();
  $('#editor').close();
  tab = 'songs';
  document.querySelectorAll('.tab').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
  render();
};

// The arrows beside the slides move whatever is live, like the arrow keys and the phone controller.
$('#prevSlide').onclick = () => moveLiveSlide(-1);
$('#nextSlide').onclick = () => moveLiveSlide(1);
$('#goLive').onclick = async () => {
  liveItem = current() ? JSON.parse(JSON.stringify(current())) : null;
  liveIndex = slideIndex; liveBlank = false; liveCleared = false;
  if (liveItem?.type === 'media' && liveItem.mediaType === 'video') { liveItem.paused = false; startBackgroundRefreshLoop(); }
  render(); await sendDisplays();
};
function pauseLiveVideo() {
  if (!programMediaVideo) return;
  programMediaVideo.pause();
  if (liveItem?.type === 'media') liveItem.paused = true;
}
async function clearAudienceScreen() {
  pauseLiveVideo();
  liveCleared = true; liveBlank = false;
  render(); await sendDisplays(); publishWebControllerState();
}
// Turning the black screen off returns exactly what the audience had before it, including a cleared screen.
async function setBlackScreen(on) {
  if (on === liveBlank) return;
  const video = liveItem?.type === 'media' && liveItem.mediaType === 'video';
  if (on) {
    beforeBlack = { cleared: liveCleared, playing: video && !liveItem.paused };
    if (video && programMediaVideo) liveItem.startAt = programMediaVideo.currentTime;
    pauseLiveVideo();
  } else if (video && beforeBlack?.playing) liveItem.paused = false;
  liveBlank = on; liveCleared = on ? false : Boolean(beforeBlack?.cleared);
  render(); await sendDisplays(); publishWebControllerState();
}
$('#clearInterface').onclick = clearAudienceScreen;
$('#blackout').onclick = () => setBlackScreen(!liveBlank);
$('#mediaPlayPause')?.addEventListener('click', async () => { if (!programMediaVideo) return; if (programMediaVideo.paused) { await programMediaVideo.play().catch(() => {}); if (liveItem) liveItem.paused = false; } else { programMediaVideo.pause(); if (liveItem) liveItem.paused = true; } $('#mediaPlayPause').textContent = programMediaVideo.paused ? 'Play' : 'Pause'; });
$('#mediaRestart')?.addEventListener('click', () => { if (!programMediaVideo) return; programMediaVideo.currentTime = 0; if (liveItem) liveItem.paused = false; programMediaVideo.play().catch(() => {}); });
$('#mediaMute')?.addEventListener('change', () => { if (programMediaVideo) programMediaVideo.muted = $('#mediaMute').checked; if (liveItem) liveItem.muted = $('#mediaMute').checked; });
$('#mediaVolume')?.addEventListener('input', () => { const volume = Math.max(0, Math.min(1, Number($('#mediaVolume').value))); if (programMediaVideo) programMediaVideo.volume = volume; if (liveItem) liveItem.volume = volume; });
$('#mediaLoop')?.addEventListener('change', () => { if (programMediaVideo) programMediaVideo.loop = $('#mediaLoop').checked; if (liveItem) liveItem.loop = $('#mediaLoop').checked; });
$('#openDisplay').onclick = openDisplay;
$('#addDisplay')?.addEventListener('click', openDisplay);
$('#closeDisplay')?.addEventListener('click', closeDisplay);
const settingsDialog = $('#settingsDialog');
const settingsButton = $('#settingsButton');
const closeSettingsButton = $('#closeSettings');

function openSettingsDialog() {
  if (!settingsDialog) return;
  syncLyricsDisplayStyleSettings();
  try {
    if (typeof settingsDialog.showModal === 'function' && !settingsDialog.open) settingsDialog.showModal();
    else settingsDialog.setAttribute('open', '');
  } catch (error) {
    console.error('Could not open the settings dialog with the native dialog API:', error);
    settingsDialog.setAttribute('open', '');
  }
  settingsDialog.scrollTop = 0;
  closeSettingsButton?.focus();
}

function closeSettingsDialog() {
  if (!settingsDialog) return;
  discardLyricsDisplayStyleDraft();
  if (typeof settingsDialog.close === 'function' && settingsDialog.open) settingsDialog.close();
  else settingsDialog.removeAttribute('open');
}

const restoreDefaultsDialog = $('#restoreDefaultsDialog');
const restoreDefaultsCheckbox = $('#confirmRestoreDefaults');
const restoreDefaultsConfirm = $('#confirmRestoreDefaultsButton');
const restoreDefaultsStatus = $('#restoreDefaultsStatus');
function closeRestoreDefaultsDialog() {
  if (restoreDefaultsDialog?.open) restoreDefaultsDialog.close();
  if (restoreDefaultsCheckbox) restoreDefaultsCheckbox.checked = false;
  if (restoreDefaultsConfirm) restoreDefaultsConfirm.disabled = true;
}
$('#restoreDefaultsButton')?.addEventListener('click', () => {
  if (!restoreDefaultsDialog) return;
  restoreDefaultsDialog.showModal();
  restoreDefaultsCheckbox?.focus();
});
$('#closeRestoreDefaults')?.addEventListener('click', closeRestoreDefaultsDialog);
$('#cancelRestoreDefaults')?.addEventListener('click', closeRestoreDefaultsDialog);
restoreDefaultsDialog?.addEventListener('cancel', (event) => {
  event.preventDefault();
  closeRestoreDefaultsDialog();
});
restoreDefaultsCheckbox?.addEventListener('change', () => {
  if (restoreDefaultsConfirm) restoreDefaultsConfirm.disabled = !restoreDefaultsCheckbox.checked;
});
restoreDefaultsConfirm?.addEventListener('click', async () => {
  if (!restoreDefaultsCheckbox?.checked || restoreDefaultsConfirm.disabled) return;
  const cancel = $('#cancelRestoreDefaults');
  const close = $('#closeRestoreDefaults');
  restoreDefaultsConfirm.disabled = true;
  restoreDefaultsCheckbox.disabled = true;
  if (cancel) cancel.hidden = true;
  if (close) close.hidden = true;
  restoreDefaultsStatus.textContent = 'ChurchFlow is about to restart. Please do not open another ChurchFlow window or interrupt this process. The app will close, clear its local data and reopen automatically.';
  $('#restoreDefaultsTitle').textContent = 'Restoring ChurchFlow to default';
  await new Promise((resolve) => setTimeout(resolve, 2500));
  try {
    await window.churchflowDesktop.restoreDefaults();
  } catch (error) {
    restoreDefaultsStatus.textContent = 'The reset could not be started. Your existing app data has been kept. ' + (error?.message || 'Please try again.');
    restoreDefaultsConfirm.disabled = false;
    restoreDefaultsCheckbox.disabled = false;
    restoreDefaultsCheckbox.checked = false;
    if (cancel) cancel.hidden = false;
    if (close) close.hidden = false;
    $('#restoreDefaultsTitle').textContent = 'Restore ChurchFlow to default?';
  }
});

const settingsSections = [...(settingsDialog?.querySelectorAll('.settings-section') || [])];
settingsSections.forEach((section) => section.addEventListener('toggle', () => {
  if (section.open) settingsSections.forEach((other) => { if (other !== section) other.open = false; });
}));
settingsButton?.addEventListener('click', openSettingsDialog);
closeSettingsButton?.addEventListener('click', closeSettingsDialog);
settingsDialog?.addEventListener('click', (event) => {
  if (event.target === settingsDialog) closeSettingsDialog();
});
settingsDialog?.addEventListener('cancel', (event) => {
  event.preventDefault();
  closeSettingsDialog();
});
$('#openCapture').onclick = openDisplay;
syncDisplayOpenLabels();

$('#slideTransition').value = ['none','fade','slide-left','slide-right','zoom'].includes(data.transition) ? data.transition : 'fade';
$('#slideTransitionDuration').value = String(Math.max(100, Math.min(1200, Number(data.transitionDuration) || 320)));
$('#slideTransitionDurationValue').textContent = $('#slideTransitionDuration').value + ' ms';
$('#slideTransition').onchange = async () => { data.transition = $('#slideTransition').value; save(); displayWindows.filter((display) => !display.closed && !display.__churchflowTransition).forEach((display) => { display.__churchflowLastTransitionKey = null; }); await sendDisplays(); };
$('#slideTransitionDuration').oninput = () => { data.transitionDuration = Math.max(100, Math.min(1200, Number($('#slideTransitionDuration').value) || 320)); $('#slideTransitionDurationValue').textContent = data.transitionDuration + ' ms'; save(); };
$('#outputMode').value = data.outputMode === 'lower-third' ? 'lower-third' : 'full';
$('#lyricsLinesPerSlide').value = String(Math.max(1, Math.min(8, Number(data.lyricsLinesPerSlide) || 2)));
$('#lyricsLinesPerSlide').onchange = async () => {
  data.lyricsLinesPerSlide = Math.max(1, Math.min(8, Number($('#lyricsLinesPerSlide').value) || 2));
  if (current()) slideIndex = Math.min(slideIndex, slides(current()).length - 1);
  if (liveItem) liveIndex = Math.min(liveIndex, slides(liveItem).length - 1);
  save(); render(); await sendDisplays();
};
function readLyricsDisplayStyleSettings() {
  return {
    fontFamily: $('#lyricsFontFamily').value,
    fontSize: Number($('#lyricsFontSize').value),
    fontColor: $('#lyricsFontColor').value,
    outlineColor: $('#lyricsOutlineColor').value,
    outlineWidth: Number($('#lyricsOutlineWidth').value),
    textAlign: $('#lyricsTextAlign').value,
    verticalPosition: Number($('#lyricsVerticalPosition').value),
    horizontalPosition: Number($('#lyricsHorizontalPosition').value),
    bold: $('#lyricsBold').checked,
    italic: $('#lyricsItalic').checked
  };
}
function updateLyricsDisplayStyleReadouts(style = readLyricsDisplayStyleSettings()) {
  $('#lyricsFontSizeValue').textContent = style.fontSize + ' px';
  $('#lyricsOutlineWidthValue').textContent = style.outlineWidth + ' px';
  $('#lyricsVerticalValue').textContent = style.verticalPosition + '%';
  $('#lyricsHorizontalValue').textContent = style.horizontalPosition + '%';
}
function syncLyricsDisplayStyleSettings() {
  const style = getLyricsStyle();
  $('#outputMode').value = data.outputMode === 'lower-third' ? 'lower-third' : 'full';
  $('#lyricsLinesPerSlide').value = String(Math.max(1, Math.min(8, Number(data.lyricsLinesPerSlide) || 2)));
  $('#lyricsFontFamily').value = style.fontFamily;
  $('#lyricsFontSize').value = String(style.fontSize);
  $('#lyricsFontColor').value = style.fontColor;
  $('#lyricsOutlineColor').value = style.outlineColor;
  $('#lyricsOutlineWidth').value = String(style.outlineWidth);
  $('#lyricsTextAlign').value = style.textAlign;
  $('#lyricsVerticalPosition').value = String(style.verticalPosition);
  $('#lyricsHorizontalPosition').value = String(style.horizontalPosition);
  $('#lyricsBold').checked = style.bold;
  $('#lyricsItalic').checked = style.italic;
  updateLyricsDisplayStyleReadouts(style);
  $('#lyricsStyleSaveStatus').textContent = 'Saved settings are currently applied.';
  $('#lyricsStyleSave').disabled = true;
}
function markLyricsDisplayStyleDraftChanged() {
  updateLyricsDisplayStyleReadouts();
  $('#lyricsStyleSaveStatus').textContent = 'Unsaved changes — click Save changes to apply them.';
  $('#lyricsStyleSave').disabled = false;
}
function discardLyricsDisplayStyleDraft() {
  syncLyricsDisplayStyleSettings();
  $('#lyricsStyleSaveStatus').textContent = 'Unsaved changes discarded.';
}
async function saveLyricsDisplayStyleSettings() {
  if (practiceMode) {
    $('#lyricsStyleSaveStatus').textContent = 'Settings cannot be saved in practice mode.';
    return;
  }
  const button = $('#lyricsStyleSave');
  button.disabled = true;
  $('#lyricsStyleSaveStatus').textContent = 'Saving and applying changes…';
  data.outputMode = $('#outputMode').value === 'lower-third' ? 'lower-third' : 'full';
  data.lyricsLinesPerSlide = Math.max(1, Math.min(8, Number($('#lyricsLinesPerSlide').value) || 2));
  data.lyricsStyle = readLyricsDisplayStyleSettings();
  if (current()) slideIndex = Math.min(slideIndex, slides(current()).length - 1);
  if (liveItem) liveIndex = Math.min(liveIndex, slides(liveItem).length - 1);
  save();
  render();
  try {
    await sendDisplays();
    $('#lyricsStyleSaveStatus').textContent = 'Saved. The new style has been applied to audience displays.';
  } catch (error) {
    console.warn('Could not update audience lyrics styling:', error);
    $('#lyricsStyleSaveStatus').textContent = 'Saved on this computer, but an audience display did not update. Reopen the display and try again.';
  }
}
['outputMode','lyricsLinesPerSlide','lyricsFontFamily','lyricsFontSize','lyricsFontColor','lyricsOutlineColor','lyricsOutlineWidth','lyricsTextAlign','lyricsVerticalPosition','lyricsHorizontalPosition','lyricsBold','lyricsItalic'].forEach((id) => {
  const control = $('#' + id);
  control?.addEventListener('input', markLyricsDisplayStyleDraftChanged);
  control?.addEventListener('change', markLyricsDisplayStyleDraftChanged);
});
$('#lyricsStyleSave')?.addEventListener('click', saveLyricsDisplayStyleSettings);
syncLyricsDisplayStyleSettings();
async function configureBackgroundSchedulerEdition() {
  const scheduler = document.querySelector('.background-scheduler');
  if (!scheduler) return;
  try {
    const edition = await window.churchflowDesktop?.getEdition?.();
    scheduler.hidden = edition !== 'pro';
  } catch {
    scheduler.hidden = true;
  }
}
function refreshBackgroundControls() {
  const background = data.background;
  const schedule = Array.isArray(data.backgroundSchedule) ? data.backgroundSchedule : [];
  $('#backgroundStatus').textContent = background ? `Default: ${background.name} · ${background.type}` : 'No default background selected.';
  $('#removeBackground').hidden = !background;
  const list = $('#backgroundScheduleList');
  if (list) {
    list.replaceChildren();
    if (!schedule.length) {
      const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'No scheduled backgrounds.';
      list.append(empty);
    }
    schedule.forEach((entry) => {
      const row = document.createElement('div'); row.className = 'background-schedule-row';
      const details = document.createElement('span'); details.textContent = `${entry.name} · ${entry.start}–${entry.end}${entry.id === activeBackgroundScheduleId ? ' · LIVE' : ''}`;
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'icon-btn remove'; remove.textContent = '×'; remove.title = 'Remove scheduled background';
      remove.addEventListener('click', async () => {
        data.backgroundSchedule = schedule.filter((item) => item.id !== entry.id);
        save(); await refreshScheduledBackground(true);
      });
      row.append(details, remove); list.append(row);
    });
  }
}
$('#chooseBackground').onclick = async () => {
  try {
    const background = await window.churchflowDesktop.importBackground();
    if (!background) return;
    data.background = background;
    backgroundImageCache = null; backgroundVideoReadyUrl = null;
    const video = $('#backgroundVideo');
    if (video) { video.pause(); video.removeAttribute('src'); video.dataset.churchflowSourceUrl=''; video.load(); }
    if (background.type === 'video') {
      video.src = background.url; video.dataset.churchflowSourceUrl=background.url; video.loop = true; video.muted = true; video.playsInline = true;
      video.preload = 'auto';
      backgroundVideoReadyUrl=background.url;
      await video.play().catch(() => {});
    } else {
      stopBackgroundFramePump();
    }
    // Sample the continuously playing video from one output loop. A second
    // sendDisplays timer can repeatedly rebuild the frame on slide navigation.
    startBackgroundRefreshLoop();
    save(); refreshBackgroundControls(); render(); await sendDisplays();
  } catch (error) { alert(error.message || 'Could not import that background.'); }
};
$('#addScheduledBackground')?.addEventListener('click', async () => {
  try {
    const access = await window.churchflowDesktop?.checkProFeatureAccess?.('motion-backgrounds');
    if (access?.allowed !== true) {
      $('#backgroundScheduleStatus').textContent = 'Scheduled motion backgrounds require an active ChurchFlow Pro licence and activated device.';
      return;
    }
    const start = $('#backgroundScheduleStart').value, end = $('#backgroundScheduleEnd').value;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end) || start === end) {
      $('#backgroundScheduleStatus').textContent = 'Choose valid start and end times. They must be different.';
      return;
    }
    if ((data.backgroundSchedule || []).length >= 20) {
      $('#backgroundScheduleStatus').textContent = 'The schedule is full. Remove an entry before adding another.';
      return;
    }
    const background = await window.churchflowDesktop.importBackground();
    if (!background) return;
    data.backgroundSchedule = [...(data.backgroundSchedule || []), { ...background, id: crypto.randomUUID(), start, end }].slice(0, 20);
    save();
    $('#backgroundScheduleStatus').textContent = 'Background added to the daily schedule.';
    await refreshScheduledBackground(true);
  } catch (error) {
    $('#backgroundScheduleStatus').textContent = error.message || 'Could not add the scheduled background.';
  }
});
$('#removeBackground').onclick = async () => {
  data.background = null; backgroundImageCache = null; backgroundVideoReadyUrl = null;
  stopBackgroundFramePump();
  const video = $('#backgroundVideo'); if (video) { video.pause(); video.removeAttribute('src'); video.load(); }
  save(); refreshBackgroundControls(); render(); startBackgroundRefreshLoop(); await sendDisplays();
};
refreshBackgroundControls();
configureBackgroundSchedulerEdition();
refreshScheduledBackground(true).catch(console.warn);
if (backgroundScheduleTimer) clearInterval(backgroundScheduleTimer);
backgroundScheduleTimer = window.setInterval(() => refreshScheduledBackground(false).catch(console.warn), 15000);
// Output mode is staged with the other lyrics preferences until Save changes is clicked.
function refreshLowerThirdControls() {
  const overlay = data.lowerThird || {};
  $('#lowerThirdTitle').value = overlay.title || '';
  $('#lowerThirdSubtitle').value = overlay.subtitle || '';
  $('#lowerThirdAccent').value = /^#[0-9a-f]{6}$/i.test(String(overlay.accentColor || '')) ? overlay.accentColor : '#d6b36a';
  $('#lowerThirdEnabled').checked = overlay.enabled === true;
}
function readLowerThirdDraft() {
  return {
    ...(data.lowerThird || {}),
    title: String($('#lowerThirdTitle').value || '').trim().slice(0, 90),
    subtitle: String($('#lowerThirdSubtitle').value || '').trim().slice(0, 140),
    accentColor: /^#[0-9a-f]{6}$/i.test($('#lowerThirdAccent').value) ? $('#lowerThirdAccent').value : '#d6b36a',
    enabled: $('#lowerThirdEnabled').checked
  };
}
async function updateLowerThirdOutput() {
  data.lowerThird = readLowerThirdDraft();
  save(); render();
  if (liveItem && !liveBlank) await sendDisplays();
  const status = $('#lowerThirdStatus');
  if (status) status.textContent = 'Lower third settings saved on this computer.';
}
async function saveLowerThirdDraft() {
  const button = $('#lowerThirdSave');
  const status = $('#lowerThirdStatus');
  if (!lowerThirdsAllowed) {
    if (status) status.textContent = 'Lower thirds are unavailable: an active Pro entitlement is required.';
    return;
  }
  button.disabled = true;
  if (status) status.textContent = 'Saving lower third…';
  try {
    data.lowerThird = readLowerThirdDraft();
    save();
    render();
    if (liveItem && !liveBlank) await sendDisplays();
    if (status) status.textContent = 'Saved. Lower third settings are stored on this computer' + (liveItem && !liveBlank ? ' and the live output has been updated.' : '. They will appear when content is sent live.');
  } catch (error) {
    if (status) status.textContent = 'Could not apply the lower third to the live output. Your local settings were saved; check the display connection and try again.';
    console.warn('Could not apply saved lower third to displays:', error);
  } finally {
    button.disabled = !lowerThirdsAllowed;
  }
}
async function configureLowerThirdsAccess() {
  const panel = $('#lowerThirdsPanel');
  if (!panel) return;
  try {
    const access = await window.churchflowDesktop?.checkProFeatureAccess?.('lower-thirds-designer');
    lowerThirdsAllowed = access?.allowed === true;
    panel.hidden = !lowerThirdsAllowed;
    if (!lowerThirdsAllowed && data.lowerThird?.enabled) {
      data.lowerThird.enabled = false; save(); render(); await sendDisplays();
    }
    if (lowerThirdsAllowed) refreshLowerThirdControls();
  } catch { lowerThirdsAllowed = false; panel.hidden = true; }
}
$('#lowerThirdSave').addEventListener('click', () => saveLowerThirdDraft().catch((error) => {
  const status = $('#lowerThirdStatus');
  if (status) status.textContent = 'Could not save the lower third. Please try again.';
  console.warn('Could not save lower third:', error);
}));
['lowerThirdTitle', 'lowerThirdSubtitle', 'lowerThirdAccent', 'lowerThirdEnabled'].forEach((id) => {
  $('#' + id).addEventListener('change', () => updateLowerThirdOutput().catch((error) => {
    const status = $('#lowerThirdStatus');
    if (status) status.textContent = 'Could not apply the lower third. Your next Save changes attempt will retry.';
    console.warn('Could not update lower third:', error);
  }));
});
$('#lowerThirdClear').addEventListener('click', async () => {
  data.lowerThird = { ...(data.lowerThird || {}), enabled: false, title: '', subtitle: '' };
  refreshLowerThirdControls(); save(); render();
  if (liveItem && !liveBlank) await sendDisplays();
});
refreshLowerThirdControls();
configureLowerThirdsAccess();
function refreshChurchBrandingControls() {
  const branding = data.branding || {};
  $('#churchBrandName').value = branding.churchName || '';
  $('#churchBrandColor').value = /^#[0-9a-f]{6}$/i.test(String(branding.accentColor || '')) ? branding.accentColor : '#526fe5';
  $('#churchBrandShowOnAnnouncements').checked = branding.showOnAnnouncements === true;
  const preview = $('#churchBrandLogoPreview');
  preview.hidden = !branding.logoDataUrl;
  if (branding.logoDataUrl) preview.src = branding.logoDataUrl;
  $('#churchBrandLogoRemove').hidden = !branding.logoDataUrl;
}
async function refreshChurchBrandingAccess() {
  const panel = $('#churchBrandingPanel');
  if (!panel) return;
  try {
    const access = await window.churchflowDesktop?.checkProFeatureAccess?.('church-branding');
    churchBrandingEntitled = access?.allowed === true;
    panel.hidden = !churchBrandingEntitled;
    if (!churchBrandingEntitled && data.branding?.showOnAnnouncements) {
      render();
      sendDisplays().catch((error) => console.warn('Could not clear unlicensed church branding from audience displays:', error));
    }
  } catch {
    churchBrandingEntitled = false;
    panel.hidden = true;
    render();
    sendDisplays().catch((error) => console.warn('Could not clear unlicensed church branding from audience displays:', error));
  }
}
function saveChurchBranding() {
  data.branding = {
    ...data.branding,
    churchName: String($('#churchBrandName').value || '').trim().slice(0, 80),
    accentColor: /^#[0-9a-f]{6}$/i.test($('#churchBrandColor').value) ? $('#churchBrandColor').value : '#526fe5',
    showOnAnnouncements: $('#churchBrandShowOnAnnouncements').checked
  };
  save();
  $('#churchBrandingStatus').textContent = 'Church branding saved on this computer.';
  render();
  sendDisplays().catch((error) => console.warn('Could not update branded audience displays:', error));
}
$('#churchBrandName').addEventListener('change', saveChurchBranding);
$('#churchBrandColor').addEventListener('change', saveChurchBranding);
$('#churchBrandShowOnAnnouncements').addEventListener('change', saveChurchBranding);
$('#churchBrandLogoFile').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    $('#churchBrandingStatus').textContent = 'Choose a PNG, JPEG or WebP logo no larger than 5 MB.';
    event.target.value = '';
    return;
  }
  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('The logo file could not be read.'));
      reader.readAsDataURL(file);
    });
    const image = new Image();
    image.src = dataUrl;
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; });
    const scale = Math.min(1, 256 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    data.branding.logoDataUrl = canvas.toDataURL('image/png');
    brandingLogoCache = null;
    save();
    refreshChurchBrandingControls();
    $('#churchBrandingStatus').textContent = 'Logo saved locally and resized for presentation output.';
    render();
    await sendDisplays();
  } catch (error) {
    $('#churchBrandingStatus').textContent = error.message || 'The logo could not be saved.';
  } finally {
    event.target.value = '';
  }
});
$('#churchBrandLogoRemove').addEventListener('click', async () => {
  data.branding.logoDataUrl = '';
  brandingLogoCache = null;
  save();
  refreshChurchBrandingControls();
  $('#churchBrandingStatus').textContent = 'Church logo removed.';
  render();
  await sendDisplays();
});
refreshChurchBrandingControls();
refreshChurchBrandingAccess();
window.addEventListener('churchflow:pro-status-updated', refreshChurchBrandingAccess);

$('#ndiName').value = data.ndi?.name || 'ChurchFlow - Main Output';
const savedNdiProfile = data.ndi?.profile || '';
const preferredNdiProfile = !savedNdiProfile || savedNdiProfile === '1080p · 30 fps' ? '1080p · 60 fps' : savedNdiProfile;
$('#ndiProfile').value = preferredNdiProfile;
if (preferredNdiProfile !== savedNdiProfile) { data.ndi = { ...(data.ndi || {}), name: $('#ndiName').value, profile: preferredNdiProfile }; save(); }
$('#saveNdi').onclick = () => { data.ndi = { name: $('#ndiName').value.trim() || 'ChurchFlow - Main Output', profile: $('#ndiProfile').value }; save(); $('#ndiStatus').textContent = 'NDI source settings saved.'; };
$('#startNdi').onclick = startNdi;
$('#stopNdi').onclick = stopNdi;
syncNdiMainControls();
$('#runDiagnostics').onclick = async () => {
  const output = $('#diagnosticsOutput');
  output.textContent = 'Running checks…';
  try {
    const report = await window.churchflowDesktop.runDiagnostics();
    const rows = [
      ['ChurchFlow', `v${report.appVersion} · ${report.packaged ? 'installed application' : 'development mode'}`],
      ['Runtime', `Electron ${report.electronVersion} · Node ${report.nodeVersion} · ${report.platform}/${report.architecture}`],
      ['PDF rendering', report.pdfjsAvailable ? 'Available' : 'Missing PDF.js dependency'],
      ['PowerPoint converter', report.powerpointExecutableFound ? 'Microsoft PowerPoint detected' : report.libreOfficeAvailable ? 'PowerPoint not found; LibreOffice can convert PPTX' : 'No converter detected; install PowerPoint or LibreOffice'],
      ['LibreOffice', report.libreOfficeAvailable ? 'Detected' : 'Not detected'],
      ['NDI module file', report.ndiModuleFileFound ? 'Found' : 'Not built'],
      ['NDI module loading', report.ndiModuleLoads ? 'Loaded' : 'Unavailable'],
      ['NDI runtime', report.ndiRuntimeDllFound ? 'DLL found' : 'Not detected beside module / SDK path'],
      ['Open ChurchFlow windows', String(report.openWindows)]
    ];
    output.textContent = rows.map(([label, value]) => `${label}: ${value}`).join('\n');
  } catch (error) {
    output.textContent = `System check failed: ${error.message || error}`;
  }
};

async function sendSelectedPresentationLive() {
  const item = presenterItemId ? data.items.find((entry) => entry.id === presenterItemId) : current();
  if (item?.type !== 'presentation') return;
  liveItem = JSON.parse(JSON.stringify(item));
  liveIndex = Math.max(0, Math.min(slides(liveItem).length - 1, presenterSelectedIndex));
  liveBlank = false; liveCleared = false;
  slideIndex = liveIndex;
  render();
  await sendDisplays();
  if ($('#presenterDialog').open) await updatePresenterView();
}

$('#presenterViewButton').onclick = async () => {
  const item = liveItem?.type === 'presentation' ? liveItem : current();
  if (item?.type !== 'presentation') return;
  presenterItemId = item.id;
  presenterSelectedIndex = item.id === liveItem?.id ? liveIndex : slideIndex;
  $('#presenterDialog').showModal();
  try {
    // Opening Presenter View is read-only: it must never change audience output.
    await updatePresenterView();
  } catch (error) { $('#presenterStatus').textContent = error.message; }
};
$('#closePresenter').onclick = () => $('#presenterDialog').close();
async function movePresenterSlide(direction) {
  const item = presenterItemId ? data.items.find((entry) => entry.id === presenterItemId) : current();
  if (item?.type !== 'presentation') return;
  const count = Math.max(1, Number(item.slideCount) || slides(item).length);
  presenterSelectedIndex = Math.max(0, Math.min(count - 1, presenterSelectedIndex + direction));
  await updatePresenterView();
}

$('#presenterPrev').onclick = () => movePresenterSlide(-1);
$('#presenterNext').onclick = () => movePresenterSlide(1);
$('#presenterGoLive').onclick = sendSelectedPresentationLive;


// GitHub Releases updater UI. Updates are offered to the operator; they are never
// installed without an explicit click.
const updateDialog = $('#updateDialog');
let updateReadyToInstall = false;
let lastUpdatePercent = 0;
const installedVersionLabel = $('#currentAppVersion');
function showInstalledVersion(version) {
  if (installedVersionLabel && version) installedVersionLabel.textContent = `Installed version: v${version}`;
}
window.churchflowDesktop?.getVersion?.().then(showInstalledVersion).catch(() => {
  if (installedVersionLabel) installedVersionLabel.textContent = 'Installed version: unavailable';
});
function showUpdateState(state) {
  if (!state) return;
  showInstalledVersion(state.currentVersion);
  const title = $('#updateTitle'); const message = $('#updateMessage'); const progress = $('#updateProgress'); const install = $('#installUpdate');
  const progressBar = $('#updateProgressBar'); const progressFill = $('#updateProgressFill');
  const closeButton = $('#closeUpdate'); const laterButton = $('#laterUpdate');
  if (closeButton) closeButton.hidden = false;
  if (laterButton) laterButton.hidden = false;
  if (state.status === 'available') {
    lastUpdatePercent = 0;
    title.textContent = `ChurchFlow ${state.version} is available`;
    progressBar.hidden = true; progressFill.style.width = '0%';
    message.textContent = state.portable ? (state.message || 'A new Pro portable build is available. Open your account downloads to install it.') : 'A new version is ready. Download it here, then restart ChurchFlow to finish the update—no setup wizard or manual reinstall.';
    install.hidden = false; install.textContent = state.portable ? 'Open account downloads' : 'Download update'; updateReadyToInstall = false;
    if (!updateDialog.open) updateDialog.showModal();
  } else if (state.status === 'current') {
    title.textContent = 'ChurchFlow is up to date'; message.textContent = `You are using the latest available version (v${state.version}).`; progress.textContent = ''; progressBar.hidden = true; install.hidden = true;
  } else if (state.status === 'checking') {
    title.textContent = 'Checking for updates'; message.textContent = state.message || 'Connecting to ChurchFlow update service…'; progressBar.hidden = true; install.hidden = true;
  } else if (state.status === 'downloading') {
    title.textContent = 'Downloading ChurchFlow update'; message.textContent = state.attempt > 1 ? `Retrying download (attempt ${state.attempt} of ${state.maxAttempts || 3}). Please keep ChurchFlow open.` : 'Please keep ChurchFlow open while the update downloads.'; const transferred = Number(state.transferred) || 0; const total = Number(state.total) || 0; const calculatedPercent = total > 0 ? Math.min(99, Math.max(0, (transferred / total) * 100)) : Math.min(99, Math.max(0, Number(state.percent) || 0)); const percent = calculatedPercent; lastUpdatePercent = percent; const percentLabel = total > 0 ? `${percent.toFixed(1)}%` : `${Math.round(percent)}%`; const sizeText = total > 0 ? ` · ${(transferred / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB` : ''; progress.textContent = `${percentLabel}${sizeText}`; progressBar.hidden = false; progressFill.style.width = `${percent}%`; progressBar.setAttribute('aria-valuenow', String(Math.round(percent))); install.hidden = true;
  } else if (state.status === 'downloaded') {
    lastUpdatePercent = 100;
    title.textContent = 'Update ready'; message.textContent = `ChurchFlow ${state.version} has downloaded. Restart the app to apply it automatically; you will not need to run the installer.`; progress.textContent = 'ChurchFlow will close briefly, update its files, and reopen.'; progressBar.hidden = false; progressFill.style.width = '100%'; progressBar.setAttribute('aria-valuenow', '100'); install.hidden = false; install.textContent = 'Restart and update'; updateReadyToInstall = true;
    if (!updateDialog.open) updateDialog.showModal();
  } else if (state.status === 'installing') {
    title.textContent = 'ChurchFlow is restarting to complete the update';
    message.textContent = 'The verified update is being installed. Please do not open another ChurchFlow window or interrupt the process. ChurchFlow will reopen automatically when the update is complete.';
    progress.textContent = 'Please wait. Keep this notice visible until ChurchFlow closes.';
    progressBar.hidden = false; progressFill.style.width = '100%'; progressBar.setAttribute('aria-valuenow', '100');
    install.hidden = true; if (closeButton) closeButton.hidden = true; if (laterButton) laterButton.hidden = true;
  } else if (state.status === 'download-retrying') {
    title.textContent = 'Connection interrupted — retrying';
    message.textContent = state.message || 'The download connection was interrupted. ChurchFlow is retrying automatically.';
    progress.textContent = `Retry ${state.attempt || 1} of ${state.maxAttempts || 3}`;
    progressBar.hidden = true; install.hidden = true;
  } else if (state.status === 'download-error') {
    title.textContent = 'Update download interrupted';
    message.textContent = (state.message || 'The connection was reset before the complete installer arrived.') + ' Check your internet connection, then retry. Your installed ChurchFlow version has not been changed.';
    progress.textContent = '';
    progressBar.hidden = true;
    install.hidden = false;
    install.disabled = false;
    install.textContent = 'Retry download';
    updateReadyToInstall = false;
    if (!updateDialog.open) updateDialog.showModal();
  } else if (state.status === 'error') {
    title.textContent = 'Update check unavailable';
    message.textContent = (state.message || 'Could not check for updates.') + ' Check your connection and try again.';
    progress.textContent = '';
    progressBar.hidden = true;
    install.hidden = false;
    install.disabled = false;
    install.textContent = 'Try again';
    updateReadyToInstall = false;
  } else if (state.status === 'install-error') {
    title.textContent = 'Update could not start';
    message.textContent = state.message || 'Windows could not start the verified installer. Your current installation has not been changed.';
    progress.textContent = '';
    progressBar.hidden = true;
    install.hidden = false;
    install.disabled = false;
    install.textContent = 'Download again';
    updateReadyToInstall = false;
  } else if (state.status === 'development') {
    title.textContent = 'Updates require the installed app'; message.textContent = 'Build and install ChurchFlow to use automatic updates.'; progressBar.hidden = true; install.hidden = true;
  }
}
$('#checkUpdates').onclick = async () => {
  updateDialog.showModal(); showUpdateState({ status: 'checking' });
  try { showUpdateState(await window.churchflowDesktop.checkForUpdates()); }
  catch (error) { showUpdateState({ status: 'error', message: error.message }); }
};
$('#closeUpdate').onclick = () => updateDialog.close();
$('#laterUpdate').onclick = () => updateDialog.close();
$('#installUpdate').onclick = async () => {
  const button = $('#installUpdate'); button.disabled = true;
  try {
    if (updateReadyToInstall) {
      $('#updateTitle').textContent = 'ChurchFlow is restarting to complete the update';
      $('#updateMessage').textContent = 'The verified update is about to install. Please do not open another ChurchFlow window or interrupt the process. ChurchFlow will close, update its files and reopen automatically.';
      $('#updateProgress').textContent = 'Please wait. Keep this notice visible until ChurchFlow closes.';
      $('#closeUpdate').hidden = true;
      $('#laterUpdate').hidden = true;
      button.textContent = 'Restarting…';
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await window.churchflowDesktop.installUpdate();
    } else if (button.textContent === 'Try again') {
      showUpdateState({ status: 'checking' });
      showUpdateState(await window.churchflowDesktop.checkForUpdates());
    } else {
      await window.churchflowDesktop.downloadUpdate();
    }
  } catch (error) {
    showUpdateState({ status: updateReadyToInstall ? 'install-error' : 'download-error', message: error.message });
  } finally { button.disabled = false; }
};
window.churchflowDesktop?.onUpdateStatus?.(showUpdateState);
window.churchflowDesktop?.getUpdateState?.().then((state) => { if (state?.status && state.status !== 'idle') showUpdateState(state); }).catch(() => {});

$('#newService').onclick = async () => {
  if (confirm('Start a new service order? Your library will remain unchanged.')) { await window.churchflowServiceHistory?.archive('New service started'); data.service = []; save(); renderService(); }
};

$('#closeOnlineHymn').onclick = () => $('#onlineHymnDialog').close();
$('#cancelOnlineHymn').onclick = () => $('#onlineHymnDialog').close();
function saveOnlineSong(addToService = false) {
  if (!loadedOnlineHymn?.body) return;
  const existing = data.items.find((item) => item.type === 'song'
    && normalize(item.title) === normalize(loadedOnlineHymn.title)
    && normalize(item.body) === normalize(loadedOnlineHymn.body));
  const item = existing || { id: `online-${Date.now()}`, type: 'song',
    title: loadedOnlineHymn.title, body: loadedOnlineHymn.body,
    source: loadedOnlineHymn.source || 'lyrics provider', sourceUrl: loadedOnlineHymn.sourceUrl };
  if (!existing) data.items.push(item);
  if (addToService && !data.service.includes(item.id)) data.service.push(item.id);
  selected = item.id; slideIndex = 0; tab = 'songs';
  $('#onlineHymnDialog').close();
  document.querySelectorAll('.tab').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
  save(); render();
}
$('#importOnlineHymn').onclick = () => saveOnlineSong(false);
$('#addOnlineHymnToService').onclick = () => saveOnlineSong(true);

window.addEventListener('storage', (event) => { if (event.key === 'churchflow-data' && !practiceMode) { data = load(); render(); } });
window.addEventListener('beforeunload', () => {
  if (programMediaVideo && liveItem?.type === 'media') liveItem.startAt = programMediaVideo.currentTime;
  rememberLiveSession();
});
window.addEventListener('beforeunload', () => { if (ndiActive) window.churchflowDesktop?.ndiStop(); });

// Presentation shortcuts are configurable and never hijack normal text entry.
const shortcutButtons = {
  previous: 'shortcutPrevious', next: 'shortcutNext', blackout: 'shortcutBlackout',
  clear: 'shortcutClear', save: 'shortcutSave', search: 'shortcutSearch',
  goLive: 'shortcutGoLive', focus: 'shortcutFocus', first: 'shortcutFirst', last: 'shortcutLast'
};
function shortcutMatches(event, shortcut) {
  if (!shortcut) return false;
  const parts = String(shortcut).split('+');
  const key = parts.pop();
  const wantsCtrl = parts.includes('Ctrl');
  const wantsAlt = parts.includes('Alt');
  const wantsShift = parts.includes('Shift');
  const wantsMeta = parts.includes('Meta');
  const actualKey = key === 'Space' ? ' ' : key;
  return event.key.toLowerCase() === actualKey.toLowerCase()
    && event.ctrlKey === wantsCtrl && event.altKey === wantsAlt
    && event.shiftKey === wantsShift && event.metaKey === wantsMeta;
}
function refreshShortcutLabels() {
  for (const [action, id] of Object.entries(shortcutButtons)) {
    const button = document.getElementById(id);
    if (button) button.textContent = data.shortcuts?.[action] || 'Not set';
  }
}
function captureShortcut(action) {
  const button = document.getElementById(shortcutButtons[action]);
  const status = $('#shortcutStatus');
  if (!button) return;
  button.textContent = 'Press a key combination…';
  status.textContent = 'Press a key combination. Escape cancels unless assigning Clear Interface.';
  const capture = (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape' && action !== 'clear' && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) {
      document.removeEventListener('keydown', capture, true);
      refreshShortcutLabels();
      status.textContent = 'Shortcut assignment cancelled.';
      return;
    }
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) {
      status.textContent = 'Choose a key, optionally with Ctrl, Alt, Shift or Meta.';
      return;
    }
    const key = event.key === ' ' ? 'Space' : event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const combo = [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Meta', key].filter(Boolean).join('+');
    const duplicate = Object.entries(data.shortcuts || {}).find(([other, value]) => other !== action && value === combo);
    if (duplicate) {
      status.textContent = 'That shortcut is already assigned. Choose a different combination.';
      return;
    }
    document.removeEventListener('keydown', capture, true);
    data.shortcuts = { ...defaultData().shortcuts, ...(data.shortcuts || {}), [action]: combo };
    save();
    refreshShortcutLabels();
    status.textContent = 'Shortcut saved on this device.';
  };
  document.addEventListener('keydown', capture, true);
}
for (const [action, id] of Object.entries(shortcutButtons)) {
  document.getElementById(id)?.addEventListener('click', () => captureShortcut(action));
}
refreshShortcutLabels();

let focusedByTab = false;
window.addEventListener('keydown', (event) => { if (event.key === 'Tab') focusedByTab = true; }, true);
window.addEventListener('pointerdown', () => { focusedByTab = false; }, true);

window.addEventListener('keydown', async (event) => {
  const target = event.target;
  const isTyping = target && (target.matches('input, textarea, select') || target.isContentEditable);
  const editorOpen = $('#editor').open;
  // Do not let presentation shortcuts steal Escape or other keys from modal dialogs.
  if (Array.from(document.querySelectorAll('dialog[open]')).some((dialog) => dialog.id !== 'editor')) return;

  // Alt+Arrow advances the live presentation while leaving the editor open.
  if (editorOpen && event.altKey && !event.ctrlKey && !event.metaKey
      && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
    event.preventDefault();
    await moveLiveSlide(event.key === 'ArrowRight' ? 1 : -1);
    return;
  }
  if (shortcutMatches(event, data.shortcuts?.save)) {
    event.preventDefault();
    if (editorOpen) $('#saveItem').click();
    else if (!$('#inlineSongEditor').hidden) $('#saveInlineSongEdit').click();
    else save();
    return;
  }
  if (shortcutMatches(event, data.shortcuts?.focus)) {
    event.preventDefault();
    if (editorOpen) $('#itemBody')?.focus();
    else {
      if ($('#inlineSongEditor').hidden) $('#editSelectedSong').click();
      if (!$('#inlineSongEditor').hidden) $('#inlineSongTitle')?.focus();
    }
    return;
  }
  if (isTyping || editorOpen) return;
  // Space and Enter press a control reached with Tab. After a mouse click they stay slide shortcuts.
  if (focusedByTab && [' ', 'Enter'].includes(event.key) && target?.closest?.('button, a[href], summary, [role="button"]')) return;

  const selectedItem = current();
  const activeLiveItem = liveItem || selectedItem;
  const liveCount = activeLiveItem ? slides(activeLiveItem).length : 0;
  if (shortcutMatches(event, data.shortcuts?.next)
      || (event.code === 'Space' && !event.ctrlKey && !event.altKey && !event.metaKey)) {
    event.preventDefault(); await moveLiveSlide(1);
  } else if (shortcutMatches(event, data.shortcuts?.previous)) {
    event.preventDefault(); await moveLiveSlide(-1);
  } else if (shortcutMatches(event, data.shortcuts?.blackout)) {
    event.preventDefault(); await setBlackScreen(!liveBlank);
  } else if (shortcutMatches(event, data.shortcuts?.clear)) {
    event.preventDefault(); await clearAudienceScreen();
  } else if (shortcutMatches(event, data.shortcuts?.search)) {
    event.preventDefault(); $('#search')?.focus(); $('#search')?.select();
  } else if (shortcutMatches(event, data.shortcuts?.first)) {
    event.preventDefault();
    if (activeLiveItem) { if (!liveItem) liveItem = JSON.parse(JSON.stringify(activeLiveItem)); liveIndex = 0; }
    liveBlank = false; liveCleared = false; syncPreviewToLive(); render(); await sendDisplays();
  } else if (shortcutMatches(event, data.shortcuts?.last)) {
    event.preventDefault();
    if (activeLiveItem) { if (!liveItem) liveItem = JSON.parse(JSON.stringify(activeLiveItem)); liveIndex = Math.max(0, liveCount - 1); }
    liveBlank = false; liveCleared = false; syncPreviewToLive(); render(); await sendDisplays();
  } else if (shortcutMatches(event, data.shortcuts?.goLive)) {
    event.preventDefault();
    if (selectedItem) {
      liveItem = JSON.parse(JSON.stringify(selectedItem));
      liveIndex = Math.max(0, Math.min(slides(liveItem).length - 1, slideIndex));
      liveBlank = false; liveCleared = false; render(); await sendDisplays();
    }
  }
});

// Only a reload leaves a live session behind. It goes back before anything is drawn.
let liveSession = null;
try { liveSession = JSON.parse(sessionStorage.getItem('churchflow-live-session')); } catch { /* start fresh */ }
// If putting it back is what freezes the page, the next reload starts clean.
sessionStorage.removeItem('churchflow-live-session');
if (liveSession) {
  ({ selected, slideIndex, liveItem, liveIndex, liveBlank, liveCleared, beforeBlack, nextDisplayNumber } = liveSession);
  restoringLiveSession = true;
  window.addEventListener('DOMContentLoaded', () => restoreLiveSession(liveSession), { once: true });
}
render();

// Keep the branded splash visible for the complete motion-logo video.
window.addEventListener('load', () => {
  const splash = document.getElementById('splashScreen');
  const splashMotion = document.getElementById('splashMotion');
  const splashFallback = document.getElementById('splashFallbackLogo');
  let splashDismissed = false;
  const dismissSplash = () => {
    if (splashDismissed) return;
    splashDismissed = true;
    if (splash) {
      splash.classList.add('is-hidden');
      window.setTimeout(() => splash.remove(), 500);
    }
  };
  // After a reload the operator needs the controls back at once.
  if (liveSession) { dismissSplash(); return; }
  if (!splashMotion || !splashMotion.querySelector('source')) {
    window.setTimeout(dismissSplash, 2500);
    return;
  }
  splashMotion.addEventListener('canplay', () => {
    splashMotion.classList.add('is-ready');
    if (splashFallback) splashFallback.classList.add('is-video-ready');
  }, { once: true });
  splashMotion.addEventListener('ended', dismissSplash, { once: true });
  splashMotion.addEventListener('error', () => {
    splashMotion.hidden = true;
    if (splashFallback) splashFallback.classList.remove('is-video-ready');
    window.setTimeout(dismissSplash, 2500);
  }, { once: true });
  splashMotion.play().catch(() => {
    splashMotion.hidden = true;
    if (splashFallback) splashFallback.classList.remove('is-video-ready');
    window.setTimeout(dismissSplash, 2500);
  });
  // Fail-safe only: normal dismissal is driven by the video's ended event.
  window.setTimeout(dismissSplash, 8500);
}, { once: true });


// Web Controller bridge: the desktop remains the single source of presentation state.
function publishWebControllerState() {
 if (practiceMode) return;
 const preview=current();
 window.churchflowDesktop?.publishControllerState?.({
  selectedId:preview?.id||'',selectedTitle:preview?.title||'',slideIndex,slideCount:preview?slides(preview).length:0,
  selectedSlides:preview?slides(preview).slice(0,200).map((text)=>({text})):[],
  selectedSongBody:preview?.type==='song'?preview.body||'':'',selectedSongStyle:preview?.type==='song'?getLyricsStyle(preview):{},
  onlineResults:onlineResults.slice(0,40),onlineStatus:$('#onlineStatus')?.textContent||'',onlinePreview:loadedOnlineHymn?{title:loadedOnlineHymn.title,artist:loadedOnlineHymn.artist,body:loadedOnlineHymn.body,source:loadedOnlineHymn.source}:null,
  scriptureControls:(liveItem?.type==='scripture'?liveItem:preview?.type==='scripture'?preview:null)?{available:true,id:(liveItem?.type==='scripture'?liveItem:preview).id,reference:(liveItem?.type==='scripture'?liveItem:preview).reference||'',title:(liveItem?.type==='scripture'?liveItem:preview).title||'Scripture passage',translation:(liveItem?.type==='scripture'?liveItem:preview).translation||'',versionIds:(liveItem?.type==='scripture'?liveItem:preview).versionIds||[],isLive:liveItem?.type==='scripture'&&!liveBlank&&!liveCleared}: {available:false},
  liveTitle:liveItem?.title||'',liveIndex,liveSlideCount:liveItem?slides(liveItem).length:0,liveBlank,liveCleared,livePreview:controllerPreviewDataUrl,
  items:data.items.map(item=>({id:item.id,title:item.title,type:item.type,slideCount:slides(item).length})),
  service:data.service,outputMode:data.outputMode,lines:data.lyricsLinesPerSlide,ndiActive
 }).catch(()=>{});
}
async function refreshControllerPreview(){
 if(practiceMode)return;
 if(controllerPreviewBusy)return;controllerPreviewBusy=true;
 try{
  if(!liveItem||liveBlank||liveCleared){controllerPreviewDataUrl='';}
  else{
   const frame=await createOutputCanvas(liveItem,liveIndex,false);
   const small=document.createElement('canvas');small.width=320;small.height=180;
   const ctx=small.getContext('2d');ctx.fillStyle='#050914';ctx.fillRect(0,0,320,180);ctx.drawImage(frame,0,0,320,180);
   controllerPreviewDataUrl=small.toDataURL('image/jpeg',0.55);
  }
  publishWebControllerState();
 }catch(error){console.warn('Web Controller preview refresh failed:',error);}
 finally{controllerPreviewBusy=false;}
}
// Keep the preview on the live slide so Go live restores it after a black screen.
function syncPreviewToLive(){
 if(liveItem&&current()?.id===liveItem.id)slideIndex=Math.max(0,Math.min(slides(current()).length-1,liveIndex));
}
async function moveLiveSlide(direction){
 const active=liveItem||current();if(!active)return;
 const count=Math.max(1,slides(active).length);
 if(liveItem)liveIndex=Math.max(0,Math.min(count-1,liveIndex+direction));
 else{
  // Nothing is live yet: Next shows the chosen slide first, and there is nothing to go back from.
  if(direction<0)return;
  liveItem=JSON.parse(JSON.stringify(active));liveIndex=Math.max(0,Math.min(count-1,slideIndex));
 }
 if(liveBlank&&beforeBlack?.playing)liveItem.paused=false;
 liveBlank=false;liveCleared=false;
 syncPreviewToLive();
 render();await sendDisplays();publishWebControllerState();
}
const handleControllerCommand = async (command) => {
 if (practiceMode) return;
 try{
  if(typeof command==='object'&&command){
   if(command.type==='scripture-navigation'){
    window.dispatchEvent(new CustomEvent('churchflow:operator-scripture-navigation',{detail:{direction:command.direction===-1?-1:1}}));
   }else if(command.type==='scripture-open'){
    const item=liveItem?.type==='scripture'?liveItem:current()?.type==='scripture'?current():null;
    if(item)window.dispatchEvent(new CustomEvent('churchflow:operator-scripture-load',{detail:item}));
   }else if(command.type==='settings'){
    data.outputMode=command.outputMode==='lower-third'?'lower-third':'full';data.lyricsLinesPerSlide=Math.max(1,Math.min(8,Number(command.lines)||2));
    $('#outputMode').value=data.outputMode;$('#lyricsLinesPerSlide').value=String(data.lyricsLinesPerSlide);
    if(current())slideIndex=Math.min(slideIndex,slides(current()).length-1);if(liveItem)liveIndex=Math.min(liveIndex,slides(liveItem).length-1);
    save();render();await sendDisplays();
   }else if(command.type==='click'&&['openDisplay','startNdi','stopNdi','chooseBackground','importPowerPoint'].includes(command.id)){
    const selectors={openDisplay:'#openDisplay',startNdi:'#startNdi',stopNdi:'#stopNdi',chooseBackground:'#chooseBackground',importPowerPoint:'#importPowerPoint'};$(selectors[command.id])?.click();
   }else if(command.type==='select'){
    const item=data.items.find(entry=>entry.id===command.id);if(item){selected=item.id;slideIndex=0;render();}
   }else if(command.type==='select-slide'){
    const item=current();if(item)slideIndex=Math.max(0,Math.min(slides(item).length-1,Number(command.index)||0));render();
   }else if(command.type==='go-live-slide'){
    const item=current();if(item){liveItem=JSON.parse(JSON.stringify(item));liveIndex=Math.max(0,Math.min(slides(liveItem).length-1,Number(command.index)||0));liveBlank=false;liveCleared=false;syncPreviewToLive();render();await sendDisplays();}
   }else if(command.type==='song-save'){
    const item=data.items.find(entry=>entry.id===command.id&&entry.type==='song');
    if(item){item.title=String(command.title||item.title).trim().slice(0,120)||item.title;item.body=String(command.body||'').slice(0,100000);
     // Remote edits update the library only; Go Live publishes the saved changes.
     if(selected===item.id)slideIndex=Math.min(slideIndex,slides(item).length-1);save();render();}
   }else if(command.type==='online-search'){
    tab='online';document.querySelectorAll('.tab').forEach(button=>button.classList.toggle('active',button.dataset.tab==='online'));$('#search').value=String(command.query||'');showMyLyricsLibrary=false;render();await searchOnline(command.query);
   }else if(command.type==='online-select'){
    const candidate=onlineResults.find(item=>item.id===command.id&&item.provider===command.provider);if(candidate)await openOnlineHymn(candidate);
   }else if(command.type==='online-add'){
    if(loadedOnlineHymn&&!$('#addOnlineHymnToService').disabled)$('#addOnlineHymnToService').click();
   }else if(command.type==='service-add'){
    if(data.items.some(entry=>entry.id===command.id)&&!data.service.includes(command.id)){data.service.push(command.id);save();renderService();}
   }else if(command.type==='service-reorder'&&Array.isArray(command.ids)){
    const valid=command.ids.length===data.service.length&&new Set(command.ids).size===data.service.length&&command.ids.every(id=>data.service.includes(id));
    if(valid){data.service=command.ids.slice();save();renderService();}
   }
   publishWebControllerState();return;
  }
  if(command==='previous'||command==='next'){await moveLiveSlide(command==='previous'?-1:1);return;}
  // A remote tap can arrive late or twice, so it only ever turns the black screen on.
  if(command==='blackout'){await setBlackScreen(true);return;}
  const actions={'go-live':'#goLive',clear:'#clearInterface'};const selector=actions[command];if(selector)$(selector)?.click();
  publishWebControllerState();
 }catch(error){console.error('Web Controller command failed:',error);}
};

window.churchflowDesktop?.onControllerCommand?.(handleControllerCommand);


window.setInterval(publishWebControllerState, 700);
window.setInterval(refreshControllerPreview, 1500);
window.addEventListener('load', publishWebControllerState, { once: true });

const TEAM_SERVICE_CACHE_KEY = 'churchflow-team-service-plans-cache-v1';
let editingTeamServiceId = null;
let editingTeamServiceUpdatedAt = null;
let editingTeamServiceOrder = null;
let teamServicePlansOffline = false;
function currentScheduleTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}
function validScheduleTimezone(value) {
  const zone = String(value || '').trim();
  try { new Intl.DateTimeFormat('en-US', { timeZone: zone }).format(new Date()); return zone; }
  catch { throw new Error('Enter a valid IANA time-zone name, such as Africa/Lagos.'); }
}
function dateTimePartsInZone(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  }).formatToParts(date);
  return Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
}
function localDateTimeInZone(iso, timeZone) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const p = dateTimePartsInZone(date, timeZone);
  return p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute;
}
function zonedDateTimeToIso(value, timeZone) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(value || ''));
  if (!match) throw new Error('Choose a valid service date and time.');
  const target = Date.UTC(Number(match[1]), Number(match[2])-1, Number(match[3]), Number(match[4]), Number(match[5]));
  let candidate = target;
  for (let attempt=0; attempt<5; attempt++) {
    const p = dateTimePartsInZone(new Date(candidate), timeZone);
    const represented = Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day),Number(p.hour),Number(p.minute));
    const delta = target - represented;
    if (!delta) break;
    candidate += delta;
  }
  const final = dateTimePartsInZone(new Date(candidate), timeZone);
  if (final.year!==match[1] || final.month!==match[2] || final.day!==match[3] || final.hour!==match[4] || final.minute!==match[5]) {
    throw new Error('That local time does not exist in the selected time zone because of a clock change. Choose another time.');
  }
  return new Date(candidate).toISOString();
}
function formatTeamSchedule(iso, timeZone) {
  if (!iso) return 'Date not scheduled';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return 'Invalid schedule date';
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: validScheduleTimezone(timeZone || 'UTC'),
      year:'numeric', month:'short', day:'numeric', hour:'numeric', minute:'2-digit', timeZoneName:'short'
    }).format(date);
  } catch { return date.toLocaleString() + ' · UTC'; }
}
function readCachedTeamServicePlans() {
  try {
    const value = JSON.parse(localStorage.getItem(TEAM_SERVICE_CACHE_KEY) || 'null');
    return value && Array.isArray(value.plans) ? value : null;
  } catch { return null; }
}
function cacheTeamServicePlans(plans) {
  try { localStorage.setItem(TEAM_SERVICE_CACHE_KEY, JSON.stringify({ plans: (plans || []).slice(0,100), syncedAt: new Date().toISOString() })); }
  catch (error) { console.warn('Could not cache shared service plans locally:', error); }
}
function resetTeamServiceEditor() {
  editingTeamServiceId = null; editingTeamServiceUpdatedAt = null; editingTeamServiceOrder = null;
  $('#teamServiceUseCurrentOrder').checked = false;
  $('#teamServiceTitle').value = ''; $('#teamServiceDate').value = ''; $('#teamServiceNotes').value = '';
  $('#teamServiceTimezone').value = currentScheduleTimezone();
  $('#teamServiceSave').textContent = 'Save service plan to cloud';
  $('#teamServiceCancelEdit').hidden = true;
}
async function refreshTeamServicePlans() {
  const panel = $('#teamServicePlansPanel');
  if (!panel) return;
  const access = await window.churchflowDesktop?.checkProFeatureAccess?.('cloud-library').catch(() => ({ allowed:false }));
  if (!access?.allowed) { panel.hidden = true; return; }
  panel.hidden = false;
  $('#teamServiceStatus').textContent = 'Loading shared team service plans…';
  try {
    const plans = await window.churchflowDesktop.teamServicesList();
    cacheTeamServicePlans(plans);
    teamServicePlansOffline = false;
    renderTeamServicePlans(plans);
    $('#teamServiceStatus').textContent = plans.length
      ? plans.length + ' shared service plan' + (plans.length === 1 ? '' : 's') + ' available to your team. Times show in each plan’s saved time zone.'
      : 'No shared service plans yet. Save this service order to start your team library.';
  } catch (error) {
    const cached = readCachedTeamServicePlans();
    if (cached) {
      teamServicePlansOffline = true;
      renderTeamServicePlans(cached.plans);
      const synced = cached.syncedAt ? new Date(cached.syncedAt).toLocaleString() : 'an earlier session';
      $('#teamServiceStatus').textContent = 'Offline: showing saved plans from ' + synced + '. Loading is read-only until you reconnect. Your unsaved form entries are preserved.';
    } else {
      $('#teamServiceStatus').textContent = (error.message || 'Could not load the team service plans.') + ' Connect to the internet and refresh. Your current service order remains available locally.';
    }
  }
}
function beginTeamServiceEdit(plan) {
  editingTeamServiceId = plan.id;
  editingTeamServiceUpdatedAt = plan.updated_at || null;
  editingTeamServiceOrder = Array.isArray(plan.service_order) ? plan.service_order.map((entry) => ({ id:String(entry.id), title:String(entry.title || 'Untitled item'), type:String(entry.type || 'song') })) : [];
  $('#teamServiceUseCurrentOrder').checked = false;
  const zone = plan.schedule_timezone || 'UTC';
  $('#teamServiceTitle').value = plan.title || '';
  $('#teamServiceTimezone').value = zone;
  $('#teamServiceDate').value = plan.scheduled_for ? localDateTimeInZone(plan.scheduled_for, zone) : '';
  $('#teamServiceNotes').value = plan.notes || '';
  $('#teamServiceSave').textContent = 'Update shared service plan';
  $('#teamServiceCancelEdit').hidden = false;
  $('#teamServiceStatus').textContent = editingTeamServiceUpdatedAt
    ? 'Editing "' + (plan.title || 'service') + '". Updates use conflict protection so another operator’s changes are not overwritten.'
    : 'This plan has no revision timestamp. Refresh the list before editing it.';
}
function renderTeamServicePlans(plans) {
  const list = $('#teamServicePlanList'); list.replaceChildren();
  for (const plan of plans || []) {
    const row = document.createElement('article'); row.className = 'team-service-plan';
    const info = document.createElement('div');
    const title = document.createElement('strong'); title.textContent = plan.title || 'Untitled service';
    const meta = document.createElement('small');
    const date = formatTeamSchedule(plan.scheduled_for, plan.schedule_timezone || 'UTC');
    const count = Array.isArray(plan.service_order) ? plan.service_order.length : 0;
    meta.textContent = date + ' · ' + count + ' service item' + (count === 1 ? '' : 's');
    info.append(title, meta);
    const actions = document.createElement('div'); actions.className = 'team-service-plan-actions';
    const loadButton = document.createElement('button'); loadButton.className = 'btn btn-subtle'; loadButton.type = 'button'; loadButton.textContent = 'Load';
    loadButton.addEventListener('click', async () => {
      const entries = Array.isArray(plan.service_order) ? plan.service_order : [];
      const available = entries.filter((entry) => data.items.some((item) => item.id === entry.id));
      const missing = entries.length - available.length;
      await window.churchflowServiceHistory?.archive('Before loading a shared service plan');
      data.service = available.map((entry) => entry.id);
      selected = data.service[0] || null; slideIndex = 0;
      save(); renderService(); render();
      $('#teamServiceStatus').textContent = missing
        ? 'Loaded ' + available.length + ' items. ' + missing + ' items are not in this computer’s local library yet.'
        : 'Loaded "' + (plan.title || 'service') + '" into the service order. Audience output was not changed.';
    });
    actions.append(loadButton);
    if (plan.canEdit && !teamServicePlansOffline) {
      const editButton = document.createElement('button'); editButton.className = 'btn btn-subtle'; editButton.type = 'button'; editButton.textContent = 'Edit';
      editButton.addEventListener('click', () => beginTeamServiceEdit(plan));
      actions.append(editButton);
    }
    if (plan.canDelete && !teamServicePlansOffline) {
      const deleteButton = document.createElement('button'); deleteButton.className = 'btn btn-subtle'; deleteButton.type = 'button'; deleteButton.textContent = 'Delete';
      deleteButton.addEventListener('click', async () => {
        if (!window.confirm('Remove this shared service plan from the team cloud library?')) return;
        deleteButton.disabled = true;
        try { await window.churchflowDesktop.teamServicesDelete(plan.id); await refreshTeamServicePlans(); }
        catch (error) { $('#teamServiceStatus').textContent = error.message || 'Could not delete this plan.'; deleteButton.disabled = false; }
      });
      actions.append(deleteButton);
    }
    row.append(info, actions); list.append(row);
  }
}
$('#teamServiceSave')?.addEventListener('click', async () => {
  const title = $('#teamServiceTitle').value.trim();
  if (title.length < 2) { $('#teamServiceStatus').textContent = 'Enter a title for this service plan.'; return; }
  const currentServiceOrder = data.service.map((id) => data.items.find((item) => item.id === id)).filter(Boolean).map((item) => ({ id:item.id, title:item.title || 'Untitled item', type:item.type || 'song' }));
  const serviceOrder = editingTeamServiceId && !$('#teamServiceUseCurrentOrder').checked
    ? (editingTeamServiceOrder || []) : currentServiceOrder;
  if (!serviceOrder.length) { $('#teamServiceStatus').textContent = 'Add at least one item to the service order before saving.'; return; }
  let scheduleTimezone, scheduledFor;
  try {
    scheduleTimezone = validScheduleTimezone($('#teamServiceTimezone').value);
    scheduledFor = $('#teamServiceDate').value ? zonedDateTimeToIso($('#teamServiceDate').value, scheduleTimezone) : null;
  } catch (error) { $('#teamServiceStatus').textContent = error.message; return; }
  if (editingTeamServiceId && !editingTeamServiceUpdatedAt) {
    $('#teamServiceStatus').textContent = 'This plan is missing its revision timestamp. Refresh the plans and edit it again to avoid overwriting newer changes.';
    return;
  }
  const button = $('#teamServiceSave'); button.disabled = true; $('#teamServiceStatus').textContent = editingTeamServiceId ? 'Updating the shared service plan…' : 'Saving the shared service plan…';
  try {
    const result = await window.churchflowDesktop.teamServicesSave({
      id: editingTeamServiceId, expectedUpdatedAt: editingTeamServiceUpdatedAt,
      title, scheduledFor, scheduleTimezone, notes: $('#teamServiceNotes').value, serviceOrder
    });
    const savedTitle = result.plan.title;
    resetTeamServiceEditor();
    $('#teamServiceStatus').textContent = 'Saved "' + savedTitle + '" to your church team cloud library.';
    await refreshTeamServicePlans();
  } catch (error) {
    const message = error.message || 'Could not save the shared service plan.';
    $('#teamServiceStatus').textContent = /conflict|changed by another|refresh the plans/i.test(message)
      ? 'Conflict detected: another team member updated this plan. Your form entries are still here. Refresh the plans, compare the latest version, then edit again.'
      : message + ' Your form entries are preserved; reconnect and retry when online.';
  } finally { button.disabled = false; }
});
$('#teamServiceCancelEdit')?.addEventListener('click', resetTeamServiceEditor);
$('#teamServiceRefresh')?.addEventListener('click', refreshTeamServicePlans);
$('#teamServiceTimezone').value = currentScheduleTimezone();
refreshTeamServicePlans();
async function refreshWebControllerSettings() {
  const state = await window.churchflowDesktop?.getWebControllerStatus?.().catch(() => ({ running: false }));
  const enabled = Boolean(state?.running);
  $('#controllerStatePill').textContent = enabled ? 'On' : 'Off';
  $('#controllerStatePill').className = `state-pill ${enabled ? 'ready' : 'pending'}`;
  $('#enableWebController').hidden = enabled;
  $('#disableWebController').hidden = !enabled;
  const panel = $('#controllerPairingPanel');
  const rolePanel = $('#controllerRoleCodes');
  const sessionsPanel = $('#controllerSessionsList');
  if (!enabled) {
    $('#controllerAddress').textContent = 'The controller is currently disabled.';
    $('#controllerPairingCode').textContent = '••••••••';
    $('#controllerQrCode').removeAttribute('src'); panel.hidden = true;
    rolePanel.hidden = true; sessionsPanel.hidden = true;
    $('#controllerRoleCodeList').replaceChildren(); $('#controllerSessionRows').replaceChildren();
  } else {
    const addresses = [...new Set(state.addresses || [])];
    const rolesQuery = encodeURIComponent(Object.keys(state.pairingCodes || {}).join(','));
    const links = addresses.map((host) => `http://${host}:${state.port}/controller?roles=${rolesQuery}`);
    $('#controllerAddress').textContent = links.length
      ? `On a phone or computer connected to the same router (Wi-Fi or Ethernet), open any of these addresses:\n${links.join('\n')}`
      : 'No private LAN address is available. Connect this computer to the church router using Wi-Fi or Ethernet, then try again.';
    $('#controllerPairingCode').textContent = state.pairingCode || '••••••••';
    if (state.qrDataUrl) $('#controllerQrCode').src = state.qrDataUrl;
    panel.hidden = !state.qrDataUrl;

    const codeList = $('#controllerRoleCodeList');
    codeList.replaceChildren();
    const labels = { admin: 'Administrator', operator: 'Operator', pastor: 'Pastor mode', viewer: 'Monitor only' };
    Object.entries(state.pairingCodes || {}).forEach(([role, code]) => {
      const row = document.createElement('div'); row.className = 'controller-role-code-row';
      const label = document.createElement('strong'); label.textContent = labels[role] || role;
      const value = document.createElement('code'); value.textContent = code;
      const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'btn btn-subtle'; copy.textContent = 'Copy';
      copy.addEventListener('click', async () => { await navigator.clipboard.writeText(String(code)); copy.textContent = 'Copied'; });
      row.append(label, value, copy); codeList.append(row);
    });
    rolePanel.hidden = !Object.keys(state.pairingCodes || {}).some((role) => role !== 'operator');

    const sessionRows = $('#controllerSessionRows');
    sessionRows.replaceChildren();
    (state.sessions || []).forEach((session) => {
      const row = document.createElement('div'); row.className = 'controller-session-row';
      const identity = document.createElement('div');
      const name = document.createElement('strong'); name.textContent = session.name || 'Unnamed device';
      const detail = document.createElement('small'); detail.textContent = `${labels[session.role] || session.role} · Last activity ${new Date(session.lastSeenAt).toLocaleTimeString()}`;
      identity.append(name, detail);
      const revoke = document.createElement('button'); revoke.type = 'button'; revoke.className = 'btn btn-subtle'; revoke.textContent = 'Revoke';
      revoke.addEventListener('click', async () => {
        revoke.disabled = true;
        try { await window.churchflowDesktop.revokeWebControllerSession(session.id); await refreshWebControllerSettings(); }
        catch (error) { $('#controllerAddress').textContent = error.message || 'Could not revoke the session.'; }
        finally { revoke.disabled = false; }
      });
      row.append(identity, revoke); sessionRows.append(row);
    });
    sessionsPanel.hidden = !(state.sessions || []).length;
  }
}
$('#enableWebController').onclick = async () => {
  const button = $('#enableWebController'); button.disabled = true;
  try {
    await window.churchflowDesktop.startWebController();
    await refreshWebControllerSettings();
  } catch (error) {
    $('#controllerAddress').textContent = error.message || 'Could not start the Web Controller.';
  } finally {
    button.disabled = false;
  }
};
$('#copyControllerCode').onclick = async () => {
  const code = $('#controllerPairingCode').textContent;
  if (/^\d{8}$/.test(code)) { await navigator.clipboard.writeText(code); $('#copyControllerCode').textContent = 'Copied'; }
};
$('#disableWebController').onclick = async () => {
  await window.churchflowDesktop.stopWebController();
  await refreshWebControllerSettings();
};
refreshWebControllerSettings();
window.setInterval(() => { if (!$('#settingsDialog')?.open) return; refreshWebControllerSettings().catch(() => {}); }, 5000);

async function refreshCloudControllerSettings() {
  const state = await window.churchflowDesktop?.getCloudWebControllerStatus?.().catch(() => ({ running: false }));
  const enabled = Boolean(state?.running);
  $('#cloudControllerPill').textContent = enabled ? 'On' : 'Off';
  $('#cloudControllerPill').className = 'state-pill ' + (enabled ? 'ready' : 'pending');
  $('#enableCloudController').hidden = enabled;
  $('#disableCloudController').hidden = !enabled;
  $('#cloudControllerPairing').hidden = !enabled;
  $('#cloudControllerQrCode').hidden = !enabled || !state?.qrDataUrl;
  if (state?.qrDataUrl) $('#cloudControllerQrCode').src = state.qrDataUrl;
  $('#cloudControllerCode').textContent = state?.pairingCode || '••••••••';
  if (enabled) {
    const expiry = state.pairingExpiresAt ? new Date(state.pairingExpiresAt).toLocaleTimeString() : 'unknown';
    $('#cloudControllerStatus').textContent = 'Secure cloud host is running. Pairing code expires at ' + expiry + '. Host session expires ' + (state.expiresAt ? new Date(state.expiresAt).toLocaleString() : 'after 24 hours') + '.';
  } else $('#cloudControllerStatus').textContent = state?.error || 'Internet control is disabled.';
}
$('#enableCloudController').onclick = async () => {
  const button = $('#enableCloudController'); button.disabled = true;
  $('#cloudControllerStatus').textContent = 'Registering this Pro computer with the secure cloud relay…';
  try { await window.churchflowDesktop.startCloudWebController(); await refreshCloudControllerSettings(); }
  catch (error) { $('#cloudControllerStatus').textContent = error.message || 'Could not enable internet control.'; }
  finally { button.disabled = false; }
};
$('#disableCloudController').onclick = async () => {
  const button = $('#disableCloudController'); button.disabled = true;
  try { await window.churchflowDesktop.stopCloudWebController(); await refreshCloudControllerSettings(); }
  catch (error) { $('#cloudControllerStatus').textContent = error.message || 'Could not disable internet control.'; }
  finally { button.disabled = false; }
};
$('#copyCloudControllerCode').onclick = async () => {
  const code = $('#cloudControllerCode').textContent;
  if (/^[a-f0-9]{8}$/i.test(code)) { await navigator.clipboard.writeText(code); $('#copyCloudControllerCode').textContent = 'Copied'; }
};
window.churchflowDesktop?.onCloudWebControllerStatus?.((state) => {
  if (state?.error) $('#cloudControllerStatus').textContent = state.error;
  refreshCloudControllerSettings().catch(() => {});
});
refreshCloudControllerSettings();




// The appearance preference is stored separately from presentation content.
const themeToggle = $('#themeToggle');
function applyTheme(theme) {
  const nextTheme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = nextTheme;
  const switchTo = nextTheme === 'dark' ? 'light' : 'dark';
  themeToggle?.setAttribute('aria-label', `Switch to ${switchTo} mode`);
  themeToggle?.setAttribute('title', `Switch to ${switchTo} mode`);
}
applyTheme(document.documentElement.dataset.theme || 'dark');
themeToggle?.addEventListener('click', () => {
  const nextTheme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  try { localStorage.setItem('churchflow-theme', nextTheme); } catch (error) { console.warn('Could not save appearance preference:', error); }
  applyTheme(nextTheme);
});


// AI Operator bridge: expose only typed, validated presentation actions to the renderer.
(() => {
  const capabilities = Object.freeze([
    { tool: 'create_slides', category: 'presentation', description: 'Create a new editable announcement or teaching-support slide deck.', confirmation: false },
    { tool: 'export_powerpoint', category: 'presentation', description: 'Create a real editable .pptx PowerPoint file with a title slide and up to 12 content slides; the operator chooses where to save it.', confirmation: false },
    { tool: 'edit_slides', category: 'presentation', description: 'Edit an existing announcement slide deck by exact title.', confirmation: false },
    { tool: 'create_song', category: 'library', description: 'Create an original song item using operator-supplied or original text.', confirmation: false },
    { tool: 'edit_song', category: 'library', description: 'Edit an existing song item by exact title.', confirmation: false },
    { tool: 'delete_library_item', category: 'library', description: 'Delete a song or announcement item from the local library and service.', confirmation: true },
    { tool: 'navigate_library', category: 'navigation', description: 'Open the Songs, PowerPoint or Online lyrics library tab.', confirmation: false },
    { tool: 'search_online_lyrics', category: 'music', description: 'Search supported online song and hymn catalogues by title, artist or lyric fragment.', confirmation: false },
    { tool: 'check_for_updates', category: 'maintenance', description: 'Check the official ChurchFlow update channel and report whether an update is available.', confirmation: false },
    { tool: 'get_app_status', category: 'diagnostics', description: 'Inspect ChurchFlow version and non-sensitive local application diagnostics.', confirmation: false },
    { tool: 'get_capability_report', category: 'diagnostics', description: 'Report which AI Operator actions are currently wired into this build, grouped by feature area.', confirmation: false },
    { tool: 'select_item', category: 'library', description: 'Select an existing library item by exact title.', confirmation: false },
    { tool: 'add_to_service', category: 'service', description: 'Add an existing library item to the service order.', confirmation: false },
    { tool: 'remove_from_service', category: 'service', description: 'Remove an item from the service order without deleting it from the library.', confirmation: false },
    { tool: 'reorder_service', category: 'service', description: 'Reorder every current service item using exact titles.', confirmation: false },
    { tool: 'open_scripture', category: 'scripture', description: 'Open Scripture Display and load a Bible reference using the selected Bible version.', confirmation: false },
    { tool: 'navigate_scripture', category: 'scripture', description: 'Move to the previous or next verse in the currently loaded Scripture passage.', confirmation: false },
    { tool: 'set_presentation_preferences', category: 'presentation', description: 'Adjust slide transition style, transition duration and lyric lines per slide. Changes are reversible.', confirmation: false },
    { tool: 'go_live', category: 'live-output', description: 'Put the currently selected service item on the live audience output.', confirmation: true },
    { tool: 'blackout', category: 'live-output', description: 'Temporarily black out the live audience output.', confirmation: true },
    { tool: 'clear_interface', category: 'live-output', description: 'Clear the live audience output without advancing the service.', confirmation: true },
    { tool: 'next_slide', category: 'live-output', description: 'Advance the live presentation by one slide.', confirmation: false },
    { tool: 'previous_slide', category: 'live-output', description: 'Return the live presentation by one slide.', confirmation: false },
    { tool: 'media_playback', category: 'live-media', description: 'Play, pause, restart, mute, unmute, loop or adjust volume for the currently live video.', confirmation: true },
    { tool: 'inspect_controls', category: 'app-controls', description: 'Find currently visible ChurchFlow buttons and non-sensitive fields by their displayed labels or IDs.', confirmation: false },
    { tool: 'activate_control', category: 'app-controls', description: 'Activate a currently visible ChurchFlow app button by its exact ID; always asks for confirmation.', confirmation: true },
    { tool: 'set_control_value', category: 'app-controls', description: 'Fill a visible, non-sensitive ChurchFlow text, number, select, checkbox or textarea field by exact ID without submitting it.', confirmation: false },
    { tool: 'end_presentation', category: 'live-output', description: 'End the current presentation and return the audience output to its ready state.', confirmation: true },
    { tool: 'obs_start_stream', category: 'broadcast', description: 'Start the configured OBS stream after confirming the destination is ready.', confirmation: true },
    { tool: 'obs_stop_stream', category: 'broadcast', description: 'Stop the active OBS stream.', confirmation: true },
    { tool: 'obs_set_scene', category: 'broadcast', description: 'Switch OBS to an exact existing scene name.', confirmation: true }
  ]);
  const labels = Object.freeze(Object.fromEntries(capabilities.map((entry) => [entry.tool, entry.description])));
  const isSensitiveOperatorField = (element) => {
    const metadata = [element?.id, element?.name, element?.getAttribute?.('aria-label'), element?.placeholder, element?.getAttribute?.('autocomplete'), Array.from(element?.labels || []).map((label) => label.textContent || '').join(' ')].join(' ');
    return /(password|passcode|secret|token|credential|api.?key|stream.?key|email|account|payment|billing|bank|card|cvv|security.?code|recovery|private.?key|authorization|auth.?code|otp)/i.test(metadata);
  };
  const findItem = (query) => {
    const title = String(query || '').trim().toLocaleLowerCase();
    if (!title || title.length > 120) throw new Error('A valid exact library title is required.');
    const matches = data.items.filter((item) => String(item.title || '').trim().toLocaleLowerCase() === title);
    if (matches.length !== 1) throw new Error(matches.length ? 'That title is ambiguous. Use its full exact title.' : 'No library item matches "' + query + '".');
    return matches[0];
  };
  let previous = null;
  let applyingOperatorChanges = false;
  window.addEventListener('churchflow:data-saved', () => {
    if (applyingOperatorChanges || !previous) return;
    previous = null;
    window.dispatchEvent(new CustomEvent('churchflow:ai-undo-invalidated'));
  });
  const persist = () => {
    applyingOperatorChanges = true;
    try { save(); render(); } finally { applyingOperatorChanges = false; }
  };
  window.churchflowAiOperator = Object.freeze({
    getContext() {
      const item = data.items.find((entry) => entry.id === selected);
      return {
        currentScreen: String(tab || 'library').slice(0, 40),
        outputMode: String(data.outputMode || 'standard').slice(0, 40),
        presentationPreferences: { transition: data.transition, transitionDuration: data.transitionDuration, lyricsLinesPerSlide: data.lyricsLinesPerSlide },
        selectedItem: item ? { title: String(item.title || '').slice(0, 100), type: item.type, ...(item.type === 'slide' || item.type === 'song' ? { body: String(item.body || '').slice(0, 2200) } : {}) } : null,
        library: data.items.slice(0, 20).map((entry) => ({ title: String(entry.title || '').slice(0, 100), type: String(entry.type || 'item') })),
        availableActions: capabilities,
        availableControls: Array.from(document.querySelectorAll('button[id], input[type="button"][id], input[type="submit"][id]')).filter((element) => !element.disabled && element.getClientRects().length > 0).slice(0, 18).map((element) => ({ id: element.id, label: String(element.getAttribute('aria-label') || element.innerText || element.textContent || element.value || element.id).trim().replace(/\s+/g, ' ').slice(0, 70) })),
        availableFields: Array.from(document.querySelectorAll('input[id], select[id], textarea[id]')).filter((element) => {
          const type = String(element.type || '').toLowerCase();
          return !element.disabled && !element.readOnly && element.getClientRects().length > 0 && !['password', 'file', 'hidden', 'email'].includes(type) && !isSensitiveOperatorField(element);
        }).slice(0, 12).map((element) => ({ id: element.id, type: element.type || element.tagName.toLowerCase(), label: String(element.labels?.[0]?.textContent || element.getAttribute('aria-label') || element.placeholder || element.id).trim().replace(/\s+/g, ' ').slice(0, 60), value: element.type === 'checkbox' || element.type === 'radio' ? Boolean(element.checked) : String(element.value || '').slice(0, 80), ...(element.tagName === 'SELECT' ? { options: Array.from(element.options).slice(0, 10).map((option) => ({ value: option.value, label: option.textContent.slice(0, 60) })) } : {}) })),
        serviceOrder: data.service.slice(0, 60).map((id) => data.items.find((entry) => entry.id === id)).filter(Boolean).map((entry) => String(entry.title || '').slice(0, 80)),
        serviceOrderCount: data.service.length,
        serviceOrderComplete: data.service.length <= 60 && data.service.slice(0, 60).every((id) => data.items.some((entry) => entry.id === id)),
        liveState: liveBlank ? 'black-screen' : liveCleared ? 'interface-cleared' : liveItem ? 'live' : 'not-live',
        liveMedia: liveItem?.type === 'media' && liveItem.mediaType === 'video' ? { title: String(liveItem.title || '').slice(0, 100), paused: Boolean(programMediaVideo?.paused ?? liveItem.paused), muted: Boolean(programMediaVideo?.muted ?? liveItem.muted), volume: Number.isFinite(programMediaVideo?.volume) ? programMediaVideo.volume : Number(liveItem.volume ?? 1), loop: Boolean(programMediaVideo?.loop ?? liveItem.loop) } : null,
        scriptureDisplay: (() => {
          const dialog = document.getElementById('scriptureDisplayDialog');
          return {
            open: Boolean(dialog?.open),
            reference: String(document.getElementById('scriptureCurrentReference')?.textContent || '').slice(0, 120),
            primaryVersion: String(document.getElementById('scriptureOnlineTranslation')?.selectedOptions?.[0]?.textContent || '').slice(0, 80),
            comparisonCount: Number(document.getElementById('scriptureCompareCount')?.value || 1)
          };
        })()
      };
    },
    describe(actions) {
      if (!Array.isArray(actions) || actions.length > 8) throw new Error('Invalid action proposal.');
      return actions.map((entry) => {
        if (entry?.tool === 'create_slides' || entry?.tool === 'edit_slides') {
          const slideTitles = Array.isArray(entry.slides) ? entry.slides.slice(0, 12).map((slide) => String(slide?.title || 'Untitled slide').slice(0, 80)) : [];
          return (entry.tool === 'edit_slides' ? 'Edit ' : 'Create ') + '"' + String(entry.title || entry.query || 'Untitled deck').slice(0, 80) + '" (' + slideTitles.length + ' slides): ' + slideTitles.join('; ');
        }
        if (entry?.tool === 'export_powerpoint') return 'Generate an editable PowerPoint .pptx file titled "' + String(entry.title || 'Untitled presentation').slice(0, 80) + '" with ' + (Array.isArray(entry.slides) ? entry.slides.length : 0) + ' content slides; choose a save location.';
        if (entry?.tool === 'create_song') return 'Create original song "' + String(entry.title || 'Untitled song').slice(0, 80) + '".';
        if (entry?.tool === 'edit_song') return 'Edit song "' + String(entry.query || 'unspecified song').slice(0, 80) + '".';
        if (entry?.tool === 'delete_library_item') return 'Delete library item "' + String(entry.query || 'unspecified item').slice(0, 80) + '" (confirmation required).';
        if (entry?.tool === 'navigate_library') return 'Open the ' + String(entry.tab || 'songs') + ' library tab.';
        if (entry?.tool === 'search_online_lyrics') return 'Search online song and hymn catalogues for: "' + String(entry.query || '').slice(0, 100) + '".';
        if (entry?.tool === 'check_for_updates') return 'Check the official ChurchFlow update service.';
        if (entry?.tool === 'get_app_status') return 'Inspect non-sensitive ChurchFlow version and runtime status.';
        if (entry?.tool === 'get_capability_report') return 'Report the AI Operator capabilities currently wired into this ChurchFlow build.';
        if (entry?.tool === 'select_item' || entry?.tool === 'add_to_service' || entry?.tool === 'remove_from_service') {
          return labels[entry.tool] + ': "' + String(entry.query || 'unspecified item').slice(0, 100) + '"';
        }
        if (entry?.tool === 'reorder_service') return 'Reorder service as: ' + (Array.isArray(entry.titles) ? entry.titles.slice(0, 30).map((title) => String(title).slice(0, 80)).join(' → ') : 'invalid order');
        if (entry?.tool === 'open_scripture') return 'Open Scripture Display and load ' + String(entry.reference || 'an unspecified Bible reference').slice(0, 120) + '.';
        if (entry?.tool === 'navigate_scripture') return 'Move to the ' + (entry.direction === 'next' ? 'next' : 'previous') + ' Scripture verse.';
        if (entry?.tool === 'set_presentation_preferences') return 'Update presentation preferences' + (entry.transition ? ' · transition: ' + entry.transition : '') + (entry.transitionDuration !== undefined ? ' · duration: ' + entry.transitionDuration + ' ms' : '') + (entry.lyricsLinesPerSlide !== undefined ? ' · lyric lines: ' + entry.lyricsLinesPerSlide : '') + '.';
        if (entry?.tool === 'go_live') return 'Put the currently selected item on the live audience output (confirmation required).';
        if (entry?.tool === 'blackout') return 'Black out the live audience output (confirmation required).';
        if (entry?.tool === 'clear_interface') return 'Clear the live audience output without advancing (confirmation required).';
        if (entry?.tool === 'next_slide') return 'Advance the live presentation by one slide.';
        if (entry?.tool === 'previous_slide') return 'Return the live presentation by one slide.';
        if (entry?.tool === 'media_playback') return 'Control the live video: ' + String(entry.operation || 'unspecified') + (entry.volume !== undefined ? ' · volume ' + entry.volume : '') + '.';
        if (entry?.tool === 'inspect_controls') return 'Find visible ChurchFlow controls matching "' + String(entry.query || '').slice(0, 100) + '".';
        if (entry?.tool === 'activate_control') return 'Activate ChurchFlow button ' + String(entry.controlId || 'unspecified') + ' (confirmation required).';        if (entry?.tool === 'set_control_value') return 'Set ChurchFlow field ' + String(entry.fieldId || 'unspecified') + ' to the supplied value (does not submit the form).';
        if (entry?.tool === 'end_presentation') return 'End the current presentation and return the audience output to its ready state (confirmation required).';
        if (entry?.tool === 'obs_start_stream') return 'Start the configured OBS stream (confirmation required).';
        if (entry?.tool === 'obs_stop_stream') return 'Stop the active OBS stream (confirmation required).';
        if (entry?.tool === 'obs_set_scene') return 'Switch OBS to scene "' + String(entry.scene || '').slice(0, 120) + '" (confirmation required).';
        return 'Unsupported action';
      });
    },
    async execute(actions) {
      const allowed = new Set(Object.keys(labels));
      if (!Array.isArray(actions) || !actions.length || actions.length > 8 || actions.some((entry) => !entry || typeof entry !== 'object' || !allowed.has(entry.tool))) throw new Error('The proposal contains unsupported actions.');
      const liveTools = new Set(['go_live', 'blackout', 'clear_interface', 'next_slide', 'previous_slide', 'media_playback', 'end_presentation', 'obs_start_stream', 'obs_stop_stream', 'obs_set_scene']);
      const uiTools = new Set(['activate_control', 'set_control_value']);
      const hasLiveAction = actions.some((entry) => liveTools.has(entry.tool));
      const hasPowerPointExport = actions.some((entry) => entry.tool === 'export_powerpoint');
      if (hasPowerPointExport && actions.length !== 1) throw new Error('PowerPoint file export must be the only action in a proposal.');
      const hasUiAction = actions.some((entry) => uiTools.has(entry.tool));
      if (hasLiveAction && actions.length !== 1) throw new Error('Live-output and broadcast controls must be requested as a single action so they cannot be combined with unrelated changes.');
      if (hasUiAction && actions.some((entry) => !uiTools.has(entry.tool))) throw new Error('Generic ChurchFlow UI controls must be proposed separately from other app actions.');
      if (actions.some((entry) => entry.tool === 'activate_control') && (actions.filter((entry) => entry.tool === 'activate_control').length !== 1 || actions[actions.length - 1].tool !== 'activate_control')) throw new Error('A button activation must be the final step, after any requested form fields are filled.');
      const rollback = { data: JSON.parse(JSON.stringify(data)), selected, slideIndex, liveItem: liveItem ? JSON.parse(JSON.stringify(liveItem)) : null, liveIndex, liveBlank, liveCleared };
      const uiFieldRollback = actions.filter((entry) => entry.tool === 'set_control_value').map((entry) => { const field = document.getElementById(String(entry.fieldId || '')); return field ? { id: field.id, value: field.value, checked: field.checked } : null; }).filter(Boolean);
      previous = hasLiveAction || hasUiAction || actions.some((entry) => entry.tool === 'export_powerpoint') ? null : { data: rollback.data };
      const results = [];
      try {
        for (const action of actions) {
          if (action.tool === 'create_slides' || action.tool === 'edit_slides') {
            const editing = action.tool === 'edit_slides';
            const existing = editing ? findItem(action.query) : null;
            if (editing && existing.type !== 'slide') throw new Error('Only an existing announcement slide deck can be edited by AI Slide Designer.');
            const title = String(action.title || (editing ? existing.title : '')).trim().slice(0, 100);
            if (!title || !Array.isArray(action.slides) || !action.slides.length || action.slides.length > 12) throw new Error('A deck needs a title and 1–12 slides.');
            const pages = action.slides.map((slide) => {
              const heading = String(slide?.title || '').trim().slice(0, 100);
              const body = String(slide?.body || '').trim().slice(0, 700);
              if (!heading || !body) throw new Error('Each slide needs a title and text.');
              return heading + '\n' + body;
            });
            if (editing) {
              existing.title = title; existing.body = pages.join('\n---\n'); selected = existing.id;
              results.push('Updated "' + title + '" with ' + pages.length + ' editable slides.');
            } else {
              const created = { id: crypto.randomUUID(), type: 'slide', title, body: pages.join('\n---\n') };
              data.items.push(created);
              if (action.addToService === true) data.service.push(created.id);
              selected = created.id;
              results.push('Created "' + title + '" with ' + pages.length + ' editable slides.');
            }
            slideIndex = 0;
          } else if (action.tool === 'export_powerpoint') {
            if (!Object.keys(action).every((key) => ['tool', 'title', 'slides', 'design'].includes(key))) throw new Error('The PowerPoint export proposal contains unsupported fields.');
            if (action.design !== undefined && (!action.design || typeof action.design !== 'object' || Array.isArray(action.design) || Object.keys(action.design).some((key) => key !== 'theme') || (action.design.theme !== undefined && !['midnight', 'light', 'royal', 'warm', 'forest'].includes(action.design.theme)))) throw new Error('The PowerPoint design theme is not supported.');
            const title = String(action.title || '').trim().slice(0, 100);
            const slides = action.slides;
            if (!title || !Array.isArray(slides) || slides.length < 1 || slides.length > 12) throw new Error('A PowerPoint presentation needs a title and 1–12 content slides.');
            if (slides.some((slide) => !slide || typeof slide.title !== 'string' || !slide.title.trim() || slide.title.length > 100 || typeof slide.body !== 'string' || !slide.body.trim() || slide.body.length > 700)) throw new Error('Every PowerPoint slide needs a title and original body text within the supported limits.');
            if (typeof window.churchflowDesktop?.exportPowerPoint !== 'function') throw new Error('PowerPoint file export is available in the installed ChurchFlow desktop app.');
            const saved = await window.churchflowDesktop.exportPowerPoint({ title, slides, design: action.design });
            if (!saved?.saved) throw new Error('PowerPoint export was cancelled. No file was saved.');
            results.push('Saved editable PowerPoint file "' + String(saved.fileName || title + '.pptx').slice(0, 120) + '" with ' + String(saved.slideCount || slides.length + 1) + ' slides.');
          } else if (action.tool === 'create_song') {
            const title = String(action.title || '').trim().slice(0, 100);
            const body = String(action.body || '').trim().slice(0, 10000);
            if (!title || !body) throw new Error('A song needs a title and original text.');
            const created = { id: crypto.randomUUID(), type: 'song', title, body };
            data.items.push(created);
            if (action.addToService === true) data.service.push(created.id);
            selected = created.id; slideIndex = 0;
            results.push('Created original song item "' + title + '".');
          } else if (action.tool === 'edit_song') {
            const existing = findItem(action.query);
            if (existing.type !== 'song') throw new Error('Only a song library item can be edited with this action.');
            const title = String(action.title || existing.title).trim().slice(0, 100);
            const body = String(action.body || '').trim().slice(0, 10000);
            if (!title || !body) throw new Error('An edited song needs a title and text.');
            existing.title = title; existing.body = body; selected = existing.id; slideIndex = 0;
            results.push('Updated song item "' + title + '".');
          } else if (action.tool === 'delete_library_item') {
            const existing = findItem(action.query);
            if (!['song', 'slide'].includes(existing.type)) throw new Error('AI deletion is limited to song and announcement items; media and imported presentations require their dedicated management tools.');
            if (liveItem?.id === existing.id) throw new Error('The selected item is currently live. Take it off air before deleting it.');
            if (!window.confirm('Permanently delete "' + existing.title + '" from the local library and remove it from the service? This can be undone only until another presentation change is saved.')) throw new Error('Deletion cancelled. No library item was deleted.');
            data.items = data.items.filter((entry) => entry.id !== existing.id);
            data.service = data.service.filter((id) => id !== existing.id);
            if (selected === existing.id) { selected = null; slideIndex = 0; }
            results.push('Deleted "' + existing.title + '" from the local library and service.');
          } else if (action.tool === 'navigate_library') {
            if (!['songs', 'presentations', 'online'].includes(action.tab)) throw new Error('Choose Songs, PowerPoint or Online lyrics.');
            tab = action.tab;
            searchOpen = tab === 'online';
            clearTimeout(onlineSearchTimer); onlineSearchRequest += 1;
            document.querySelectorAll('.tab').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
            renderLibrary();
            results.push('Opened the ' + (tab === 'songs' ? 'Songs' : tab === 'presentations' ? 'PowerPoint' : 'Online lyrics') + ' library tab.');
          } else if (action.tool === 'search_online_lyrics') {
            const query = String(action.query || '').trim();
            if (query.length < 2 || query.length > 100) throw new Error('Enter a song title, artist or short lyric fragment between 2 and 100 characters.');
            tab = 'online'; searchOpen = true; clearTimeout(onlineSearchTimer); onlineSearchRequest += 1;
            document.querySelectorAll('.tab').forEach((button) => button.classList.toggle('active', button.dataset.tab === 'online'));
            $('#search').value = query; showMyLyricsLibrary = false; render();
            await searchOnline(query);
            const statusText = String($('#onlineStatus')?.textContent || '');
            results.push('Online lyrics search finished for "' + query + '". ' + statusText.slice(0, 240));
          } else if (action.tool === 'check_for_updates') {
            if (typeof window.churchflowDesktop?.checkForUpdates !== 'function') throw new Error('The ChurchFlow update service is unavailable in this build.');
            const update = await window.churchflowDesktop.checkForUpdates();
            const state = String(update?.status || 'unknown');
            if (state === 'available') results.push('An update is available: version ' + String(update.version || 'unknown') + '. Open ChurchFlow update controls to review and install it.');
            else if (state === 'current') results.push('ChurchFlow is up to date' + (update.version ? ' (version ' + update.version + ')' : '') + '.');
            else if (state === 'development') results.push('Update checks are available in the installed ChurchFlow application.');
            else if (state === 'error') results.push('Update check failed: ' + String(update.message || 'Unknown update error').slice(0, 220));
            else results.push('Update check status: ' + state + '.');
          } else if (action.tool === 'get_app_status') {
            const [version, diagnostics] = await Promise.all([
              window.churchflowDesktop?.getVersion?.(),
              window.churchflowDesktop?.runDiagnostics?.()
            ]);
            results.push('ChurchFlow app status: version ' + String(version || 'unknown') + '; ' + (diagnostics?.packaged ? 'installed desktop build' : 'development build') + '; platform ' + String(diagnostics?.platform || 'unknown') + '; architecture ' + String(diagnostics?.architecture || 'unknown') + '.');
          } else if (action.tool === 'get_capability_report') {
            const grouped = capabilities.reduce((groups, capability) => {
              const category = String(capability.category || 'other');
              (groups[category] ||= []).push(capability.tool);
              return groups;
            }, {});
            const report = Object.entries(grouped).map(([category, tools]) => category + ': ' + tools.join(', ')).join(' | ');
            const notIntegrated = [
              'media-library-management beyond the current live-video playback action',
              'independent output routing and per-display layout management',
              'camera capture configuration and camera-overlay controls',
              'NDI sender/receiver configuration and receiver monitoring controls',
              'RTMP Studio encoder configuration and stream-destination management',
              'remote-controller pairing, operator-session and permission administration',
              'service scheduling and automation configuration',
              'team membership, shared-service and cloud-backup administration',
              'account, subscription, payment and licence administration'
            ];
            results.push('AI Operator capability report for this build (not a guarantee of account entitlement or connected-device availability): ' + report + '. Known feature areas without dedicated typed AI actions: ' + notIntegrated.join('; ') + '. These are not authorised AI actions. Visible controls may still require manual operation; all normal app permissions and confirmations remain in force.');

            const item = findItem(action.query); selected = item.id; slideIndex = 0; results.push('Selected "' + item.title + '".');
          } else if (action.tool === 'add_to_service') {
            const item = findItem(action.query); if (!data.service.includes(item.id)) data.service.push(item.id); results.push('Added "' + item.title + '" to the service.');
          } else if (action.tool === 'remove_from_service') {
            const item = findItem(action.query); if (!data.service.includes(item.id)) throw new Error('That item is not in the service.');
            data.service = data.service.filter((id) => id !== item.id); results.push('Removed "' + item.title + '" from service; library item retained.');
          } else if (action.tool === 'reorder_service') {
            if (!Array.isArray(action.titles) || action.titles.length !== data.service.length || action.titles.length > 100) throw new Error('Reorder must list every current service item exactly once.');
            const ids = action.titles.map((title) => findItem(title).id);
            if (new Set(ids).size !== data.service.length || ids.some((id) => !data.service.includes(id))) throw new Error('Reorder must contain exactly the current service items.');
            data.service = ids; results.push('Reordered the service.');
          } else if (action.tool === 'set_presentation_preferences') {
            const hasTransition = action.transition !== undefined;
            const hasDuration = action.transitionDuration !== undefined;
            const hasLines = action.lyricsLinesPerSlide !== undefined;
            if (!hasTransition && !hasDuration && !hasLines) throw new Error('Specify at least one presentation preference to update.');
            if (hasTransition) {
              if (!['none', 'fade', 'slide-left', 'slide-right', 'zoom'].includes(action.transition)) throw new Error('Choose a supported slide transition.');
              data.transition = action.transition;
              $('#slideTransition').value = action.transition;
            }
            if (hasDuration) {
              const duration = Number(action.transitionDuration);
              if (!Number.isInteger(duration) || duration < 100 || duration > 1200) throw new Error('Transition duration must be between 100 and 1200 milliseconds.');
              data.transitionDuration = duration;
              $('#slideTransitionDuration').value = String(duration);
              $('#slideTransitionDurationValue').textContent = duration + ' ms';
            }
            if (hasLines) {
              const lines = Number(action.lyricsLinesPerSlide);
              if (!Number.isInteger(lines) || lines < 1 || lines > 8) throw new Error('Lyrics per slide must be between 1 and 8.');
              data.lyricsLinesPerSlide = lines;
              $('#lyricsLinesPerSlide').value = String(lines);
              if (current()) slideIndex = Math.min(slideIndex, slides(current()).length - 1);
              if (liveItem) liveIndex = Math.min(liveIndex, slides(liveItem).length - 1);
            }
            results.push('Updated presentation preferences. Changes can be undone.');
          } else if (action.tool === 'go_live') {
            const item = current();
            if (!item) throw new Error('Select a service item before asking ChurchFlow to Go Live.');
            if (!window.confirm('Put "' + String(item.title || 'the selected item').slice(0, 100) + '" on the live audience output now?')) throw new Error('Go Live cancelled. The audience output was not changed.');
            liveItem = JSON.parse(JSON.stringify(item));
            liveIndex = Math.max(0, Math.min(slides(liveItem).length - 1, slideIndex));
            liveBlank = false; liveCleared = false;
            if (liveItem?.type === 'media' && liveItem.mediaType === 'video') { liveItem.paused = false; startBackgroundRefreshLoop(); }
            render(); await sendDisplays();
            results.push('The selected item was sent to the live audience output.');
          } else if (action.tool === 'blackout') {
            if (!liveItem && !liveBlank && !liveCleared) throw new Error('There is no active live presentation to black out.');
            if (!window.confirm('Black out the live audience output now? The presentation will remain loaded.')) throw new Error('Blackout cancelled. The audience output was not changed.');
            await setBlackScreen(true);
            results.push('The live audience output is blacked out.');
          } else if (action.tool === 'clear_interface') {
            if (!window.confirm('Clear the live audience output now? This does not delete the item or advance the service.')) throw new Error('Clear Interface cancelled. The audience output was not changed.');
            await clearAudienceScreen();
            results.push('The live audience output was cleared. The service order and library were not changed.');
          } else if (action.tool === 'next_slide' || action.tool === 'previous_slide') {
            if (!liveItem || liveBlank || liveCleared) throw new Error('Go Live with a presentation item before navigating live slides.');
            await moveLiveSlide(action.tool === 'next_slide' ? 1 : -1);
            results.push(action.tool === 'next_slide' ? 'Advanced the live presentation by one slide.' : 'Moved the live presentation back by one slide.');
          } else if (action.tool === 'inspect_controls') {
            const query = String(action.query || '').trim().toLocaleLowerCase();
            if (query.length < 2 || query.length > 100) throw new Error('Enter at least two characters to search visible ChurchFlow controls.');
            const controls = Array.from(document.querySelectorAll('button[id], input[type="button"][id], input[type="submit"][id]')).filter((element) => !element.disabled && element.getClientRects().length > 0).map((element) => ({ id: element.id, kind: 'button', label: String(element.getAttribute('aria-label') || element.innerText || element.textContent || element.value || element.id).trim().replace(/\s+/g, ' ').slice(0, 100) }));
            const fields = Array.from(document.querySelectorAll('input[id], select[id], textarea[id]')).filter((element) => { const type = String(element.type || '').toLowerCase(); return !element.disabled && !element.readOnly && element.getClientRects().length > 0 && !['password', 'file', 'hidden', 'email'].includes(type) && !isSensitiveOperatorField(element); }).map((element) => ({ id: element.id, kind: 'field', label: String(element.labels?.[0]?.textContent || element.getAttribute('aria-label') || element.placeholder || element.id).trim().replace(/\s+/g, ' ').slice(0, 80), value: element.type === 'checkbox' || element.type === 'radio' ? Boolean(element.checked) : String(element.value || '').slice(0, 100) }));
            const matches = [...controls, ...fields].filter((entry) => (entry.id + ' ' + entry.label).toLocaleLowerCase().includes(query)).slice(0, 20);
            results.push(matches.length ? 'Matching visible ChurchFlow controls: ' + matches.map((entry) => entry.kind + ' ID=' + entry.id + ' label=' + entry.label + (entry.kind === 'field' ? ' value=' + entry.value : '')).join('; ') : 'No visible ChurchFlow controls matched "' + query + '". Open the relevant app panel or dialog and search again.');
          } else if (action.tool === 'activate_control') {
            const controlId = String(action.controlId || '').trim();
            if (!controlId || controlId.length > 100) throw new Error('Choose an exact visible ChurchFlow button ID from the available controls.');
            const control = document.getElementById(controlId);
            if (!control || !control.matches('button, input[type="button"], input[type="submit"]') || control.disabled || control.getClientRects().length === 0) throw new Error('That ChurchFlow button is not currently available. Refresh the app controls list and try again.');
            const label = String(control.getAttribute('aria-label') || control.innerText || control.textContent || control.value || controlId).trim().replace(/\s+/g, ' ').slice(0, 100);
            if (!window.confirm('Allow ChurchFlow AI to activate "' + label + '"? The button will run its normal app permissions and confirmation checks.')) throw new Error('Button activation cancelled.');
            control.click();
            results.push('Activated ChurchFlow control: ' + label + '. The control may open a dialog or continue an app workflow.');
          } else if (action.tool === 'set_control_value') {
            const fieldId = String(action.fieldId || '').trim();
            if (!fieldId || fieldId.length > 100) throw new Error('Choose an exact visible field ID from the available fields.');
            const field = document.getElementById(fieldId);
            const type = String(field?.type || '').toLowerCase();
            if (!field || !field.matches('input, select, textarea') || field.disabled || field.readOnly || field.getClientRects().length === 0 || ['password', 'file', 'hidden', 'email'].includes(type) || isSensitiveOperatorField(field)) throw new Error('That field is unavailable or sensitive and cannot be filled by AI.');
            let proposedValue;
            if (type === 'checkbox' || type === 'radio') {
              if (typeof action.value !== 'boolean') throw new Error('Checkbox and radio values must be true or false.');
              proposedValue = action.value;
            } else {
              if (typeof action.value !== 'string' && typeof action.value !== 'number') throw new Error('Field values must be text or a number.');
              proposedValue = String(action.value);
              if (field.maxLength > 0 && proposedValue.length > field.maxLength) throw new Error('That value exceeds the field length limit.');
              if (field.tagName === 'SELECT' && !Array.from(field.options).some((option) => option.value === proposedValue)) throw new Error('Choose one of the available options for this field.');
            }
            const fieldLabel = String(field.labels?.[0]?.textContent || field.getAttribute('aria-label') || field.placeholder || fieldId).trim().replace(/\s+/g, ' ').slice(0, 80);
            if (!window.confirm('Set the ChurchFlow field "' + fieldLabel + '" to "' + String(proposedValue) + '"? This changes the visible field only; it will not submit the form.')) throw new Error('Field change cancelled.');
            if (type === 'checkbox' || type === 'radio') field.checked = proposedValue;
            else field.value = proposedValue;
            field.dispatchEvent(new Event('input', { bubbles: true })); field.dispatchEvent(new Event('change', { bubbles: true }));
            results.push('Updated the confirmed visible ChurchFlow field "' + fieldLabel + '". No form was submitted.');
          } else if (action.tool === 'media_playback') {
            const operations = new Set(['play', 'pause', 'restart', 'mute', 'unmute', 'loop_on', 'loop_off', 'volume']);
            if (!window.confirm('Apply live video playback control "' + String(action.operation || 'unknown') + '" now? This changes the live audience output.')) throw new Error('Live video playback change cancelled.');
            if (!operations.has(action.operation)) throw new Error('Choose a supported live-video playback operation.');
            if (!liveItem || liveItem.type !== 'media' || liveItem.mediaType !== 'video' || !programMediaVideo) throw new Error('There is no live video with playback controls available.');
            if (action.operation === 'play') { await programMediaVideo.play(); liveItem.paused = false; }
            else if (action.operation === 'pause') { programMediaVideo.pause(); liveItem.paused = true; }
            else if (action.operation === 'restart') { programMediaVideo.currentTime = 0; await programMediaVideo.play(); liveItem.paused = false; }
            else if (action.operation === 'mute') { programMediaVideo.muted = true; liveItem.muted = true; }
            else if (action.operation === 'unmute') { programMediaVideo.muted = false; liveItem.muted = false; }
            else if (action.operation === 'loop_on') { programMediaVideo.loop = true; liveItem.loop = true; }
            else if (action.operation === 'loop_off') { programMediaVideo.loop = false; liveItem.loop = false; }
            else if (action.operation === 'volume') { const volume = Number(action.volume); if (!Number.isFinite(volume) || volume < 0 || volume > 1) throw new Error('Video volume must be between 0 and 1.'); programMediaVideo.volume = volume; liveItem.volume = volume; }
            render(); await sendDisplays();
            results.push('Live video playback updated: ' + action.operation + (action.operation === 'volume' ? ' (' + Math.round(Number(action.volume) * 100) + '% volume)' : '') + '.');
          } else if (action.tool === 'end_presentation') {
            if (!liveItem && !liveBlank && !liveCleared) throw new Error('There is no active presentation to end.');
            if (!window.confirm('End the current presentation and return the audience output to the ready screen? The library and service order will remain unchanged.')) throw new Error('End presentation cancelled.');
            liveItem = null; liveIndex = 0; liveBlank = false; liveCleared = false;
            if (programMediaVideo) programMediaVideo.pause();
            render(); await sendDisplays(); publishWebControllerState();
            results.push('The presentation has ended. The audience output is back at the ready screen; library and service order are unchanged.');
          } else if (action.tool === 'obs_start_stream') {
            if (typeof window.churchflowDesktop?.obsStreamStart !== 'function') throw new Error('OBS streaming controls are unavailable in this build.');
            if (!window.confirm('Start the configured OBS stream now? Confirm that the destination, programme feed and audio are ready.')) throw new Error('OBS stream start cancelled.');
            const state = await window.churchflowDesktop.obsStreamStart();
            if (state?.streamActive !== true) throw new Error('OBS accepted the request but has not confirmed that streaming is active. Check OBS status before reporting success.');
            results.push('OBS confirms that streaming is active.');
          } else if (action.tool === 'obs_stop_stream') {
            if (typeof window.churchflowDesktop?.obsStreamStop !== 'function') throw new Error('OBS streaming controls are unavailable in this build.');
            if (!window.confirm('Stop the active OBS stream now? The audience presentation will remain loaded.')) throw new Error('OBS stream stop cancelled.');
            const state = await window.churchflowDesktop.obsStreamStop();
            if (state?.streamActive === true) throw new Error('OBS still reports an active stream. Check OBS status before reporting success.');
            results.push('OBS confirms that the stream is stopped.');
          } else if (action.tool === 'obs_set_scene') {
            const scene = String(action.scene || '').trim();
            if (!scene || scene.length > 160 || /[<>\x00-\x1f]/.test(scene)) throw new Error('Provide the exact OBS scene name.');
            if (typeof window.churchflowDesktop?.obsSetScene !== 'function') throw new Error('OBS scene controls are unavailable in this build.');
            if (!window.confirm('Switch OBS to the scene "' + scene + '" now?')) throw new Error('OBS scene change cancelled.');
            const state = await window.churchflowDesktop.obsSetScene(scene);
            if (String(state?.currentProgramSceneName || '') !== scene) throw new Error('OBS did not confirm the requested scene.');
            results.push('OBS program scene changed to "' + scene + '".');
          } else if (action.tool === 'open_scripture') {
            const reference = String(action.reference || '').trim();
            if (!reference || reference.length > 120 || /[<>\x00-\x1f]/.test(reference)) throw new Error('Enter a valid Bible reference (up to 120 characters).');
            const dialog = document.getElementById('scriptureDisplayDialog');
            if (!dialog) throw new Error('Scripture Display is unavailable in this ChurchFlow build.');
            if (!dialog.open) dialog.showModal();
            window.dispatchEvent(new CustomEvent('churchflow:operator-scripture-load', { detail: { type: 'scripture', id: '', reference } }));
            results.push('Opened Scripture Display and requested ' + reference + ' using the currently selected Bible version.');
          } else if (action.tool === 'navigate_scripture') {
            if (!['previous', 'next'].includes(action.direction)) throw new Error('Choose previous or next Scripture verse.');
            const dialog = document.getElementById('scriptureDisplayDialog');
            if (!dialog?.open) throw new Error('Open Scripture Display and load a passage before moving between verses.');
            window.dispatchEvent(new CustomEvent('churchflow:operator-scripture-navigation', { detail: { direction: action.direction === 'next' ? 1 : -1 } }));
            results.push('Moved to the ' + action.direction + ' Scripture verse.');
          }
        }
        persist();
        if (actions.some((entry) => entry.tool === 'set_presentation_preferences')) {
          displayWindows.filter((display) => !display.closed && !display.__churchflowTransition).forEach((display) => { display.__churchflowLastTransitionKey = null; });
          sendDisplays().catch(console.warn);
        }
        return { results, undoAvailable: !hasLiveAction && !hasUiAction };
      } catch (error) {
        data = rollback.data; selected = rollback.selected; slideIndex = rollback.slideIndex;
        liveItem = rollback.liveItem; liveIndex = rollback.liveIndex; liveBlank = rollback.liveBlank; liveCleared = rollback.liveCleared;
        uiFieldRollback.forEach((entry) => { const field = document.getElementById(entry.id); if (!field) return; if (field.type === 'checkbox' || field.type === 'radio') field.checked = entry.checked; else field.value = entry.value; field.dispatchEvent(new Event('input', { bubbles: true })); field.dispatchEvent(new Event('change', { bubbles: true })); });
        previous = null; persist();
        if (hasLiveAction) await sendDisplays().catch(() => {});
        throw error;
      }
    },
    undo() {
      if (!previous) return { undone: false };
      data = previous.data;
      previous = null;
      if (selected && !data.items.some((item) => item.id === selected)) selected = null;
      if (current()) slideIndex = Math.min(slideIndex, Math.max(0, slides(current()).length - 1));
      else slideIndex = 0;
      persist();
      displayWindows.filter((display) => !display.closed && !display.__churchflowTransition).forEach((display) => { display.__churchflowLastTransitionKey = null; });
      sendDisplays().catch(console.warn);
      return { undone: true };
    }
  });
})();
