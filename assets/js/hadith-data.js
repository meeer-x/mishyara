const HADITH_REFERENCE_PATTERN = /^\d+[a-z]*(?:-\d+[a-z]*)?$/i;
const IN_BOOK_PATTERN = /^Book\s+(\d+)\s*,\s*Hadith\s+(\d+[a-z]*)$/i;
const GRADE_SOURCE_PATTERN = /^(.*?)\s*\(([^()]+)\)\s*$/;

function requiredText(value) {
  return typeof value === "string" ? value.trim() : "";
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

export function normalizeHadithRecord(row, collection, rowIndex = 0) {
  if (!row || typeof row !== "object" || !collection || !/^[a-z0-9]+$/i.test(collection.slug || "")) return null;
  const inBook = requiredText(row["In-book reference"]).match(IN_BOOK_PATTERN);
  const sourceUrl = requiredText(row.Reference);
  const sourceMatch = sourceUrl.match(/^https:\/\/sunnah\.com\/([a-z0-9]+):(\d+[a-z]*(?:-\d+[a-z]*)?)$/i);
  if (!inBook || !sourceMatch || sourceMatch[1].toLowerCase() !== collection.slug.toLowerCase() ||
      !HADITH_REFERENCE_PATTERN.test(sourceMatch[2])) return null;

  const rawGrade = requiredText(row.Grade);
  const gradeMatch = rawGrade.match(GRADE_SOURCE_PATTERN);
  const bookNumber = Number(inBook[1]);
  const inBookNumber = inBook[2];
  const referenceNumber = sourceMatch[2];
  const id = `${collection.id}:${referenceNumber.toLowerCase()}:${bookNumber}:${inBookNumber.toLowerCase()}:${rowIndex}`;
  return {
    id,
    collectionId: collection.id,
    collectionName: collection.name,
    numberingSystem: "Sunnah.com source reference; in-book reference retained separately",
    referenceNumber,
    inBookReference: `Book ${bookNumber}, Hadith ${inBookNumber}`,
    bookNumber,
    chapterTitle: requiredText(row.Chapter_Title_English).replace(/^Chapter:\s*/i, ""),
    chapterTitleArabic: requiredText(row.Chapter_Title_Arabic),
    narrator: null,
    arabicText: requiredText(row.Arabic_Text),
    englishTranslation: requiredText(row.English_Text),
    urduTranslation: null,
    grade: gradeMatch ? gradeMatch[1].trim() : rawGrade,
    gradingSource: gradeMatch ? gradeMatch[2].trim() : null,
    sourceUrl,
    rowIndex
  };
}

export async function fetchCollectionRows(collection, fetchImpl = fetch, dataBase = "./data/") {
  if (!collection || typeof collection.dataFile !== "string" ||
      !/^[a-z0-9%`'. -]+\.json$/i.test(collection.dataFile)) {
    throw new Error("The selected Hadith collection has an invalid data-file configuration.");
  }
  const response = await fetchImpl(`${dataBase}${encodeURIComponent(collection.dataFile)}`);
  if (!response.ok) throw new Error(`${collection.name} data request failed (${response.status}).`);
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error(`${collection.name} data is not a record list.`);
  return rows;
}

export async function loadHadithCollection(collection, options = {}) {
  const rows = await fetchCollectionRows(collection, options.fetchImpl || fetch, options.dataBase);
  const records = [];
  let skippedCount = 0;
  rows.forEach((row, index) => {
    const record = normalizeHadithRecord(row, collection, index);
    if (record) records.push(record);
    else skippedCount += 1;
  });
  return { collection, records, rowCount: rows.length, skippedCount };
}

function searchableText(record) {
  const text = `${record.referenceNumber} ${record.inBookReference} ${record.chapterTitle} ${record.chapterTitleArabic} ${record.arabicText} ${record.englishTranslation}`
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return ` ${text} `;
}

export function scoreHadithRecord(record, terms) {
  const haystack = searchableText(record);
  const normalizedTerms = [...new Set(terms.map((term) => term.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()).filter(Boolean))];
  const matchedTerms = normalizedTerms.filter((term) => haystack.includes(` ${term} `));
  if (!matchedTerms.length) return null;
  const title = ` ${`${record.chapterTitle} ${record.chapterTitleArabic}`.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  const titleMatches = matchedTerms.filter((term) => title.includes(` ${term} `)).length;
  return { record, matchedTerms, score: matchedTerms.length + titleMatches * 2 };
}

export async function searchHadithCollections(collections, terms, options = {}) {
  const results = [];
  const skippedByCollection = [];
  for (const collection of collections) {
    if (options.onProgress) options.onProgress(collection);
    const rows = await fetchCollectionRows(collection, options.fetchImpl || fetch, options.dataBase);
    let skippedCount = 0;
    rows.forEach((row, index) => {
      const record = normalizeHadithRecord(row, collection, index);
      if (!record) {
        skippedCount += 1;
        return;
      }
      const scored = scoreHadithRecord(record, terms);
      if (scored) results.push(scored);
    });
    if (skippedCount) skippedByCollection.push({ name: collection.name, count: skippedCount });
  }
  results.sort((left, right) => right.score - left.score ||
    left.record.collectionName.localeCompare(right.record.collectionName) ||
    left.record.rowIndex - right.record.rowIndex);
  return { results: results.slice(0, 12), skippedByCollection };
}

export async function findHadithReference(collection, referenceNumber, options = {}) {
  const requested = String(referenceNumber || "").toLowerCase();
  if (!HADITH_REFERENCE_PATTERN.test(requested)) return [];
  const rows = await fetchCollectionRows(collection, options.fetchImpl || fetch, options.dataBase);
  const records = [];
  rows.forEach((row, index) => {
    const record = normalizeHadithRecord(row, collection, index);
    if (!record) return;
    const sourceNumber = record.referenceNumber.toLowerCase();
    if (sourceNumber === requested || sourceNumber.startsWith(`${requested}-`)) records.push(record);
  });
  return records;
}
