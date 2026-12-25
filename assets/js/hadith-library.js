import { getHadithBookInfo, loadHadithCollection } from "./hadith-data.js";
import { getSavedReferences, initializeAccount, toggleSavedReference } from "./account.js";

const list = document.querySelector("#hadith-collection-list");
const browser = document.querySelector("#hadith-browser");
const PAGE_SIZE = 20;
let collections = [];
let bookTitleCatalog = null;
let bookTitleError = "";
const dataCache = new Map();
let toastTimer;
let collectionLoadSequence = 0;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function currentRoute() {
  return new URLSearchParams(location.search);
}

function navigate(changes = {}) {
  const params = currentRoute();
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === undefined || value === "") params.delete(key);
    else params.set(key, String(value));
  }
  const query = params.toString();
  history.pushState(null, "", `${location.pathname}${query ? `?${query}` : ""}`);
  renderRoute();
}

function renderCollectionCards() {
  list.hidden = false;
  browser.hidden = true;
  list.innerHTML = collections.map((collection, index) => `
    <article class="collection-card">
      <div class="collection-card-top"><span class="card-index">${String(index + 1).padStart(2, "0")} / COLLECTION</span><span class="collection-mark" lang="ar" dir="rtl">${escapeHtml(collection.arabicName)}</span></div>
      <h2>${escapeHtml(collection.name)}</h2>
      <p class="collection-compiler">${escapeHtml(collection.compiler)}</p>
      <p>${escapeHtml(collection.description)}</p>
      <div class="collection-unavailable">${Number(collection.entryCount).toLocaleString()} supplied rows · ${Number(collection.bookCount).toLocaleString()} book numbers represented</div>
      <button class="text-link" type="button" data-open-collection="${escapeHtml(collection.id)}">Browse books <span aria-hidden="true">→</span></button>
      <a class="text-link publisher-link" href="${escapeHtml(collection.url)}" target="_blank" rel="noopener noreferrer">Open publisher's collection ↗</a>
    </article>`).join("");
}

function referenceLabel(record) {
  return `${record.collectionName} ${record.referenceNumber}`;
}

function bookInfo(record) {
  return getHadithBookInfo(bookTitleCatalog, record.collectionId, record.bookNumber);
}

function renderRecord(record, options = {}) {
  const saved = getSavedReferences().some((item) => item.id === `hadith:${record.id}`);
  const book = bookInfo(record);
  const arabic = record.arabicText
    ? `<p class="hadith-arabic" lang="ar" dir="rtl">${escapeHtml(record.arabicText)}</p>`
    : '<p class="hadith-text-unavailable">Arabic text is not included in this supplied record.</p>';
  const english = record.englishTranslation
    ? `<div class="translation-block"><span>SUPPLIED ENGLISH TRANSLATION</span><p>${escapeHtml(record.englishTranslation)}</p></div>`
    : '<p class="hadith-text-unavailable">English translation is not included in this supplied record.</p>';
  const grading = record.grade
    ? `<p class="hadith-grading"><strong>Grade as supplied:</strong> ${escapeHtml(record.grade)}${record.gradingSource ? ` · ${escapeHtml(record.gradingSource)}` : ""}</p>`
    : '<p class="hadith-grading">No grading is provided in this record.</p>';
  const chapter = record.chapterTitle ? `<p class="hadith-chapter">${escapeHtml(record.chapterTitle)}</p>` : "";
  return `<article class="hadith-card" id="hadith-record-${record.rowIndex}">
    <div class="ayah-card-top"><span class="ayah-reference">HADITH · ${escapeHtml(record.collectionName)} ${escapeHtml(record.referenceNumber)}</span><button class="bookmark-button${saved ? " is-saved" : ""}" type="button" data-bookmark-id="${escapeHtml(record.id)}" data-bookmark-label="${escapeHtml(referenceLabel(record))}" data-source-url="${escapeHtml(record.sourceUrl)}" aria-pressed="${saved}">${saved ? "Saved" : "Save reference"}</button></div>
    <p class="hadith-numbering">${escapeHtml(record.inBookReference)} · ${escapeHtml(book.title)} · Sunnah.com source numbering</p>
    ${chapter}${arabic}${english}${grading}
    <div class="ayah-actions"><button type="button" data-copy-reference="${escapeHtml(referenceLabel(record))}">Copy reference</button><button type="button" data-share-url="${escapeHtml(record.sourceUrl)}">Share</button><a href="${escapeHtml(record.sourceUrl)}" target="_blank" rel="noopener noreferrer">Open original source ↗</a>${options.fullDetails ? "" : `<a class="text-link-button" data-browser-route href="?collection=${encodeURIComponent(record.collectionId)}&amp;row=${record.rowIndex}">Open full details</a>`}</div>
  </article>`;
}

