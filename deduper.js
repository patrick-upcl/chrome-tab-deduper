export const DUPLICATE_WINDOW_MS = 60 * 1000;

const IGNORED_PROTOCOLS = new Set([
  "about:",
  "blob:",
  "chrome-extension:",
  "chrome-search:",
  "data:",
  "devtools:",
  "javascript:",
  "view-source:",
]);

const NEWTAB_HOSTS = new Set([
  "newtab",
  "new-tab-page",
  "new-tab-page-third-party",
]);

/**
 * Returns true for blank or browser new-tab URLs that haven't navigated to a real page yet.
 * @param {string | undefined} rawUrl
 * @returns {boolean}
 */
export function isBlankOrNewTabUrl(rawUrl) {
  if (!rawUrl) return true;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "about:") return true;
    return (
      (parsed.protocol === "chrome:" || parsed.protocol === "edge:") &&
      NEWTAB_HOSTS.has(parsed.hostname)
    );
  } catch {
    return true;
  }
}

/**
 * Normalizes a navigable URL for matching, or returns null if the URL should be ignored.
 * @param {string | undefined} rawUrl
 * @returns {string | null}
 */
export function normalizeUrl(rawUrl) {
  if (!rawUrl || isBlankOrNewTabUrl(rawUrl)) return null;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (IGNORED_PROTOCOLS.has(parsed.protocol)) return null;

  // Strip a bare trailing '#' (empty fragment) without touching SPA '#/route' hashes.
  if (parsed.hash === "" && parsed.href.endsWith("#")) {
    return parsed.href.slice(0, -1);
  }
  return parsed.href;
}

/**
 * Finds the best already-open tab matching the normalized URL (excluding the navigating tab).
 * @param {Array<{id?: number, url?: string, pendingUrl?: string, incognito?: boolean, lastAccessed?: number}>} tabs
 * @param {{id: number, incognito?: boolean}} currentTab
 * @param {string} targetNormalizedUrl
 */
export function findMatchingTab(tabs, currentTab, targetNormalizedUrl) {
  const matches = tabs.filter((tab) => {
    if (tab.id == null || tab.id === currentTab.id) return false;
    if (Boolean(tab.incognito) !== Boolean(currentTab.incognito)) return false;
    return normalizeUrl(tab.url || tab.pendingUrl) === targetNormalizedUrl;
  });

  if (matches.length === 0) return null;
  matches.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
  return matches[0];
}

/**
 * Decides whether to redirect to an existing tab or prompt the user about opening a duplicate.
 * 1st attempt: redirect and record timestamp.
 * 2nd attempt within DUPLICATE_WINDOW_MS: prompt the user and reset the record.
 *
 * @param {Record<string, number>} recentRedirects
 * @param {string} normalizedUrl
 * @param {number} [now]
 * @returns {{ action: "redirect" | "prompt", nextState: Record<string, number> }}
 */
export function decideDuplicateAction(recentRedirects, normalizedUrl, now = Date.now()) {
  const nextState = {};
  for (const [url, ts] of Object.entries(recentRedirects)) {
    if (typeof ts === "number" && now - ts <= DUPLICATE_WINDOW_MS) {
      nextState[url] = ts;
    }
  }

  const lastAttempt = nextState[normalizedUrl];
  if (lastAttempt !== undefined) {
    delete nextState[normalizedUrl];
    return { action: "prompt", nextState };
  }

  nextState[normalizedUrl] = now;
  return { action: "redirect", nextState };
}
