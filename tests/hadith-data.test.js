import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  fetchHadithChapters,
  findHadithReference,
  expandHadithSearchTerms,
  getHadithBookInfo,
  getHadithCollections,
  loadHadithChapterPage,
  loadHadithRecord,
  normalizeHadithRecord,
  scoreHadithRecord,
  searchHadithCollections
} from "../assets/js/hadith-data.js";

const collection = {
  id: "bukhari",
  name: "Sahih al-Bukhari",
  slug: "bukhari",
  databaseId: 3
};
const bookCatalog = JSON.parse(await readFile(new URL("../data/hadith-books.json", import.meta.url), "utf8"));
const chapter = {
  id: 21,
  book_id: 3,
  chapter_number: 1,
  title_arabic: "باب",
  title_english: "Chapter: Patience during hardship"
};

function row(overrides = {}) {
  return {
    id: 901,
    book_id: 3,
    chapter_id: chapter.id,
    hadith_number: "8a",
    arabic_text: "وَاصْبِرُوا",
    english_text: "Be patient during hardship.",
    grade: "Hasan (Darussalam)",
    reference: "https://sunnah.com/bukhari:8a",
    in_book_reference: "Book 1, Hadith 1",
    hadith_chapters: chapter,
    ...overrides
  };
}

function mockClient(handler) {
  return {
    from(table) {
      const request = { table, calls: [] };
      const builder = {
        select(...args) { request.calls.push(["select", ...args]); return this; },
        eq(...args) { request.calls.push(["eq", ...args]); return this; },
        ilike(...args) { request.calls.push(["ilike", ...args]); return this; },
        or(...args) { request.calls.push(["or", ...args]); return this; },
        order(...args) { request.calls.push(["order", ...args]); return this; },
        range(...args) { request.calls.push(["range", ...args]); return this; },
        limit(...args) { request.calls.push(["limit", ...args]); return this; },
        maybeSingle() { return Promise.resolve(handler(request, true)); },
        then(resolve, reject) { return Promise.resolve(handler(request, false)).then(resolve, reject); }
      };
      return builder;
    }
  };
}

test("normalizes a Supabase record and preserves supplied grading and both references", () => {
  const record = normalizeHadithRecord(row(), collection);
  assert.equal(record.id, "bukhari:901");
  assert.equal(record.databaseId, 901);
  assert.equal(record.referenceNumber, "8a");
  assert.equal(record.inBookReference, "Book 1, Hadith 1");
  assert.equal(record.chapterTitle, "Patience during hardship");
  assert.equal(record.grade, "Hasan");
  assert.equal(record.gradingSource, "Darussalam");
  assert.equal(record.narrator, null);
  assert.equal(record.urduTranslation, null);
  assert.equal(record.sourceUrl, "https://sunnah.com/bukhari:8a");
});

test("matches database collections by name and loads record counts", async () => {
  const client = mockClient((request) => {
    if (request.table === "hadith_books") {
      return { data: [{ id: 3, name: "Sahih al-Bukhari" }], error: null };
    }
    return { count: 15, error: null };
  });
  const result = await getHadithCollections([collection], { client });
  assert.equal(result[0].databaseId, 3);
  assert.equal(result[0].entryCount, 15);
});

test("provides named books and source links for the library", () => {
  assert.equal(getHadithBookInfo(bookCatalog, "bukhari", 1).title, "Revelation");
  assert.equal(getHadithBookInfo(bookCatalog, "unknown", 1).title, "Book 1");
  assert.equal(getHadithBookInfo(bookCatalog, "bukhari", 1).sourceUrl, "https://sunnah.com/bukhari/1");
});

test("rejects references from another collection or an untrusted source", () => {
  assert.equal(normalizeHadithRecord(row({ reference: "https://example.com/bukhari:8a" }), collection), null);
  assert.equal(normalizeHadithRecord(row({ reference: "https://sunnah.com/muslim:8a" }), collection), null);
  assert.equal(normalizeHadithRecord(row({ hadith_number: "9" }), collection), null);
});

