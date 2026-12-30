import {
  fetchHadithChapters,
  getHadithBookInfo,
  getHadithCollections,
  loadHadithChapterPage,
  loadHadithRecord,
  searchHadithCollections
} from "./hadith-data.js";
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
let searchTimer;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function requiredText(value) {
  return typeof value === "string" ? value.trim() : "";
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
      <div class="collection-unavailable">${Number(collection.entryCount).toLocaleString()} database records</div>
      <button class="text-link" type="button" data-open-collection="${escapeHtml(collection.id)}">Browse chapters <span aria-hidden="true">→</span></button>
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
  const book = record.bookNumber ? bookInfo(record) : null;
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
    <p class="hadith-numbering">${escapeHtml(record.inBookReference)}${book ? ` · ${escapeHtml(book.title)}` : ""} · Sunnah.com source numbering</p>
    ${chapter}${arabic}${english}${grading}
    <div class="ayah-actions"><button type="button" data-copy-reference="${escapeHtml(referenceLabel(record))}">Copy reference</button><button type="button" data-share-url="${escapeHtml(record.sourceUrl)}">Share</button><a href="${escapeHtml(record.sourceUrl)}" target="_blank" rel="noopener noreferrer">Open original source ↗</a>${options.fullDetails ? "" : `<a class="text-link-button" data-browser-route href="?collection=${encodeURIComponent(record.collectionId)}&amp;chapter=${record.chapterId || ""}&amp;row=${record.rowIndex}">Open full details</a>`}</div>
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

function renderChapterCards(chapters) {
  if (!chapters.length) return '<div class="empty-state"><h2>No chapters are available</h2><p>This collection has no readable chapters in the library.</p></div>';
  return `<div class="hadith-chapter-grid">${chapters.map((chapter) => {
    const title = requiredText(chapter.title_english).replace(/^Chapter:\s*/i, "") || `Chapter ${chapter.chapter_number}`;
    const arabic = chapter.title_arabic
      ? `<p class="hadith-book-arabic" lang="ar" dir="rtl">${escapeHtml(chapter.title_arabic)}</p>`
      : "";
    return `<button class="hadith-chapter-card" type="button" data-open-chapter="${chapter.id}"><span class="card-index">CHAPTER ${chapter.chapter_number}</span><h3>${escapeHtml(title)}</h3>${arabic}<span class="card-link">Open narrations →</span></button>`;
  }).join("")}</div>`;
}

function renderCollectionView(data, route, searchResults = null) {
  const query = route.get("q") || "";
  const hasQuery = Boolean(query);
  const resultRows = searchResults?.results || [];
  return `<div class="hadith-subheading"><button class="back-link" type="button" data-back-collections>← All collections</button><div><p class="eyebrow"><span></span> ${data.collection.entryCount.toLocaleString()} DATABASE RECORDS</p><h3>${escapeHtml(data.collection.name)}</h3><p>Browse chapters or search this collection.</p></div></div>
    <label class="hadith-book-search">Search this collection<input id="hadith-book-search" type="search" value="${escapeHtml(query)}" placeholder="Search text, chapter or reference"></label>
    ${hasQuery
      ? `<p class="hadith-result-count">${resultRows.length} matching records shown${searchResults?.results.length === 12 ? " · top results" : ""}</p><div class="hadith-results-list">${resultRows.map((item) => renderRecord(item.record)).join("") || '<div class="empty-state"><p>No records matched this search.</p></div>'}</div>`
      : `<p class="hadith-library-note">Choose a chapter to load its narrations from the collection database.</p>${renderChapterCards(data.chapters)}`}`;
}

function renderChapterView(data, chapter, pageData, page) {
  const pageCount = Math.max(1, Math.ceil(pageData.rowCount / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const title = requiredText(chapter.title_english).replace(/^Chapter:\s*/i, "") || `Chapter ${chapter.chapter_number}`;
  return `<div class="hadith-subheading"><button class="back-link" type="button" data-back-chapters>← All chapters</button><div><p class="eyebrow"><span></span> CHAPTER ${chapter.chapter_number} · ${pageData.rowCount.toLocaleString()} RECORDS</p><h3>${escapeHtml(title)}</h3>${chapter.title_arabic ? `<p class="hadith-book-arabic" lang="ar" dir="rtl">${escapeHtml(chapter.title_arabic)}</p>` : ""}</div></div>
    <div class="hadith-results-list">${pageData.records.map((record) => renderRecord(record)).join("") || '<div class="empty-state"><p>No narrations are available in this chapter.</p></div>'}</div>
    ${pageData.skippedCount ? `<p class="hadith-library-note">${pageData.skippedCount} source records were excluded because their references did not match the selected collection.</p>` : ""}
    <div class="pagination"><button type="button" data-change-page="${currentPage - 1}" ${currentPage === 0 ? "disabled" : ""}>← Previous</button><span>${pageData.rowCount ? `Records ${currentPage * PAGE_SIZE + 1}–${Math.min((currentPage + 1) * PAGE_SIZE, pageData.rowCount)} of ${pageData.rowCount}` : "No records in this chapter"}</span><button type="button" data-change-page="${currentPage + 1}" ${currentPage >= pageCount - 1 ? "disabled" : ""}>Next →</button></div>`;
}

function renderSingleRecord(record) {
  if (!record) return '<div class="empty-state"><h2>Record not available</h2><p>This record could not be verified in the selected collection.</p></div>';
  const chapterRoute = `?collection=${encodeURIComponent(record.collectionId)}&amp;chapter=${record.chapterId || ""}`;
  return `<div class="hadith-subheading"><a class="back-link" data-browser-route href="${chapterRoute}">← Back to chapter</a><div><p class="eyebrow"><span></span> FULL SOURCE RECORD</p><h3>${escapeHtml(referenceLabel(record))}</h3></div></div>
    <div class="hadith-results-list">${renderRecord(record, { fullDetails: true })}</div>`;
}

async function renderBrowser(data, route) {
  const collection = data.collection;
  const chapterId = Number(route.get("chapter"));
  const rowId = route.get("row");
  let content;
  if (rowId !== null) {
    content = renderSingleRecord(await loadHadithRecord(collection, Number(rowId)));
  } else if (route.get("chapter") !== null) {
    const chapter = data.chapters.find((item) => item.id === chapterId);
    if (!chapter) {
      content = '<div class="empty-state"><h2>Chapter not available</h2><p>This chapter could not be found in the selected collection.</p></div>';
    } else {
      const requestedPage = Math.max(0, Number(route.get("page")) || 0);
      const pageData = await loadHadithChapterPage(collection, chapter.id, requestedPage, PAGE_SIZE);
      const lastPage = Math.max(0, Math.ceil(pageData.rowCount / PAGE_SIZE) - 1);
      const page = Math.min(requestedPage, lastPage);
      const actualPageData = page === requestedPage
        ? pageData
        : await loadHadithChapterPage(collection, chapter.id, page, PAGE_SIZE);
      content = renderChapterView(data, chapter, actualPageData, page);
    }
  } else if (route.get("q")) {
    content = renderCollectionView(data, route, await searchHadithCollections([collection], [route.get("q")]));
  } else {
    content = renderCollectionView(data, route);
  }
  browser.innerHTML = `
    <div class="reader-heading hadith-reader-heading">
      <button class="back-link" type="button" data-back-collections>← All collections</button>
      <div class="reader-title"><p class="eyebrow"><span></span> ${collection.entryCount.toLocaleString()} DATABASE RECORDS</p><h2>${escapeHtml(collection.name)}</h2><p class="reader-arabic-name" lang="ar" dir="rtl">${escapeHtml(collection.arabicName)}</p></div>
      <span class="reader-navigation">${data.chapters.length} chapters</span>
    </div>
    <p class="hadith-library-note">Compiled by ${escapeHtml(collection.compiler)}. Text, grading and numbering are read from the collection database. Verify edition differences at the linked source.</p>
    ${content}
    <p class="reader-source">Records are loaded on demand from the MISHYARA collection database. Sunnah.com source references are preserved for verification.</p>`;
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
  browser.innerHTML = '<div class="loading-panel" role="status"><span class="spinner"></span><span>Loading collection chapters…</span></div>';
  try {
    let data = dataCache.get(collection.id);
    if (!data) {
      data = { collection, chapters: await fetchHadithChapters(collection) };
      dataCache.set(collection.id, data);
    }
    if (sequence !== collectionLoadSequence || currentRoute().get("collection") !== collection.id) return;
    browser.innerHTML = '<div class="loading-panel" role="status"><span class="spinner"></span><span>Loading Hadith records…</span></div>';
    await renderBrowser(data, currentRoute());
    if (sequence !== collectionLoadSequence || currentRoute().get("collection") !== collection.id) return;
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
    collections = await getHadithCollections(metadata.hadith.collections);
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
  } else if (target.matches("[data-open-chapter]")) {
    navigate({ chapter: target.dataset.openChapter, row: null, page: null, q: null });
  } else if (target.matches("[data-back-collections]")) {
    navigate({ collection: null, book: null, chapter: null, row: null, page: null, q: null });
  } else if (target.matches("[data-back-chapters]")) {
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
  if (!collection) return;
  const query = event.target.value.trim().slice(0, 100);
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    if (query) route.set("q", query);
    else route.delete("q");
    route.delete("chapter");
    route.delete("row");
    route.delete("page");
    const routeQuery = route.toString();
    history.replaceState(null, "", `${location.pathname}${routeQuery ? `?${routeQuery}` : ""}`);
    loadCollection(collection);
  }, 250);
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
