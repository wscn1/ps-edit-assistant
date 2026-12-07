"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const updates = require("../plugin/updates.js");

test("compares stable release versions numerically", () => {
  assert.equal(updates.compareVersions("0.8.10", "0.8.9"), 1);
  assert.equal(updates.compareVersions("v0.8.3", "0.8.3"), 0);
  assert.equal(updates.compareVersions("0.8.2", "0.8.3"), -1);
  assert.equal(updates.parseVersion("v0.8.3-beta"), null);
});

test("accepts only this project's official release URL", () => {
  const data = { tag_name: "v0.9.0", html_url: "https://github.com/wscn1/ps-edit-assistant/releases/tag/v0.9.0" };
  assert.deepEqual(updates.releaseFromResponse(data), { version: "0.9.0", url: data.html_url });
  assert.throws(() => updates.releaseFromResponse({ ...data, html_url: "https://example.com/fake" }));
  assert.throws(() => updates.releaseFromResponse({ ...data, prerelease: true }));
});

test("checks new and already-current versions without downloading or installing", async () => {
  const request = async (url, options) => {
    assert.equal(url, updates.RELEASES_URL.replace("github.com", "api.github.com/repos") + "/latest");
    assert.equal(options.headers.Accept, "application/vnd.github+json");
    return { ok: true, json: async () => ({ tag_name: "v0.8.4", html_url: updates.RELEASES_URL + "/tag/v0.8.4" }) };
  };
  assert.equal((await updates.checkLatest("0.8.3", request)).available, true);
  assert.equal((await updates.checkLatest("0.8.4", request)).available, false);
});
