import {
  decideDuplicateAction,
  findMatchingTab,
  isBlankOrNewTabUrl,
  normalizeUrl,
} from "./deduper.js";

const PENDING_TABS_KEY = "pendingNewTabIds";
const RECENT_REDIRECTS_KEY = "recentRedirects";
const PROMPT_WINDOWS_KEY = "promptWindowByUrl";

const POPUP_WIDTH = 400;
const POPUP_HEIGHT = 190;
const BACK_BYPASS_TTL_MS = 2000;

// Per-tab last checked normalized URL to avoid double-counting events for the same navigation.
const lastCheckedByTab = new Map();
// Tabs explicitly opened after user confirmed "Open 2nd tab" in the prompt.
const bypassTabIds = new Set();
// Short-lived bypass for programmatic tabs.goBack() on existing tabs so reverting doesn't re-trigger.
const bypassBackUntilByTab = new Map();

// Serialize storage/tab checks so concurrent events don't race on attempt timestamps.
let queue = Promise.resolve();
function enqueue(fn) {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
}

async function getPendingTabSet() {
  const data = await chrome.storage.session.get(PENDING_TABS_KEY);
  return new Set(data[PENDING_TABS_KEY] ?? []);
}

async function savePendingTabSet(set) {
  await chrome.storage.session.set({ [PENDING_TABS_KEY]: [...set] });
}

async function markTabPending(tabId) {
  const pending = await getPendingTabSet();
  if (!pending.has(tabId)) {
    pending.add(tabId);
    await savePendingTabSet(pending);
  }
}

async function unmarkTabPending(tabId) {
  const pending = await getPendingTabSet();
  if (pending.delete(tabId)) {
    await savePendingTabSet(pending);
  }
}

async function seedExistingBlankTabs() {
  const tabs = await chrome.tabs.query({});
  const pending = await getPendingTabSet();
  let changed = false;
  for (const tab of tabs) {
    if (tab.id != null && isBlankOrNewTabUrl(tab.pendingUrl || tab.url) && !pending.has(tab.id)) {
      pending.add(tab.id);
      changed = true;
    }
  }
  if (changed) {
    await savePendingTabSet(pending);
  }
}

async function openDuplicatePrompt(normalizedUrl, existingTab) {
  const data = await chrome.storage.session.get(PROMPT_WINDOWS_KEY);
  const promptWindows = data[PROMPT_WINDOWS_KEY] ?? {};
  const existingPromptId = promptWindows[normalizedUrl];

  if (existingPromptId != null) {
    try {
      await chrome.windows.update(existingPromptId, { focused: true });
      return;
    } catch {
      delete promptWindows[normalizedUrl];
    }
  }

  const params = new URLSearchParams({
    url: normalizedUrl,
    windowId: String(existingTab.windowId),
  });
  const createOpts = {
    url: chrome.runtime.getURL(`confirm.html?${params.toString()}`),
    type: "popup",
    width: POPUP_WIDTH,
    height: POPUP_HEIGHT,
    focused: true,
  };

  try {
    const parentWin = await chrome.windows.get(existingTab.windowId);
    if (typeof parentWin.left === "number" && typeof parentWin.width === "number") {
      createOpts.left = Math.round(parentWin.left + (parentWin.width - POPUP_WIDTH) / 2);
    }
    if (typeof parentWin.top === "number" && typeof parentWin.height === "number") {
      createOpts.top = Math.round(parentWin.top + (parentWin.height - POPUP_HEIGHT) / 2);
    }
  } catch {
    // Let Chrome pick default popup position if parent bounds are unavailable.
  }

  const popupWin = await chrome.windows.create(createOpts);
  if (popupWin?.id != null) {
    promptWindows[normalizedUrl] = popupWin.id;
    await chrome.storage.session.set({ [PROMPT_WINDOWS_KEY]: promptWindows });
  }
}

