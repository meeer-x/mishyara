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

export default async function handler(request) {
  if (request.method !== "GET") return json(405, { error: "Use GET to load authentication configuration." });

  const url = process.env.SUPABASE_URL;
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !publishableKey) {
    return json(503, {
      error: "Online account services are not configured. Contact the site administrator."
    });
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    return json(500, { error: "The account service address must be a valid HTTPS URL." });
  }
  if (parsedUrl.protocol !== "https:" && parsedUrl.hostname !== "localhost") {
    return json(500, { error: "The account service address must use HTTPS." });
  }

  return json(200, { url: parsedUrl.origin, publishableKey });
}