function refreshBookmarks() {
  const savedIds = new Set(getSavedReferences().map((item) => item.id));
  document.querySelectorAll("[data-bookmark-id]").forEach((button) => {
    const saved = savedIds.has(`hadith:${button.dataset.bookmarkId}`);
    button.textContent = saved ? "Saved" : "Save reference";
    button.classList.toggle("is-saved", saved);
    button.setAttribute("aria-pressed", String(saved));
  });
}

function renderBookCards(data) {
  const bookNumbers = [...new Set(data.records.map((record) => record.bookNumber))].sort((a, b) => a - b);
  return `<div class="hadith-book-grid">${bookNumbers.map((number) => {
    const bookRecords = data.records.filter((record) => record.bookNumber === number);
    const chapterCount = new Set(bookRecords.map((record) => record.chapterTitle).filter(Boolean)).size;
    const book = getHadithBookInfo(bookTitleCatalog, data.collection.id, number);
    const arabic = book.titleArabic ? `<p class="hadith-book-arabic" lang="ar" dir="rtl">${escapeHtml(book.titleArabic)}</p>` : "";
    const sourceLink = book.sourceUrl ? `<a class="hadith-book-source" href="${escapeHtml(book.sourceUrl)}" target="_blank" rel="noopener noreferrer">Sunnah.com source ↗</a>` : "";
    return `<article class="hadith-book-card"><span class="card-index">BOOK ${number}</span><h3>${escapeHtml(book.title)}</h3>${arabic}<p>${bookRecords.length.toLocaleString()} supplied records · ${chapterCount} chapter titles</p><div class="hadith-book-actions"><button type="button" data-open-book="${number}">Browse records →</button>${sourceLink}</div></article>`;
  }).join("")}</div>`;
}

function groupChapters(records) {
  const chapters = new Map();
  for (const record of records) {
    const title = record.chapterTitle || "Chapter title not supplied";
    if (!chapters.has(title)) chapters.set(title, []);
    chapters.get(title).push(record);
  }
  return [...chapters.entries()];
}

function renderChapterCards(records) {
  return `<div class="hadith-chapter-grid">${groupChapters(records).map(([title, chapterRecords]) =>
    `<button class="hadith-chapter-card" type="button" data-open-chapter="${escapeHtml(title)}"><span class="card-index">CHAPTER · ${chapterRecords.length} RECORDS</span><h3>${escapeHtml(title)}</h3><span class="card-link">Open narrations →</span></button>`
  ).join("")}</div>`;
}

function renderBookView(data, route) {
  const bookNumber = Number(route.get("book"));
  const book = getHadithBookInfo(bookTitleCatalog, data.collection.id, bookNumber);
  const records = data.records.filter((record) => record.bookNumber === bookNumber);
  if (!records.length) return '<div class="empty-state"><h2>Book number not found</h2><p>This number is not represented in the supplied collection file.</p></div>';
  const query = (route.get("q") || "").normalize("NFKC").toLocaleLowerCase().trim();
  const matches = query ? records.filter((record) =>
    `${record.referenceNumber} ${record.inBookReference} ${record.chapterTitle} ${record.englishTranslation}`
      .normalize("NFKC").toLocaleLowerCase().includes(query)
  ) : [];
  return `<div class="hadith-subheading"><button class="back-link" type="button" data-back-books>← All books</button><div><p class="eyebrow"><span></span> BOOK ${bookNumber}</p><h3>${escapeHtml(book.title)}</h3>${book.titleArabic ? `<p class="hadith-book-arabic" lang="ar" dir="rtl">${escapeHtml(book.titleArabic)}</p>` : ""}${book.sourceUrl ? `<a class="hadith-book-source" href="${escapeHtml(book.sourceUrl)}" target="_blank" rel="noopener noreferrer">Sunnah.com source ↗</a>` : ""}<p>Browse chapter titles</p></div></div>
    <label class="hadith-book-search">Search within ${escapeHtml(book.title)}<input id="hadith-book-search" type="search" value="${escapeHtml(query)}" placeholder="Search supplied text, chapter or reference"></label>
    <p class="hadith-result-count" ${query ? "" : "hidden"}>${matches.length} matching records in this book</p>
    <div class="hadith-results-list">${query ? matches.slice(0, 20).map(renderRecord).join("") || '<div class="empty-state"><p>No records matched this term in the selected book.</p></div>' : ""}</div>
    <div class="hadith-chapter-cards" ${query ? "hidden" : ""}>${renderChapterCards(records)}</div>
    <p class="hadith-library-note">Chapter-title groupings are taken from the supplied Hadith records. The book title follows the linked Sunnah.com collection page.</p>`;
}

