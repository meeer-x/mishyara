import { searchQuranEvidence } from "../../assets/js/sources.js";

const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 18;
const requestWindows = new Map();

export function validateQuestion(value) {
  if (typeof value !== "string") return { error: "Question must be text." };
  const question = value.normalize("NFKC").trim();
  if (!question) return { error: "Enter a question to search." };
  if (question.length > 300) return { error: "Questions must be 300 characters or fewer." };
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(question)) return { error: "Question contains unsupported control characters." };
  return { question };
}

function rateLimited(ip, now = Date.now()) {
  const key = ip || "unknown";
  const active = requestWindows.get(key);
  if (!active || now - active.startedAt >= WINDOW_MS) {
    requestWindows.set(key, { startedAt: now, count: 1 });
    return false;
  }
  active.count += 1;
  return active.count > MAX_REQUESTS_PER_WINDOW;
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

export default async function handler(request, context = {}) {
  if (request.method !== "POST") return json(405, { error: "Use POST for evidence searches." });
  if (rateLimited(context.ip)) return json(429, { error: "Search limit reached. Please wait before trying again." });

  let payload;
  try {
    const contentLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > 4096) return json(413, { error: "Request body is too large." });
    const body = await request.text();
    if (body.length > 4096) return json(413, { error: "Request body is too large." });
    payload = JSON.parse(body);
  } catch {
    return json(400, { error: "Request body must be valid JSON." });
  }

  const validated = validateQuestion(payload && payload.question);
  if (validated.error) return json(400, { error: validated.error });

  try {
    const result = await searchQuranEvidence(validated.question);
    return json(200, {
      query: validated.question,
      ...result,
      limitations: [
        "Search matches terms in the published English Quran translation; it is not a complete semantic search.",
        "This function searches Quran records only; the browser app searches supplied Hadith collection files separately.",
        "No AI-generated ruling or interpretation is provided."
      ]
    });
  } catch (error) {
    console.error("Quran evidence search failed.", error);
    return json(502, { error: "The Quran source could not be reached or verified. No unverified results were returned." });
  }
}
