import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import handler, { validateQuestion } from "../netlify/functions/ask.js";
import { filterSurahIndex, searchQuranEvidence } from "../assets/js/sources.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("validates and normalizes submitted questions", () => {
  assert.deepEqual(validateQuestion("  patience  "), { question: "patience" });
  assert.equal(validateQuestion(" ").error, "Enter a question to search.");
  assert.equal(validateQuestion("x".repeat(301)).error, "Questions must be 300 characters or fewer.");
  assert.equal(validateQuestion(null).error, "Question must be text.");
});

test("Surah search matches names and exact numbers, not translation substrings", () => {
  const surahs = [
    { number: 1, englishName: "Al-Faatiha", name: "سُورَةُ ٱلْفَاتِحَةِ", englishNameTranslation: "The Opening" },
    { number: 6, englishName: "Al-An'aam", name: "سُورَةُ ٱلْأَنْعَامِ", englishNameTranslation: "The Cattle" },
    { number: 11, englishName: "Hud", name: "سُورَةُ هُودٍ", englishNameTranslation: "Hud" },
    { number: 102, englishName: "At-Takathur", name: "سُورَةُ التَّكَاثُرِ", englishNameTranslation: "The Rivalry in world increase" },
    { number: 114, englishName: "An-Naas", name: "سُورَةُ النَّاسِ", englishNameTranslation: "Mankind" }
  ];

  assert.deepEqual(filterSurahIndex(surahs, "at").map((surah) => surah.number), [102]);
  assert.deepEqual(filterSurahIndex(surahs, "cattle"), []);
  assert.deepEqual(filterSurahIndex(surahs, "الأنعام").map((surah) => surah.number), [6]);
  assert.deepEqual(filterSurahIndex(surahs, "01").map((surah) => surah.number), [1]);
  assert.deepEqual(filterSurahIndex(surahs, "1").map((surah) => surah.number), [1]);
});

test("rejects non-POST requests without contacting a source", async () => {
  globalThis.fetch = async () => {
    throw new Error("Source should not be called.");
  };
  const response = await handler(new Request("https://example.test/.netlify/functions/ask"));
  assert.equal(response.status, 405);
});

test("rejects malformed and empty requests", async () => {
  const malformed = await handler(new Request("https://example.test/api/ask", { method: "POST", body: "{" }), { ip: "test-invalid" });
  assert.equal(malformed.status, 400);
  const empty = await handler(new Request("https://example.test/api/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: " " })
  }), { ip: "test-empty" });
  assert.equal(empty.status, 400);
});

test("rejects oversized request bodies before source lookup", async () => {
  const response = await handler(new Request("https://example.test/api/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "x".repeat(5000) })
  }), { ip: "test-oversized" });
  assert.equal(response.status, 413);
});

test("returns only Quran matches verified against the source Surah response", async () => {
  const verifiedEnglish = "And We will surely test you with something of fear and hunger and a loss of wealth and lives and fruits, but give good tidings to the patient.";
  globalThis.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname.includes("/search/")) {
      return Response.json({
        code: 200,
        data: {
          matches: [{
            number: 34,
            numberInSurah: 155,
            text: verifiedEnglish,
            surah: { number: 2 }
          }]
        }
      });
    }
    if (parsed.pathname === "/v1/surah/2/editions/quran-uthmani,en.sahih,ur.jalandhry") {
      const makeAyahs = (text) => Array.from({ length: 286 }, (_, index) => ({
        number: index + 1,
        numberInSurah: index + 1,
        text: index === 154 ? text : `verse ${index + 1}`
      }));
      return Response.json({
        code: 200,
        data: [
          { name: "سورة البقرة", englishName: "Al-Baqarah", englishNameTranslation: "The Cow", edition: { identifier: "quran-uthmani" }, ayahs: makeAyahs("وَلَنَبْلُوَنَّكُم") },
          { name: "English", edition: { identifier: "en.sahih" }, ayahs: makeAyahs(verifiedEnglish) },
          { name: "Urdu", edition: { identifier: "ur.jalandhry" }, ayahs: makeAyahs("اور ہم ضرور تمہیں آزمائیں گے") }
        ]
      });
    }
    throw new Error(`Unexpected source URL: ${url}`);
  };

  const response = await handler(new Request("https://example.test/api/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "What guidance is there about patience?" })
  }), { ip: "test-verified" });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.evidence.length, 1);
  assert.equal(body.evidence[0].reference, "2:155");
  assert.equal(body.evidence[0].arabic, "وَلَنَبْلُوَنَّكُم");
  assert.equal(body.evidence[0].urdu, "اور ہم ضرور تمہیں آزمائیں گے");
});

