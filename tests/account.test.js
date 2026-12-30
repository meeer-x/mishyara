import assert from "node:assert/strict";
import { test } from "node:test";
import { getEmailRedirectUrl, validateUsername } from "../assets/js/account.js";

test("accepts usernames made of 3-24 letters, numbers, and underscores", () => {
  assert.equal(validateUsername("Ammar_4304"), "Ammar_4304");
  assert.equal(validateUsername("abc"), "abc");
  assert.equal(validateUsername("a".repeat(24)), "a".repeat(24));
});

test("rejects usernames outside the allowed length or character set", () => {
  assert.equal(validateUsername("ab"), null);
  assert.equal(validateUsername("a".repeat(25)), null);
  assert.equal(validateUsername("user name"), null);
  assert.equal(validateUsername("user-name"), null);
  assert.equal(validateUsername(""), null);
});

test("uses the published site for email confirmation from local development", () => {
  assert.equal(getEmailRedirectUrl({
    hostname: "localhost",
    origin: "http://localhost:8888"
  }), "https://mishyara.netlify.app");
});

test("keeps the active public origin for email confirmation", () => {
  assert.equal(getEmailRedirectUrl({
    hostname: "mishyara.netlify.app",
    origin: "https://mishyara.netlify.app"
  }), "https://mishyara.netlify.app");
});