function renderChapterView(data, route) {
  const bookNumber = Number(route.get("book"));
  const book = getHadithBookInfo(bookTitleCatalog, data.collection.id, bookNumber);
  const chapterTitle = route.get("chapter");
  const records = data.records.filter((record) => record.bookNumber === bookNumber && (record.chapterTitle || "Chapter title not supplied") === chapterTitle);
  if (!records.length) return '<div class="empty-state"><h2>Chapter not found</h2><p>This chapter title is not present under the selected book in the supplied file.</p></div>';
  const pageCount = Math.max(1, Math.ceil(records.length / PAGE_SIZE));
  const page = Math.min(Math.max(0, Number(route.get("page")) || 0), pageCount - 1);
  const visible = records.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  return `<div class="hadith-subheading"><button class="back-link" type="button" data-back-book>← ${escapeHtml(book.title)}</button><div><p class="eyebrow"><span></span> CHAPTER · ${records.length} RECORDS</p><h3>${escapeHtml(chapterTitle)}</h3></div></div>
    <div class="hadith-results-list">${visible.map(renderRecord).join("")}</div>
    <div class="pagination"><button type="button" data-change-page="${page - 1}" ${page === 0 ? "disabled" : ""}>← Previous</button><span>Records ${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, records.length)} of ${records.length}</span><button type="button" data-change-page="${page + 1}" ${page >= pageCount - 1 ? "disabled" : ""}>Next →</button></div>`;
}

function renderSingleRecord(data, route) {
  const rowIndex = Number(route.get("row"));
  const index = data.records.findIndex((record) => record.rowIndex === rowIndex);
  if (index < 0) return '<div class="empty-state"><h2>Record not available</h2><p>This row could not be verified in the selected source file.</p></div>';
  const record = data.records[index];
  const previous = data.records[index - 1];
  const next = data.records[index + 1];
  const chapterRoute = `?collection=${encodeURIComponent(record.collectionId)}&amp;book=${record.bookNumber}&amp;chapter=${encodeURIComponent(record.chapterTitle || "Chapter title not supplied")}`;
  return `<div class="hadith-subheading"><a class="back-link" data-browser-route href="${chapterRoute}">← Back to chapter</a><div><p class="eyebrow"><span></span> FULL SOURCE RECORD</p><h3>${escapeHtml(referenceLabel(record))}</h3></div></div>
    <div class="hadith-results-list">${renderRecord(record, { fullDetails: true })}</div>
    <div class="hadith-record-navigation"><a class="button button-outline${previous ? "" : " is-disabled"}" ${previous ? `data-browser-route href="?collection=${encodeURIComponent(record.collectionId)}&amp;row=${previous.rowIndex}"` : 'aria-disabled="true"'}>← Previous Hadith</a><span>${index + 1} / ${data.records.length} supplied rows</span><a class="button button-outline${next ? "" : " is-disabled"}" ${next ? `data-browser-route href="?collection=${encodeURIComponent(record.collectionId)}&amp;row=${next.rowIndex}"` : 'aria-disabled="true"'}>Next Hadith →</a></div>`;
}

function renderBrowser(data, route) {
  const collection = data.collection;
  const booksCount = new Set(data.records.map((record) => record.bookNumber)).size;
  const bookNumber = route.get("book");
  const chapter = route.get("chapter");
  const row = route.get("row");
  let content;
  if (row !== null) content = renderSingleRecord(data, route);
  else if (chapter !== null && bookNumber !== null) content = renderChapterView(data, route);
  else if (bookNumber !== null) content = renderBookView(data, route);
  else content = `<p class="hadith-library-note">Select a named book to browse its supplied chapter titles. ${bookTitleError ? `Book-title metadata could not be loaded: ${escapeHtml(bookTitleError)}` : "Book titles and source links follow Sunnah.com."} ${data.skippedCount ? `${data.skippedCount} malformed rows were excluded.` : ""}</p>${renderBookCards(data)}`;
  browser.innerHTML = `
    <div class="reader-heading hadith-reader-heading">
      <button class="back-link" type="button" data-back-collections>← All collections</button>
      <div class="reader-title"><p class="eyebrow"><span></span> ${data.rowCount.toLocaleString()} SUPPLIED ROWS</p><h2>${escapeHtml(collection.name)}</h2><p class="reader-arabic-name" lang="ar" dir="rtl">${escapeHtml(collection.arabicName)}</p></div>
      <span class="reader-navigation">${booksCount} book numbers represented</span>
    </div>
    <p class="hadith-library-note">Compiled by ${escapeHtml(collection.compiler)}. Numbering comes from the Sunnah.com source references; in-book numbering is shown separately. Verify edition differences at the source.</p>
    ${content}
    <p class="reader-source">Book titles are attributed to Sunnah.com and link to its collection pages. Attribution and source record are preserved per narration. The supplied files do not state redistribution rights for the Arabic or English texts.</p>`;
}

