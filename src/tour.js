'use strict';
// "Run a service" tour. It practises on sample songs held in memory: while practiceMode is on,
// app.js neither saves the library nor sends anything to audience displays, NDI or controllers.
(() => {
  const SEEN_KEY = 'churchflow-tour-run-a-service';
  const isNewUser = localStorage.getItem('churchflow-data') === null;
  const $ = (selector) => document.querySelector(selector);
  const practiceItems = [
    { id: 'tour-song-1', type: 'song', title: 'Great Is Thy Faithfulness', body: 'Great is Thy faithfulness, O God my Father\nThere is no shadow of turning with Thee\nThou changest not, Thy compassions, they fail not\nAs Thou hast been, Thou forever wilt be' },
    { id: 'tour-song-2', type: 'song', title: 'How Great Thou Art', body: 'O Lord my God, when I in awesome wonder\nConsider all the worlds Thy hands have made\nThen sings my soul, my Saviour God, to Thee\nHow great Thou art, how great Thou art' },
    { id: 'tour-notice', type: 'slide', title: 'Welcome & Announcements', body: "WELCOME TO WORSHIP\nWe are glad you are here.\n---\nCHURCH ANNOUNCEMENTS\nPlease take note of this week's activities." }
  ];
  const KEY_NAMES = { ArrowRight: '→', ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓' };
  const keyName = (action) => {
    const value = data.shortcuts?.[action];
    return value ? value.split('+').map((part) => KEY_NAMES[part] || (part.length === 1 ? part.toUpperCase() : part)).join(' + ') : '';
  };

  // Each step can set up its own starting point, so Next and Back always work.
  function putSongInService(id) { if (!data.service.includes(id)) data.service.push(id); }
  function ensureSelectedSong() {
    if (current()?.type === 'song') return;
    putSongInService('tour-song-1'); selected = 'tour-song-1'; slideIndex = 0;
  }
  function goOffAir() { liveItem = null; liveIndex = 0; liveBlank = false; liveCleared = false; }
  function goOnAir() {
    ensureSelectedSong();
    slideIndex = 0; liveItem = structuredClone(current()); liveIndex = 0; liveBlank = false; liveCleared = false;
  }

  const steps = [
    { title: "Let's practise a service", next: 'Start',
      text: "You'll use sample songs, and nothing will reach your audience. Your own songs and service stay exactly as they are." },
    { title: 'Your songs live here', targets: ['.search-row', '#libraryList'], interactive: true,
      text: 'Click the search box, find **How Great Thou Art**, and press **＋ Add to service**.',
      prepare() { data.service = data.service.filter((id) => id !== 'tour-song-2'); },
      done: () => data.service.includes('tour-song-2') },
    { title: 'Adding a new song', targets: ['#addSong'],
      text: 'When you want to add your own, press **＋**, type the title, paste the words and press **Save to library**. ChurchFlow makes the slides for you, and the song also joins your service.' },
    { title: "Don't have the words?", targets: ['.tab[data-tab="online"]'],
      text: 'In **Online lyrics** you can search by title or artist, open a result and press **Add to service**. You need internet for this. Check the words, and that your church may display them.' },
    { title: 'Put the service in order', targets: ['.service-order-panel'], interactive: true,
      text: 'Drag an item, or use its **↑** and **↓** buttons. The **×** takes a song out of this service but keeps it in your library. Try it, then press **Next**.' },
    { title: 'Click a song to get it ready', targets: ['.service-order-panel'], interactive: true,
      text: "Its slides appear in the middle. Choosing an item doesn't change what the audience sees.",
      prepare() { goOffAir(); selected = null; slideIndex = 0; if (!data.service.some((id) => itemById(id)?.type === 'song')) putSongInService('tour-song-1'); },
      done: () => current()?.type === 'song' },
    { title: 'Click a slide to show it', targets: ['#songSlideStrip'], interactive: true,
      text: 'It goes to the audience straight away. The slide on screen is marked **LIVE NOW**.',
      prepare() { goOffAir(); ensureSelectedSong(); },
      done: () => Boolean(liveItem) },
    { title: 'Move through the song', targets: ['#songSlideStrip'], interactive: true,
      text: () => `Press **${keyName('next') || 'the space bar'}**${keyName('next') ? ' or the **space bar**' : ''} for the next slide${keyName('previous') ? `, and **${keyName('previous')}** to go back` : ''}. These keys always move whatever is live.`,
      prepare: goOnAir,
      done: () => liveIndex > 0 },
    { title: 'Move to the next item', targets: ['.service-order-panel', '#goLive'], interactive: true,
      text: 'Click another item in the service, then press **Go live**. Until you do, the last item stays on screen.',
      prepare() { goOnAir(); if (data.service.length < 2) { putSongInService('tour-song-1'); putSongInService('tour-song-2'); } this.from = liveItem.id; },
      done() { return Boolean(liveItem) && liveItem.id !== this.from; } },
    { title: 'Hide the screen', targets: ['#blackout', '#songSlideStrip'], interactive: true,
      text: () => `Need a pause? Press **Black screen**${keyName('blackout') ? `, or **${keyName('blackout')}** on your keyboard` : ''}. To come back, click the slide you want. Try both.`,
      prepare() { goOnAir(); this.hidden = false; },
      done() { if (liveBlank) this.hidden = true; return this.hidden && !liveBlank; } },
    { title: 'For the real service', targets: ['#openDisplay'],
      text: 'Connect your projector or second screen and set Windows to **Extend**. Then press **Open display**. It fills the second screen and shows whatever is live.',
      prepare: goOffAir },
    { title: "You're ready", targets: ['#newService'], next: 'Finish',
      text: 'Press **＋ New service** to plan your own. It keeps your songs but empties the service order, and Standard can’t restore the old one. To see this tour again, press **?** at the top.' }
  ];
  const itemById = (id) => data.items.find((item) => item.id === id);

  let index = -1, saved = null, overlay = null, card = null, rings = [], armed = false, advanceTimer = null, watchTimer = null;

  function practiceBlocker() {
    displayWindows = displayWindows.filter((display) => !display.closed);
    if (displayWindows.length) return 'Close the audience screen first, so your practice stays private.';
    if (ndiActive) return 'Stop NDI output first, so your practice stays private.';
    if (!$('#inlineSongEditor').hidden) return 'Save or cancel the song you are editing first.';
    try {
      if (JSON.parse(localStorage.getItem('churchflow-service-timer-runtime-v1') || '{}')?.serviceId) return 'Reset the service timer first, so the tour does not interrupt it.';
    } catch { /* an unreadable timer cannot be running */ }
    return '';
  }

  function setTab(name) {
    tab = name;
    document.querySelectorAll('.tab').forEach((button) => button.classList.toggle('active', button.dataset.tab === name));
  }
  function beginPractice() {
    saved = { data, selected, slideIndex, liveIndex, liveItem, liveBlank, liveCleared, tab, search: $('#search').value, scroll: scrollY };
    practiceMode = true;
    $('#newService').disabled = true;
    data = { ...structuredClone(data), items: structuredClone(practiceItems), service: ['tour-song-1', 'tour-notice'], outputMode: 'full', lyricsLinesPerSlide: 2, background: null, backgroundSchedule: [] };
    selected = null; slideIndex = 0; searchOpen = false; $('#search').value = '';
    goOffAir(); setTab('songs'); render();
  }
  function endPractice() {
    if (!saved) return;
    ({ data, selected, slideIndex, liveIndex, liveItem, liveBlank, liveCleared } = saved);
    searchOpen = false; $('#search').value = saved.search; setTab(saved.tab);
    const { scroll } = saved;
    saved = null; practiceMode = false;
    $('#newService').disabled = false;
    render();
    scrollTo(0, scroll);
  }

  function writeText(node, text) {
    node.replaceChildren(...text.split('**').map((part, position) => {
      if (position % 2 === 0) return document.createTextNode(part);
      const strong = document.createElement('strong'); strong.textContent = part; return strong;
    }));
  }
  function build() {
    overlay = document.createElement('div'); overlay.className = 'tour-overlay';
    card = document.createElement('section'); card.className = 'tour-card'; card.tabIndex = -1;
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-labelledby', 'tourTitle'); card.setAttribute('aria-describedby', 'tourText');
    card.innerHTML = '<div class="tour-progress" id="tourProgress"></div><h2 id="tourTitle"></h2><p id="tourText"></p><div class="tour-status" id="tourStatus" role="status"></div>'
      + '<div class="tour-actions"><button id="tourSkip" class="tour-skip" type="button">Skip tour</button><button id="tourBack" class="btn btn-subtle" type="button">Back</button><button id="tourNext" class="btn btn-primary" type="button">Next</button></div>';
    document.body.append(overlay, card);
    $('#tourSkip').addEventListener('click', stop);
    $('#tourBack').addEventListener('click', () => show(index - 1));
    $('#tourNext').addEventListener('click', () => (index === steps.length - 1 ? stop() : show(index + 1)));
    // Space and Enter on these buttons must press them, not move the practice slide.
    card.addEventListener('keydown', (event) => { if (event.target.closest('button')) event.stopPropagation(); });
  }

  function visibleRects(step) {
    return (step.targets || []).map((selector) => $(selector)).filter((node) => node && node.getClientRects().length)
      .map((node) => { const box = node.getBoundingClientRect(); return { left: box.left - 6, top: box.top - 6, right: box.right + 6, bottom: box.bottom + 6 }; });
  }
  function placeCard(rects) {
    const width = card.offsetWidth, height = card.offsetHeight, gap = 16;
    const maxLeft = innerWidth - width - gap, maxTop = innerHeight - height - gap;
    const fit = (left, top) => ({ left: Math.max(gap, Math.min(maxLeft, left)), top: Math.max(gap, Math.min(maxTop, top)) });
    let place = fit((innerWidth - width) / 2, (innerHeight - height) / 2);
    if (rects.length) {
      const options = rects.flatMap((rect) => [
        fit(rect.right + gap, rect.top), fit(rect.left - width - gap, rect.top), fit(rect.left, rect.bottom + gap), fit(rect.left, rect.top - height - gap)
      ]).concat(place, fit(innerWidth, innerHeight));
      const covered = ({ left, top }) => rects.reduce((sum, rect) => sum
        + Math.max(0, Math.min(left + width, rect.right) - Math.max(left, rect.left)) * Math.max(0, Math.min(top + height, rect.bottom) - Math.max(top, rect.top)), 0);
      place = options.reduce((best, option) => (covered(option) < covered(best) ? option : best));
    }
    card.style.left = place.left + 'px'; card.style.top = place.top + 'px';
  }
  let lastLayout = '';
  function layout() {
    const rects = visibleRects(steps[index]);
    const key = JSON.stringify([index, innerWidth, innerHeight, card.offsetHeight, rects]);
    if (key === lastLayout) return;
    lastLayout = key;
    // Cutting holes in the overlay also lets clicks through to the highlighted controls.
    const holes = rects.map((rect) => `M${rect.left} ${rect.top}H${rect.right}V${rect.bottom}H${rect.left}Z`).join('');
    overlay.style.clipPath = `path(evenodd, "M0 0H${innerWidth}V${innerHeight}H0Z${holes}")`;
    rings.forEach((ring) => ring.remove());
    rings = rects.map((rect) => {
      const ring = document.createElement('div'); ring.className = 'tour-ring';
      Object.assign(ring.style, { left: rect.left + 'px', top: rect.top + 'px', width: rect.right - rect.left + 'px', height: rect.bottom - rect.top + 'px' });
      document.body.append(ring); return ring;
    });
    placeCard(rects);
  }
  function watch() {
    if (index < 0) return;
    layout();
    const step = steps[index];
    if (armed && !advanceTimer && step.done()) {
      $('#tourStatus').textContent = '✓ Well done';
      advanceTimer = setTimeout(() => show(index + 1), 1100);
    }
  }
  function setReachable(step) {
    document.querySelectorAll('.topbar, .workspace > .panel').forEach((area) => {
      area.inert = !(step.interactive && step.targets.some((selector) => area.querySelector(selector)));
    });
  }
  // In small windows the live controls sit below the fold, so bring every target into view.
  function reveal(step) {
    scrollTo(0, 0);
    const boxes = visibleRects(step);
    if (!boxes.length) return;
    const bottom = Math.max(...boxes.map((box) => box.bottom)) + 12;
    if (bottom > innerHeight) scrollTo(0, bottom - innerHeight);
  }
  function show(nextIndex) {
    clearTimeout(advanceTimer); advanceTimer = null;
    index = nextIndex;
    const step = steps[index];
    searchOpen = false;
    step.prepare?.();
    render();
    $('#tourProgress').textContent = `Step ${index + 1} of ${steps.length}`;
    $('#tourTitle').textContent = step.title;
    writeText($('#tourText'), typeof step.text === 'function' ? step.text() : step.text);
    $('#tourStatus').textContent = '';
    $('#tourBack').hidden = index === 0;
    $('#tourNext').textContent = step.next || 'Next';
    setReachable(step);
    $('#tourSkip').hidden = index === steps.length - 1;
    armed = Boolean(step.done) && !step.done();
    reveal(step);
    layout();
    card.focus({ preventScroll: true });
  }

  function start() {
    if (index >= 0) return;
    const blocker = practiceBlocker();
    if (blocker) { openHelp(blocker); return; }
    if (help.open) help.close();
    beginPractice(); build();
    watchTimer = setInterval(watch, 150);
    show(0);
  }
  function stop() {
    if (index < 0) return;
    clearInterval(watchTimer); clearTimeout(advanceTimer); advanceTimer = null;
    index = -1; armed = false; lastLayout = '';
    [overlay, card, ...rings].forEach((node) => node?.remove()); rings = [];
    document.querySelectorAll('.topbar, .workspace > .panel').forEach((area) => { area.inert = false; });
    endPractice();
    localStorage.setItem(SEEN_KEY, new Date().toISOString());
    helpButton.focus();
  }
  // Escape leaves the tour. Otherwise it is ChurchFlow's Clear interface shortcut.
  window.addEventListener('keydown', (event) => {
    if (index < 0 || event.key !== 'Escape' || event.target.id === 'search' || $('dialog[open]')) return;
    event.preventDefault(); event.stopImmediatePropagation(); stop();
  }, true);

  const quickHelp = [
    ['The wrong slide is showing', 'Click the correct slide. It replaces the wrong one straight away.'],
    ["The next song won't appear", 'Click it in the service order, then press **Go live**.'],
    ['The arrow keys move the old song', 'The old song is still live. Click the new one, then press **Go live**.'],
    ['The slides have disappeared from the middle', '**Clear interface** was pressed. Press **Go live** to bring them back, then click the slide you want.'],
    ['The audience display opened on your own screen', 'Windows found only one screen. Check the cable and set Windows to **Extend**. Click that display and press **Alt + F4** to close it, then press **Open display** again.']
  ];
  const help = document.createElement('dialog');
  help.id = 'tourHelpDialog'; help.className = 'tour-help-dialog'; help.setAttribute('aria-labelledby', 'tourHelpTitle');
  help.innerHTML = '<div class="dialog-head"><h2 id="tourHelpTitle">Quick help</h2><button id="tourHelpClose" class="icon-btn" type="button" aria-label="Close help">×</button></div><dl></dl>'
    + '<p class="tour-help-message" role="alert" hidden></p><button id="tourReplay" class="btn btn-primary" type="button">Take the tour</button>';
  quickHelp.forEach(([problem, answer]) => {
    const term = document.createElement('dt'); term.textContent = problem;
    const detail = document.createElement('dd'); writeText(detail, answer);
    help.querySelector('dl').append(term, detail);
  });
  document.body.append(help);
  function openHelp(message = '') {
    const note = help.querySelector('.tour-help-message');
    note.textContent = message; note.hidden = !message;
    if (!help.open) help.showModal();
  }
  const helpButton = document.createElement('button');
  helpButton.id = 'openTourHelp'; helpButton.className = 'icon-btn'; helpButton.type = 'button'; helpButton.textContent = '?';
  helpButton.title = 'Help and tour'; helpButton.setAttribute('aria-label', 'Help and tour');
  $('.top-actions').insertBefore(helpButton, $('#themeToggle'));
  helpButton.addEventListener('click', () => openHelp());
  $('#tourHelpClose').addEventListener('click', () => help.close());
  $('#tourReplay').addEventListener('click', start);

  // Offer the tour once, on a computer where ChurchFlow has never saved anything.
  if (isNewUser && !localStorage.getItem(SEEN_KEY)) {
    const offer = setInterval(() => {
      if (document.getElementById('splashScreen') || $('dialog[open]')) return;
      clearInterval(offer);
      if (!practiceBlocker()) start();
    }, 400);
  }
  window.churchflowTour = Object.freeze({ start, stop, isRunning: () => index >= 0 });
})();
