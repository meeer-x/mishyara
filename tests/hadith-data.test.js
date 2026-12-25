import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  fetchCollectionRows,
  findHadithReference,
  getHadithBookInfo,
  loadHadithCollection,
  normalizeHadithRecord,
  scoreHadithRecord,
  searchHadithCollections
} from "../assets/js/hadith-data.js";

const collection = {
  id: "bukhari",
  name: "Sahih al-Bukhari",
  slug: "bukhari",
  dataFile: "Sahih%20al-Bukhari.json"
};
const bookCatalog = JSON.parse(await readFile(new URL("../data/hadith-books.json", import.meta.url), "utf8"));

function row(overrides = {}) {
  return {
    Book: "Sahih al-Bukhari",
    Chapter_Number: 1,
    Chapter_Title_Arabic: "باب",
    Chapter_Title_English: "Chapter: Patience during hardship",
    Arabic_Text: "وَاصْبِرُوا",
    English_Text: "Be patient during hardship.",
    Grade: "Hasan (Darussalam)",
    Reference: "https://sunnah.com/bukhari:8a",
    "In-book reference": "Book 1, Hadith 1",
    ...overrides
  };
}

test("normalizes a source-backed record without inventing narrator or translations", () => {
  const record = normalizeHadithRecord(row(), collection, 4);
  assert.equal(record.id, "bukhari:8a:1:1:4");
  assert.equal(record.referenceNumber, "8a");
  assert.equal(record.inBookReference, "Book 1, Hadith 1");
  assert.equal(record.chapterTitle, "Patience during hardship");
  assert.equal(record.grade, "Hasan");
  assert.equal(record.gradingSource, "Darussalam");
  assert.equal(record.narrator, null);
  assert.equal(record.urduTranslation, null);
  assert.equal(record.sourceUrl, "https://sunnah.com/bukhari:8a");
});

test("provides named books and source links for every represented collection", () => {
  const expectedCounts = {
    bukhari: 97,
    muslim: 56,
    abudawud: 43,
    tirmidhi: 49,
    nasai: 51,
    ibnmajah: 37
  };
  for (const [collectionId, expectedCount] of Object.entries(expectedCounts)) {
    assert.equal(Object.keys(bookCatalog.collections[collectionId]).length, expectedCount);
    for (const [number, book] of Object.entries(bookCatalog.collections[collectionId])) {
      assert.ok(book.title);
      assert.equal(book.sourceUrl, `https://sunnah.com/${collectionId}/${number}`);
    }
  }
  assert.equal(getHadithBookInfo(bookCatalog, "bukhari", 1).title, "Revelation");
  assert.equal(getHadithBookInfo(bookCatalog, "unknown", 1).title, "Book 1");
  assert.equal(getHadithBookInfo(bookCatalog, "bukhari", 1).sourceUrl, "https://sunnah.com/bukhari/1");
});

test("rejects references from the wrong collection or an untrusted host", () => {
  assert.equal(normalizeHadithRecord(row({ Reference: "https://example.com/bukhari:8a" }), collection), null);
  assert.equal(normalizeHadithRecord(row({ Reference: "https://sunnah.com/muslim:8a" }), collection), null);
  assert.equal(normalizeHadithRecord(row({ "In-book reference": "not a reference" }), collection), null);
});

test("encodes the literal percent characters in supplied filenames for HTTP", async () => {
  let requestedUrl;
  const records = await fetchCollectionRows(collection, async (url) => {
    requestedUrl = url;
    return Response.json([row()]);
  });
  assert.equal(requestedUrl, "./data/Sahih%2520al-Bukhari.json");
  assert.equal(records.length, 1);
});

test("loads valid rows, reports malformed rows and allows text fields missing from the file", async () => {
  const result = await loadHadithCollection(collection, {
    fetchImpl: async () => Response.json([
      row(),
      row({ Reference: "https://example.com/not-a-source" }),
      row({ English_Text: "", Arabic_Text: "" })
    ])
  });
  assert.equal(result.rowCount, 3);
  assert.equal(result.records.length, 2);
  assert.equal(result.skippedCount, 1);
  assert.equal(result.records[1].englishTranslation, "");
  assert.equal(result.records[1].arabicText, "");
});

test("search ranks title and text matches and returns only matching supplied records", async () => {
  const rows = [
    row(),
    row({
      Chapter_Title_English: "Chapter: Honoring parents",
      English_Text: "A kindness narrated in this report.",
      Reference: "https://sunnah.com/bukhari:9",
      "In-book reference": "Book 2, Hadith 7"
    })
  ];
  const result = await searchHadithCollections([collection], ["patience"], {
    fetchImpl: async () => Response.json(rows)
  });
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].record.referenceNumber, "8a");
  assert.deepEqual(result.results[0].matchedTerms, ["patience"]);
  assert.equal(scoreHadithRecord(result.results[0].record, ["not-present"]), null);
});

test("does not match search words as substrings inside unrelated words", () => {
  const record = normalizeHadithRecord(row({
    Chapter_Title_English: "Chapter: The cure for disease",
    English_Text: "There is no disease except its treatment."
  }), collection);
  assert.equal(scoreHadithRecord(record, ["ease"]), null);
});

test("resolves exact and range-prefixed source references from the selected collection", async () => {
  const rows = [
    row({ Reference: "https://sunnah.com/bukhari:5709-5712" }),
    row({ Reference: "https://sunnah.com/bukhari:6173-6175", "In-book reference": "Book 2, Hadith 2" })
  ];
  const result = await findHadithReference(collection, "5709", {
    fetchImpl: async () => Response.json(rows)
  });
  assert.equal(result.length, 1);
  assert.equal(result[0].referenceNumber, "5709-5712");
});