function toast(message) {
  const element = document.querySelector("#toast");
  element.textContent = message;
  element.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove("visible"), 3000);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Reference copied.");
  } catch (error) {
    console.error("Could not copy reference.", error);
    toast("Clipboard access is unavailable.");
  }
}

async function shareUrl(url) {
  try {
    if (navigator.share) {
      await navigator.share({ title: "MISHYARA Hadith reference", url });
      return;
    }
    await copyText(url);
  } catch (error) {
    if (error.name !== "AbortError") {
      console.error("Could not share Hadith reference.", error);
      toast("This reference could not be shared.");
    }
  }
}

async function loadCollection(collection) {
  const sequence = ++collectionLoadSequence;
  browser.hidden = false;
  list.hidden = true;
  browser.innerHTML = '<div class="loading-panel" role="status"><span class="spinner"></span><span>Loading supplied collection file…</span></div>';
  try {
    let data = dataCache.get(collection.id);
    if (!data) {
      data = await loadHadithCollection(collection, { dataBase: "../data/" });
      dataCache.set(collection.id, data);
    }
    if (sequence !== collectionLoadSequence || currentRoute().get("collection") !== collection.id) return;
    renderBrowser(data, currentRoute());
    if (currentRoute().has("row")) requestAnimationFrame(() => document.querySelector(".hadith-card")?.scrollIntoView({ behavior: "smooth", block: "center" }));
  } catch (error) {
    if (sequence !== collectionLoadSequence || currentRoute().get("collection") !== collection.id) return;
    console.error("Could not load Hadith collection.", error);
    browser.innerHTML = `<div class="api-message error-message"><h2>Collection could not be loaded</h2><p>${escapeHtml(error.message)}</p><button class="button button-outline" type="button" data-retry-collection="${escapeHtml(collection.id)}">Try again</button></div>`;
  }
}

function renderRoute() {
  const route = currentRoute();
  const collection = collections.find((item) => item.id === route.get("collection"));
  if (!collection) {
    renderCollectionCards();
    return;
  }
  loadCollection(collection);
}

async function start() {
  try {
    const [response, titleResult] = await Promise.all([
      fetch("../data/sources.json"),
      fetch("../data/hadith-books.json").then(async (titleResponse) => {
        if (!titleResponse.ok) throw new Error(`Book-title metadata request failed (${titleResponse.status}).`);
        return titleResponse.json();
      }).catch((error) => ({ loadError: error }))
    ]);
    initializeAccount().catch((error) => console.error("Could not initialize account sync.", error));
    if (!response.ok) throw new Error(`Source metadata request failed (${response.status}).`);
    const metadata = await response.json();
    if (!Array.isArray(metadata.hadith?.collections)) throw new Error("Hadith collection metadata is missing.");
    collections = metadata.hadith.collections;
    if (titleResult.loadError) {
      bookTitleError = titleResult.loadError.message;
      console.error("Could not load Hadith book titles.", titleResult.loadError);
    } else if (!titleResult.collections || typeof titleResult.collections !== "object") {
      bookTitleError = "The title list is invalid.";
      console.error("Could not load Hadith book titles: title metadata is invalid.");
    } else {
      bookTitleCatalog = titleResult;
    }
    renderRoute();
  } catch (error) {
    console.error("Could not load Hadith collection metadata.", error);
    list.innerHTML = `<div class="api-message error-message"><h2>Collection metadata unavailable</h2><p>${escapeHtml(error.message)}</p></div>`;
  }
}

