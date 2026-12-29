(function () {
  "use strict";

  const BACKLOGGD_SYNC_TTL_MS = 120000;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function hasChallengeText() {
    const sample = (document.body ? document.body.innerText : "").slice(0, 3000).toLowerCase();
    return (
      sample.includes("making sure you're not a bot") ||
      sample.includes("anubis") ||
      sample.includes("just a moment") ||
      sample.includes("checking your browser")
    );
  }

  async function waitForReviewsOrTimeout(timeoutMs) {
    const start = Date.now();
    let challengeNotified = false;
    while (Date.now() - start < timeoutMs) {
      const parsed = window.ReviewParsers.parseBackloggdPage(document, location.href);
      if (parsed.reviews.length > 0) {
        return parsed;
      }
      if (!challengeNotified && hasChallengeText()) {
        challengeNotified = true;
        browser.runtime.sendMessage({
          type: "BACKLOGGD_SYNC_CHALLENGE",
          message: "Backloggd bot check detected. Finish the quick check in the Backloggd tab and syncing will continue automatically.",
          requestId: pending.requestId || null
        });
      }
      await sleep(900);
    }
    return window.ReviewParsers.parseBackloggdPage(document, location.href);
  }

  async function runSync(pending) {
    const baseUrl = window.ReviewParsers.normalizeBackloggdReviewsUrl(pending.url || location.href);
    const maxPagesCap = Math.max(1, Math.min(50, pending.maxPages || 25));

    try {
      const page1 = await waitForReviewsOrTimeout(35000);
      const allReviews = page1.reviews.slice();
      const totalPages = Math.min(maxPagesCap, Math.max(1, page1.maxPage));
      let pagesFetched = 1;

      browser.runtime.sendMessage({
        type: "BACKLOGGD_SYNC_PROGRESS",
        source: "backloggd",
        page: 1,
        totalPages,
        count: allReviews.length,
        requestId: pending.requestId || null
      });

      for (let p = 2; p <= totalPages; p += 1) {
        await sleep(600);
        const resp = await fetch(baseUrl + "?page=" + p, { credentials: "include" });
        if (!resp.ok) break;
        const html = await resp.text();
        const check = window.ReviewParsers.isChallengePage(html, resp.status);
        if (check.blocked) break;
        const parsed = window.ReviewParsers.parseBackloggdPage(html, baseUrl);
        if (parsed.reviews.length === 0) break;
        allReviews.push(...parsed.reviews);
        pagesFetched += 1;

        browser.runtime.sendMessage({
          type: "BACKLOGGD_SYNC_PROGRESS",
          source: "backloggd",
          page: p,
          totalPages,
          count: allReviews.length,
          requestId: pending.requestId || null
        });
      }

      browser.runtime.sendMessage({
        type: "BACKLOGGD_SYNC_RESULT",
        ok: true,
        reviews: allReviews,
        pagesFetched,
        requestId: pending.requestId || null,
        cardCountPage1: page1.cardCount
      });
    } catch (err) {
      browser.runtime.sendMessage({
        type: "BACKLOGGD_SYNC_RESULT",
        ok: false,
        error: err && err.message ? err.message : String(err),
        requestId: pending.requestId || null
      });
    }
  }

  async function checkPendingSync() {
    const store = await browser.storage.local.get("pendingBackloggdSync");
    const pending = store.pendingBackloggdSync;
    if (!pending) return;
    if (Date.now() - (pending.startedAt || 0) > BACKLOGGD_SYNC_TTL_MS) {
      await browser.storage.local.remove("pendingBackloggdSync");
      return;
    }
    await runSync(pending);
  }

  browser.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "SYNC_BACKLOGGD_NOW") {
      runSync({ url: msg.url || location.href, maxPages: msg.maxPages || 25 });
    }
  });

  checkPendingSync();
})();