test("loads database chapters with ordered pagination", async () => {
  const client = mockClient((request) => {
    assert.equal(request.table, "hadith_chapters");
    assert.ok(request.calls.some((call) => call[0] === "eq" && call[1] === "book_id" && call[2] === 3));
    assert.ok(request.calls.some((call) => call[0] === "order" && call[1] === "chapter_number"));
    return { data: [chapter], error: null };
  });
  assert.deepEqual(await fetchHadithChapters(collection, { client }), [chapter]);
});

test("loads only the requested chapter page and reports the database count", async () => {
  const client = mockClient((request) => {
    assert.equal(request.table, "hadiths");
    assert.ok(request.calls.some((call) => call[0] === "eq" && call[1] === "chapter_id" && call[2] === 21));
    assert.ok(request.calls.some((call) => call[0] === "range" && call[1] === 20 && call[2] === 39));
    return { data: [row()], count: 55, error: null };
  });
  const result = await loadHadithChapterPage(collection, 21, 1, 20, { client });
  assert.equal(result.rowCount, 55);
  assert.equal(result.records[0].databaseId, 901);
});

test("loads one record by its database id and selected collection", async () => {
  const client = mockClient((request, single) => {
    assert.equal(single, true);
    assert.ok(request.calls.some((call) => call[0] === "eq" && call[1] === "id" && call[2] === 901));
    return { data: row(), error: null };
  });
  assert.equal((await loadHadithRecord(collection, 901, { client })).referenceNumber, "8a");
});

test("searches Supabase and ranks matched Hadith records", async () => {
  const client = mockClient((request) => {
    assert.equal(request.table, "hadiths");
    assert.ok(request.calls.some((call) => call[0] === "or" && call[1].includes("english_text.ilike")));
    return { data: [row()], error: null };
  });
  const result = await searchHadithCollections([collection], ["patience"], { client });
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].record.referenceNumber, "8a");
  assert.deepEqual(result.results[0].matchedTerms, ["patience"]);
  assert.equal(scoreHadithRecord(result.results[0].record, ["not-present"]), null);
});

test("expands wudu transliterations to English and diacritized Arabic Hadith search", async () => {
  const arabicRow = row({
    arabic_text: "عَنْ عُثْمَانَ فِي الْوُضُوءِ",
    english_text: "He described the ablution of the Prophet."
  });
  const client = mockClient((request) => {
    const filter = request.calls.find((call) => call[0] === "or")?.[1] || "";
    assert.ok(filter.includes('english_text.ilike."%ablution%"'));
    assert.ok(filter.includes('arabic_text.ilike."%و%ض%و%ء%"'));
    return { data: [arabicRow], error: null };
  });
  const result = await searchHadithCollections([collection], ["wudu"], { client });
  assert.equal(result.results.length, 1);
  assert.ok(result.results[0].matchedTerms.includes("ablution"));
  assert.ok(result.results[0].matchedTerms.includes("وضوء"));
});

test("expands common prayer and patience terms across transliteration and Arabic", () => {
  const prayerTerms = expandHadithSearchTerms(["namaz"]);
  assert.ok(prayerTerms.includes("prayer"));
  assert.ok(prayerTerms.includes("salah"));
  assert.ok(prayerTerms.includes("صلاة"));

  const patienceTerms = expandHadithSearchTerms(["صَبْر"]);
  assert.ok(patienceTerms.includes("patience"));
  assert.ok(patienceTerms.includes("sabr"));
});

test("does not match search words as substrings inside unrelated words", () => {
  const record = normalizeHadithRecord(row({
    hadith_chapters: { ...chapter, title_english: "Chapter: The cure for disease" },
    english_text: "There is no disease except its treatment."
  }), collection);
  assert.equal(scoreHadithRecord(record, ["ease"]), null);
});

test("resolves exact and range-prefixed references against Supabase", async () => {
  const client = mockClient((request) => {
    const rangeFilter = request.calls.find((call) => call[0] === "ilike" && call[1] === "hadith_number");
    return { data: rangeFilter ? [row({
      hadith_number: "5709-5712",
      reference: "https://sunnah.com/bukhari:5709-5712"
    })] : [], error: null };
  });
  const result = await findHadithReference(collection, "5709", { client });
  assert.equal(result.length, 1);
  assert.equal(result[0].referenceNumber, "5709-5712");
});
