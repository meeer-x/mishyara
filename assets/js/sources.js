import { expandSearchTerms } from "./search-terms.js";

export const QURAN_API = "https://api.alquran.cloud/v1";
export const QURAN_EDITIONS = ["quran-uthmani", "en.sahih", "ur.jalandhry"];
const STOP_WORDS = new Set([
  "about", "after", "also", "and", "are", "because", "being", "cannot", "could",
  "does", "doing", "during", "feel", "from", "have", "help", "how", "into", "is",
  "keep", "like", "looking", "need", "should", "some", "that", "their", "them",
  "there", "they", "this", "through", "troubling", "want", "what", "when", "where",
  "which", "while", "with", "would", "your"
]);
const TOPIC_TERMS = [
  { match: /\b(backbit|gossip|slander)\w*/i, terms: ["backbite", "slander", "gossip"] },
  { match: /\b(jealous|envy|envious)\w*/i, terms: ["envy", "jealousy", "grudge"] },
  { match: /\b(anger|angry|rage|temper)\w*/i, terms: ["anger", "forgive", "restrain"] },
  { match: /\b(parent|mother|father)\w*/i, terms: ["parents", "kindness", "mother"] },
  { match: /\b(patien|difficult|hardship|struggl|trial)\w*/i, terms: ["patience", "hardship", "ease"] },
  { match: /\b(promise|trust|pledge|oath)\w*/i, terms: ["promise", "fulfill", "trust"] },
  { match: /\b(hopeless|hope|despair|sad|anxious)\w*/i, terms: ["hope", "mercy", "despair"] },
  { match: /\b(pray|prayer|salah)\w*/i, terms: ["prayer", "establish prayer"] },
  { match: /\b(charity|zakat|poor|giving)\w*/i, terms: ["charity", "spend", "zakat"] },
  { match: /\b(fast|fasting|ramadan)\w*/i, terms: ["fasting", "fast"] },
  { match: /\b(hajj|pilgrimage)\w*/i, terms: ["pilgrimage", "hajj"] }
];
const surahCache = new Map();
const SURAH_VERIFICATION_CONCURRENCY = 2;
let fullQuranArabicPromise;

function removeNonAyahBasmala(text, surahNumber) {
  if (surahNumber === 1 || surahNumber === 9) return text;
  const prefix = "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ";
  const sourceText = String(text).replace(/^\uFEFF/u, "").trimStart();
  return sourceText.startsWith(prefix) ? sourceText.slice(prefix.length).trimStart() : sourceText;
}

export async function fetchJson(url, options = {}) {
  const { timeout = 12000, ...requestOptions } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { ...requestOptions, signal: controller.signal });
    if (!response.ok) throw new Error(`Source request failed (${response.status}).`);
    const body = await response.json();
    if (body.code !== 200 || !body.data) throw new Error("The Quran source returned an unexpected response.");
    return body.data;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchSurahIndex() {
  const data = await fetchJson(`${QURAN_API}/surah`);
  if (!Array.isArray(data) || data.length !== 114 || data.some((item) => !Number.isInteger(item.number))) {
    throw new Error("The Quran source did not return the expected Surah index.");
  }
  return data;
}

function normalizeSurahSearchText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase()
    .replace(/[أإآٱ]/gu, "ا")
    .replace(/ى/gu, "ي")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function filterSurahIndex(surahs, query) {
  const input = String(query ?? "").normalize("NFKC").trim();
  if (!input) return surahs;
  if (/^\d+$/.test(input)) {
    const number = Number(input);
    const exactMatch = surahs.filter((surah) => surah.number === number);
    if (exactMatch.length) return exactMatch;
    return surahs.filter((surah) => String(surah.number).startsWith(String(number)));
  }
  const normalizedQuery = normalizeSurahSearchText(input);
  const compactQuery = normalizedQuery.replace(/\s+/g, "");
  if (!compactQuery) return [];
  return surahs.filter((surah) => [surah.englishName, surah.name].some((name) => {
    const normalizedName = normalizeSurahSearchText(name);
    if (compactQuery.length <= 2) {
      return normalizedName.split(/\s+/).some((token) => token.startsWith(compactQuery));
    }
    return normalizedName.replace(/\s+/g, "").includes(compactQuery);
  }));
}

export async function fetchSurah(number) {
  if (!Number.isInteger(number) || number < 1 || number > 114) throw new Error("Choose a Surah numbered 1–114.");
  if (surahCache.has(number)) return surahCache.get(number);
  const editions = await fetchJson(`${QURAN_API}/surah/${number}/editions/${QURAN_EDITIONS.join(",")}`);
  if (!Array.isArray(editions) || editions.length !== QURAN_EDITIONS.length) {
    throw new Error("The Quran source did not return all requested text editions.");
  }
  const [arabic, english, urdu] = editions;
  const expectedEditions = ["quran-uthmani", "en.sahih", "ur.jalandhry"];
  if (![arabic, english, urdu].every((edition, index) =>
    edition.edition?.identifier === expectedEditions[index] &&
    Array.isArray(edition.ayahs) &&
    Array.isArray(arabic.ayahs) &&
    edition.ayahs.length === arabic.ayahs.length
  )) {
    throw new Error("Quran text editions did not align by verse; results were not displayed.");
  }
  const verses = arabic.ayahs.map((ayah, index) => {
    const englishAyah = english.ayahs[index];
    const urduAyah = urdu.ayahs[index];
    if (ayah.numberInSurah !== englishAyah.numberInSurah ||
        ayah.numberInSurah !== urduAyah.numberInSurah ||
        ayah.number !== englishAyah.number ||
        ayah.number !== urduAyah.number) {
      throw new Error("Quran text editions did not align by verse; results were not displayed.");
    }
    return {
      number: ayah.number,
      numberInSurah: ayah.numberInSurah,
      page: ayah.page,
      arabic: removeNonAyahBasmala(ayah.text, number),
      english: englishAyah.text,
      urdu: urduAyah.text,
      surah: {
        number,
        name: arabic.englishName,
        arabicName: arabic.name,
        englishNameTranslation: arabic.englishNameTranslation
      }
    };
  });
  surahCache.set(number, verses);
  return verses;
}

