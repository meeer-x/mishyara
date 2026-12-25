const list = document.querySelector("#schools-list");
const detail = document.querySelector("#school-detail");
const caveat = document.querySelector("#schools-caveat");
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[character]);

function renderList(schools) {
  list.innerHTML = schools.map((school, index) => `
    <article class="school-card">
      <span class="card-index">0${index + 1} / SUNNI LEGAL TRADITION</span>
      <h2>${escapeHtml(school.name)}</h2>
      <p class="school-scholar">${escapeHtml(school.founder)}</p>
      <p>${escapeHtml(school.history)}</p>
      <div class="school-works"><strong>Selected scholarly works</strong><p>${school.works.slice(0, 2).map(escapeHtml).join("; ")}.</p></div>
      <a class="topic-open" href="#${escapeHtml(school.id)}">Explore this school <span aria-hidden="true">→</span></a>
      <span class="school-caveat">Introductory overview · consult primary works and qualified scholars</span>
    </article>`).join("");
}

function renderDetail(schools, id) {
  const school = schools.find((item) => item.id === id);
  if (!school) {
    if (detail.open) detail.close();
    detail.hidden = true;
    list.hidden = false;
    caveat.hidden = false;
    return;
  }
  detail.hidden = false;
  detail.innerHTML = `
    <button class="back-link" type="button" data-close-detail autofocus>← All four schools</button>
    <header class="topic-heading"><p class="eyebrow"><span></span> SUNNI JURISPRUDENCE · INTRODUCTION</p><h2 id="school-detail-title">${escapeHtml(school.name)}</h2><p>Associated scholarly figure: ${escapeHtml(school.founder)}. This is a concise orientation, not a binding legal guide.</p></header>
    <div class="topic-columns">
      <article class="topic-panel"><span class="card-index">HISTORICAL BACKGROUND</span><h3>A tradition developed across generations.</h3><p>${escapeHtml(school.history)}</p></article>
      <article class="topic-panel"><span class="card-index">LEGAL METHODOLOGY</span><h3>Read beyond a single summary.</h3><p>${escapeHtml(school.methodology)}</p></article>
    </div>
    <article class="topic-panel school-formation-panel"><span class="card-index">WHY THIS SCHOOL DEVELOPED</span><h3>Preserving and teaching a scholarly method.</h3><p>${escapeHtml(school.formation)}</p></article>
    <section class="topic-panel scholar-panel"><span class="card-index">SCHOLARS &amp; SELECTED WORKS</span><h3>A small reading list</h3><p class="scholar-list">${school.scholars.map(escapeHtml).join(" · ")}</p><div class="work-list">${school.works.map((work) => `<a href="https://search.worldcat.org/search?q=${encodeURIComponent(work)}" target="_blank" rel="noopener noreferrer">${escapeHtml(work)} <span aria-hidden="true">↗</span></a>`).join("")}</div><p class="catalog-note">Links search library catalogues; availability, editions and translations vary.</p></section>
    <section class="topic-panel differences-panel"><span class="card-index">COMPARATIVE FIQH</span><h3>Differences need issue-specific sourcing.</h3><p>Selected legal differences are not summarized here without reviewed, school-specific primary sources and qualified scholarly commentary. Do not treat this introductory page as a comparison of rulings or as a claim of consensus.</p></section>
    <div class="related-topics"><span class="card-index">EXPLORE ANOTHER SCHOOL</span><div>${schools.filter((item) => item.id !== school.id).map((item) => `<a href="#${escapeHtml(item.id)}">${escapeHtml(item.name)} ↗</a>`).join("")}</div></div>`;
  if (!detail.open) detail.showModal();
}

async function start() {
  try {
    const response = await fetch("../data/schools.json");
    if (!response.ok) throw new Error(`School content request failed (${response.status}).`);
    const schools = await response.json();
    renderList(schools);
    const renderRoute = () => {
      const id = decodeURIComponent(location.hash.slice(1));
      if (id) {
        renderDetail(schools, id);
      } else {
        if (detail.open) detail.close();
        detail.hidden = true;
        list.hidden = false;
        caveat.hidden = false;
      }
    };
    detail.addEventListener("close", () => {
      detail.hidden = true;
      list.hidden = false;
      caveat.hidden = false;
      if (location.hash) history.replaceState(null, "", `${location.pathname}${location.search}`);
    });
    detail.addEventListener("click", (event) => {
      if (event.target.matches("[data-close-detail]") || event.target === detail) detail.close();
    });
    window.addEventListener("hashchange", renderRoute);
    renderRoute();
  } catch (error) {
    console.error("Could not load school content.", error);
    list.innerHTML = `<div class="api-message error-message"><h2>School content unavailable</h2><p>${escapeHtml(error.message)}</p></div>`;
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
