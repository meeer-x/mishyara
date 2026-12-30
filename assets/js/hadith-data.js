import { getSupabaseClient } from "./supabase-client.js";
import { expandSearchTerms, normalizeSearchText } from "./search-terms.js";

const HADITH_REFERENCE_PATTERN = /^\d+[a-z]*(?:-\d+[a-z]*)?$/i;
const IN_BOOK_PATTERN = /^Book\s+(\d+)\s*,\s*Hadith\s+(\d+[a-z]*)$/i;
const GRADE_SOURCE_PATTERN = /^(.*?)\s*\(([^()]+)\)\s*$/;
const PAGE_SIZE = 1000;
const RECORD_COLUMNS = "id,book_id,chapter_id,hadith_number,arabic_text,english_text,grade,reference,in_book_reference,hadith_books(id,name),hadith_chapters(id,book_id,chapter_number,title_arabic,title_english)";
const SEARCH_COLUMNS = ["hadith_number", "reference", "in_book_reference", "english_text", "arabic_text"];
export function expandHadithSearchTerms(terms) {
  return expandSearchTerms(terms);
}

function requiredText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizedName(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function databaseError(error, operation) {
  if (error) throw new Error(`Could not ${operation}: ${error.message || "The collection service request failed."}`);
}

function sourceReference(collection, row) {
  const reference = requiredText(row.reference);
  const match = reference.match(/^https:\/\/sunnah\.com\/([a-z0-9]+):(\d+[a-z]*(?:-\d+[a-z]*)?)$/i);
  if (!match || match[1].toLowerCase() !== collection.slug.toLowerCase() ||
      !HADITH_REFERENCE_PATTERN.test(match[2]) ||
      String(row.hadith_number).toLowerCase() !== match[2].toLowerCase()) return null;
  return { url: reference, number: match[2] };
}

export function getHadithBookInfo(catalog, collectionId, bookNumber) {
  const fallback = { title: `Book ${bookNumber}`, titleArabic: "", sourceUrl: null };
  const book = catalog?.collections?.[collectionId]?.[String(bookNumber)];
  if (!book || typeof book.title !== "string" || !book.title.trim()) return fallback;
  const sourceUrl = typeof book.sourceUrl === "string" &&
    book.sourceUrl === `https://sunnah.com/${collectionId}/${bookNumber}`
    ? book.sourceUrl
    : null;
  return {
    title: book.title.trim(),
    titleArabic: requiredText(book.titleArabic),
    sourceUrl
  };
}

export async function getHadithCollections(metadataCollections, options = {}) {
  if (!Array.isArray(metadataCollections)) throw new TypeError("Hadith collection metadata is required.");
  const client = options.client || await getSupabaseClient();
  const { data: books, error } = await client
    .from("hadith_books")
    .select("id,name")
    .order("id");
  databaseError(error, "load Hadith collections");
  if (!Array.isArray(books)) throw new Error("The collection service did not return Hadith collections.");

  const collections = metadataCollections.map((collection) => {
    const match = books.find((book) => normalizedName(book.name) === normalizedName(collection.name));
    if (!match || !Number.isInteger(match.id)) {
      throw new Error(`The collection database is missing ${collection.name}.`);
    }
    return { ...collection, databaseId: match.id, name: match.name };
  });
  if (collections.length !== books.length) {
    throw new Error("The collection database has a collection not described in the library metadata.");
  }
  const counts = await Promise.all(collections.map(async (collection) => {
    const { count, error: countError } = await client
      .from("hadiths")
      .select("id", { count: "exact", head: true })
      .eq("book_id", collection.databaseId);
    databaseError(countError, `count ${collection.name} narrations`);
    return { ...collection, entryCount: count ?? 0 };
  }));
  return counts;
}

export function normalizeHadithRecord(row, collection) {
  if (!row || typeof row !== "object" || !collection || !/^[a-z0-9]+$/i.test(collection.slug || "")) return null;
  const source = sourceReference(collection, row);
  if (!source || row.book_id !== collection.databaseId || !Number.isInteger(row.id)) return null;

  const inBook = requiredText(row.in_book_reference).match(IN_BOOK_PATTERN);
  const chapter = Array.isArray(row.hadith_chapters) ? row.hadith_chapters[0] : row.hadith_chapters;
  const rawGrade = requiredText(row.grade);
  const gradeMatch = rawGrade.match(GRADE_SOURCE_PATTERN);
  return {
    id: `${collection.id}:${row.id}`,
    databaseId: row.id,
    collectionId: collection.id,
    collectionName: collection.name,
    numberingSystem: "Sunnah.com source reference; in-book reference retained separately",
    referenceNumber: source.number,
    inBookReference: requiredText(row.in_book_reference),
    bookNumber: inBook ? Number(inBook[1]) : null,
    chapterId: Number.isInteger(row.chapter_id) ? row.chapter_id : null,
    chapterNumber: Number.isInteger(chapter?.chapter_number) ? chapter.chapter_number : null,
    chapterTitle: requiredText(chapter?.title_english).replace(/^Chapter:\s*/i, ""),
    chapterTitleArabic: requiredText(chapter?.title_arabic),
    narrator: null,
    arabicText: requiredText(row.arabic_text),
    englishTranslation: requiredText(row.english_text),
    urduTranslation: null,
    grade: gradeMatch ? gradeMatch[1].trim() : rawGrade,
    gradingSource: gradeMatch ? gradeMatch[2].trim() : null,
    sourceUrl: source.url,
    rowIndex: row.id
  };
}

export async function fetchHadithChapters(collection, options = {}) {
  if (!collection || !Number.isInteger(collection.databaseId)) {
    throw new TypeError("A database-backed Hadith collection is required.");
  }
  const client = options.client || await getSupabaseClient();
  const chapters = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client
      .from("hadith_chapters")
      .select("id,book_id,chapter_number,title_arabic,title_english")
      .eq("book_id", collection.databaseId)
      .order("chapter_number")
      .range(offset, offset + PAGE_SIZE - 1);
    databaseError(error, `load ${collection.name} chapters`);
    if (!Array.isArray(data)) throw new Error(`${collection.name} chapters are not a record list.`);
    chapters.push(...data);
    if (data.length < PAGE_SIZE) break;
  }
  return chapters.filter((chapter) => Number.isInteger(chapter.id) &&
    chapter.book_id === collection.databaseId && Number.isInteger(chapter.chapter_number));
}

