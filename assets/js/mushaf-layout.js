export const MUSHAF_LINES_PER_PAGE = 15;
const BISMILLAH = "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ";

function toArabicIndic(number) {
  return String(number).replace(/\d/g, (digit) => String.fromCharCode(0x0660 + Number(digit)));
}

function measureLine(line, fontSize, measureText) {
  return measureText(line.map((token) => `${token.word}${token.marker}`).join(" "), fontSize);
}

function wrapTokens(tokens, maxWidth, fontSize, measureText) {
  const lines = [];
  let line = [];

  for (const token of tokens) {
    const candidate = [...line, token];
    if (line.length && measureLine(candidate, fontSize, measureText) > maxWidth) {
      lines.push(line);
      line = [token];
    } else {
      line = candidate;
    }
  }

  if (line.length) lines.push(line);
  return lines;
}

export function layoutMushafPages(ayahs, maxWidth, measureText, options = {}) {
  if (!Array.isArray(ayahs) || typeof measureText !== "function" || !Number.isFinite(maxWidth) || maxWidth <= 0) {
    throw new TypeError("Mushaf layout requires Quran verses, a positive width, and a text measurement function.");
  }

  const surahs = [];
  for (const ayah of ayahs) {
    const words = String(ayah.arabic ?? "").trim().split(/\s+/u).filter(Boolean);
    if (!words.length) continue;
    if (!Number.isInteger(ayah.numberInSurah) || ayah.numberInSurah < 1 ||
        !Number.isInteger(ayah.surah?.number) || ayah.surah.number < 1) {
      throw new TypeError("Every Mushaf verse must have a valid Surah verse number.");
    }
    let surah = surahs[surahs.length - 1];
    if (!surah || surah.number !== ayah.surah.number) {
      surah = {
        number: ayah.surah.number,
        metadata: ayah.surah,
        tokens: [],
        bismillah: ayah.surah.number !== 1 && ayah.surah.number !== 9
      };
      surahs.push(surah);
    }
    words.forEach((word, index) => surah.tokens.push({
      word,
      marker: index === words.length - 1 ? `\u06dd${toArabicIndic(ayah.numberInSurah)}` : "",
      verse: ayah
    }));
  }

  const linesPerPage = options.linesPerPage ?? MUSHAF_LINES_PER_PAGE;
  const minFontSize = options.minFontSize ?? 18;
  const maxFontSize = options.maxFontSize ?? 38;
  const allTokens = surahs.flatMap((surah) => [
    ...(surah.bismillah ? [{ word: BISMILLAH, marker: "" }] : []),
    ...surah.tokens
  ]);
  const fits = (fontSize) => allTokens.every((token) =>
    measureText(`${token.word}${token.marker}`, fontSize) <= maxWidth
  );
  let fontSize = maxFontSize;

  if (!fits(fontSize)) {
    let lower = minFontSize;
    let upper = maxFontSize;
    if (!fits(lower)) fontSize = lower;
    else {
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const midpoint = (lower + upper) / 2;
        if (fits(midpoint)) lower = midpoint;
        else upper = midpoint;
      }
      fontSize = lower;
    }
  }

  const pages = [];
  let totalLines = 0;
  for (const surah of surahs) {
    const lines = [
      ...(surah.bismillah ? [[{ word: BISMILLAH, marker: "", isBismillah: true }]] : []),
      ...wrapTokens(surah.tokens, maxWidth, fontSize, measureText)
    ];
    totalLines += lines.length;
    for (let index = 0; index < lines.length; index += linesPerPage) {
      const pageLines = lines.slice(index, index + linesPerPage);
      const verses = [...new Map(pageLines.flat()
        .filter((token) => token.verse)
        .map((token) => [`${token.verse.surah.number}:${token.verse.numberInSurah}`, token.verse])).values()];
      pages.push({ lines: pageLines, verses, surah: surah.metadata });
    }
  }

  return { pages, fontSize, totalLines, overflows: !fits(fontSize) };
}