test("does not return a search hit when the source text does not match", async () => {
  globalThis.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname.includes("/search/")) {
      return Response.json({
        code: 200,
        data: { matches: [{ numberInSurah: 1, text: "Unverified text", surah: { number: 1 } }] }
      });
    }
    const ayahs = (text) => Array.from({ length: 7 }, (_, index) => ({ numberInSurah: index + 1, number: index + 1, text }));
    return Response.json({
      code: 200,
      data: [
        { name: "سورة الفاتحة", englishName: "Al-Faatiha", englishNameTranslation: "The Opening", edition: { identifier: "quran-uthmani" }, ayahs: ayahs("بِسْمِ اللَّهِ") },
        { name: "English", edition: { identifier: "en.sahih" }, ayahs: ayahs("In the name of Allah.") },
        { name: "Urdu", edition: { identifier: "ur.jalandhry" }, ayahs: ayahs("شروع اللہ کا نام لے کر") }
      ]
    });
  };
  const response = await handler(new Request("https://example.test/api/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "mercy" })
  }), { ip: "test-mismatch" });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).evidence, []);
});

test("keeps useful Quran matches when another search term has no source matches", async () => {
  const verifiedEnglish = "And seek help through patience and prayer.";
  globalThis.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname.includes("/search/")) {
      if (parsed.pathname.includes("/search/patience/")) return new Response("Not found", { status: 404 });
      return Response.json({
        code: 200,
        data: {
          matches: [{
            numberInSurah: 200,
            text: verifiedEnglish,
            surah: { number: 3 }
          }]
        }
      });
    }
    if (parsed.pathname === "/v1/surah/3/editions/quran-uthmani,en.sahih,ur.jalandhry") {
      const makeAyahs = (text) => Array.from({ length: 200 }, (_, index) => ({
        number: index + 1,
        numberInSurah: index + 1,
        text: index === 199 ? text : `verse ${index + 1}`
      }));
      return Response.json({
        code: 200,
        data: [
          { name: "سورة آل عمران", englishName: "Ali 'Imran", englishNameTranslation: "Family of Imran", edition: { identifier: "quran-uthmani" }, ayahs: makeAyahs("وَاصْبِرُوا وَصَابِرُوا") },
          { name: "English", edition: { identifier: "en.sahih" }, ayahs: makeAyahs(verifiedEnglish) },
          { name: "Urdu", edition: { identifier: "ur.jalandhry" }, ayahs: makeAyahs("اور صبر اور نماز سے مدد لو") }
        ]
      });
    }
    throw new Error(`Unexpected source URL: ${url}`);
  };
  const result = await searchQuranEvidence("What does the Quran say about patience?");
  assert.ok(result.searchedTerms.includes("patience"));
  assert.ok(result.evidence.some((item) => item.reference === "3:200"));
});

test("limits concurrent Quran source-record verification requests", async () => {
  let activeRequests = 0;
  let maxActiveRequests = 0;
  const matches = [60, 61, 62, 63].map((surahNumber) => ({
    numberInSurah: 1,
    text: `verified ${surahNumber}`,
    surah: { number: surahNumber }
  }));

  globalThis.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname.includes("/search/")) {
      return Response.json({ code: 200, data: { matches } });
    }
    const surahNumber = Number(parsed.pathname.match(/\/surah\/(\d+)\//)?.[1]);
    if (!Number.isInteger(surahNumber)) throw new Error(`Unexpected source URL: ${url}`);
    activeRequests += 1;
    maxActiveRequests = Math.max(maxActiveRequests, activeRequests);
    await new Promise((resolve) => setTimeout(resolve, 5));
    activeRequests -= 1;

    const editions = [
      ["quran-uthmani", `arabic ${surahNumber}`],
      ["en.sahih", `verified ${surahNumber}`],
      ["ur.jalandhry", `urdu ${surahNumber}`]
    ].map(([identifier, text]) => ({
      name: `Surah ${surahNumber}`,
      englishName: `Surah ${surahNumber}`,
      englishNameTranslation: `Surah ${surahNumber}`,
      edition: { identifier },
      ayahs: [{ number: surahNumber, numberInSurah: 1, text }]
    }));
    return Response.json({ code: 200, data: editions });
  };

  const result = await searchQuranEvidence("patience");
  assert.equal(maxActiveRequests, 2);
  assert.equal(result.evidence.length, matches.length);
});
