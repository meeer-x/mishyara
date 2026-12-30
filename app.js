import { deriveSearchTerms, fetchFullQuranArabic, fetchSurah, fetchSurahIndex, filterSurahIndex, searchQuranEvidence } from "./assets/js/sources.js";
import { layoutMushafPages, MUSHAF_LINES_PER_PAGE } from "./assets/js/mushaf-layout.js";
import { findHadithReference, getHadithCollections, searchHadithCollections } from "./assets/js/hadith-data.js";
import {
  getAccountState,
  getSavedReferences,
  initializeAccount,
  removeSavedReference,
  sendPasswordReset,
  signIn,
  signOut,
  signUp,
  subscribeAccount,
  syncSavedReferences,
  toggleSavedReference,
  updateUsername,
  updatePassword
} from "./assets/js/account.js";

const PAGE_NAMES = ["home", "ask", "quran", "hadith", "profile", "about"];
const PAGE_TITLES = {
  home: "MISHYARA — Learn. Explore. Reflect.",
  ask: "Ask MISHYARA — Source-led discovery",
  quran: "The Quran — MISHYARA",
  hadith: "Kutub Al Sittah — MISHYARA",
  profile: "Profile — MISHYARA",
  about: "About MISHYARA"
};
const HADITH_REFERENCE = /\b(bukhari|al[- ]?bukhari|sahih al[- ]?bukhari|muslim|sahih muslim|abu dawud|abi dawud|abu dawood|tirmidhi|at[- ]?tirmidhi|nasa['’]?i|nasai|ibn majah)\s*(?:[:#-]\s*|\s+)(\d{1,6}[a-z]*(?:-\d{1,6}[a-z]*)?)\b/i;
const HADITH_SLUGS = {
  bukhari: "bukhari", muslim: "muslim", "abu dawud": "abudawud", "abi dawud": "abudawud",
  "abu dawood": "abudawud", tirmidhi: "tirmidhi", nasai: "nasai", "nasa'i": "nasai",
  "nasa’i": "nasai", "ibn majah": "ibnmajah"
};

let surahIndex = [];
let currentSurah = null;
let currentSurahNumber = 1;
let currentAyahPage = 0;
let currentMushafPage = 1;
let currentMushafRecords = [];
let currentMushafLayout = null;
let currentMushafLayoutWidth = 0;
let mushafPageRequest = 0;
let toastTimer;
let bookmarks = getSavedReferences();
let latestEvidence = null;
let latestQuestion = "";
let activeEvidenceFilter = "all";
let hadithCollections = [];
let hadithMetadataPromise;
let accountMode = "signin";
let accountMessage = "";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function toast(message) {
  const element = document.querySelector("#toast");
  element.textContent = message;
  element.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove("visible"), 3000);
}

function showPage(name, options = {}) {
  const requestedPage = name === "saved" ? "profile" : name;
  const page = PAGE_NAMES.includes(requestedPage) ? requestedPage : "home";
  document.querySelectorAll(".page").forEach((element) => {
    const active = element.id === `page-${page}`;
    element.classList.toggle("active", active);
    element.hidden = !active;
  });
  document.querySelectorAll("[data-route]").forEach((link) => {
    const active = link.dataset.route === page;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  document.title = PAGE_TITLES[page];
  closeMenu();
  if (page === "profile") {
    renderAccountPanel();
    renderBookmarks();
  }
  if (page === "quran") {
    if (options.mushafPage) openMushafPage(options.mushafPage, options.surah, options.ayah);
    else if (options.surah) openSurah(options.surah, options.ayah);
    else showSurahList();
  }
  if (!options.keepPosition) window.scrollTo({ top: 0, behavior: "smooth" });
}

function readRoute() {
  const raw = location.hash.slice(1) || "home";
  const [name, query = ""] = raw.split("?");
  const params = new URLSearchParams(query);
  showPage(name, {
    surah: Number(params.get("surah")) || null,
    ayah: Number(params.get("ayah")) || null,
    mushafPage: Number(params.get("page")) || null
  });
}

function closeMenu() {
  const button = document.querySelector(".menu-toggle");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-label", "Open navigation");
  document.querySelector("#site-navigation").classList.remove("open");
}

function renderCollections(collections) {
  const container = document.querySelector("#hadith-collections");
  container.innerHTML = collections.map((collection, index) => `
    <article class="collection-card">
      <div class="collection-card-top"><span class="card-index">${String(index + 1).padStart(2, "0")} / COLLECTION</span><span class="collection-mark" lang="ar" dir="rtl">${escapeHtml(collection.arabicName)}</span></div>
      <h2>${escapeHtml(collection.name)}</h2>
      <p class="collection-compiler">${escapeHtml(collection.compiler)}</p>
      <p>${escapeHtml(collection.description)}</p>
      <div class="collection-unavailable">${Number(collection.entryCount).toLocaleString()} database records</div>
      <a class="text-link" href="hadith/?collection=${encodeURIComponent(collection.id)}">Browse collection <span aria-hidden="true">→</span></a>
      <a class="text-link publisher-link" href="${escapeHtml(collection.url)}" target="_blank" rel="noopener noreferrer">Open publisher's collection <span aria-hidden="true">↗</span></a>
    </article>`).join("");
}

function configureCollectionSelector(collections) {
  const selector = document.querySelector("#hadith-collection-scope");
  selector.innerHTML = '<option value="all">All Hadith collections</option>' + collections.map((collection) =>
    `<option value="${escapeHtml(collection.id)}">${escapeHtml(collection.name)} only</option>`
  ).join("");
}

function hadithReferenceLabel(record) {
  return `${record.collectionName} ${record.referenceNumber}`;
}

function renderHadithCard(record, options = {}) {
  const isSaved = bookmarks.some((item) => item.id === `hadith:${record.id}`);
  const grading = record.grade
    ? `<p class="hadith-grading"><strong>Grade as supplied:</strong> ${escapeHtml(record.grade)}${record.gradingSource ? ` · ${escapeHtml(record.gradingSource)}` : ""}</p>`
    : `<p class="hadith-grading">No grading is provided in this record.</p>`;
  const arabic = record.arabicText
    ? `<p class="hadith-arabic" lang="ar" dir="rtl">${escapeHtml(record.arabicText)}</p>`
    : `<p class="hadith-text-unavailable">Arabic text is not included in this supplied record.</p>`;
  const english = record.englishTranslation
    ? `<div class="translation-block"><span>SUPPLIED ENGLISH TRANSLATION</span><p>${escapeHtml(record.englishTranslation)}</p></div>`
    : `<p class="hadith-text-unavailable">English translation is not included in this supplied record.</p>`;
  const chapter = record.chapterTitle
    ? `<p class="hadith-chapter">${escapeHtml(record.chapterTitle)}</p>`
    : "";
  const openButton = options.showLibraryLink
    ? `<a class="text-link-button" href="hadith/?collection=${encodeURIComponent(record.collectionId)}&amp;row=${record.rowIndex}">Open in MISHYARA library</a>`
    : "";
  return `<article class="hadith-card">
    <div class="ayah-card-top"><span class="ayah-reference">HADITH · ${escapeHtml(record.collectionName)} ${escapeHtml(record.referenceNumber)}</span><button class="bookmark-button${isSaved ? " is-saved" : ""}" type="button" data-bookmark-hadith="${escapeHtml(record.id)}" data-bookmark-label="${escapeHtml(hadithReferenceLabel(record))}" data-bookmark-url="${escapeHtml(record.sourceUrl)}" aria-pressed="${isSaved}">${isSaved ? "Saved" : "Save reference"}</button></div>
    <p class="hadith-numbering">${escapeHtml(record.inBookReference)} · Sunnah.com source numbering</p>
    ${chapter}${arabic}${english}${grading}
    <div class="ayah-actions"><button type="button" data-copy-hadith="${escapeHtml(hadithReferenceLabel(record))}">Copy reference</button><button type="button" data-share-reference="hadith:${escapeHtml(record.id)}" data-reference-url="${escapeHtml(record.sourceUrl)}">Share</button><a href="${escapeHtml(record.sourceUrl)}" target="_blank" rel="noopener noreferrer">Open original source ↗</a>${openButton}</div>
  </article>`;
}

async function loadMetadata() {
  try {
    const response = await fetch("./data/sources.json");
    if (!response.ok) throw new Error(`Source metadata request failed (${response.status}).`);
    const metadata = await response.json();
    hadithCollections = await getHadithCollections(metadata.hadith.collections);
    renderCollections(hadithCollections);
    configureCollectionSelector(hadithCollections);
  } catch (error) {
    console.error("Could not load Hadith collections.", error);
    document.querySelector("#hadith-collections").innerHTML = `<p class="api-message error-message">Hadith database unavailable: ${escapeHtml(error.message || "Try refreshing the page.")}</p>`;
    document.querySelector("#hadith-collection-scope").innerHTML = '<option value="all">Hadith database unavailable</option>';
  }
}

function renderSurahList(filter = "") {
  const container = document.querySelector("#surah-list");
  const filtered = filterSurahIndex(surahIndex, filter);
  document.querySelector("#surah-total").textContent = `${filtered.length} of ${surahIndex.length}`;
  if (!filtered.length) {
    container.innerHTML = '<div class="empty-state"><h2>No Surah found</h2><p>Try another name or number.</p></div>';
    return;
    return;
  }
  container.innerHTML = filtered.map((surah) => `
    <button class="surah-card" type="button" data-open-surah="${surah.number}">
      <span class="surah-number">${String(surah.number).padStart(3, "0")}</span>
      <span class="surah-name"><strong>${escapeHtml(surah.englishName)}</strong><small>${escapeHtml(surah.englishNameTranslation)} · ${surah.numberOfAyahs} verses</small></span>
      <span class="surah-arabic" lang="ar" dir="rtl">${escapeHtml(surah.name)}</span>
    </button>`).join("");
}

function showSurahList() {
  document.querySelector("#quran-list-view").hidden = false;
  document.querySelector("#quran-reader").hidden = true;
  if (surahIndex.length) renderSurahList(document.querySelector("#surah-filter").value);
}

async function openSurah(number, ayahNumber = null) {
  const surahNumber = Number(number);
  if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) {
    toast("Enter a Surah number from 1 to 114.");
    showSurahList();
    return;
  }
  const reader = document.querySelector("#quran-reader");
  document.querySelector("#quran-list-view").hidden = true;
  reader.hidden = false;
  reader.innerHTML = '<div class="loading-panel" role="status"><span class="spinner"></span><span>Loading source text and translations…</span></div>';
  try {
    currentSurahNumber = surahNumber;
    currentSurah = await fetchSurah(surahNumber);
    const requestedAyah = Number(ayahNumber);
    const validAyah = Number.isInteger(requestedAyah) && requestedAyah >= 1 && requestedAyah <= currentSurah.length;
    if (ayahNumber && !validAyah) toast("That verse number does not exist in this Surah.");
    currentAyahPage = validAyah ? Math.floor((requestedAyah - 1) / 20) : 0;
    currentMushafPage = (validAyah ? currentSurah[requestedAyah - 1] : currentSurah[0]).page;
    renderSurahReader();
    if (validAyah) requestAnimationFrame(() => document.querySelector(`#ayah-${surahNumber}-${requestedAyah}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
  } catch (error) {
    console.error("Could not load Quran chapter.", error);
    reader.innerHTML = `<div class="api-message error-message"><h2>Surah could not be loaded</h2><p>${escapeHtml(error.message || "The Quran source is unavailable right now.")}</p><button class="button button-outline" type="button" data-back-surahs>Back to Surahs</button></div>`;
  }
}

function renderSurahReader() {
  if (!currentSurah) return;
  const meta = currentSurah[0].surah;
  const pageSize = 20;
  const pageCount = Math.ceil(currentSurah.length / pageSize);
  currentAyahPage = Math.min(currentAyahPage, pageCount - 1);
  const start = currentAyahPage * pageSize;
  const verses = currentSurah.slice(start, start + pageSize);
  const container = document.querySelector("#quran-reader");
  container.innerHTML = `
    <div class="reader-heading">
      <button class="back-link" type="button" data-back-surahs>← All Surahs</button>
      <div class="reader-title"><p class="eyebrow"><span></span> ${escapeHtml(meta.englishNameTranslation)} · ${currentSurah.length} AYAT</p><h2>${escapeHtml(meta.englishName)}</h2><p class="reader-arabic-name" lang="ar" dir="rtl">${escapeHtml(meta.arabicName)}</p></div>
      <div class="reader-navigation"><button type="button" data-surah-step="-1" ${currentSurahNumber === 1 ? "disabled" : ""} aria-label="Previous Surah">← Previous</button><span>${currentSurahNumber} / 114</span><button type="button" data-surah-step="1" ${currentSurahNumber === 114 ? "disabled" : ""} aria-label="Next Surah">Next →</button></div>
    </div>
    <div class="reader-mode-switch" role="group" aria-label="Quran reading layout"><button type="button" data-reader-mode="verses" aria-pressed="true">Verse view</button><button type="button" data-reader-mode="mushaf" aria-pressed="false">Full page · 15 lines</button></div>
    <div class="edition-label"><span>ARABIC · UTHMANI</span><span>ENGLISH · SAHEEH INTERNATIONAL</span><span>URDU · JALANDHRY</span></div>
    <div class="ayah-list">${verses.map(renderAyah).join("")}</div>
    <div class="pagination"><button type="button" data-ayah-page="-1" ${currentAyahPage === 0 ? "disabled" : ""}>← Previous verses</button><span>Verses ${start + 1}–${Math.min(start + pageSize, currentSurah.length)} of ${currentSurah.length}</span><button type="button" data-ayah-page="1" ${currentAyahPage >= pageCount - 1 ? "disabled" : ""}>Next verses →</button></div>
    <p class="reader-source">Text and editions are returned live by <a href="https://alquran.cloud/" target="_blank" rel="noopener noreferrer">AlQuran Cloud</a>. Translation rights are subject to each edition's terms.</p>`;
}

function renderAyah(ayah) {
  const id = `quran:${ayah.surah.number}:${ayah.numberInSurah}`;
  const isSaved = bookmarks.some((item) => item.id === id);
  return `<article class="ayah-card" id="ayah-${ayah.surah.number}-${ayah.numberInSurah}">
    <div class="ayah-card-top"><span class="ayah-reference">SURAH ${ayah.surah.number} · VERSE ${ayah.numberInSurah}</span><button class="bookmark-button${isSaved ? " is-saved" : ""}" type="button" data-bookmark-ayah="${ayah.surah.number}:${ayah.numberInSurah}" aria-label="${isSaved ? "Remove bookmark" : "Bookmark"} ${ayah.surah.englishName} ${ayah.numberInSurah}" aria-pressed="${isSaved}">${isSaved ? "Saved" : "Save reference"}</button></div>
    <p class="ayah-arabic" lang="ar" dir="rtl">${escapeHtml(ayah.arabic)}</p>
    <div class="translation-block"><span>SAHEEH INTERNATIONAL · ENGLISH TRANSLATION</span><p>${escapeHtml(ayah.english)}</p></div>
    <div class="translation-block urdu-block" lang="ur" dir="rtl"><span>JALANDHRY · اردو ترجمہ</span><p>${escapeHtml(ayah.urdu)}</p></div>
    <div class="ayah-actions"><button type="button" data-copy-reference="${escapeHtml(ayah.surah.number)}:${escapeHtml(ayah.numberInSurah)}">Copy reference</button><button type="button" data-share-reference="quran:${escapeHtml(ayah.surah.number)}:${escapeHtml(ayah.numberInSurah)}">Share</button><a href="https://api.alquran.cloud/v1/ayah/${ayah.number}/en.sahih" target="_blank" rel="noopener noreferrer">Source record ↗</a></div>
  </article>`;
}

function openMushafPage(pageNumber, surahNumber = null, ayahNumber = null) {
  const page = Number(pageNumber);
  if (!Number.isInteger(page) || page < 1) {
    toast("Choose a Quran reading page from 1 onward.");
    return;
  }
  currentMushafPage = page;
  currentMushafRecords = [];
  document.querySelector("#quran-list-view").hidden = true;
  const reader = document.querySelector("#quran-reader");
  reader.hidden = false;
  reader.innerHTML = `
    <div class="reader-heading">
      <button class="back-link" type="button" data-back-surahs>← All Surahs</button>
      <div class="reader-title"><p class="eyebrow"><span></span> UTHMANI · 15-LINE READER</p><h2>The Quran</h2><p class="reader-arabic-name" lang="ar" dir="rtl">القرآن الكريم</p></div>
      <span class="reader-page-count">PAGE ${page}</span>
    </div>
    <div class="reader-mode-switch" role="group" aria-label="Quran reading layout"><button type="button" data-reader-mode="verses" aria-pressed="false">Verse view</button><button type="button" data-reader-mode="mushaf" aria-pressed="true">Full page · 15 lines</button></div>
    <div id="mushaf-page-content" aria-live="polite"><article class="mushaf-page"><div class="loading-panel" role="status"><span class="spinner"></span><span>Loading Quran page ${page}…</span></div></article></div>
    <p class="reader-source">Arabic Uthmani text is loaded from <a href="https://alquran.cloud/" target="_blank" rel="noopener noreferrer">AlQuran Cloud</a>. Reader pages reflow the Quran into 15 lines and are not publisher page numbers. Open verse view for translations and verse actions.</p>`;
  void loadMushafPage(page, ++mushafPageRequest, { surahNumber, ayahNumber });
}

async function loadMushafPage(page, requestId, anchor = {}) {
  const content = document.querySelector("#mushaf-page-content");
  try {
    if (document.fonts?.ready) await document.fonts.ready;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser cannot measure text for the Mushaf page layout.");
    context.direction = "rtl";
    const preferredFont = window.innerWidth < 600 ? 34 : 38;
    const pageWidth = Math.max(120, content.querySelector(".mushaf-page").clientWidth - 42);
    if (!currentMushafLayout ||
        Math.abs(currentMushafLayoutWidth - pageWidth) > 2 ||
        currentMushafLayout.fontSize > preferredFont) {
      const verses = await fetchFullQuranArabic();
      if (requestId !== mushafPageRequest) return;
      currentMushafLayout = layoutMushafPages(verses, pageWidth, (text, size) => {
        context.font = `400 ${size}px "Noto Naskh Arabic", "Traditional Arabic", "Amiri", serif`;
        return context.measureText(text).width;
      }, { maxFontSize: preferredFont });
      currentMushafLayoutWidth = pageWidth;
    }
    if (requestId !== mushafPageRequest) return;

    let pageIndex = page - 1;
    if (anchor.surahNumber != null && anchor.ayahNumber != null &&
        Number.isInteger(Number(anchor.surahNumber)) && Number.isInteger(Number(anchor.ayahNumber))) {
      pageIndex = currentMushafLayout.pages.findIndex(({ verses }) =>
        verses.some((verse) => verse.surah.number === Number(anchor.surahNumber) &&
          verse.numberInSurah === Number(anchor.ayahNumber))
      );
      if (pageIndex < 0) throw new Error("The requested verse could not be located in the Quran text.");
    }
    if (!currentMushafLayout.pages[pageIndex]) {
      throw new Error(`Choose a Quran reading page from 1 to ${currentMushafLayout.pages.length}.`);
    }
    currentMushafPage = pageIndex + 1;
    const mushafPage = currentMushafLayout.pages[pageIndex];
    currentMushafRecords = mushafPage.verses;
    const firstVerse = mushafPage.verses[0];
    const lastVerse = mushafPage.verses[mushafPage.verses.length - 1];
    const pageLineCount = mushafPage.lines.length;
    const pageCount = currentMushafLayout.pages.length;
    document.querySelector("#quran-reader .reader-page-count").textContent = `PAGE ${currentMushafPage} / ${pageCount}`;

    content.innerHTML = `
      <div class="mushaf-page-meta"><span>${escapeHtml(firstVerse.surah.englishName)} ${firstVerse.surah.number}:${firstVerse.numberInSurah}</span><span>${escapeHtml(mushafPage.surah.englishName)} · Reader page ${currentMushafPage}</span><span>${escapeHtml(lastVerse.surah.englishName)} ${lastVerse.surah.number}:${lastVerse.numberInSurah}</span></div>
      <article class="mushaf-page" aria-label="Quran reader page ${currentMushafPage}">
        <div class="mushaf-lines${currentMushafLayout.overflows ? " mushaf-lines-overflow" : ""}" lang="ar" dir="rtl" style="--mushaf-font-size:${currentMushafLayout.fontSize}px">${mushafPage.lines.map((line, index) => `
          <p class="mushaf-line${line[0]?.isBismillah ? " bismillah-line" : ""}" aria-label="${line[0]?.isBismillah ? "Bismillah" : `Line ${index + 1}`}">${line.map((token) => `${escapeHtml(token.word)}${token.marker ? `<span class="mushaf-verse-marker">${escapeHtml(token.marker)}</span>` : ""}`).join(" ")}</p>`).join("")}</div>
        <div class="mushaf-page-footer"><span>READER PAGE ${currentMushafPage}</span><span>${pageLineCount} of ${MUSHAF_LINES_PER_PAGE} lines</span></div>
      </article>
      <div class="pagination mushaf-pagination"><button type="button" data-mushaf-page="${currentMushafPage - 1}" ${currentMushafPage === 1 ? "disabled" : ""}>← Previous page</button><span>Page ${currentMushafPage} of ${pageCount}</span><button type="button" data-mushaf-page="${currentMushafPage + 1}" ${currentMushafPage >= pageCount ? "disabled" : ""}>Next page →</button></div>
      <button class="mushaf-verse-link" type="button" data-reader-mode="verses">Open translations and verse actions ↗</button>`;
  } catch (error) {
    if (requestId !== mushafPageRequest) return;
    console.error("Could not load Quran Mushaf page.", error);
    content.innerHTML = `<div class="api-message error-message"><h2>Quran page could not be loaded</h2><p>${escapeHtml(error.message || "The Quran source is unavailable right now.")}</p><button class="button button-outline" type="button" data-mushaf-page="${page}">Try again</button></div>`;
  }
}

function parseQuranReference(query) {
  const match = query.match(/\b(?:qur[’']?an\s*)?(\d{1,3})\s*[:/]\s*(\d{1,3})\b/i);
  if (!match) return null;
  const surah = Number(match[1]);
  const ayah = Number(match[2]);
  return surah >= 1 && surah <= 114 && ayah >= 1 ? { surah, ayah } : null;
}

function parseHadithReference(query) {
  const match = query.match(HADITH_REFERENCE);
  if (!match) return null;
  const name = match[1].toLocaleLowerCase().replace(/^sahih\s+/, "").replace(/^al-/, "").replace(/^at-/, "");
  const slug = HADITH_SLUGS[name];
  const collection = hadithCollections.find((item) => item.slug === slug);
  return slug && collection ? { slug, referenceNumber: match[2], collection, label: `${match[1]} ${match[2]}` } : null;
}

async function renderHadithReference(reference) {
  const results = document.querySelector("#evidence-results");
  results.innerHTML = '<div class="loading-panel"><span class="spinner"></span><span>Checking this reference against the Hadith collection…</span></div>';
  try {
    const records = await findHadithReference(reference.collection, reference.referenceNumber);
    renderEvidence(reference.label, {
      evidence: [],
      searchedTerms: [],
      quranSearchPerformed: false,
      hadithSearchPerformed: true,
      hadithEvidence: records,
      directHadith: reference
    });
  } catch (error) {
    renderEvidence(reference.label, {
      evidence: [],
      searchedTerms: [],
      quranSearchPerformed: false,
      hadithSearchPerformed: true,
      hadithEvidence: [],
      hadithError: error.message,
      directHadith: reference
    });
  }
  results.setAttribute("aria-busy", "false");
}

async function submitQuestion(question) {
  const results = document.querySelector("#evidence-results");
  results.setAttribute("aria-busy", "true");
  if (hadithMetadataPromise) await hadithMetadataPromise;
  const hadithReference = parseHadithReference(question);
  if (hadithReference) {
    await renderHadithReference(hadithReference);
    return;
  }
  const sourceScope = document.querySelector("#source-scope").value;
  const shouldSearchQuran = sourceScope !== "hadith";
  const shouldSearchHadith = sourceScope !== "quran";
  const collectionScope = document.querySelector("#hadith-collection-scope").value;
  const collections = collectionScope === "all"
    ? hadithCollections
    : hadithCollections.filter((collection) => collection.id === collectionScope);
  const quranReference = parseQuranReference(question);
  if (quranReference && shouldSearchQuran) {
    results.innerHTML = '<div class="loading-panel"><span class="spinner"></span><span>Verifying the Quran reference…</span></div>';
    try {
      const verses = await fetchSurah(quranReference.surah);
      const verse = verses.find((item) => item.numberInSurah === quranReference.ayah);
      if (!verse) throw new Error("That verse number was not found in the source chapter.");
      renderEvidence(question, {
        evidence: [{
          ...verse,
          reference: `${verse.surah.number}:${verse.numberInSurah}`,
          matchedTerms: [],
          sourceUrl: `https://api.alquran.cloud/v1/ayah/${verse.number}/en.sahih`
        }],
        searchedTerms: [],
        quranSearchPerformed: true,
        hadithSearchPerformed: false,
        directQuran: true
      });
    } catch (error) {
      results.innerHTML = `<div class="api-message error-message"><h2>Reference not verified</h2><p>${escapeHtml(error.message)}</p></div>`;
    } finally {
      results.setAttribute("aria-busy", "false");
    }
    return;
  }
  const searchTerms = deriveSearchTerms(question);
  results.innerHTML = '<div class="loading-panel" role="status"><span class="spinner"></span><span data-search-progress>Searching selected source data…</span></div>';
  const progress = results.querySelector("[data-search-progress]");
  const quranTask = shouldSearchQuran ? (async () => {
    try {
      const response = await fetch("/.netlify/functions/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question })
      });
      if (response.status === 404 || response.status === 501) return await searchQuranEvidence(question);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || `Quran evidence search failed (${response.status}).`);
      return body;
    } catch (error) {
      if (error instanceof TypeError) return await searchQuranEvidence(question);
      throw error;
    }
  })() : Promise.resolve({ evidence: [], searchedTerms: [] });
  const hadithTask = shouldSearchHadith ? searchHadithCollections(collections, searchTerms, {
    onProgress: (collection) => {
      if (progress) progress.textContent = `Searching ${collection.name}…`;
    }
  }) : Promise.resolve({ results: [], skippedByCollection: [] });
  const [quranOutcome, hadithOutcome] = await Promise.allSettled([quranTask, hadithTask]);
  const quranError = quranOutcome.status === "rejected" ? quranOutcome.reason : null;
  const quranResult = quranOutcome.status === "fulfilled" ? quranOutcome.value : { evidence: [], searchedTerms: searchTerms };
  const hadithError = hadithOutcome.status === "rejected" ? hadithOutcome.reason : null;
  const hadithResult = hadithOutcome.status === "fulfilled" ? hadithOutcome.value : { results: [], skippedByCollection: [] };
  renderEvidence(question, {
    ...quranResult,
    quranSearchPerformed: shouldSearchQuran,
    quranError: quranError ? quranError.message : null,
    hadithSearchPerformed: shouldSearchHadith,
    hadithEvidence: hadithResult.results,
    hadithSkippedByCollection: hadithResult.skippedByCollection,
    hadithError: hadithError ? hadithError.message : null,
    searchedTerms: searchTerms
  });
  results.setAttribute("aria-busy", "false");
  if (shouldSearchHadith && !collections.length) {
    document.querySelector("#evidence-results").insertAdjacentHTML("afterbegin", '<div class="api-message error-message"><p>No Hadith collection is configured for the selected filter.</p></div>');
  }
}

function renderSearchError(error) {
  console.error("Evidence search failed.", error);
  document.querySelector("#evidence-results").innerHTML = `<div class="api-message error-message"><h2>Search unavailable</h2><p>${escapeHtml(error.message || "The Quran source could not be reached. Please try again later.")}</p><p>No unverified evidence was displayed.</p></div>`;
}

function renderEvidence(question, result) {
  latestQuestion = question;
  latestEvidence = result;
  activeEvidenceFilter = result.directHadith ? "hadith" : "all";
  drawEvidenceResults();
}

function drawEvidenceResults() {
  const results = document.querySelector("#evidence-results");
  if (!latestEvidence) return;
  const evidence = Array.isArray(latestEvidence.evidence) ? latestEvidence.evidence : [];
  const terms = Array.isArray(latestEvidence.searchedTerms) ? latestEvidence.searchedTerms : deriveSearchTerms(latestQuestion);
  const directHadith = latestEvidence.directHadith;
  const hadithEvidence = Array.isArray(latestEvidence.hadithEvidence) ? latestEvidence.hadithEvidence : [];
  const quranSearched = latestEvidence.quranSearchPerformed !== false;
  const hadithSearched = Boolean(latestEvidence.hadithSearchPerformed);
  const quranLabel = `Quran${quranSearched ? ` (${evidence.length})` : " (not searched)"}`;
  const hadithLabel = `Hadith${hadithSearched ? ` (${hadithEvidence.length})` : " (not searched)"}`;
  const filter = `<div class="evidence-filters" role="group" aria-label="Filter evidence by source">
    <button type="button" data-evidence-filter="all" aria-pressed="${activeEvidenceFilter === "all"}">All sources</button>
    <button type="button" data-evidence-filter="quran" aria-pressed="${activeEvidenceFilter === "quran"}">${quranLabel}</button>
    <button type="button" data-evidence-filter="hadith" aria-pressed="${activeEvidenceFilter === "hadith"}">${hadithLabel}</button>
  </div>`;
  const headingText = directHadith
    ? hadithEvidence.length ? "Hadith reference found in the database" : "Hadith reference not found in the database"
    : latestEvidence.directQuran
      ? "Quran reference verified"
      : evidence.length || hadithEvidence.length
        ? "Source records matching your search"
        : "No source-checked matches found";
  const headingDetail = directHadith
    ? `Reference checked against ${escapeHtml(directHadith.collection.name)} source numbering. Numbering can vary by edition.`
    : latestEvidence.directQuran
      ? "The Surah and verse were checked against the selected Quran source editions."
      : `Search terms: ${terms.map(escapeHtml).join(", ") || "none"}. Quran matches are source-checked translation text; Hadith matches are keyword matches in the selected collections. Neither search is a ruling or scholarly interpretation.`;
  const heading = `<div class="results-heading"><p class="eyebrow"><span></span> RELEVANT ISLAMIC EVIDENCE</p><h2>${headingText}</h2><p>${headingDetail}</p></div>`;
  const cards = activeEvidenceFilter === "hadith" || !quranSearched ? "" : evidence.map((ayah) => `
    <article class="ayah-card evidence-card">
      <div class="ayah-card-top"><span class="ayah-reference">QURAN · ${escapeHtml(ayah.surah.englishName)} ${escapeHtml(ayah.reference)}</span><button class="bookmark-button${bookmarks.some((item) => item.id === `quran:${ayah.surah.number}:${ayah.numberInSurah}`) ? " is-saved" : ""}" type="button" data-bookmark-ayah="${ayah.surah.number}:${ayah.numberInSurah}" aria-pressed="${bookmarks.some((item) => item.id === `quran:${ayah.surah.number}:${ayah.numberInSurah}`)}">${bookmarks.some((item) => item.id === `quran:${ayah.surah.number}:${ayah.numberInSurah}`) ? "Saved" : "Save reference"}</button></div>
      ${ayah.matchedTerms && ayah.matchedTerms.length ? `<p class="match-note"><strong>Your search:</strong> “${escapeHtml(latestQuestion)}”<br><strong>Search terms used:</strong> ${terms.map(escapeHtml).join(", ")}<br><strong>Matched in this translation:</strong> ${ayah.matchedTerms.map(escapeHtml).join(", ")}</p>` : ""}
      <p class="ayah-arabic" lang="ar" dir="rtl">${escapeHtml(ayah.arabic)}</p>
      <div class="translation-block"><span>SAHEEH INTERNATIONAL · ENGLISH TRANSLATION</span><p>${escapeHtml(ayah.english)}</p></div>
      <div class="translation-block urdu-block" lang="ur" dir="rtl"><span>JALANDHRY · اردو ترجمہ</span><p>${escapeHtml(ayah.urdu)}</p></div>
      <div class="ayah-actions"><span>Source: AlQuran Cloud · ${escapeHtml(ayah.surah.englishName)} ${escapeHtml(ayah.reference)}</span><button type="button" data-open-surah="${ayah.surah.number}" data-open-ayah="${ayah.numberInSurah}">Read in context ↗</button><a href="${escapeHtml(ayah.sourceUrl)}" target="_blank" rel="noopener noreferrer">Source record ↗</a></div>
    </article>`).join("");
  let hadithPanel = "";
  if (activeEvidenceFilter !== "quran") {
    if (!hadithSearched) {
      hadithPanel = `<div class="empty-state"><p>Hadith search was not run. Select “Quran and Hadith” or “Hadith only” above and search again.</p></div>`;
    } else if (latestEvidence.hadithError) {
      hadithPanel = `<div class="api-message error-message"><h2>Hadith search unavailable</h2><p>${escapeHtml(latestEvidence.hadithError)} No unverified Hadith was displayed.</p></div>`;
    } else if (hadithEvidence.length) {
      hadithPanel = hadithEvidence.map((item) => {
        const record = item.record || item;
        const matches = item.matchedTerms || [];
        const matchNote = matches.length ? `<p class="match-note"><strong>Your search:</strong> “${escapeHtml(latestQuestion)}”<br><strong>Search terms used:</strong> ${terms.map(escapeHtml).join(", ")}<br><strong>Matched in this narration:</strong> ${matches.map(escapeHtml).join(", ")}</p>` : "";
        return `${matchNote}${renderHadithCard(record, { showLibraryLink: true })}`;
      }).join("");
      const skipped = latestEvidence.hadithSkippedByCollection || [];
      if (skipped.length) hadithPanel += `<p class="data-warning">${skipped.map((item) => `${escapeHtml(item.count)} invalid rows skipped in ${escapeHtml(item.name)}`).join(" · ")}</p>`;
    } else if (directHadith) {
      const sourceUrl = `${directHadith.collection.url}:${encodeURIComponent(directHadith.referenceNumber)}`;
      hadithPanel = `<div class="empty-state"><h2>No matching source record</h2><p>The supplied ${escapeHtml(directHadith.collection.name)} file did not contain an exact match for “${escapeHtml(directHadith.referenceNumber)}”. This does not establish that the narration is absent from other editions.</p><a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">Check the publisher's collection ↗</a></div>`;
    } else {
      hadithPanel = `<div class="empty-state"><h2>No matching Hadith records in the selected files</h2><p>This means the local keyword search found no match in the selected data, not that no relevant Hadith exists. Check other collections or search terms.</p></div>`;
    }
  }
  const quranEmpty = activeEvidenceFilter !== "hadith" && !evidence.length
    ? `<div class="empty-state"><p>${!quranSearched ? "Quran search was not run for this request." : latestEvidence.quranError ? `Quran search unavailable: ${escapeHtml(latestEvidence.quranError)}` : latestEvidence.directHadith ? "A Quran search was not run for this direct Hadith reference." : "No Quran verse matched these terms in the selected published translation. That does not mean no Islamic evidence exists."}</p></div>`
    : "";
  const disclaimer = `<p class="ai-disclosure">No AI-generated explanation is shown. A translation match is not a ruling or scholarly interpretation; take complex questions to a qualified scholar.</p>`;
  results.innerHTML = `${heading}${filter}${cards}${quranEmpty}${hadithPanel}${disclaimer}`;
}

function renderAccountPanel() {
  const panel = document.querySelector("#account-panel");
  if (!panel) return;
  const state = getAccountState();
  const username = typeof state.user?.user_metadata?.username === "string"
    ? state.user.user_metadata.username
    : "";
  const profileLink = document.querySelector("[data-route='profile']");
  if (profileLink) profileLink.textContent = username ? `@${username}` : "Profile";
  const message = accountMessage || state.error;
  const notice = message ? `<p class="account-message${state.error && !accountMessage ? " error-message" : ""}" role="status">${escapeHtml(message)}</p>` : "";

  if (state.status === "loading") {
    panel.innerHTML = '<div class="account-panel"><p>Checking account availability…</p></div>';
    return;
  }
  if (!state.configured) {
    panel.innerHTML = `<div class="account-panel"><span class="card-index">ACCOUNT SYNC UNAVAILABLE</span><h2>Saved references still work on this device.</h2><p>${escapeHtml(state.error || "Account services are not configured.")}</p><p>Online sign-in and saved-reference sync are currently unavailable.</p></div>`;
    return;
  }
  if (state.recovery) {
    panel.innerHTML = `<div class="account-panel"><span class="card-index">ACCOUNT ACCESS</span><h2>Choose a new password.</h2><p>Enter and confirm a new password for your account.</p>${notice}<form id="account-recovery-form" class="account-form"><label>New password<input name="password" type="password" autocomplete="new-password" minlength="8" required></label><label>Confirm password<input name="confirm-password" type="password" autocomplete="new-password" minlength="8" required></label><div class="account-actions"><button class="button button-light" type="submit">Update password</button></div></form></div>`;
    return;
  }
  if (state.user) {
    panel.innerHTML = `<div class="account-panel"><div><span class="card-index">SIGNED IN</span><h2>${username ? `@${escapeHtml(username)}` : escapeHtml(state.user.email || "Your account")}</h2><p>${escapeHtml(state.user.email || "")}</p><p>${state.syncing ? "Syncing your saved references…" : "Your references sync to your account when you are online."}</p></div>${notice}<form id="account-username-form" class="account-form"><label>Username<input name="username" type="text" autocomplete="username" minlength="3" maxlength="24" pattern="[A-Za-z0-9_]{3,24}" value="${escapeHtml(username)}" placeholder="Choose a username" required></label><p class="account-hint">3–24 characters: letters, numbers, and underscores. This name appears in the site navigation.</p><div class="account-actions"><button class="button button-outline" type="submit">Save username</button></div></form><div class="account-actions"><button class="button button-outline" type="button" data-account-action="sync" ${state.syncing ? "disabled" : ""}>Sync saves</button><button class="button button-outline" type="button" data-account-action="signout">Sign out</button></div><p class="hadith-library-note">Signing out keeps this device’s saved references here; it does not delete your cloud saves.</p></div>`;
    return;
  }

  if (accountMode === "reset") {
    panel.innerHTML = `<div class="account-panel"><span class="card-index">ACCOUNT ACCESS</span><h2>Reset your password.</h2><p>Enter your email and we’ll send a recovery link if the account is registered.</p>${notice}<form id="account-auth-form" class="account-form"><label>Email<input name="email" type="email" autocomplete="email" required></label><div class="account-actions"><button class="button button-light" type="submit">Send recovery link</button><button class="button button-outline" type="button" data-account-mode="signin">Back to sign in</button></div></form></div>`;
    return;
  }

  const creating = accountMode === "signup";
  panel.innerHTML = `<div class="account-panel"><span class="card-index">YOUR ACCOUNT</span><h2>${creating ? "Create an account." : "Sign in to sync your saves."}</h2><p>${creating ? "Choose a username, then use your email and a password to create an account." : "Your local saves will be merged into your account after you sign in."}</p>${notice}<form id="account-auth-form" class="account-form">${creating ? '<label>Username<input name="username" type="text" autocomplete="username" minlength="3" maxlength="24" pattern="[A-Za-z0-9_]{3,24}" placeholder="Choose a username" required></label><p class="account-hint">3–24 characters: letters, numbers, and underscores. This name appears in the site navigation.</p>' : ""}<label>Email<input name="email" type="email" autocomplete="email" required></label><label>Password<input name="password" type="password" autocomplete="${creating ? "new-password" : "current-password"}" minlength="8" required></label><div class="account-actions"><button class="button button-light" type="submit">${creating ? "Create account" : "Sign in"}</button>${creating ? '<button class="button button-outline" type="button" data-account-mode="signin">I already have an account</button>' : '<button class="button button-outline" type="button" data-account-mode="signup">Create an account</button>'}</div></form>${creating ? "" : '<button class="account-reset" type="button" data-account-mode="reset">Forgot password?</button>'}</div>`;
}

function refreshBookmarks() {
  document.querySelectorAll("[data-bookmark-ayah]").forEach((button) => {
    const id = `quran:${button.dataset.bookmarkAyah}`;
    const saved = bookmarks.some((item) => item.id === id);
    button.classList.toggle("is-saved", saved);
    button.setAttribute("aria-pressed", String(saved));
    button.textContent = saved ? "Saved" : "Save reference";
  });
  document.querySelectorAll("[data-bookmark-hadith]").forEach((button) => {
    const saved = bookmarks.some((item) => item.id === `hadith:${button.dataset.bookmarkHadith}`);
    button.classList.toggle("is-saved", saved);
    button.setAttribute("aria-pressed", String(saved));
    button.textContent = saved ? "Saved" : "Save reference";
  });
  renderBookmarks();
}

function renderBookmarks() {
  const container = document.querySelector("#saved-list");
  const note = document.querySelector("#profile-storage-note");
  const state = getAccountState();
  if (note) {
    note.textContent = state.user
      ? "Saved references sync to your account. This device keeps a local copy for offline access."
      : state.configured
        ? "You are signed out. Saved references stay on this device until you sign in and sync them."
        : "Account sync is not configured yet. Saved references remain on this device.";
  }
  if (!bookmarks.length) {
    container.innerHTML = '<div class="empty-state"><span aria-hidden="true">⌁</span><h2>No saved references yet.</h2><p>Save a Quran verse or Hadith reference while exploring; it will appear here.</p><a class="button button-light" href="#quran">Browse the Quran <span aria-hidden="true">↗</span></a></div>';
    return;
  }
  container.innerHTML = bookmarks.map((item) => {
    const quran = item.id.startsWith("quran:");
    const quranParts = quran ? item.id.split(":") : [];
    const href = quran ? `#quran?surah=${quranParts[1]}&ayah=${quranParts[2]}` : item.sourceUrl || `https://sunnah.com/${item.id.slice("hadith:".length)}`;
    return `<article class="saved-item"><span class="card-index">${quran ? "QURAN REFERENCE" : "HADITH REFERENCE"}</span><h2>${escapeHtml(item.label)}</h2><div class="saved-item-actions"><a href="${escapeHtml(href)}" ${quran ? "" : 'target="_blank" rel="noopener noreferrer"'}>${quran ? "Open verse" : "Open publisher"} ↗</a><button type="button" data-remove-bookmark="${escapeHtml(item.id)}">Remove</button></div></article>`;
  }).join("");
}

async function saveBookmark(item) {
  try {
    const result = await toggleSavedReference(item);
    bookmarks = getSavedReferences();
    refreshBookmarks();
    if (result.error) {
      toast("Saved on this device; cloud sync failed. Open Profile to retry.");
    } else if (result.saved) {
      toast(result.cloudSynced ? "Reference saved to your account." : "Reference saved on this device.");
    } else {
      toast("Bookmark removed.");
    }
  } catch (error) {
    console.error("Could not update saved reference.", error);
    toast(error.message || "This browser could not update your reference.");
  }
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      toast("Reference copied.");
      return;
    }
    if (copyWithSelection(text)) {
      toast("Reference copied.");
      return;
    }
    throw new Error("Clipboard access is unavailable.");
  } catch (error) {
    console.error("Clipboard access failed.", error);
    toast("Could not copy automatically. Select and copy the reference from the page.");
  }
}

function copyWithSelection(text) {
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.appendChild(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  return copied;
}

async function shareReference(id, explicitUrl = null) {
  const url = new URL(location.href);
  if (explicitUrl) {
    url.href = explicitUrl;
  } else if (id.startsWith("quran:")) {
    const [, surah, ayah] = id.split(":");
    url.hash = `quran?surah=${surah}&ayah=${ayah}`;
  } else {
    url.href = `https://sunnah.com/${id.slice("hadith:".length)}`;
  }
  try {
    if (navigator.share) {
      try {
        await navigator.share({ title: "MISHYARA reference", url: url.href });
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
      }
    }
    await copyText(url.href);
  } catch (error) {
    console.error("Could not share reference.", error);
    toast("This reference could not be shared.");
  }
}

document.querySelectorAll("[data-question-form]").forEach((form) => {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const question = new FormData(form).get("question").trim();
    if (!question) return;
    const askInput = document.querySelector("#ask-question");
    if (askInput) askInput.value = question;
    if (location.hash !== "#ask") location.hash = "ask";
    else showPage("ask");
    submitQuestion(question);
  });
  const textarea = form.querySelector("textarea[name='question']");
  if (textarea) {
    textarea.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      form.requestSubmit();
    });
  }
});

document.addEventListener("click", async (event) => {
  const target = event.target.closest("button, a");
  if (!target) return;
  if (target.matches(".menu-toggle")) {
    const isOpen = target.getAttribute("aria-expanded") === "true";
    target.setAttribute("aria-expanded", String(!isOpen));
    target.setAttribute("aria-label", isOpen ? "Open navigation" : "Close navigation");
    document.querySelector("#site-navigation").classList.toggle("open", !isOpen);
    return;
  }
  if (target.matches("[data-prompt]")) {
    const input = document.querySelector("#ask-question");
    input.value = target.dataset.prompt;
    location.hash = "ask";
    input.focus();
    return;
  }
  if (target.matches("[data-evidence-filter]")) {
    activeEvidenceFilter = target.dataset.evidenceFilter;
    drawEvidenceResults();
    return;
  }
  if (target.matches("[data-open-surah]")) {
    const number = Number(target.dataset.openSurah);
    const ayah = Number(target.dataset.openAyah) || null;
    location.hash = ayah ? `quran?surah=${number}&ayah=${ayah}` : `quran?surah=${number}`;
    return;
  }
  if (target.matches("[data-open-mushaf]")) {
    location.hash = "quran?page=1";
    return;
  }
  if (target.matches("[data-reader-mode='mushaf']")) {
    const verse = currentSurah && currentSurah[Math.min(currentAyahPage * 20, currentSurah.length - 1)];
    const params = new URLSearchParams({ page: "1" });
    if (verse) {
      params.set("surah", String(verse.surah.number));
      params.set("ayah", String(verse.numberInSurah));
    }
    location.hash = `quran?${params}`;
    return;
  }
  if (target.matches("[data-reader-mode='verses']")) {
    const verse = currentMushafRecords[0];
    if (!verse) return;
    location.hash = `quran?surah=${verse.surah.number}&ayah=${verse.numberInSurah}`;
    return;
  }
  if (target.matches("[data-mushaf-page]")) {
    location.hash = `quran?page=${Number(target.dataset.mushafPage)}`;
    return;
  }
  if (target.matches("[data-back-surahs]")) {
    currentSurah = null;
    if (location.hash === "#quran") showSurahList();
    else location.hash = "quran";
    return;
  }
  if (target.matches("[data-surah-step]")) {
    openSurah(currentSurahNumber + Number(target.dataset.surahStep));
    return;
  }
  if (target.matches("[data-ayah-page]")) {
    currentAyahPage += Number(target.dataset.ayahPage);
    renderSurahReader();
    document.querySelector(".reader-heading").scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  if (target.matches("[data-bookmark-ayah]")) {
    const [surahNumber, ayahNumber] = target.dataset.bookmarkAyah.split(":");
    const surah = surahIndex.find((item) => item.number === Number(surahNumber));
    const id = `quran:${surahNumber}:${ayahNumber}`;
    saveBookmark({ id, type: "quran", label: `${surah ? surah.englishName : `Surah ${surahNumber}`} ${ayahNumber}` });
    return;
  }
  if (target.matches("[data-bookmark-hadith]")) {
    const id = `hadith:${target.dataset.bookmarkHadith}`;
    saveBookmark({
      id,
      type: "hadith",
      label: target.dataset.bookmarkLabel || target.dataset.bookmarkHadith,
      sourceUrl: target.dataset.bookmarkUrl
    });
    return;
  }
  if (target.matches("[data-remove-bookmark]")) {
    try {
      await removeSavedReference(target.dataset.removeBookmark);
      bookmarks = getSavedReferences();
      refreshBookmarks();
      toast("Reference removed.");
    } catch (error) {
      console.error("Could not remove saved reference.", error);
      toast(error.message || "The reference could not be removed.");
    }
    return;
  }
  if (target.matches("[data-account-mode]")) {
    accountMode = target.dataset.accountMode;
    accountMessage = "";
    renderAccountPanel();
    return;
  }
  if (target.matches("[data-account-action='signout']")) {
    try {
      await signOut();
      accountMessage = "";
      toast("Signed out. Your device saves are still available.");
    } catch (error) {
      console.error("Could not sign out.", error);
      toast(error.message || "Sign-out failed.");
    }
    return;
  }
  if (target.matches("[data-account-action='sync']")) {
    try {
      await syncSavedReferences();
      bookmarks = getSavedReferences();
      refreshBookmarks();
      toast("Saved references synced.");
    } catch (error) {
      console.error("Could not sync saved references.", error);
      toast("Cloud sync failed. Device saves are unchanged.");
    }
    return;
  }
  if (target.matches("[data-retry-surah-index]")) {
    fetchSurahIndex().then((items) => {
      surahIndex = items;
      renderSurahList(document.querySelector("#surah-filter").value);
    }).catch((error) => {
      console.error("Could not reload the Surah index.", error);
      toast("The Quran index is still unavailable.");
    });
    return;
  }
  if (target.matches("[data-copy-reference]")) {
    copyText(`Quran ${target.dataset.copyReference}`);
    return;
  }
  if (target.matches("[data-copy-hadith]")) {
    copyText(target.dataset.copyHadith);
    return;
  }
  if (target.matches("[data-share-reference]")) shareReference(target.dataset.shareReference, target.dataset.referenceUrl);
});

document.addEventListener("submit", async (event) => {
  if (event.target.matches("#account-username-form")) {
    event.preventDefault();
    const form = event.target;
    const submitButton = form.querySelector("button[type='submit']");
    const username = String(new FormData(form).get("username") || "");
    submitButton.disabled = true;
    accountMessage = "";
    try {
      await updateUsername(username);
      accountMessage = "Your username has been updated.";
    } catch (error) {
      console.error("Could not update profile username.", error);
      accountMessage = error.message || "The username could not be updated.";
    }
    renderAccountPanel();
    return;
  }
  if (event.target.matches("#account-recovery-form")) {
    event.preventDefault();
    const form = event.target;
    const values = new FormData(form);
    const password = String(values.get("password") || "");
    const confirmation = String(values.get("confirm-password") || "");
    if (password !== confirmation) {
      accountMessage = "The passwords do not match.";
      renderAccountPanel();
      return;
    }
    const submitButton = form.querySelector("button[type='submit']");
    submitButton.disabled = true;
    accountMessage = "";
    try {
      await updatePassword(password);
      accountMessage = "Your password has been updated.";
    } catch (error) {
      console.error("Could not update account password.", error);
      accountMessage = error.message || "The password could not be updated. Request a new recovery link.";
    }
    renderAccountPanel();
    return;
  }
  if (!event.target.matches("#account-auth-form")) return;
  event.preventDefault();
  const form = event.target;
  const values = new FormData(form);
  const email = String(values.get("email") || "").trim();
  const password = String(values.get("password") || "");
  const username = String(values.get("username") || "").trim();
  const submitButton = form.querySelector("button[type='submit']");
  submitButton.disabled = true;
  accountMessage = "";
  try {
    if (accountMode === "signup") {
      const signedIn = await signUp(email, password, username);
      accountMode = "signin";
      accountMessage = signedIn
        ? "Your account is ready and your saved references are synced."
        : "Account created. Check your email to confirm it, then sign in.";
    } else if (accountMode === "reset") {
      await sendPasswordReset(email);
      accountMode = "signin";
      accountMessage = "If that address has an account, a password recovery link is on its way.";
    } else {
      await signIn(email, password);
      accountMessage = "";
      accountMode = "signin";
    }
  } catch (error) {
    console.error("Account action failed.", error);
    accountMessage = error.message || "The account request failed. Try again.";
  }
  renderAccountPanel();
});

document.querySelector("#surah-filter").addEventListener("input", (event) => renderSurahList(event.target.value));
document.addEventListener("change", (event) => {
  if (event.target.matches("#source-scope")) {
    document.querySelector("#hadith-collection-scope").disabled = event.target.value === "quran";
  }
});
window.addEventListener("hashchange", readRoute);

hadithMetadataPromise = loadMetadata();
readRoute();
renderAccountPanel();
subscribeAccount(() => {
  bookmarks = getSavedReferences();
  renderAccountPanel();
  refreshBookmarks();
});
window.addEventListener("storage", (event) => {
  if (event.key !== "mishyara.bookmarks.v1") return;
  bookmarks = getSavedReferences();
  refreshBookmarks();
});
initializeAccount();
fetchSurahIndex().then((items) => {
  surahIndex = items;
  renderSurahList(document.querySelector("#surah-filter").value);
}).catch((error) => {
  console.error("Could not load the Surah index.", error);
  document.querySelector("#surah-list").innerHTML = `<div class="api-message error-message"><h2>Quran index unavailable</h2><p>${escapeHtml(error.message)}</p><button class="button button-outline" type="button" data-retry-surah-index>Try again</button></div>`;
});
