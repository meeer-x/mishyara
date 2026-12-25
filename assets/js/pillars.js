import { fetchSurah } from "./sources.js";

const container = document.querySelector("#pillars-list");
const detail = document.querySelector("#pillar-detail");
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[character]);

function renderPillars(pillars) {
  container.innerHTML = pillars.map((pillar, index) => `
    <article class="knowledge-card">
      <span class="card-index">${String(index + 1).padStart(2, "0")} / PILLAR</span>
      <span class="knowledge-arabic" lang="ar" aria-hidden="true">${escapeHtml(pillar.arabic)}</span>
      <h2>${escapeHtml(pillar.name)}</h2>
      <p class="knowledge-subtitle">${escapeHtml(pillar.transliteration)}</p>
      <p>${escapeHtml(pillar.introduction)}</p>
      <div class="reference-links"><span>QURAN REFERENCES</span>${pillar.references.map((reference) => `<a href="../#quran?surah=${reference.split(":")[0]}&amp;ayah=${reference.split(":")[1]}">${escapeHtml(reference)} ↗</a>`).join("")}</div>
      <a class="topic-open" href="#${escapeHtml(pillar.id)}">Explore this pillar <span aria-hidden="true">→</span></a>
    </article>`).join("");
}

function renderVerse(verse) {
  return `<article class="ayah-card">
    <div class="ayah-card-top"><span class="ayah-reference">QURAN · ${escapeHtml(verse.surah.englishName)} ${verse.surah.number}:${verse.numberInSurah}</span><a class="bookmark-button" href="../#quran?surah=${verse.surah.number}&amp;ayah=${verse.numberInSurah}">Open in Quran library ↗</a></div>
    <p class="ayah-arabic" lang="ar" dir="rtl">${escapeHtml(verse.arabic)}</p>
    <div class="translation-block"><span>SAHEEH INTERNATIONAL · ENGLISH TRANSLATION</span><p>${escapeHtml(verse.english)}</p></div>
    <div class="translation-block urdu-block" lang="ur" dir="rtl"><span>JALANDHRY · اردو ترجمہ</span><p>${escapeHtml(verse.urdu)}</p></div>
    <div class="ayah-actions"><a href="https://api.alquran.cloud/v1/ayah/${verse.number}/en.sahih" target="_blank" rel="noopener noreferrer">AlQuran Cloud source record ↗</a></div>
  </article>`;
}

async function renderDetail(pillars, id) {
  const pillar = pillars.find((item) => item.id === id);
  if (!pillar) {
    if (detail.open) detail.close();
    detail.hidden = true;
    container.hidden = false;
    return;
  }
  detail.hidden = false;
  detail.innerHTML = `
    <button class="back-link" type="button" data-close-detail autofocus>← All five pillars</button>
    <header class="topic-heading"><p class="eyebrow"><span></span> FOUNDATIONS · ${escapeHtml(pillar.transliteration.toUpperCase())}</p><h2 id="pillar-detail-title">${escapeHtml(pillar.name)}</h2><p>${escapeHtml(pillar.introduction)}</p></header>
    <div class="topic-columns">
      <article class="topic-panel"><span class="card-index">CONTEXT &amp; IMPORTANCE</span><h3>Read the sources in context.</h3><p>${escapeHtml(pillar.study)}</p></article>
      <article class="topic-panel"><span class="card-index">PRACTICAL LEARNING</span><h3>Guidance for further study.</h3><p>${escapeHtml(pillar.guidance)}</p></article>
    </div>
    <section class="topic-evidence"><div class="topic-section-title"><p class="eyebrow"><span></span> QURANIC EVIDENCE</p><h3>Open source passages</h3><p>Arabic text and published translations are loaded from the selected source editions; no verse text is generated.</p></div><div id="pillar-evidence" class="ayah-list"><div class="loading-panel"><span class="spinner"></span><span>Loading cited passages…</span></div></div></section>
    <aside class="availability-panel"><span class="availability-symbol" aria-hidden="true">i</span><div><strong>Explore related Hadith separately.</strong><p>This introductory page presents its selected Quran references and does not make a ruling or claim to exhaust the evidence on this topic.</p><a href="../#hadith">Open the Hadith library ↗</a></div></aside>
    <section class="related-topics"><span class="card-index">RELATED PILLARS</span><div>${pillar.related.map((relatedId) => {
      const related = pillars.find((item) => item.id === relatedId);
      return `<a href="#${escapeHtml(related.id)}">${escapeHtml(related.name)} ↗</a>`;
    }).join("")}</div></section>`;
  if (!detail.open) detail.showModal();

  try {
    const verses = await Promise.all(pillar.references.map(async (reference) => {
      const [surahNumber, ayahNumber] = reference.split(":").map(Number);
      const surah = await fetchSurah(surahNumber);
      const verse = surah.find((item) => item.numberInSurah === ayahNumber);
      if (!verse) throw new Error(`Quran ${reference} was not found in the source response.`);
      return verse;
    }));
    document.querySelector("#pillar-evidence").innerHTML = verses.map(renderVerse).join("");
  } catch (error) {
    console.error("Could not load pillar evidence.", error);
    document.querySelector("#pillar-evidence").innerHTML = `<div class="api-message error-message"><h2>Evidence could not be loaded</h2><p>${escapeHtml(error.message)}</p></div>`;
  }
}

async function start() {
  try {
    const response = await fetch("../data/pillars.json");
    if (!response.ok) throw new Error(`Pillar content request failed (${response.status}).`);
    const pillars = await response.json();
    renderPillars(pillars);
    const renderRoute = () => {
      const id = decodeURIComponent(location.hash.slice(1));
      if (id) {
        renderDetail(pillars, id);
      } else {
        if (detail.open) detail.close();
        detail.hidden = true;
        container.hidden = false;
      }
    };
    detail.addEventListener("close", () => {
      detail.hidden = true;
      container.hidden = false;
      if (location.hash) history.replaceState(null, "", `${location.pathname}${location.search}`);
    });
    detail.addEventListener("click", (event) => {
      if (event.target.matches("[data-close-detail]") || event.target === detail) detail.close();
    });
    window.addEventListener("hashchange", renderRoute);
    renderRoute();
  } catch (error) {
    console.error("Could not load pillar content.", error);
    container.innerHTML = `<div class="api-message error-message"><h2>Pillar content unavailable</h2><p>${escapeHtml(error.message)}</p></div>`;
  }
}

document.querySelector(".menu-toggle").addEventListener("click", (event) => {
  const button = event.currentTarget;
  const expanded = button.getAttribute("aria-expanded") === "true";
  button.setAttribute("aria-expanded", String(!expanded));
  button.setAttribute("aria-label", expanded ? "Open navigation" : "Close navigation");
  document.querySelector("#site-navigation").classList.toggle("open", !expanded);
});

start();
