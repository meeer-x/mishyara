import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import handler from "../netlify/functions/auth-config.js";

const savedEnvironment = {
  url: process.env.SUPABASE_URL,
  publishableKey: process.env.SUPABASE_PUBLISHABLE_KEY,
  anonKey: process.env.SUPABASE_ANON_KEY
};

afterEach(() => {
  if (savedEnvironment.url === undefined) delete process.env.SUPABASE_URL;
  else process.env.SUPABASE_URL = savedEnvironment.url;
  if (savedEnvironment.publishableKey === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY;
  else process.env.SUPABASE_PUBLISHABLE_KEY = savedEnvironment.publishableKey;
  if (savedEnvironment.anonKey === undefined) delete process.env.SUPABASE_ANON_KEY;
  else process.env.SUPABASE_ANON_KEY = savedEnvironment.anonKey;
});

test("reports an unconfigured Supabase project without exposing credentials", async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_PUBLISHABLE_KEY;
  delete process.env.SUPABASE_ANON_KEY;

  const response = await handler(new Request("https://example.test/.netlify/functions/auth-config"));
  assert.equal(response.status, 503);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal((await response.json()).error.includes("SUPABASE_URL"), true);
});

test("returns only the public project URL and configured publishable key", async () => {
  process.env.SUPABASE_URL = "https://project.supabase.co/path?ignored=yes";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-key";
  process.env.SUPABASE_ANON_KEY = "legacy-key";

  const response = await handler(new Request("https://example.test/.netlify/functions/auth-config"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    url: "https://project.supabase.co",
    publishableKey: "public-key"
  });
});

test("rejects non-HTTPS project URLs and non-GET requests", async () => {
  process.env.SUPABASE_URL = "http://project.example";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-key";

  const insecureResponse = await handler(new Request("https://example.test/.netlify/functions/auth-config"));
  assert.equal(insecureResponse.status, 500);

  const methodResponse = await handler(new Request("https://example.test/.netlify/functions/auth-config", { method: "POST" }));
  assert.equal(methodResponse.status, 405);
});