document.addEventListener("click", async (event) => {
  const target = event.target.closest("button, a");
  if (!target) return;
  if (target.matches("[data-open-collection]")) {
    navigate({ collection: target.dataset.openCollection, book: null, chapter: null, row: null, page: null, q: null });
  } else if (target.matches("[data-open-book]")) {
    navigate({ book: target.dataset.openBook, chapter: null, row: null, page: null, q: null });
  } else if (target.matches("[data-open-chapter]")) {
    navigate({ chapter: target.dataset.openChapter, row: null, page: null, q: null });
  } else if (target.matches("[data-back-collections]")) {
    navigate({ collection: null, book: null, chapter: null, row: null, page: null, q: null });
  } else if (target.matches("[data-back-books]")) {
    navigate({ book: null, chapter: null, row: null, page: null, q: null });
  } else if (target.matches("[data-back-book]")) {
    navigate({ chapter: null, row: null, page: null, q: null });
  } else if (target.matches("[data-change-page]")) {
    navigate({ page: target.dataset.changePage });
  } else if (target.matches("[data-browser-route]")) {
    event.preventDefault();
    const destination = new URL(target.href);
    history.pushState(null, "", `${destination.pathname}${destination.search}`);
    renderRoute();
  } else if (target.matches("[data-retry-collection]")) {
    const collection = collections.find((item) => item.id === target.dataset.retryCollection);
    if (collection) loadCollection(collection);
  } else if (target.matches("[data-bookmark-id]")) {
    try {
      const result = await toggleSavedReference({
        id: `hadith:${target.dataset.bookmarkId}`,
        type: "hadith",
        label: target.dataset.bookmarkLabel,
        sourceUrl: target.dataset.sourceUrl
      });
      target.textContent = result.saved ? "Saved" : "Save reference";
      target.classList.toggle("is-saved", result.saved);
      target.setAttribute("aria-pressed", String(result.saved));
      toast(result.error
        ? "Saved on this device; cloud sync failed."
        : result.saved
          ? result.cloudSynced ? "Reference saved to your account." : "Reference saved on this device."
          : "Bookmark removed.");
    } catch (error) {
      console.error("Could not save Hadith reference.", error);
      toast(error.message || "This browser could not save your reference.");
    }
  } else if (target.matches("[data-copy-reference]")) {
    copyText(target.dataset.copyReference);
  } else if (target.matches("[data-share-url]")) {
    shareUrl(target.dataset.shareUrl);
  }
});

document.addEventListener("input", (event) => {
  if (!event.target.matches("#hadith-book-search")) return;
  const route = currentRoute();
  const collection = collections.find((item) => item.id === route.get("collection"));
  const data = collection && dataCache.get(collection.id);
  if (!data) return;
  const query = event.target.value.trim();
  if (query) route.set("q", query);
  else route.delete("q");
  const routeQuery = route.toString();
  history.replaceState(null, "", `${location.pathname}${routeQuery ? `?${routeQuery}` : ""}`);
  const bookNumber = Number(route.get("book"));
  const records = data.records.filter((record) => record.bookNumber === bookNumber);
  const normalizedQuery = query.normalize("NFKC").toLocaleLowerCase();
  const matches = normalizedQuery ? records.filter((record) =>
    `${record.referenceNumber} ${record.inBookReference} ${record.chapterTitle} ${record.englishTranslation}`
      .normalize("NFKC").toLocaleLowerCase().includes(normalizedQuery)
  ) : [];
  const resultContainer = browser.querySelector(".hadith-results-list");
  const chaptersContainer = browser.querySelector(".hadith-chapter-cards");
  if (chaptersContainer) chaptersContainer.hidden = Boolean(normalizedQuery);
  const resultCount = browser.querySelector(".hadith-result-count");
  if (resultCount) resultCount.hidden = !normalizedQuery;
  if (resultContainer) resultContainer.innerHTML = normalizedQuery
    ? matches.slice(0, 20).map(renderRecord).join("") || '<div class="empty-state"><p>No records matched this term in the selected book.</p></div>'
    : "";
  if (resultCount) resultCount.textContent = `${matches.length} matching records in this book`;
});

window.addEventListener("mishyara:saved-references-changed", refreshBookmarks);
window.addEventListener("popstate", renderRoute);
document.querySelector(".menu-toggle").addEventListener("click", (event) => {
  const button = event.currentTarget;
  const expanded = button.getAttribute("aria-expanded") === "true";
  button.setAttribute("aria-expanded", String(!expanded));
  button.setAttribute("aria-label", expanded ? "Open navigation" : "Close navigation");
  document.querySelector("#site-navigation").classList.toggle("open", !expanded);
});

start();
