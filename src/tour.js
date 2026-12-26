'use strict';
// Two guided tours.
// "Run a service" practises on sample songs held in memory: while practiceMode is on, app.js neither
// saves the library nor sends anything to audience displays, NDI or controllers.
// "Set up your church" works on the real settings. It only points and explains; the person makes every change.
(() => {
  const SEEN_KEY = 'churchflow-tour-run-a-service';
  const ACCOUNT_PAGE = 'https://fmddars.github.io/CHURCHFLOW/account.html';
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

  const serviceSteps = [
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
    { title: 'Hide the screen', targets: ['#blackout'], interactive: true,
      text: () => `Need a pause? Press **Black screen**${keyName('blackout') ? `, or **${keyName('blackout')}** on your keyboard` : ''}. Press it again to bring back the same slide. Try both.`,
      prepare() { goOnAir(); this.hidden = false; },
      done() { if (liveBlank) this.hidden = true; return this.hidden && !liveBlank; } },
    { title: 'For the real service', targets: ['#openDisplay'],
      text: 'Connect your projector or second screen and set Windows to **Extend**. Then press **Open display**. It fills the second screen and shows whatever is live.',
      prepare: goOffAir },
    { title: "You're ready", targets: ['#newService'], next: 'Finish',
      text: 'Press **＋ New service** to plan your own. It keeps your songs but empties the service order, and Standard can’t restore the old one. To see this tour again, press **?** at the top.' }
  ];

  const proIsActive = () => !$('#openProHub').hidden;
  const controllerIsOn = () => !$('#disableWebController').hidden;
  const settingsCard = (control) => `#settingsDialog .output-card:has(${control})`;
  // A Pro tool opens in its own window, named after the panel it shows.
  const proTool = (panel) => ({ dialog: '#proFeatureDialog-' + panel.toLowerCase(), targets: [`.pro-feature-dialog-content #${panel}`], interactive: true,
    open: () => $(`[data-pro-target="#${panel}"]`).click(), skip: () => !proIsActive() });
  const settingsStep = (control) => ({ dialog: '#settingsDialog', targets: [settingsCard(control)], interactive: true, open: () => openSettingsAt(control) });
  function openSettingsAt(control) {
    if (!settingsDialog.open) openSettingsDialog();
    const section = $(control).closest('.settings-section');
    settingsSections.forEach((other) => { other.open = other === section; });
  }

  const setupSteps = [
    { part: 'Free setup', title: "Let's set up your church", next: 'Start',
      text: 'These are your real settings, and nothing changes unless you change it. You can stop at any time and come back.' },
    { part: 'Free setup', title: 'Choose how your lyrics look', ...settingsStep('#lyricsLinesPerSlide'),
      text: 'Set the font, size and colour, and how many lines go on each slide. One style is used for every song, so you only do this once.' },
    { part: 'Free setup', title: "Add a background if you'd like one", ...settingsStep('#chooseBackground'),
      text: 'Press **＋ Upload default background** and choose an image or video. It sits behind full-screen lyrics.' },
    { part: 'Free setup', title: 'Bring in your presentations', targets: ['#importPowerPointLibrary'], interactive: true,
      text: 'Import a PowerPoint or PDF here. To add songs, use **＋** beside Library.',
      prepare() { if (tab !== 'songs') setTab('songs'); } },
    { part: 'Free setup', title: 'Check your screen before Sunday', targets: ['#openDisplay', '.service-order-panel', '#songSlideStrip'], interactive: true,
      text: 'Connect the projector, set Windows to **Extend**, then press **Open display**. Click a song, then click one of its slides, and look from the back row.' },
    { part: 'Free setup', title: 'Run slides from a phone', ...settingsStep('#enableWebController'),
      text: "Press **Enable Wi-Fi controller**. The phone and this computer must use the same router. You don't need internet.",
      done: controllerIsOn },
    { part: 'Free setup', title: 'Connect the phone', ...settingsStep('#enableWebController'), targets: ['#controllerPairingPanel', '#controllerSessionsList'],
      text: () => (controllerIsOn()
        ? "Scan this with the phone's camera. Type your name on the phone and press **Connect**. Anyone with this code can run your slides, so share it only with your team."
        : 'Phone control is off, so there is no code to scan yet. Press **Back** to turn it on, or **Next** to carry on without it.'),
      done: () => $('#controllerSessionRows').childElementCount > 0 },
    { part: 'Free setup', title: "You're ready for a service", next: 'See Pro setup', skipLabel: 'Finish',
      text: 'Everything so far is free. ChurchFlow Pro adds team accounts, separate phone roles, branding and online backup.' },
    { part: 'Pro setup', title: 'Sign in to your account', targets: ['#brandLoginButton'], interactive: true,
      text: () => (proIsActive() ? 'You are signed in, and Pro is active on this computer.'
        : 'Press **Sign in** and use the email and password from the ChurchFlow website. If you see **Activate this computer**, press it. Then close that window to carry on.'),
      done: proIsActive },
    { part: 'Pro setup', title: 'Give your church a team', link: { label: 'Open your account page', url: ACCOUNT_PAGE },
      text: "On your account page, find **Church team**, type your church's name and press **Create church team**. The person who pays for Pro does this." },
    { part: 'Pro setup', title: 'Invite each person by email', link: { label: 'Open your account page', url: ACCOUNT_PAGE },
      text: 'Under **Church team**, choose Operator, Pastor or Administrator, then press **Create invitation link**. It lasts 7 days and works only for that email address.' },
    // Role codes exist only while the controller is running, and only if Pro was active when it started.
    { part: 'Pro setup', title: 'Give each phone its own role', ...proTool('controllerRoleCodes'),
      prepare() { this.noCodes = $('#controllerRoleCodes').hidden; },
      get dialog() { return this.noCodes ? '#settingsDialog' : '#proFeatureDialog-controllerrolecodes'; },
      get targets() { return this.noCodes ? [settingsCard('#enableWebController')] : ['.pro-feature-dialog-content #controllerRoleCodes']; },
      open() { if (this.noCodes) openSettingsAt('#enableWebController'); else $('[data-pro-target="#controllerRoleCodes"]').click(); },
      text() {
        if (!this.noCodes) return "Each role has its own code. Pastor mode can move slides and black the screen, but can't edit songs or clear. Monitor only can just watch. Find this later in **✦ Pro Studio**, under **Operator roles**.";
        return (controllerIsOn() ? 'Press **Disable controller**, then **Enable Wi-Fi controller**' : 'Press **Enable Wi-Fi controller**')
          + ' to get a code for each role. You will then find the codes in **✦ Pro Studio**, under **Operator roles**.';
      } },
    { part: 'Pro setup', title: 'Add your name, colour and logo', ...proTool('churchBrandingPanel'),
      text: 'They appear on announcement slides only. Song lyrics stay clean. Find this later in **✦ Pro Studio**, under **Church branding**.' },
    { part: 'Pro setup', title: 'Keep a safe copy', ...proTool('cloudBackupTools'),
      text: 'Choose a passphrase of at least 12 characters, write it down somewhere safe, then press **Back up now**. You need the same passphrase to restore on another computer.' },
    { part: 'Pro setup', title: () => (proIsActive() ? 'Your church is set up' : "That's all for now"), targets: ['#openTourHelp'], next: 'Finish',
      text: () => (proIsActive() ? 'Next, take **Run a service** with your operators. You can replay both tours from here.'
        : 'Phone roles, branding and backup need Pro active on this computer. Once it is, take this tour again from here.') }
  ];
  const itemById = (id) => data.items.find((item) => item.id === id);

  const tours = {
    service: { steps: serviceSteps, begin: beginPractice, end: endPractice, reason: 'so your practice stays private' },
    // ＋ New service would empty the real service order. Slide shortcuts pressed on the tour card must not move a slide that is really live.
    setup: { steps: setupSteps, begin() { $('#newService').disabled = true; }, end() { $('#newService').disabled = false; }, reason: 'so your changes do not appear during a service', holdKeys: true }
  };
  let tour = null, steps = [], layer = null, host = null;
  let index = -1, saved = null, overlay = null, card = null, rings = [], armed = false, advanceTimer = null, watchTimer = null;

  function startBlocker(reason) {
    displayWindows = displayWindows.filter((display) => !display.closed);
    if (displayWindows.length) return `Close the audience screen first, ${reason}.`;
    if (ndiActive) return `Stop NDI output first, ${reason}.`;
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
    // A popover sits above ChurchFlow's own dialogs, and is measured from the window rather than the dialog.
    layer = document.createElement('div'); layer.className = 'tour-layer'; layer.popover = 'manual';
    overlay = document.createElement('div'); overlay.className = 'tour-overlay';
    card = document.createElement('section'); card.className = 'tour-card'; card.tabIndex = -1;
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-labelledby', 'tourTitle'); card.setAttribute('aria-describedby', 'tourText');
    card.innerHTML = '<div class="tour-progress" id="tourProgress"></div><h2 id="tourTitle"></h2><p id="tourText"></p><div class="tour-status" id="tourStatus" role="status"></div><button id="tourLink" class="btn btn-subtle full" type="button" hidden></button>'
      + '<div class="tour-actions"><button id="tourSkip" class="tour-skip" type="button">Skip tour</button><button id="tourBack" class="btn btn-subtle" type="button">Back</button><button id="tourNext" class="btn btn-primary" type="button">Next</button></div>';
    layer.append(overlay, card);
    moveLayer(document.body);
    $('#tourLink').addEventListener('click', () => window.open(steps[index].link.url, '_blank', 'noopener'));
    $('#tourSkip').addEventListener('click', stop);
    $('#tourBack').addEventListener('click', () => show(following(-1)));
    $('#tourNext').addEventListener('click', () => (index === steps.length - 1 ? stop() : show(following(1))));
    // Space and Enter on these buttons must press them, not move the practice slide.
    card.addEventListener('keydown', (event) => { if (tour.holdKeys || event.target.closest('button')) event.stopPropagation(); });
  }

  function moveLayer(next) {
    host?.classList.remove('tour-beside');
    host = next;
    if (next !== document.body) next.classList.add('tour-beside');
    next.append(layer); layer.showPopover();
  }
  // The dialog a step describes may open a moment later, or be closed by ChurchFlow itself.
  function followDialog(step) {
    const dialog = step.dialog && $(step.dialog + '[open]');
    const next = dialog || document.body;
    if (next === host && layer.matches(':popover-open')) return;
    const previous = host;
    moveLayer(next);
    if (previous !== document.body && previous !== next && previous.open) previous.close();
    setReachable(step); reveal(step); lastLayout = '';
    card.focus({ preventScroll: true });
  }

  function visibleRects(step) {
    let limit = null;
    if (host !== document.body) {
      const frame = host.getBoundingClientRect(), head = host.querySelector('.dialog-head').getBoundingClientRect();
      limit = { left: frame.left, right: frame.right, top: Math.max(frame.top, head.bottom), bottom: frame.bottom };
    }
    return (step.targets || []).map((selector) => $(selector)).filter((node) => node && node.getClientRects().length)
      .map((node) => { const box = node.getBoundingClientRect(); return { left: box.left - 6, top: box.top - 6, right: box.right + 6, bottom: box.bottom + 6 }; })
      .map((box) => (limit ? { left: Math.max(box.left, limit.left), right: Math.min(box.right, limit.right), top: Math.max(box.top, limit.top), bottom: Math.min(box.bottom, limit.bottom) } : box))
      .filter((box) => box.right > box.left && box.bottom > box.top);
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
      layer.append(ring); return ring;
    });
    placeCard(rects);
  }
  function watch() {
    if (index < 0) return;
    const step = steps[index];
    followDialog(step);
    layout();
    // Wait while another window, such as sign-in, is open on top of the tour.
    if ([...document.querySelectorAll('dialog[open]')].some((dialog) => dialog !== host)) return;
    if (armed && !advanceTimer && step.done()) {
      $('#tourStatus').textContent = '✓ Well done';
      advanceTimer = setTimeout(() => show(following(1)), 1100);
    }
  }
  function following(direction) {
    let next = index + direction;
    while (steps[next].skip?.()) next += direction;
    return next;
  }
  function progressText(step) {
    if (!step.part) return `Step ${index + 1} of ${steps.length}`;
    const part = steps.filter((other) => other.part === step.part && (other === step || !other.skip?.()));
    return `${step.part}: ${part.indexOf(step) + 1} of ${part.length}`;
  }
  function setReachable(step) {
    document.querySelectorAll('.topbar, .workspace > .panel').forEach((area) => {
      area.inert = !(step.interactive && step.targets.some((selector) => area.querySelector(selector)));
    });
    // Inside a dialog, leave only the highlighted part usable.
    document.querySelectorAll('[data-tour-inert]').forEach((node) => { node.inert = false; delete node.dataset.tourInert; });
    if (host === document.body) return;
    host.querySelectorAll(':scope > :not(.tour-layer)').forEach((node) => {
      if ((step.targets || []).some((selector) => node.contains($(selector)))) return;
      node.inert = true; node.dataset.tourInert = '';
    });
  }
  // In small windows the live controls sit below the fold, so bring every target into view.
  function reveal(step) {
    if (host !== document.body) {
      const target = $(step.targets[0]);
      if (target?.getClientRects().length) host.scrollTop += target.getBoundingClientRect().top - host.querySelector('.dialog-head').getBoundingClientRect().bottom - 16;
      return;
    }
    scrollTo(0, 0);
    const boxes = visibleRects(step);
    if (!boxes.length) return;
    const bottom = Math.max(...boxes.map((box) => box.bottom)) + 12;
    // Never scroll the first target away to reach a later one.
    if (bottom > innerHeight) scrollTo(0, Math.min(bottom - innerHeight, Math.max(0, boxes[0].top - 12)));
  }
  function show(nextIndex) {
    clearTimeout(advanceTimer); advanceTimer = null;
    index = nextIndex;
    const step = steps[index];
    searchOpen = false;
    step.prepare?.();
    render();
    if (step.dialog && !$(step.dialog + '[open]')) { leaveDialog(); step.open(); } else step.open?.();
    $('#tourProgress').textContent = progressText(step);
    $('#tourTitle').textContent = typeof step.title === 'function' ? step.title() : step.title;
    writeText($('#tourText'), typeof step.text === 'function' ? step.text() : step.text);
    $('#tourStatus').textContent = '';
    $('#tourBack').hidden = index === 0;
    $('#tourNext').textContent = step.next || 'Next';
    $('#tourLink').hidden = !step.link; $('#tourLink').textContent = step.link?.label || '';
    $('#tourSkip').textContent = step.skipLabel || 'Skip tour';
    $('#tourSkip').hidden = index === steps.length - 1;
    followDialog(step);
    setReachable(step);
    armed = Boolean(step.done) && !step.done();
    reveal(step);
    layout();
    card.focus({ preventScroll: true });
  }

  function leaveDialog() {
    if (host === document.body) return;
    const dialog = host;
    moveLayer(document.body);
    if (dialog.open) dialog.close();
  }

  function start(name = 'service') {
    if (index >= 0) return;
    const blocker = startBlocker(tours[name].reason);
    if (blocker) { openHelp(blocker); return; }
    if (help.open) help.close();
    tour = tours[name]; steps = tour.steps;
    tour.begin(); build();
    watchTimer = setInterval(watch, 150);
    show(0);
  }
  function stop() {
    if (index < 0) return;
    clearInterval(watchTimer); clearTimeout(advanceTimer); advanceTimer = null;
    index = -1; armed = false; lastLayout = '';
    leaveDialog();
    layer.remove(); layer = null; host = null; rings = [];
    document.querySelectorAll('[data-tour-inert]').forEach((node) => { node.inert = false; delete node.dataset.tourInert; });
    document.querySelectorAll('.topbar, .workspace > .panel').forEach((area) => { area.inert = false; });
    tour.end();
    localStorage.setItem(SEEN_KEY, new Date().toISOString());
    helpButton.focus();
  }
  // Escape leaves the tour. Otherwise it is ChurchFlow's Clear interface shortcut.
  window.addEventListener('keydown', (event) => {
    if (index < 0 || event.key !== 'Escape' || event.target.id === 'search' || [...document.querySelectorAll('dialog[open]')].some((dialog) => dialog !== host)) return;
    event.preventDefault(); event.stopImmediatePropagation(); stop();
  }, true);

  const quickHelp = [
    ['During a service', [
      ['The wrong slide is showing', 'Click the correct slide. It replaces the wrong one straight away.'],
      ["The next song won't appear", 'Click it in the service order, then press **Go live**.'],
      ['The arrow keys move the old song', 'The old song is still live. Click the new one, then press **Go live**.'],
      ['The audience screen is black or empty', 'Look at **Live control**. If it says **BLACK**, press **Turn off black screen**. If it says **CLEARED** or **NOTHING LIVE**, click the slide you want.'],
      ['The audience display opened on your own screen', 'Windows found only one screen. Check the cable and set Windows to **Extend**. Click that display and press **Alt + F4** to close it, then press **Open display** again.']
    ]],
    ['Setting up', [
      ["The phone can't open the page", 'Put the phone on the same router as the computer, turn off its mobile data, and use the **http://** address shown.'],
      ['The pairing code is refused', 'Codes change each time the controller restarts. Scan the QR code again. After five wrong tries, wait five minutes.'],
      ["The controller won't turn on", "The computer isn't on a local network. Connect it to the church Wi-Fi or router, then try again."],
      ['Someone should no longer have control', 'In **Settings**, open **Web Controller**, find their phone under **Paired devices and operator sessions** and press **Revoke**. Then restart the controller to change the code.'],
      ['✦ Pro Studio is missing', 'Sign in, and activate this computer if asked. It appears once Pro is confirmed.'],
      ["An invitation doesn't work", 'The person must sign in with the invited email address and verify it. After 7 days, create a new invitation.']
    ]]
  ];
  const help = document.createElement('dialog');
  help.id = 'tourHelpDialog'; help.className = 'tour-help-dialog'; help.setAttribute('aria-labelledby', 'tourHelpTitle');
  help.innerHTML = '<div class="dialog-head"><h2 id="tourHelpTitle"></h2><button id="tourHelpClose" class="icon-btn" type="button" aria-label="Close help">×</button></div>'
    + '<p class="tour-help-message" role="alert" hidden></p><div class="tour-choices">'
    + '<button type="button" data-tour="service"><strong>Run a service</strong><span>For operators. Practise on sample songs; nothing reaches your audience.</span></button>'
    + '<button type="button" data-tour="setup"><strong>Set up your church</strong><span>For whoever prepares ChurchFlow. Set the lyrics look, your screen and phone control.</span></button></div>'
    + '<div class="tour-quick-help"></div>';
  quickHelp.forEach(([heading, answers]) => {
    const title = document.createElement('h3'); title.textContent = heading;
    const list = document.createElement('dl');
    answers.forEach(([problem, answer]) => {
      const term = document.createElement('dt'); term.textContent = problem;
      const detail = document.createElement('dd'); writeText(detail, answer);
      list.append(term, detail);
    });
    help.querySelector('.tour-quick-help').append(title, list);
  });
  document.body.append(help);
  function openHelp(message = '', welcome = false) {
    $('#tourHelpTitle').textContent = welcome ? 'Welcome to ChurchFlow. Where would you like to start?' : 'Help and tours';
    help.querySelector('.tour-quick-help').hidden = welcome;
    const note = help.querySelector('.tour-help-message');
    note.textContent = message; note.hidden = !message;
    if (!help.open) help.showModal();
    help.scrollTop = 0;
  }
  const helpButton = document.createElement('button');
  helpButton.id = 'openTourHelp'; helpButton.className = 'icon-btn'; helpButton.type = 'button'; helpButton.textContent = '?';
  helpButton.title = 'Help and tours'; helpButton.setAttribute('aria-label', 'Help and tours');
  $('.top-actions').insertBefore(helpButton, $('#themeToggle'));
  helpButton.addEventListener('click', () => openHelp());
  $('#tourHelpClose').addEventListener('click', () => help.close());
  help.addEventListener('close', () => localStorage.setItem(SEEN_KEY, new Date().toISOString()));
  help.querySelectorAll('[data-tour]').forEach((button) => button.addEventListener('click', () => start(button.dataset.tour)));

  // Offer the tours once, on a computer where ChurchFlow has never saved anything.
  if (isNewUser && !localStorage.getItem(SEEN_KEY)) {
    const offer = setInterval(() => {
      if (document.getElementById('splashScreen') || $('dialog[open]')) return;
      clearInterval(offer);
      if (index < 0) openHelp('', true);
    }, 400);
  }
  window.churchflowTour = Object.freeze({ start, stop, isRunning: () => index >= 0 });
})();
