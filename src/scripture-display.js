'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const dialog = $('scriptureDisplayDialog');
  const openButton = $('openScriptureDisplay');
  const fileInput = $('scriptureBibleFile');
  const bookSelect = $('scriptureBook');
  const chapterSelect = $('scriptureChapter');
  const startSelect = $('scriptureStartVerse');
  const endSelect = $('scriptureEndVerse');
  const previewTitle = $('scriptureReferencePreview');
  const previewBody = $('scripturePassagePreview');
  const status = $('scriptureBibleStatus');
  const addButton = $('addScriptureToService');
  const DB_NAME = 'churchflow-scripture-library';
  const STORE = 'bibles';
  let bible = null;
  let activeBook = null;

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open the local Scripture library.'));
    });
  }
  async function storeBible(value) {
    const db = await openDatabase();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, 'active');
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error('Could not save the Bible file locally.'));
      tx.onabort = () => reject(tx.error || new Error('The local Bible save was cancelled.'));
    });
    db.close();
  }
  async function readBible() {
    const db = await openDatabase();
    const value = await new Promise((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get('active');
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('Could not read the local Scripture library.'));
    });
    db.close();
    return value;
  }
  function validBible(value) {
    if (!value || typeof value.translation !== 'string' || !value.translation.trim() || !Array.isArray(value.books) || !value.books.length) return false;
    return value.books.every((book) => book && typeof book.name === 'string' && book.name.trim() && Array.isArray(book.chapters) && book.chapters.length > 0
      && book.chapters.every((chapter) => Array.isArray(chapter) && chapter.length > 0 && chapter.every((verse) => typeof verse === 'string' && verse.trim())));
  }
  function option(select, label, value) {
    const item = document.createElement('option');
    item.textContent = label;
    item.value = String(value);
    select.append(item);
  }
  function fillVerses() {
    const chapter = activeBook?.chapters[Number(chapterSelect.value) - 1] || [];
    startSelect.replaceChildren();
    endSelect.replaceChildren();
    chapter.forEach((_, index) => {
      option(startSelect, String(index + 1), index + 1);
      option(endSelect, String(index + 1), index + 1);
    });
    startSelect.disabled = endSelect.disabled = !chapter.length;
    if (chapter.length) { startSelect.value = '1'; endSelect.value = String(chapter.length); }
    updatePreview();
  }
  function updatePreview() {
    if (!bible || !activeBook || !chapterSelect.value || !startSelect.value || !endSelect.value) {
      previewTitle.textContent = 'Passage preview';
      previewBody.textContent = 'Choose a Bible book, chapter and verse range.';
      addButton.disabled = true;
      return;
    }
    const chapterNumber = Number(chapterSelect.value);
    const verses = activeBook.chapters[chapterNumber - 1] || [];
    let from = Number(startSelect.value), to = Number(endSelect.value);
    if (to < from) { to = from; endSelect.value = String(from); }
    const selected = verses.slice(from - 1, to);
    const bookName = activeBook.name;
    const reference = bookName + ' ' + chapterNumber + ':' + from + (to > from ? '–' + to : '');
    previewTitle.textContent = reference;
    previewBody.textContent = selected.map((verse, index) => bookName + ' ' + chapterNumber + ':' + (from + index) + ' · ' + bible.translation + '\n' + verse).join('\n\n');
    $('scriptureSourceLabel').textContent = bible.translation;
    addButton.disabled = selected.length === 0;
    addButton.dataset.reference = reference;
    addButton.dataset.translation = bible.translation;
    addButton.dataset.body = selected.map((verse, index) => bookName + ' ' + chapterNumber + ':' + (from + index) + ' · ' + bible.translation + '\n' + verse).join('\n---\n');
  }
  function renderBible() {
    $('scriptureTranslation').replaceChildren();
    option($('scriptureTranslation'), bible.translation, bible.translation);
    $('scriptureTranslation').disabled = false;
    if ($('scriptureFindReference')) $('scriptureFindReference').disabled = false;
    bookSelect.replaceChildren();
    option(bookSelect, 'Choose a book', '');
    bible.books.forEach((book, index) => option(bookSelect, book.name, index));
    bookSelect.disabled = false;
    chapterSelect.replaceChildren();
    option(chapterSelect, 'Choose chapter', '');
    chapterSelect.disabled = true;
    startSelect.disabled = endSelect.disabled = true;
    previewTitle.textContent = 'Passage preview';
    previewBody.textContent = 'Choose a Bible book, chapter and verse range.';
    addButton.disabled = true;
    status.textContent = bible.translation + ' loaded and saved on this computer for offline use.';
  }
  async function importFile(file) {
    if (!file) return;
    if (file.size > 30 * 1024 * 1024) throw new Error('The Bible JSON file is larger than 30 MB. Split it into a smaller file and import again.');
    const parsed = JSON.parse(await file.text());
    if (!validBible(parsed)) throw new Error('Invalid Bible JSON. Expected a translation name and books containing chapters with verse text arrays.');
    const normalized = { translation: parsed.translation.trim().slice(0, 80), books: parsed.books.map((book) => ({
      name: book.name.trim().slice(0, 80),
      chapters: book.chapters.map((chapter) => chapter.map((verse) => verse.trim()))
    })) };
    await storeBible(normalized);
    bible = normalized;
    renderBible();
  }
  const SCRIPTURE_API = 'https://owbmfwnkkcrkeaxetktc.supabase.co/functions/v1/scripture-service';
  const onlineTranslation = $('scriptureOnlineTranslation');
  const onlineQuery = $('scriptureOnlineQuery');
  const onlineSearch = $('scriptureOnlineSearch');
  const onlineStatus = $('scriptureOnlineStatus');
  const onlineResults = $('scriptureOnlineResults');
  const onlinePreviewTitle = $('scriptureOnlinePreviewTitle');
  const onlinePreview = $('scriptureOnlinePreview');
  const onlineCopyright = $('scriptureOnlineCopyright');
  const onlineAdd = $('addOnlineScriptureToService');
  let onlineSelection = null;
  let onlineBusy = false;

  async function scriptureRequest(payload) {
    const response = await fetch(SCRIPTURE_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'The Scripture service request failed.');
    return data;
  }
  function safePassageText(value) {
    const parser = new DOMParser();
    const documentValue = parser.parseFromString(String(value || ''), 'text/html');
    return (documentValue.body.textContent || '').replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  function updateOnlineSearchState() {
    onlineSearch.disabled = onlineBusy || !onlineTranslation.value || onlineQuery.value.trim().length < 2;
  }
  async function loadOnlineTranslations() {
    if (!onlineTranslation || !onlineStatus) return;
    try {
      onlineStatus.textContent = 'Loading Bible versions available to ChurchFlow…';
      const result = await scriptureRequest({ action: 'list-bibles' });
      const translations = Array.isArray(result.data) ? result.data : [];
      onlineTranslation.replaceChildren();
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = translations.length ? 'Choose a Bible version' : 'No Bible versions currently available';
      onlineTranslation.append(placeholder);
      translations.forEach((item) => {
        const optionNode = document.createElement('option');
        optionNode.value = item.id;
        const language = item.language?.nameLocal || item.language?.name || 'Unknown language';
        const abbreviation = item.abbreviationLocal || item.abbreviation || '';
        optionNode.textContent = (item.nameLocal || item.name || abbreviation || 'Bible') + (abbreviation ? ' (' + abbreviation + ')' : '') + ' · ' + language;
        optionNode.dataset.name = item.nameLocal || item.name || abbreviation || 'Bible';
        optionNode.dataset.abbreviation = abbreviation;
        optionNode.dataset.copyright = item.copyright || '';
        onlineTranslation.append(optionNode);
      });
      onlineTranslation.dataset.loaded = 'true';
      if (retryVersions) retryVersions.hidden = true;
      onlineStatus.textContent = translations.length
        ? translations.length + ' Bible versions with verified commercial-use and redistribution permissions are available.'
        : 'The Scripture provider returned no eligible Bible versions.';
    } catch (error) {
      onlineTranslation.replaceChildren();
      const optionNode = document.createElement('option');
      optionNode.value = '';
      optionNode.textContent = 'Scripture service unavailable';
      onlineTranslation.append(optionNode);
      onlineStatus.textContent = error.message || 'Could not load Bible versions. The public Scripture source may be temporarily unavailable. Please try again.';
      onlineTranslation.dataset.loaded = 'false';
      if (retryVersions) retryVersions.hidden = false;
    }
    updateOnlineSearchState();
  }
  function renderOnlineResults(items, kind) {
    onlineResults.replaceChildren();
    if (!items.length) {
      onlineResults.textContent = 'No matching passages were found. Check the reference or try another search.';
      return;
    }
    items.forEach((item) => {
      const reference = String(item.reference || 'Scripture result');
      const passageId = String(item.id || '');
      if (!passageId) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'scripture-online-result';
      const title = document.createElement('strong');
      title.textContent = reference;
      const excerpt = document.createElement('span');
      excerpt.textContent = safePassageText(item.content || item.text || '').slice(0, 220);
      button.append(title, excerpt);
      button.addEventListener('click', () => loadOnlinePassage(passageId, reference));
      onlineResults.append(button);
    });
  }
  async function loadOnlinePassage(passageId, reference) {
    onlineBusy = true;
    updateOnlineSearchState();
    onlineStatus.textContent = 'Loading ' + reference + '…';
    onlineAdd.disabled = true;
    try {
      const result = await scriptureRequest({
        action: 'passage',
        bibleId: onlineTranslation.value,
        passageId,
      });
      const passage = result.data || {};
      const selectedOption = onlineTranslation.selectedOptions[0];
      const translation = selectedOption?.dataset.name || selectedOption?.textContent || 'Bible';
      const text = safePassageText(passage.content || '');
      const copyright = String(selectedOption?.dataset.copyright || passage.copyright || '');
      if (!text) throw new Error('The provider returned an empty passage.');
      onlineSelection = {
        title: String(passage.reference || reference),
        reference: String(passage.reference || reference),
        translation,
        body: text + (copyright ? '\n\n' + copyright : ''),
        source: 'Free Use Bible API',
        copyright,
      };
      onlinePreviewTitle.textContent = onlineSelection.reference + ' · ' + translation;
      onlinePreview.textContent = text;
      onlineCopyright.textContent = copyright;
      onlineAdd.disabled = false;
      onlineStatus.textContent = 'Passage ready. Review the wording and attribution before adding it to the service.';
    } catch (error) {
      onlineSelection = null;
      onlinePreview.textContent = error.message || 'Could not load this passage.';
      onlineCopyright.textContent = '';
      onlineStatus.textContent = error.message || 'Could not load the selected passage.';
    } finally {
      onlineBusy = false;
      updateOnlineSearchState();
    }
  }
  function queryLooksLikeReference(value) { return /^(?:[1-3]\s*)?[A-Za-z][A-Za-z .'-]*\s+\d+:\d+(?:\s*[-–]\s*\d+(?::\d+)?)?$/.test(String(value || '').trim()); }

  async function searchOnlineScripture() {
    const query = onlineQuery.value.trim();
    if (!onlineTranslation.value || query.length < 2 || onlineBusy) return;
    onlineBusy = true;
    onlineSelection = null;
    onlineAdd.disabled = true;
    onlineResults.replaceChildren();
    onlinePreviewTitle.textContent = 'Passage preview';
    onlinePreview.textContent = 'Searching…';
    onlineCopyright.textContent = '';
    updateOnlineSearchState();
    onlineStatus.textContent = 'Searching the selected Bible version…';
    try {
      const referenceQuery = query.match(/^(?:[1-3]\s*)?[A-Za-z][A-Za-z .'-]*\s+\d+:\d+(?:\s*[-–]\s*\d+(?::\d+)?)?$/);
      if (referenceQuery) {
        const result = await scriptureRequest({ action: 'passage', bibleId: onlineTranslation.value, passageId: query });
        const passage = result.data || {};
        const selectedOption = onlineTranslation.selectedOptions[0];
        const translation = selectedOption?.dataset.name || selectedOption?.textContent || 'Bible';
        const text = safePassageText(passage.content || '');
        const copyright = String(selectedOption?.dataset.copyright || passage.copyright || '');
        if (!text) throw new Error('The provider returned an empty passage.');
        onlineSelection = {
          title: String(passage.reference || query),
          reference: String(passage.reference || query),
          translation,
          body: text + (copyright ? '\n\n' + copyright : ''),
          source: 'Free Use Bible API',
          copyright,
        };
        onlinePreviewTitle.textContent = onlineSelection.reference + ' · ' + translation;
        onlinePreview.textContent = text;
        onlineCopyright.textContent = copyright;
        onlineAdd.disabled = false;
        onlineResults.textContent = 'Reference found. Review the passage and attribution below.';
        onlineStatus.textContent = 'Passage ready. Review the wording and attribution before adding it to the service.';
        return;
      }

      const result = await scriptureRequest({ action: 'search', bibleId: onlineTranslation.value, query });
      const data = result.data || {};
      const passages = Array.isArray(data.passages) ? data.passages : [];
      const verses = Array.isArray(data.verses) ? data.verses : [];
      const matches = passages.length ? passages : verses;
      renderOnlineResults(matches, passages.length ? 'passage' : 'verse');
      onlinePreview.textContent = matches.length ? 'Select a result above to preview the complete passage.' : 'No results found.';
      onlineStatus.textContent = matches.length
        ? 'Found ' + (data.total ?? matches.length) + ' result(s). Select one to preview it.'
        : (data.notice || 'No results found in this Bible version, or keyword search is not indexed for this edition. Try a direct reference such as John 3:16.');
    } catch (error) {
      onlineResults.textContent = error.message || 'Scripture search failed.';
      onlinePreview.textContent = 'Search could not be completed.';
      onlineStatus.textContent = error.message || 'Scripture search failed.';
    } finally {
      onlineBusy = false;
      updateOnlineSearchState();
    }
  }

  async function init() {
    openButton?.addEventListener('click', () => { dialog.showModal(); if (onlineTranslation && onlineTranslation.dataset.loaded !== 'true') { onlineTranslation.dataset.loaded = 'loading'; loadOnlineTranslations(); } });
    onlineTranslation?.addEventListener('change', () => { const previousReference = onlineSelection?.reference || (queryLooksLikeReference(onlineQuery?.value || '') ? onlineQuery.value.trim() : ''); onlineSelection = null; onlineAdd.disabled = true; updateOnlineSearchState(); if (previousReference && onlineTranslation.value) loadOnlinePassage(previousReference, previousReference); });
    const retryVersions = $('scriptureOnlineRetry');
    retryVersions?.addEventListener('click', () => { onlineTranslation.dataset.loaded = 'false'; loadOnlineTranslations(); });
    onlineQuery?.addEventListener('input', updateOnlineSearchState);
    onlineQuery?.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); searchOnlineScripture(); } });
    onlineSearch?.addEventListener('click', searchOnlineScripture);
    onlineAdd?.addEventListener('click', () => {
      if (!onlineSelection || onlineAdd.disabled) return;
      window.dispatchEvent(new CustomEvent('churchflow:add-scripture-to-service', { detail: onlineSelection }));
      onlineStatus.textContent = onlineSelection.reference + ' added to the service order.';
      dialog.close();
    });
    $('closeScriptureDisplay')?.addEventListener('click', () => dialog.close());
    $('cancelScriptureDisplay')?.addEventListener('click', () => dialog.close());
    fileInput?.addEventListener('change', async () => {
      try { status.textContent = 'Validating and saving the Bible file locally…'; await importFile(fileInput.files?.[0]); }
      catch (error) { status.textContent = error.message || 'Could not import this Bible file.'; }
      finally { fileInput.value = ''; }
    });
    const referenceInput = $('scriptureReferenceInput');
    const findReference = $('scriptureFindReference');
    if (findReference) findReference.disabled = true;
    function findPassage() {
      if (!bible) return;
      const match = referenceInput.value.trim().match(/^(.+?)\s+(\d+):(\d+)(?:-(\d+))?$/);
      if (!match) { status.textContent = 'Enter a reference such as John 3:16 or John 3:16-18.'; return; }
      const bookIndex = bible.books.findIndex((book) => book.name.toLocaleLowerCase() === match[1].trim().toLocaleLowerCase());
      const chapterNumber = Number(match[2]), from = Number(match[3]), to = Number(match[4] || match[3]);
      const book = bible.books[bookIndex];
      const verses = book?.chapters[chapterNumber - 1];
      if (!book || !verses || from < 1 || to < from || to > verses.length) {
        status.textContent = 'That reference is not present in the imported Bible file. Check the book, chapter and verse range.';
        return;
      }
      bookSelect.value = String(bookIndex);
      activeBook = book;
      chapterSelect.replaceChildren();
      option(chapterSelect, 'Choose chapter', '');
      book.chapters.forEach((_, index) => option(chapterSelect, String(index + 1), index + 1));
      chapterSelect.disabled = false;
      chapterSelect.value = String(chapterNumber);
      fillVerses();
      startSelect.value = String(from);
      endSelect.value = String(to);
      updatePreview();
      status.textContent = 'Reference found in ' + bible.translation + '. Review the passage before adding it to the service.';
    }
    referenceInput?.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); findPassage(); } });
    findReference?.addEventListener('click', findPassage);
    bookSelect?.addEventListener('change', () => {
      activeBook = bookSelect.value === '' ? null : (bible?.books[Number(bookSelect.value)] || null);
      chapterSelect.replaceChildren();
      option(chapterSelect, 'Choose chapter', '');
      (activeBook?.chapters || []).forEach((_, index) => option(chapterSelect, String(index + 1), index + 1));
      chapterSelect.disabled = !activeBook;
      startSelect.disabled = endSelect.disabled = true;
      updatePreview();
    });
    chapterSelect?.addEventListener('change', fillVerses);
    startSelect?.addEventListener('change', updatePreview);
    endSelect?.addEventListener('change', updatePreview);
    addButton?.addEventListener('click', () => {
      if (addButton.disabled) return;
      const reference = addButton.dataset.reference;
      const translation = addButton.dataset.translation;
      const body = addButton.dataset.body;
      window.dispatchEvent(new CustomEvent('churchflow:add-scripture-to-service', { detail: {
        title: reference + ' · ' + translation, reference, translation, body,
        source: 'Imported local Bible JSON'
      }}));
      status.textContent = reference + ' added to the service order.';
      dialog.close();
    });
    try {
      bible = await readBible();
      if (bible && validBible(bible)) renderBible();
      else status.textContent = 'Import a licensed Bible JSON file to enable offline book, chapter and verse selection.';
    } catch (error) { status.textContent = error.message || 'The local Scripture library is unavailable.'; }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
