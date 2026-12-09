import test from "node:test";
import assert from "node:assert/strict";
import {
  DUPLICATE_WINDOW_MS,
  decideDuplicateAction,
  findMatchingTab,
  isBlankOrNewTabUrl,
  normalizeUrl,
} from "./deduper.js";

test("isBlankOrNewTabUrl identifies blank and browser new-tab pages", () => {
  assert.equal(isBlankOrNewTabUrl(undefined), true);
  assert.equal(isBlankOrNewTabUrl(""), true);
  assert.equal(isBlankOrNewTabUrl("about:blank"), true);
  assert.equal(isBlankOrNewTabUrl("chrome://newtab/"), true);
  assert.equal(isBlankOrNewTabUrl("chrome://new-tab-page/"), true);
  assert.equal(isBlankOrNewTabUrl("https://example.com"), false);
});

test("normalizeUrl normalizes origins and ignores internal/blank/extension URLs", () => {
  assert.equal(normalizeUrl("https://example.com"), "https://example.com/");
  assert.equal(normalizeUrl("https://example.com/path#"), "https://example.com/path");
  assert.equal(normalizeUrl("https://example.com/#/route"), "https://example.com/#/route");
  assert.equal(normalizeUrl("chrome://newtab/"), null);
  assert.equal(normalizeUrl("about:blank"), null);
  assert.equal(normalizeUrl("devtools://devtools/bundled/inspector.html"), null);
  assert.equal(normalizeUrl("chrome-extension://abcdef/confirm.html"), null);
});

test("findMatchingTab matches same incognito state, excludes current tab, prefers most recent", () => {
  const tabs = [
    { id: 1, url: "https://example.com/", incognito: false, lastAccessed: 100 },
    { id: 2, url: "https://example.com/", incognito: false, lastAccessed: 300 },
    { id: 3, url: "https://example.com/", incognito: true, lastAccessed: 500 },
    { id: 4, pendingUrl: "https://example.com/", incognito: false, lastAccessed: 200 },
  ];

  const match = findMatchingTab(tabs, { id: 4, incognito: false }, "https://example.com/");
  assert.equal(match?.id, 2);

  const incognitoMatch = findMatchingTab(tabs, { id: 9, incognito: true }, "https://example.com/");
  assert.equal(incognitoMatch?.id, 3);
});

test("decideDuplicateAction redirects first, prompts on 2nd try within 1 minute, and resets", () => {
  const url = "https://example.com/";
  const t0 = 1_000_000;

  const first = decideDuplicateAction({}, url, t0);
  assert.equal(first.action, "redirect");
  assert.equal(first.nextState[url], t0);

  const second = decideDuplicateAction(first.nextState, url, t0 + 30_000);
  assert.equal(second.action, "prompt");
  assert.equal(second.nextState[url], undefined);

  const third = decideDuplicateAction(second.nextState, url, t0 + 35_000);
  assert.equal(third.action, "redirect");
  assert.equal(third.nextState[url], t0 + 35_000);
});

test("decideDuplicateAction expires attempts older than 1 minute", () => {
  const url = "https://example.com/";
  const t0 = 1_000_000;

  const first = decideDuplicateAction({}, url, t0);
  const afterMinute = decideDuplicateAction(first.nextState, url, t0 + DUPLICATE_WINDOW_MS + 1);
  assert.equal(afterMinute.action, "redirect");
  assert.equal(afterMinute.nextState[url], t0 + DUPLICATE_WINDOW_MS + 1);
});
