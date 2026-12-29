(() => {
  "use strict";

  const READER_VERSION = "1.0.18";
  const clean = (value) => String(value || "")
    .replace(/\u00a0/g, " ")
    .replace(/[\t\f\v]+/g, " ")
    .replace(/[ ]{2,}/g, " ")
    .trim();

  const parseNumber = (value) => {
    if (!value) return null;
    const digits = String(value).replace(/[^\d]/g, "");
    if (!digits) return null;
    const parsed = Number(digits);
    return Number.isSafeInteger(parsed) ? parsed : null;
  };

  const numberOnLine = (line, label, direction) => {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const before = new RegExp("([\\d][\\d,.]*)\\s*(?:\\|\\s*)?" + escaped, "i");
    const after = new RegExp(escaped + "\\s*(?:\\|\\s*)?([\\d][\\d,.]*)", "i");
    const match = direction === "before" ? line.match(before) : line.match(after);
    return match ? parseNumber(match[1]) : null;
  };

  const extractMetric = (lines, label) => {
    const normalizedLabel = label.toLowerCase();
    for (let i = 0; i < lines.length; i += 1) {
      if (!lines[i].toLowerCase().includes(normalizedLabel)) continue;
      const sameLine = numberOnLine(lines[i], label, "before") ?? numberOnLine(lines[i], label, "after");
      if (sameLine !== null) return { value: sameLine, lineIndex: i, source: "same-line" };
      for (const offset of [1, -1]) {
        const candidate = lines[i + offset];
        if (candidate === undefined) continue;
        const match = candidate.match(/(?:^|\s)([\d][\d,.]*)(?:\s|$)/);
        if (match) return { value: parseNumber(match[1]), lineIndex: i + offset, source: "adjacent-line" };
      }
    }
    return { value: null, lineIndex: -1, source: "not-found" };
  };

  const readPage = () => {
    const rawText = document.body ? document.body.innerText : (document.documentElement?.innerText || "");
    const text = clean(rawText);
    const lines = String(rawText).replace(/\u00a0/g, " ").split(/\r?\n/).map(clean).filter(Boolean);
    const ratingLineIndex = lines.findIndex((line) => /\b ratings?\b/i.test(line));
    const ratingMatch = ratingLineIndex >= 0 ? lines[ratingLineIndex].match(/([\d][\d,.]*)\s+ratings?\b/i) : text.match(/([\d][\d,.]*)\s+ratings?\b/i);
    const visitors = extractMetric(lines, "Unique Visitors");
    const favorites = extractMetric(lines, "Current Favorites");
    const titleNode = document.querySelector(".workshopItemTitle, .workshopItemTitle a, h1");
    const title = clean(titleNode && titleNode.textContent) || clean(document.title).replace(/\s*::\s*Steam Community.*$/i, "");
    const snippets = {};
    ["ratings", "Unique Visitors", "Current Favorites"].forEach((label) => {
      const index = lines.findIndex((line) => line.toLowerCase().includes(label.toLowerCase()));
      snippets[label] = index < 0 ? null : lines.slice(Math.max(0, index - 1), Math.min(lines.length, index + 2)).join(" | ").slice(0, 360);
    });
    const selectors = [".workshopItemDetails", ".detailsStats", ".stats_table", ".workshopItemDetailsTable", ".workshopItemTitle"];
    const selectorDiagnostics = {};
    selectors.forEach((selector) => {
      const node = document.querySelector(selector);
      selectorDiagnostics[selector] = node ? clean(node.innerText || node.textContent).slice(0, 500) : null;
    });
    return {
      id: new URL(location.href).searchParams.get("id"),
      title,
      ratingCount: ratingMatch ? parseNumber(ratingMatch[1]) : null,
      uniqueVisitors: visitors.value,
      currentFavorites: favorites.value,
      previewUrl: document.querySelector(".workshopItemPreviewImage img, .workshopItemPreviewImage")?.src || "",
      errors: [],
      checkedAt: new Date().toISOString(),
      diagnostics: {
        readerVersion: READER_VERSION,
        url: location.href,
        readyState: document.readyState,
        bodyTextLength: text.length,
        lineCount: lines.length,
        labelsFound: {
          ratings: ratingLineIndex >= 0 || /\b ratings?\b/i.test(text),
          uniqueVisitors: visitors.lineIndex >= 0,
          currentFavorites: favorites.lineIndex >= 0
        },
        metricSources: {
          ratings: ratingMatch ? "text" : "not-found",
          uniqueVisitors: visitors.source,
          currentFavorites: favorites.source
        },
        snippets,
        selectorDiagnostics
      }
    };
  };

  const started = Date.now();
  let lastResult = null;
  const poll = () => {
    const result = readPage();
    lastResult = result;
    const complete = result.ratingCount !== null && result.uniqueVisitors !== null && result.currentFavorites !== null;
    if (!complete && Date.now() - started < 15000) {
      setTimeout(poll, 500);
      return;
    }
    if (result.ratingCount === null) result.errors.push("Ratings count not found in rendered page text.");
    if (result.uniqueVisitors === null) result.errors.push("Unique Visitors number not found beside its label.");
    if (result.currentFavorites === null) result.errors.push("Current Favorites number not found beside its label.");
    result.diagnostics.elapsedMs = Date.now() - started;
    browser.runtime.sendMessage({ type: "STEAM_GUIDE_PAGE_RESULT", result }).then((response) => {
      result.diagnostics.messageDelivery = response && response.ok ? "acknowledged" : "sent without background acknowledgement";
      if (!response || !response.ok) {
        return browser.storage.local.set({ lastSteamGuideReaderDiagnostic: result }).catch(() => {});
      }
      return undefined;
    }).catch((error) => {
      result.diagnostics.messageDelivery = "failed: " + (error && error.message ? error.message : String(error));
      return browser.storage.local.set({ lastSteamGuideReaderDiagnostic: result }).catch(() => {});
    });
  };
  try { poll(); }
  catch (error) {
    const failure = lastResult || { id: new URL(location.href).searchParams.get("id"), errors: [] };
    failure.errors = (failure.errors || []).concat("Reader crashed: " + (error && error.message ? error.message : String(error)));
    failure.diagnostics = failure.diagnostics || {};
    failure.diagnostics.readerVersion = READER_VERSION;
    failure.diagnostics.readerCrash = true;
    browser.runtime.sendMessage({ type: "STEAM_GUIDE_PAGE_RESULT", result: failure }).catch(() => {});
  }
})();