export async function fetchFullQuranArabic() {
  if (!fullQuranArabicPromise) {
    fullQuranArabicPromise = (async () => {
      const [data, surahMetadata] = await Promise.all([
        fetchJson(`${QURAN_API}/quran/quran-uthmani`, { timeout: 30000 }),
        fetchSurahIndex()
      ]);
      if (!Array.isArray(data.surahs) || data.surahs.length !== 114 || surahMetadata.length !== 114) {
        throw new Error("The Quran source did not return all 114 Surahs.");
      }

      let expectedNumber = 1;
      const verses = [];
      for (let surahIndex = 0; surahIndex < data.surahs.length; surahIndex += 1) {
        const surah = data.surahs[surahIndex];
        if (surah.number !== surahIndex + 1 || !Array.isArray(surah.ayahs) ||
            surah.ayahs.length !== surahMetadata[surahIndex].numberOfAyahs) {
          throw new Error("The Quran source returned an incomplete Surah.");
        }
        let expectedInSurah = 1;
        for (const ayah of surah.ayahs) {
          if (ayah.number !== expectedNumber || !Number.isInteger(ayah.numberInSurah) ||
              ayah.numberInSurah !== expectedInSurah ||
              typeof ayah.text !== "string" || !ayah.text.trim()) {
            throw new Error("The Quran source returned incomplete or unordered verse text.");
          }
          verses.push({
            number: ayah.number,
            numberInSurah: ayah.numberInSurah,
            arabic: removeNonAyahBasmala(ayah.text, surah.number),
            surah: {
              number: surah.number,
              name: surah.name,
              englishName: surah.englishName,
              englishNameTranslation: surah.englishNameTranslation
            }
          });
          expectedNumber += 1;
          expectedInSurah += 1;
        }
      }
      if (verses.length !== 6236) throw new Error("The Quran source returned an unexpected total verse count.");
      return verses;
    })().catch((error) => {
      fullQuranArabicPromise = null;
      throw error;
    });
  }
  return fullQuranArabicPromise;
}

export function deriveSearchTerms(question) {
  const normalized = question.normalize("NFKC").trim();
  const topic = TOPIC_TERMS.find((item) => item.match.test(normalized));
  const words = normalized.toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [];
  const uniqueWords = [...new Set(words.filter((word) => !STOP_WORDS.has(word)))];
  const terms = topic ? [...topic.terms, ...uniqueWords] : uniqueWords;
  return expandSearchTerms([...new Set(terms)], { includeArabic: false, maxTerms: 12 });
}

export async function searchQuranEvidence(question) {
  const terms = deriveSearchTerms(question);
  if (!terms.length) return { evidence: [], searchedTerms: [], source: "alquran.cloud" };

  const responses = await Promise.all(terms.map(async (term) => {
    try {
      const data = await fetchJson(`${QURAN_API}/search/${encodeURIComponent(term)}/all/en.sahih`);
      return { term, matches: Array.isArray(data.matches) ? data.matches : [] };
    } catch (error) {
      if (error.message.includes("(404)")) return { term, matches: [] };
      throw error;
    }
  }));

  const ranked = new Map();
  for (const response of responses) {
    for (const match of response.matches) {
      const surahNumber = match.surah && Number(match.surah.number);
      const ayahNumber = Number(match.numberInSurah);
      if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114 || !Number.isInteger(ayahNumber) || ayahNumber < 1) continue;
      const key = `${surahNumber}:${ayahNumber}`;
      const current = ranked.get(key) || { surahNumber, ayahNumber, matchedTerms: new Set(), matchText: match.text };
      current.matchedTerms.add(response.term);
      ranked.set(key, current);
    }
  }

  const candidates = [...ranked.values()]
    .sort((a, b) => b.matchedTerms.size - a.matchedTerms.size || a.surahNumber - b.surahNumber || a.ayahNumber - b.ayahNumber)
    .slice(0, 12);
  const surahNumbers = [...new Set(candidates.map((item) => item.surahNumber))];
  const surahRecords = [];
  for (let index = 0; index < surahNumbers.length; index += SURAH_VERIFICATION_CONCURRENCY) {
    const batch = await Promise.all(surahNumbers
      .slice(index, index + SURAH_VERIFICATION_CONCURRENCY)
      .map(async (number) => [number, await fetchSurah(number)]));
    surahRecords.push(...batch);
  }
  const surahMap = new Map(surahRecords);
  const evidence = [];

  for (const candidate of candidates) {
    const verse = surahMap.get(candidate.surahNumber).find((item) => item.numberInSurah === candidate.ayahNumber);
    if (!verse || verse.english.normalize("NFKC").trim() !== String(candidate.matchText).normalize("NFKC").trim() || !verse.arabic) continue;
    evidence.push({
      ...verse,
      matchedTerms: [...candidate.matchedTerms],
      reference: `${candidate.surahNumber}:${candidate.ayahNumber}`,
      sourceUrl: `${QURAN_API}/ayah/${verse.number}/en.sahih`
    });
    if (evidence.length === 8) break;
  }
  return { evidence, searchedTerms: terms, source: "alquran.cloud" };
}
