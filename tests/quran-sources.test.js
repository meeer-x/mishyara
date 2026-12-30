import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { deriveSearchTerms, fetchSurah } from "../assets/js/sources.js";

const originalFetch = globalThis.fetch;
const basmala = "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ";

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("keeps Bismillah outside non-Fatiha verse text except in Surah 9", async () => {
  const firstAyahText = new Map([
    [1, `${basmala} ٱلْحَمْدُ لِلَّهِ`],
    [2, `${basmala} الٓمٓ`],
    [9, "بَرَآءَةٌۭ مِّنَ ٱللَّهِ"]
  ]);
  globalThis.fetch = async (url) => {
    const surahNumber = Number(new URL(url).pathname.match(/\/surah\/(\d+)\//)[1]);
    const text = firstAyahText.get(surahNumber);
    const makeAyah = (ayahText) => [{
      number: surahNumber,
      numberInSurah: 1,
      page: 1,
      text: ayahText
    }];
    return Response.json({
      code: 200,
      data: [
        { englishName: "Surah", name: "سورة", edition: { identifier: "quran-uthmani" }, ayahs: makeAyah(text) },
        { edition: { identifier: "en.sahih" }, ayahs: makeAyah("Translation") },
        { edition: { identifier: "ur.jalandhry" }, ayahs: makeAyah("ترجمہ") }
      ]
    });
  };

  assert.equal((await fetchSurah(2))[0].arabic, "الٓمٓ");
  assert.equal((await fetchSurah(1))[0].arabic, `${basmala} ٱلْحَمْدُ لِلَّهِ`);
  assert.equal((await fetchSurah(9))[0].arabic, "بَرَآءَةٌۭ مِّنَ ٱللَّهِ");
});

test("expands Quran searches across common transliterations and Arabic input", () => {
  const prayerTerms = deriveSearchTerms("namaz");
  assert.ok(prayerTerms.includes("prayer"));
  assert.ok(prayerTerms.includes("salah"));

  const ablutionTerms = deriveSearchTerms("وضوء");
  assert.ok(ablutionTerms.includes("ablution"));
  assert.ok(ablutionTerms.includes("wudu"));
});