export async function loadHadithChapterPage(collection, chapterId, page = 0, pageSize = 20, options = {}) {
  if (!collection || !Number.isInteger(collection.databaseId) || !Number.isInteger(Number(chapterId)) ||
      !Number.isInteger(page) || page < 0 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new TypeError("A collection, chapter, and valid page range are required.");
  }
  const client = options.client || await getSupabaseClient();
  const { data, error, count } = await client
    .from("hadiths")
    .select(RECORD_COLUMNS, { count: "exact" })
    .eq("book_id", collection.databaseId)
    .eq("chapter_id", Number(chapterId))
    .order("id")
    .range(page * pageSize, page * pageSize + pageSize - 1);
  databaseError(error, `load ${collection.name} narrations`);
  if (!Array.isArray(data)) throw new Error(`${collection.name} narrations are not a record list.`);
  const records = data.map((row) => normalizeHadithRecord(row, collection));
  const skippedCount = records.filter((record) => !record).length;
  return {
    records: records.filter(Boolean),
    rowCount: count ?? data.length,
    skippedCount
  };
}

export async function loadHadithRecord(collection, databaseId, options = {}) {
  if (!Number.isInteger(Number(databaseId))) throw new TypeError("A valid Hadith record id is required.");
  const client = options.client || await getSupabaseClient();
  const { data, error } = await client
    .from("hadiths")
    .select(RECORD_COLUMNS)
    .eq("book_id", collection.databaseId)
    .eq("id", Number(databaseId))
    .maybeSingle();
  databaseError(error, "load the Hadith record");
  return data ? normalizeHadithRecord(data, collection) : null;
}

