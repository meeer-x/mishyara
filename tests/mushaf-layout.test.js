import assert from "node:assert/strict";
import { test } from "node:test";
import { layoutMushafPages, MUSHAF_LINES_PER_PAGE } from "../assets/js/mushaf-layout.js";

const ayahs = Array.from({ length: 20 }, (_, index) => ({
  numberInSurah: index < 10 ? index + 1 : index - 9,
  arabic: `word${index} alpha beta gamma delta epsilon zeta eta theta`,
  surah: {
    number: index < 10 ? 1 : 2,
    englishName: index < 10 ? "First" : "Second"
  }
}));

function measure(text, size) {
  return text.length * size * 0.2;
}

test("keeps Surahs on separate pages and renders Bismillah as a non-ayah header", () => {
  const layout = layoutMushafPages(ayahs, 220, measure);

  assert.ok(layout.pages.length > 2);
  assert.equal(layout.pages[0].lines.length, MUSHAF_LINES_PER_PAGE);
  assert.ok(layout.pages.every((page) => page.verses.every((verse) => verse.surah.number === page.surah.number)));
  layout.pages.slice(0, -1).forEach((page, index) => {
    if (layout.pages[index + 1].surah.number === page.surah.number) {
      assert.equal(page.lines.length, MUSHAF_LINES_PER_PAGE);
    }
  });

  const rendered = layout.pages.flatMap((page) => page.lines).flat();
  assert.deepEqual(
    rendered.filter((token) => !token.isBismillah).map((token) => token.word),
    ayahs.flatMap((ayah) => ayah.arabic.split(" "))
  );
  const markers = rendered.filter((token) => token.marker);
  assert.equal(markers.length, ayahs.length);
  assert.ok(markers.every((token) => token.marker.startsWith("\u06dd")));
  const secondSurahFirstPage = layout.pages.findIndex((page) => page.surah.number === 2);
  const basmillahLine = layout.pages[secondSurahFirstPage].lines[0][0];
  assert.equal(basmillahLine.word, "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ");
  assert.equal(basmillahLine.isBismillah, true);
  assert.equal(basmillahLine.verse, undefined);
  assert.ok(layout.pages.flatMap((page) => page.lines)
    .every((line) => measure(line.map((token) => `${token.word}${token.marker}`).join(" "), layout.fontSize) <= 220));
});

test("reduces the preferred text size when individual words exceed a narrow line", () => {
  const layout = layoutMushafPages(ayahs, 60, measure, { minFontSize: 12, maxFontSize: 38 });
  assert.ok(layout.fontSize < 38);
});

test("rejects invalid layout input and verses without Surah references", () => {
  assert.throws(() => layoutMushafPages([], 0, measure), TypeError);
  assert.throws(() => layoutMushafPages([{ arabic: "text" }], 100, measure), /valid Surah verse number/);
});
