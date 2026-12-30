const ARABIC_DIACRITICS = /[\u064B-\u065F\u0670\u0640]/gu;
const SEARCH_SYNONYM_GROUPS = [
  ["ablution", "wudu", "wudhu", "wudoo", "وضوء", "الوضوء"],
  ["prayer", "salah", "salaah", "salat", "namaz", "صلاة", "الصلاة"],
  ["prayer call", "adhan", "athaan", "azan", "أذان", "الأذان"],
  ["congregational prayer", "jamaah", "jumuah", "jummah", "جمع", "الجمعة"],
  ["ritual bath", "ghusl", "gusl", "غسل", "الاغتسال"],
  ["fasting", "sawm", "saum", "roza", "صيام", "الصوم"],
  ["charity", "zakat", "zakaat", "zakat al mal", "زكاة", "الزكاة"],
  ["voluntary charity", "sadaqah", "sadaqa", "sadqa", "صدقة", "الصدقة"],
  ["pilgrimage", "hajj", "الحج"],
  ["lesser pilgrimage", "umrah", "umra", "عمرة", "العمرة"],
  ["supplication", "dua", "duaa", "doa", "دعاء", "الدعاء"],
  ["remembrance of Allah", "dhikr", "zikr", "zikrullah", "ذكر", "الذكر"],
  ["repentance", "tawbah", "taubah", "tawba", "استغفار", "توبة", "التوبة"],
  ["patience", "sabr", "صبر", "الصبر"],
  ["trust in Allah", "tawakkul", "tawakul", "توكل", "التوكل"],
  ["gratitude", "shukr", "shukar", "شكر", "الشكر"],
  ["forgiveness", "forgive", "maghfirah", "maghfirat", "مغفرة", "غفران"],
  ["mercy", "rahmah", "rahma", "رحمة", "الرحمة"],
  ["parents", "mother", "father", "walidayn", "والدين", "الوالدين"],
  ["kindness", "good treatment", "ihsan", "إحسان", "الاحسان"],
  ["anger", "rage", "ghadab", "غضب", "الغضب"],
  ["backbiting", "gossip", "ghibah", "gheebah", "غيبة", "الغيبة"],
  ["envy", "jealousy", "hasad", "حسد", "الحسد"],
  ["honesty", "truthfulness", "sidq", "siddiq", "صدق", "الصدق"],
  ["lying", "lie", "falsehood", "kadhb", "كذب", "الكذب"],
  ["promise", "keeping promises", "fulfill", "ahd", "عهد", "الوعد"],
  ["trustworthiness", "trust", "amanah", "amaanah", "أمانة", "الامانة"],
  ["marriage", "nikah", "nikkah", "نکاح", "نكاح"],
  ["divorce", "talaq", "talaaq", "طلاق"],
  ["modesty", "hijab", "حجاب", "الحياء"],
  ["lawful", "permissible", "halal", "حلال"],
  ["forbidden", "unlawful", "haram", "حرام"],
  ["interest", "usury", "riba", "ربا"],
  ["charity due", "sadaqat al fitr", "zakat al fitr", "zakatul fitr", "زكاة الفطر"],
  ["mosque", "masjid", "مسجد", "المسجد"],
  ["paradise", "heaven", "jannah", "jannat", "جنة", "الجنة"],
  ["hellfire", "hell", "jahannam", "جهنم"],
  ["death", "dying", "mawt", "موت", "الموت"],
  ["hereafter", "afterlife", "akhirah", "akhira", "آخرة", "الآخرة"]
];

function stripArabicDiacritics(value) {
  return value.replace(ARABIC_DIACRITICS, "");
}

export function normalizeSearchText(value) {
  return stripArabicDiacritics(String(value ?? "").normalize("NFKC"))
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function safeSearchTerm(value) {
  return stripArabicDiacritics(String(value ?? "").normalize("NFKC"))
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

const SEARCH_SYNONYMS = new Map(
  SEARCH_SYNONYM_GROUPS.flatMap((terms) => terms.map((term) => [normalizeSearchText(term), terms]))
);

export function expandSearchTerms(terms, options = {}) {
  const maxTerms = Number.isInteger(options.maxTerms) ? options.maxTerms : 20;
  const includeArabic = options.includeArabic !== false;
  const expanded = [];
  for (const rawTerm of Array.isArray(terms) ? terms : []) {
    const term = safeSearchTerm(rawTerm);
    if (!term) continue;
    const variants = SEARCH_SYNONYMS.get(normalizeSearchText(term)) || [term];
    expanded.push(...variants.filter((variant) => includeArabic || !/\p{Script=Arabic}/u.test(variant)));
  }
  return [...new Set(expanded)].slice(0, maxTerms);
}