async function handlePotentialDuplicate(tabId, rawUrl, knownTab, { onlyIfPending = false } = {}) {
  if (bypassTabIds.has(tabId)) return;

  const pending = await getPendingTabSet();
  const isNewTab = pending.has(tabId);
  if (onlyIfPending && !isNewTab) return;

  const bypassUntil = bypassBackUntilByTab.get(tabId);
  if (bypassUntil != null) {
    bypassBackUntilByTab.delete(tabId);
    if (Date.now() < bypassUntil) return;
  }

  const normalizedUrl = normalizeUrl(rawUrl);
  if (!normalizedUrl) return;

  if (lastCheckedByTab.get(tabId) === normalizedUrl) return;
  lastCheckedByTab.set(tabId, normalizedUrl);

  let currentTab = knownTab;
  if (!currentTab) {
    try {
      currentTab = await chrome.tabs.get(tabId);
    } catch {
      return;
    }
  }

  const allTabs = await chrome.tabs.query({});
  const existingTab = findMatchingTab(allTabs, { id: tabId, incognito: currentTab.incognito }, normalizedUrl);
  if (!existingTab) return;

  const data = await chrome.storage.session.get(RECENT_REDIRECTS_KEY);
  const { action, nextState } = decideDuplicateAction(
    data[RECENT_REDIRECTS_KEY] ?? {},
    normalizedUrl,
  );
  await chrome.storage.session.set({ [RECENT_REDIRECTS_KEY]: nextState });

  lastCheckedByTab.delete(tabId);

  // Switch to the existing tab first so Chrome doesn't flash an adjacent tab when removing/reverting.
  try {
    await chrome.windows.update(existingTab.windowId, { focused: true });
    await chrome.tabs.update(existingTab.id, { active: true });
  } catch {
    // Ignore if the target tab/window closed concurrently.
  }

  if (isNewTab) {
    pending.delete(tabId);
    await savePendingTabSet(pending);
    try {
      await chrome.tabs.remove(tabId);
    } catch {
      // Ignore if the new tab was already closed.
    }
  } else {
    // Keep the existing tab's previous page intact by stepping back instead of destroying it.
    bypassBackUntilByTab.set(tabId, Date.now() + BACK_BYPASS_TTL_MS);
    try {
      await chrome.tabs.goBack(tabId);
    } catch {
      bypassBackUntilByTab.delete(tabId);
      try {
        await chrome.tabs.remove(tabId);
      } catch {
        // Ignore if the tab was already closed.
      }
    }
  }

  if (action === "prompt") {
    await openDuplicatePrompt(normalizedUrl, existingTab);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  enqueue(seedExistingBlankTabs);
});

chrome.runtime.onStartup.addListener(() => {
  enqueue(seedExistingBlankTabs);
});

chrome.tabs.onCreated.addListener((tab) => {
  if (tab.id == null) return;
  enqueue(async () => {
    if (bypassTabIds.delete(tab.id)) return;
    await markTabPending(tab.id);
    const initialUrl = tab.pendingUrl || tab.url;
    if (initialUrl && !isBlankOrNewTabUrl(initialUrl)) {
      await handlePotentialDuplicate(tab.id, initialUrl, tab);
    }
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url) {
    enqueue(() => handlePotentialDuplicate(tabId, changeInfo.url, tab));
  } else if (changeInfo.status === "loading" && tab.pendingUrl) {
    enqueue(() => handlePotentialDuplicate(tabId, tab.pendingUrl, tab, { onlyIfPending: true }));
  }

  if (changeInfo.status === "complete" && !isBlankOrNewTabUrl(tab.url)) {
    enqueue(() => unmarkTabPending(tabId));
  }
});

chrome.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
  enqueue(async () => {
    const pending = await getPendingTabSet();
    const wasPending = pending.has(removedTabId);
    if (wasPending) {
      pending.delete(removedTabId);
      pending.add(addedTabId);
      await savePendingTabSet(pending);
    }
    lastCheckedByTab.delete(removedTabId);
    bypassBackUntilByTab.delete(removedTabId);

    try {
      const tab = await chrome.tabs.get(addedTabId);
      const url = tab.pendingUrl || tab.url;
      if (url && !isBlankOrNewTabUrl(url)) {
        await handlePotentialDuplicate(addedTabId, url, tab);
      }
    } catch {
      // Ignore if tab disappeared.
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  lastCheckedByTab.delete(tabId);
  bypassTabIds.delete(tabId);
  bypassBackUntilByTab.delete(tabId);
  enqueue(() => unmarkTabPending(tabId));
});

chrome.windows.onRemoved.addListener((windowId) => {
  enqueue(async () => {
    const data = await chrome.storage.session.get(PROMPT_WINDOWS_KEY);
    const promptWindows = data[PROMPT_WINDOWS_KEY] ?? {};
    let changed = false;
    for (const [url, winId] of Object.entries(promptWindows)) {
      if (winId === windowId) {
        delete promptWindows[url];
        changed = true;
      }
    }
    if (changed) {
      await chrome.storage.session.set({ [PROMPT_WINDOWS_KEY]: promptWindows });
    }
  });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "OPEN_SECOND_TAB" || typeof message.url !== "string") return false;

  enqueue(async () => {
    let created;
    try {
      created = await chrome.tabs.create({
        url: message.url,
        windowId: typeof message.windowId === "number" ? message.windowId : undefined,
        active: true,
      });
    } catch {
      created = await chrome.tabs.create({ url: message.url, active: true });
    }

    if (created?.id != null) {
      bypassTabIds.add(created.id);
    }
    if (created?.windowId != null) {
      try {
        await chrome.windows.update(created.windowId, { focused: true });
      } catch {
        // Ignore if window closed.
      }
    }
  }).then(
    () => sendResponse({ ok: true }),
    () => sendResponse({ ok: false }),
  );

  return true;
});
