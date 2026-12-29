const BACKLOGGD_SYNC_TTL_MS = 120000;

const DASHBOARD_PATH = "dashboard.html";

async function notifyGuideDashboard(state, message) {
  if (!state || !state.dashboardTabId) return;
  try { await browser.runtime.sendMessage(message); } catch (_err) {}
}

async function openNextSteamGuide(state) {
  if (state.index >= state.guides.length) {
    await browser.storage.local.remove("pendingSteamGuideScan");
    await notifyGuideDashboard(state, {
      type: "STEAM_GUIDE_SCAN_COMPLETE",
      requestId: state.requestId,
      results: state.results
    });
    return;
  }
  const guide = state.guides[state.index];
  // Register the tab in persistent scan state BEFORE navigating to Steam.
  // If we create it directly at the guide URL, Firefox can inject the reader
  // and it can report its result before currentTabId has been saved. The
  // background listener then discards that valid result as an unexpected tab.
  const tab = await browser.tabs.create({ url: "about:blank", active: false });
  state.currentTabId = tab.id;
  await browser.storage.local.set({ pendingSteamGuideScan: state });
  await notifyGuideDashboard(state, {
    type: "STEAM_GUIDE_SCAN_PROGRESS",
    requestId: state.requestId,
    current: state.index + 1,
    total: state.guides.length,
    title: guide.title
  });
  const targetUrl = guide.url + (guide.url.includes("?") ? "&" : "?") + "l=english";
  await browser.tabs.update(tab.id, { url: targetUrl });
}

async function failSteamGuideScan(state, error) {
  const tabId = state && state.currentTabId;
  if (state) state.currentTabId = null;
  await browser.storage.local.remove("pendingSteamGuideScan");
  if (tabId !== undefined && tabId !== null) {
    try { await browser.tabs.remove(tabId); } catch (_err) {}
  }
  await notifyGuideDashboard(state, {
    type: "STEAM_GUIDE_SCAN_ERROR",
    requestId: state && state.requestId,
    error: error && error.message ? error.message : String(error)
  });
}

async function openOrFocusDashboard() {
  const url = browser.runtime.getURL(DASHBOARD_PATH);
  // Compare full tab URLs instead of relying on a moz-extension match pattern.
  const tabs = await browser.tabs.query({});
  const existing = tabs.find((tab) =>
    typeof tab.url === "string" &&
    (tab.url === url || tab.url.startsWith(url + "?") || tab.url.startsWith(url + "#"))
  );

  if (existing && existing.id !== undefined) {
    return browser.tabs.update(existing.id, { active: true });
  }

  return browser.tabs.create({ url, active: true });
}

browser.action.onClicked.addListener(() => {
  openOrFocusDashboard().catch((error) => {
    console.error("Writing Pulse could not open its dashboard:", error);
  });
});

browser.tabs.onRemoved.addListener(async (tabId) => {
  const stored = await browser.storage.local.get("pendingSteamGuideScan");
  const state = stored.pendingSteamGuideScan;
  if (state && state.currentTabId === tabId) {
    await failSteamGuideScan(state, new Error("A Steam guide tab was closed before its figures could be read."));
  }
});

browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== "string") {
    return false;
  }

  if (message.type === "OPEN_DASHBOARD") {
    openOrFocusDashboard().then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === "START_STEAM_GUIDE_SCAN") {
    (async () => {
      try {
        const guides = Array.isArray(message.guides) ? message.guides.filter((guide) => guide && /^\d+$/.test(String(guide.id)) && guide.url) : [];
        if (!guides.length) throw new Error("No valid Steam guide links were supplied.");
        const old = await browser.storage.local.get("pendingSteamGuideScan");
        if (old.pendingSteamGuideScan && old.pendingSteamGuideScan.currentTabId !== undefined) {
          try { await browser.tabs.remove(old.pendingSteamGuideScan.currentTabId); } catch (_err) {}
        }
        const state = {
          requestId: message.requestId || String(Date.now()),
          dashboardTabId: sender && sender.tab ? sender.tab.id : null,
          guides,
          index: 0,
          results: [],
          currentTabId: null,
          startedAt: Date.now()
        };
        await browser.storage.local.set({ pendingSteamGuideScan: state });
        await openNextSteamGuide(state);
        sendResponse({ ok: true, total: guides.length });
      } catch (error) {
        sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
      }
    })();
    return true;
  }

  if (message.type === "STEAM_GUIDE_PAGE_RESULT") {
    (async () => {
      const stored = await browser.storage.local.get("pendingSteamGuideScan");
      const state = stored.pendingSteamGuideScan;
      const result = message.result || {};
      if (!state) {
        sendResponse({ ok: false, reason: "No guide scan is currently pending." });
        return;
      }
      if (!sender || !sender.tab || sender.tab.id !== state.currentTabId) {
        sendResponse({ ok: false, reason: "Reader message came from an unexpected tab.", expectedTabId: state.currentTabId, senderTabId: sender && sender.tab ? sender.tab.id : null });
        return;
      }
      const expected = state.guides[state.index];
      if (!expected || String(result.id) !== String(expected.id)) {
        sendResponse({ ok: false, reason: "Guide ID did not match the active scan item.", expectedGuideId: expected && expected.id, receivedGuideId: result.id });
        await failSteamGuideScan(state, new Error("Steam returned a guide page that did not match the requested guide."));
        return;
      }
      result.diagnostics = Object.assign({}, result.diagnostics, {
        backgroundAcceptance: "accepted",
        senderTabId: sender.tab.id,
        expectedGuideId: String(expected.id),
        receivedGuideId: String(result.id)
      });
      sendResponse({ ok: true, accepted: true, guideId: String(result.id) });
      state.results.push(result);
      state.index += 1;
      const finishedTabId = state.currentTabId;
      state.currentTabId = null;
      await browser.storage.local.set({ pendingSteamGuideScan: state });
      try { await browser.tabs.remove(finishedTabId); } catch (_err) {}
      try { await openNextSteamGuide(state); }
      catch (error) { await failSteamGuideScan(state, error); }
    })().catch((error) => {
      try { sendResponse({ ok: false, reason: error && error.message ? error.message : String(error) }); } catch (_err) {}
    });
    return true;
  }

  if (message.type === "START_BACKLOGGD_TAB_SYNC") {
    const targetUrl = message.url;
    const makeActive = Boolean(message.active);
    const requestId = message.requestId || String(Date.now());

    (async () => {
      try {
        const existingStore = await browser.storage.local.get("pendingBackloggdSync");
        const existingPending = existingStore.pendingBackloggdSync;
        if (existingPending && existingPending.syncTabId !== undefined) {
          try {
            await browser.tabs.remove(existingPending.syncTabId);
          } catch (_err) {
            // Previous sync tab may already be closed.
          }
        }
        const pending = {
          requestId,
          url: targetUrl,
          maxPages: message.maxPages || 25,
          startedAt: Date.now(),
          dashboardTabId: sender && sender.tab ? sender.tab.id : null
        };
        await browser.storage.local.set({ pendingBackloggdSync: pending });
        const tab = await browser.tabs.create({ url: targetUrl, active: makeActive });
        await browser.storage.local.set({
          pendingBackloggdSync: Object.assign({}, pending, { syncTabId: tab.id })
        });
        sendResponse({ ok: true, tabId: tab.id });
      } catch (err) {
        sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
      }
    })();
    return true;
  }

  if (message.type === "BACKLOGGD_SYNC_PROGRESS" || message.type === "BACKLOGGD_SYNC_RESULT" || message.type === "BACKLOGGD_SYNC_CHALLENGE") {
    (async () => {
      const store = await browser.storage.local.get("pendingBackloggdSync");
      const pending = store.pendingBackloggdSync;
      const syncTabId = sender && sender.tab ? sender.tab.id : null;
      if (!pending || (message.requestId && message.requestId !== pending.requestId) ||
          (pending.syncTabId !== undefined && syncTabId !== null && pending.syncTabId !== syncTabId)) {
        return;
      }

      if (message.type === "BACKLOGGD_SYNC_RESULT") {
        await browser.storage.local.remove("pendingBackloggdSync");
        if (pending && syncTabId !== null && pending.syncTabId === syncTabId) {
          try {
            await browser.tabs.remove(syncTabId);
          } catch (_err) {
            // Tab may already be closed
          }
        }
      }

      if (pending && pending.dashboardTabId) {
        try {
          await browser.tabs.sendMessage(pending.dashboardTabId, message);
        } catch (_err) {
          // Broadcast fallback
        }
      }

      const dashUrl = browser.runtime.getURL(DASHBOARD_PATH);
      const dashTabs = await browser.tabs.query({ url: dashUrl + "*" });
      for (const dt of dashTabs) {
        if (pending && dt.id === pending.dashboardTabId) {
          continue;
        }
        try {
          await browser.tabs.sendMessage(dt.id, message);
        } catch (_err) {
          // Ignore closed listeners
        }
      }
    })();
    return false;
  }

  return false;
});
