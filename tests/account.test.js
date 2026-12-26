import assert from "node:assert/strict";
import { test } from "node:test";
import { validateUsername } from "../assets/js/account.js";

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