function searchableText(record) {
  const text = `${record.referenceNumber} ${record.inBookReference} ${record.chapterTitle} ${record.chapterTitleArabic} ${record.arabicText} ${record.englishTranslation}`;
  const normalized = normalizeSearchText(text);
  return ` ${normalized} `;
}

export function scoreHadithRecord(record, terms) {
  const haystack = searchableText(record);
  const normalizedTerms = [...new Set(terms.map(normalizeSearchText).filter(Boolean))];
  const matchedTerms = normalizedTerms.filter((term) => {
    if (haystack.includes(` ${term} `)) return true;
    return /\p{Script=Arabic}/u.test(term) && haystack.includes(` ال${term} `);
  });
  if (!matchedTerms.length) return null;
  const title = ` ${normalizeSearchText(`${record.chapterTitle} ${record.chapterTitleArabic}`)} `;
  const titleMatches = matchedTerms.filter((term) => title.includes(` ${term} `)).length;
  return { record, matchedTerms, score: matchedTerms.length + titleMatches * 2 };
}

function ilikeFilter(column, term) {
  const escaped = term.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `${column}.ilike."%${escaped}%"`;
}

function arabicFlexibleFilter(term) {
  const letters = [...term].filter((character) => /\p{Script=Arabic}/u.test(character));
  if (letters.length < 2 || letters.length !== [...term].length) return null;
  return `arabic_text.ilike."%${letters.join("%")}%"`;
}

export async function searchHadithCollections(collections, terms, options = {}) {
  const client = options.client || await getSupabaseClient();
  const validTerms = expandHadithSearchTerms(terms);
  if (!validTerms.length) return { results: [], skippedByCollection: [] };
  const settled = await Promise.all(collections.map(async (collection) => {
    if (options.onProgress) options.onProgress(collection);
    const filters = validTerms.flatMap((term) => {
      const arabicFilter = arabicFlexibleFilter(term);
      return [
        ...SEARCH_COLUMNS.map((column) => ilikeFilter(column, term)),
        ...(arabicFilter ? [arabicFilter] : [])
      ];
    });
    const { data, error } = await client
      .from("hadiths")
      .select(RECORD_COLUMNS)
      .eq("book_id", collection.databaseId)
      .or(filters.join(","))
      .order("id")
      .limit(60);
    databaseError(error, `search ${collection.name}`);
    if (!Array.isArray(data)) throw new Error(`${collection.name} search returned an invalid response.`);
    const results = [];
    let skippedCount = 0;
    for (const row of data) {
      const record = normalizeHadithRecord(row, collection);
      if (!record) {
        skippedCount += 1;
        continue;
      }
      const scored = scoreHadithRecord(record, validTerms);
      if (scored) results.push(scored);
    }
    return { results, skippedCount, name: collection.name };
  }));
  const results = settled.flatMap((item) => item.results);
  const skippedByCollection = settled
    .filter((item) => item.skippedCount)
    .map(({ name, skippedCount }) => ({ name, count: skippedCount }));
  results.sort((left, right) => right.score - left.score ||
    left.record.collectionName.localeCompare(right.record.collectionName) ||
    left.record.databaseId - right.record.databaseId);
  return { results: results.slice(0, 12), skippedByCollection };
}

export async function findHadithReference(collection, referenceNumber, options = {}) {
  const requested = String(referenceNumber || "").toLowerCase();
  if (!HADITH_REFERENCE_PATTERN.test(requested)) return [];
  const client = options.client || await getSupabaseClient();
  const fetchMatches = async (operator, value) => {
    const { data, error } = await client
      .from("hadiths")
      .select(RECORD_COLUMNS)
      .eq("book_id", collection.databaseId)
      [operator]("hadith_number", value)
      .order("id")
      .limit(20);
    databaseError(error, `verify ${collection.name} reference ${requested}`);
    if (!Array.isArray(data)) throw new Error(`${collection.name} reference lookup returned an invalid response.`);
    return data.map((row) => normalizeHadithRecord(row, collection)).filter(Boolean);
  };
  const exact = await fetchMatches("eq", requested);
  const ranges = await fetchMatches("ilike", `${requested}-%`);
  return [...new Map([...exact, ...ranges].map((record) => [record.databaseId, record])).values()];
}
