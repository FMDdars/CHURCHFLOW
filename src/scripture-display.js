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
  async function init() {
    openButton?.addEventListener('click', () => dialog.showModal());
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
