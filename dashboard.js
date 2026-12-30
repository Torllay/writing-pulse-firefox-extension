(function () {
  "use strict";

  const DEFAULT_SETTINGS = {
    steamUrl: "https://steamcommunity.com/id/Torllay/reviews",
    backloggdUrl: "https://backloggd.com/u/Torllay/reviews/",
    maxPages: 25,
    autoRefreshOnLaunch: false,
    ignoreTrailingScore: true,
    ignoreBareTrailingScore: true,
    strictDiff: false,
    scoreTolerance: 1.0
  };

  const state = {
    settings: Object.assign({}, DEFAULT_SETTINGS),
    steamReviews: [],
    backloggdReviews: [],
    voteSnapshot: null,
    voteChanges: [],
    voteHistory: [],
    guides: [],
    manualGuides: [],
    activeRefreshId: null,
    appNameCache: {},
    merged: [],
    lastUpdated: null,
    diagnostics: null,
    filter: "all",
    sort: "helpful",
    sortDirection: "desc",
    search: "",
    syncing: false,
    activeDiffItem: null,
    activeBackloggdRequestId: null,
    backloggdFallbackTimer: null,
    drafts: [],
    draftTombstones: [],
    currentDraftId: null,
    githubFileSha: null,
    githubSyncTimer: null,
    githubSyncBusy: false,
    githubSyncDirty: false,
    githubSyncConflict: false,
    hasLocalSettings: false
  };

  const els = {};
  const reviewSearchCache = new WeakMap();

  function getMergedSearchIndex(item) {
    if (!item || typeof item !== "object") {
      return { raw: "", normalized: "", titleRaw: "", titleNormalized: "", bodyRaw: "", bodyNormalized: "", metadataRaw: "", metadataNormalized: "" };
    }
    if (reviewSearchCache.has(item)) return reviewSearchCache.get(item);

    const reviews = [item.steam, item.backloggd, ...(item.backloggdAlternates || [])].filter(Boolean);
    const titleValues = [item.title];
    const bodyValues = [];
    const metadataValues = [item.id, item.appId, item.status, item.matchMethod];
    reviews.forEach((review) => {
      titleValues.push(review.title, review.rawTitle);
      bodyValues.push(review.text);
      metadataValues.push(review.appId, review.reviewUrl, review.gameUrl, review.edition, review.editionHint);
    });

    const toSearchText = (values) => values
      .filter((value) => value !== null && value !== undefined)
      .map((value) => String(value))
      .join(" ")
      .toLowerCase();
    const titleRaw = toSearchText(titleValues);
    const bodyRaw = toSearchText(bodyValues);
    const metadataRaw = toSearchText(metadataValues);
    const raw = [titleRaw, bodyRaw, metadataRaw].filter(Boolean).join(" ");
    const index = {
      raw,
      normalized: window.ReviewParsers.normalizeTitleKey(raw),
      titleRaw,
      titleNormalized: window.ReviewParsers.normalizeTitleKey(titleRaw),
      bodyRaw,
      bodyNormalized: window.ReviewParsers.normalizeTitleKey(bodyRaw),
      metadataRaw,
      metadataNormalized: window.ReviewParsers.normalizeTitleKey(metadataRaw)
    };
    reviewSearchCache.set(item, index);
    return index;
  }

  function getSearchMatchType(item, queryRaw, queryNormalized) {
    if (!queryRaw) return "";
    const index = getMergedSearchIndex(item);
    const matches = (raw, normalized) =>
      raw.includes(queryRaw) || (Boolean(queryNormalized) && normalized.includes(queryNormalized));
    if (matches(index.titleRaw, index.titleNormalized)) return "title";
    if (matches(index.bodyRaw, index.bodyNormalized)) return "body";
    if (matches(index.metadataRaw, index.metadataNormalized)) return "metadata";
    return "";
  }

  function appendSearchHighlight(element, value, query) {
    const text = String(value || "");
    const lowerText = text.toLowerCase();
    const index = lowerText.indexOf(query);
    if (!query || index < 0) {
      element.textContent = text;
      return;
    }
    element.appendChild(document.createTextNode(text.slice(0, index)));
    const mark = makeEl("mark", "search-highlight", text.slice(index, index + query.length));
    element.appendChild(mark);
    element.appendChild(document.createTextNode(text.slice(index + query.length)));
  }

  function byId(id) {
    return document.getElementById(id);
  }

  function clearEl(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function makeEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  // Backloggd's current brand mark: white B with the light-blue underline.
  function createBackloggdLogoSvg() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "source-logo-svg backloggd-logo-svg");
    svg.setAttribute("aria-hidden", "true");

    const bg = document.createElementNS(ns, "rect");
    bg.setAttribute("x", "0");
    bg.setAttribute("y", "0");
    bg.setAttribute("width", "24");
    bg.setAttribute("height", "24");
    bg.setAttribute("rx", "3");
    bg.setAttribute("fill", "#15161b");
    svg.appendChild(bg);

    const letter = document.createElementNS(ns, "text");
    letter.setAttribute("x", "12");
    letter.setAttribute("y", "17.3");
    letter.setAttribute("text-anchor", "middle");
    letter.setAttribute("font-family", "Arial, Helvetica, sans-serif");
    letter.setAttribute("font-size", "17.5");
    letter.setAttribute("font-weight", "900");
    letter.setAttribute("fill", "#ffffff");
    letter.textContent = "B";
    svg.appendChild(letter);

    const underline = document.createElementNS(ns, "rect");
    underline.setAttribute("x", "3");
    underline.setAttribute("y", "19.3");
    underline.setAttribute("width", "18");
    underline.setAttribute("height", "1.7");
    underline.setAttribute("rx", "0.7");
    underline.setAttribute("fill", "#badefc");
    svg.appendChild(underline);
    return svg;
  }

  // Steam's recognizable brand symbol, reproduced as an inline SVG for offline use.
  function createSteamLogoSvg() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "source-logo-svg steam-logo-svg");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("fill", "currentColor");
    path.setAttribute("d", "M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658a3.4 3.4 0 0 1 1.912-.59q.094.001.188.006l2.861-4.142V8.91a4.53 4.53 0 0 1 4.524-4.524c2.494 0 4.524 2.031 4.524 4.527s-2.03 4.525-4.524 4.525h-.105l-4.076 2.911l.004.159a3.39 3.39 0 0 1-3.39 3.396a3.41 3.41 0 0 1-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.605 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.454 1.012H7.54zm11.415-9.303a3.02 3.02 0 0 0-3.015-3.015a3.015 3.015 0 1 0 3.015 3.015zm-5.273-.005a2.264 2.264 0 1 1 4.531 0a2.267 2.267 0 0 1-2.266 2.265a2.264 2.264 0 0 1-2.265-2.265z");
    svg.appendChild(path);
    return svg;
  }

  function createThumbSvg(isUp) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "recommendation-svg");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", isUp
      ? "M7 10v12H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h3Zm0 0 5-8c1.7 0 2.8 1.4 2.4 3.1L13.5 10H20a2 2 0 0 1 2 2l-1.5 8a2 2 0 0 1-2 2H7"
      : "M7 14V2H4a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3Zm0 0 5 8c1.7 0 2.8-1.4 2.4-3.1L13.5 14H20a2 2 0 0 0 2-2l-1.5-8a2 2 0 0 0-2-2H7");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "2");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
    return svg;
  }

  function appendHeaderLogo(button, source) {
    button.appendChild(source === "steam" ? createSteamLogoSvg() : createBackloggdLogoSvg());
  }

  function createSourceLink(source, review) {
    if (!review) return null;
    const isSteam = source === "steam";
    const href = review.reviewUrl || (isSteam ? "" : review.gameUrl) || "";
    if (!href) return null;
    const link = makeEl("a", "source-icon-btn source-icon-" + source);
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.title = "Open review on " + (isSteam ? "Steam" : "Backloggd");
    link.setAttribute("aria-label", link.title);
    link.appendChild(isSteam ? createSteamLogoSvg() : createBackloggdLogoSvg());
    return link;
  }

  function appendSourceLinks(container, item) {
    const links = makeEl("span", "source-links");
    const steamLink = createSourceLink("steam", item.steam);
    const backloggdLink = createSourceLink("backloggd", item.backloggd);
    if (steamLink) links.appendChild(steamLink);
    if (backloggdLink) links.appendChild(backloggdLink);
    (item.backloggdAlternates || []).forEach((review, index) => {
      const alternate = createSourceLink("backloggd", review);
      if (alternate) {
        alternate.title = "Open additional Backloggd review" + (index + 1);
        alternate.setAttribute("aria-label", alternate.title);
        links.appendChild(alternate);
      }
    });
    if (links.childNodes.length) container.appendChild(links);
  }

  function formatNumber(n) {
    return new Intl.NumberFormat("en-US").format(Math.round(n || 0));
  }

  function formatHours(h) {
    if (!h) return "0h";
    return (h >= 100 ? Math.round(h).toLocaleString("en-US") : h.toFixed(1)) + "h";
  }

  function formatScore(val, compact) {
    if (val === null || val === undefined || !Number.isFinite(val)) return compact ? "" : "N/A";
    if (compact) return Number(val.toFixed(2)).toString();
    const stars = (val / 2).toFixed(2).replace(/\.?0+$/, "");
    return val.toFixed(1).replace(/\.0$/, "") + "/10 (" + stars + "★)";
  }

  function getUnresolvedSteamIds(reviews) {
    return Array.from(new Set((reviews || [])
      .filter((r) => r.appId && (!r.titleResolved || window.ReviewParsers.isPlaceholderSteamTitle(r.title)))
      .map((r) => r.appId || "unknown")));
  }

  function formatDiffPct(diff) {
    if (!diff || !diff.hasDiff) return "0%";
    const val = typeof diff.diffPct === "number"
      ? diff.diffPct
      : Math.max(0, 100 - (diff.similarity || 0));
    if (val <= 0) return "<0.1%";
    return val < 10
      ? val.toFixed(1).replace(/\.0$/, "") + "%"
      : Math.round(val) + "%";
  }

  function parseScoreTolerance(rawVal) {
    const num = parseFloat(rawVal);
    if (!Number.isFinite(num)) return DEFAULT_SETTINGS.scoreTolerance;
    return Math.max(0, Math.min(2, Number(num.toFixed(2))));
  }

  function formatRelativeDate(iso, fallback) {
    if (iso) {
      const d = new Date(iso);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
      }
    }
    return fallback || "Unknown date";
  }

  function setStatus(text, tone) {
    els.statusPill.textContent = text;
    els.statusPill.className = "status-pill" + (tone ? " " + tone : "");
  }

  function showAlert(text, actionLabel, onAction) {
    els.alertText.textContent = text;
    clearEl(els.alertActions);
    if (actionLabel && onAction) {
      const btn = makeEl("button", "btn btn-sm btn-primary", actionLabel);
      btn.type = "button";
      btn.addEventListener("click", onAction);
      els.alertActions.appendChild(btn);
    }
    const dismiss = makeEl("button", "btn btn-sm btn-ghost", "Dismiss");
    dismiss.type = "button";
    dismiss.addEventListener("click", () => els.alertBanner.classList.add("hidden"));
    els.alertActions.appendChild(dismiss);
    els.alertBanner.classList.remove("hidden");
  }

  function hideAlert() {
    els.alertBanner.classList.add("hidden");
  }

  function buildVoteSnapshot(steamReviews, backloggdReviews, guides) {
    const steam = {};
    const backloggd = {};
    const guideItems = {};
    (steamReviews || []).forEach((review) => {
      const id = review.reviewUrl || (review.appId ? "app:" + review.appId : "");
      if (!id) return;
      steam[id] = { title: review.title || "Untitled review", helpful: Number(review.helpful) || 0, funny: Number(review.funny) || 0, awards: Number(review.awardCount) || 0 };
    });
    (backloggdReviews || []).forEach((review) => {
      const id = review.reviewUrl || review.gameUrl || "";
      if (!id) return;
      backloggd[id] = { title: review.title || review.rawTitle || "Untitled review", likes: Number(review.likes) || 0 };
    });
    (guides || []).forEach((guide) => {
      if (!guide || !guide.id) return;
      guideItems[guide.id] = {
        title: guide.title || "Untitled guide",
        ratingCount: Number.isFinite(guide.ratingCount) ? guide.ratingCount : null,
        uniqueVisitors: Number.isFinite(guide.uniqueVisitors) ? guide.uniqueVisitors : null,
        currentFavorites: Number.isFinite(guide.currentFavorites) ? guide.currentFavorites : null
      };
    });
    return { steam, backloggd, guides: guideItems };
  }

  function calculateVoteChanges(previous, current, source) {
    const oldItems = previous && previous[source] ? previous[source] : {};
    const newItems = current && current[source] ? current[source] : {};
    const changes = [];
    Object.keys(newItems).forEach((id) => {
      const now = newItems[id];
      const before = oldItems[id];
      if (!before) return;
      const change = { id, source, title: now.title, helpful: 0, funny: 0, awards: 0, likes: 0, votes: 0, uniqueVisitors: 0, favorites: 0, total: 0 };
      if (source === "steam") {
        change.helpful = now.helpful - before.helpful;
        change.funny = now.funny - before.funny;
        // Older snapshots have no awards field. Establish a baseline without reporting old awards as new gains.
        change.awards = Number.isFinite(now.awards) && Number.isFinite(before.awards) ? now.awards - before.awards : 0;
        change.total = change.helpful + change.funny + change.awards;
      } else if (source === "backloggd") {
        change.likes = now.likes - before.likes;
        change.total = change.likes;
      } else {
        if (Number.isFinite(now.ratingCount) && Number.isFinite(before.ratingCount)) change.votes = now.ratingCount - before.ratingCount;
        if (Number.isFinite(now.uniqueVisitors) && Number.isFinite(before.uniqueVisitors)) change.uniqueVisitors = now.uniqueVisitors - before.uniqueVisitors;
        if (Number.isFinite(now.currentFavorites) && Number.isFinite(before.currentFavorites)) change.favorites = now.currentFavorites - before.currentFavorites;
        change.total = change.votes + change.uniqueVisitors + change.favorites;
      }
      if (change.total !== 0 || change.helpful || change.funny || change.awards || change.likes || change.votes || change.uniqueVisitors || change.favorites) changes.push(change);
    });
    return changes;
  }

  function commitVoteSnapshot(sources, refreshId) {
    const current = buildVoteSnapshot(state.steamReviews, state.backloggdReviews, state.guides);
    if (!state.voteSnapshot) state.voteSnapshot = { steam: {}, backloggd: {}, guides: {} };
    if (!state.voteSnapshot.guides) state.voteSnapshot.guides = {};
    const previous = state.voteSnapshot;
    const changes = [];
    Object.keys(sources).filter((source) => sources[source]).forEach((source) => {
      changes.push(...calculateVoteChanges(previous, current, source));
      state.voteSnapshot[source] = current[source];
    });
    if (!Object.keys(sources).some((source) => sources[source])) return;
    const id = refreshId || state.activeRefreshId || String(Date.now());
    const refreshedSources = Object.keys(sources).filter((source) => sources[source]);
    state.voteChanges = state.voteChanges.filter((entry) => !refreshedSources.includes(entry.source));
    state.voteChanges.push(...changes);
    state.voteChanges.sort((a, b) => b.total - a.total || a.title.localeCompare(b.title));

    // Only keep a refresh history entry when at least one tracked metric changed.
    if (!changes.length) return;

    let historyEntry = state.voteHistory.find((entry) => entry.id === id);
    if (!historyEntry) {
      historyEntry = { id, timestamp: new Date().toISOString(), changes: [] };
      state.voteHistory.push(historyEntry);
    }
    changes.forEach((change) => {
      const index = historyEntry.changes.findIndex((entry) => entry.source === change.source && entry.id === change.id);
      if (index >= 0) historyEntry.changes[index] = change;
      else historyEntry.changes.push(change);
    });
    historyEntry.changes.sort((a, b) => b.total - a.total || a.title.localeCompare(b.title));
    state.voteHistory = state.voteHistory.slice(-5);
  }

  function renderVoteChanges() {
    const container = els.voteChangesList;
    if (!container) return;
    clearEl(container);
    const gains = state.voteChanges.filter((change) => change.total > 0).slice(0, 10);
    if (!gains.length) {
      container.appendChild(makeEl("p", "empty-inline", "No vote gains recorded since the previous refresh. Refresh again later to compare changes."));
      return;
    }
    gains.forEach((change) => {
      const row = makeEl("div", "vote-change-row");
      const left = makeEl("div", "vote-change-title");
      left.appendChild(makeEl("strong", "", change.title));
      left.appendChild(makeEl("span", "muted", change.source === "steam" ? "Steam review" : change.source === "backloggd" ? "Backloggd review" : "Steam guide"));
      const metrics = makeEl("div", "vote-change-metrics");
      const signed = (value) => (value > 0 ? "+" : "") + formatNumber(value);
      if (change.source === "steam") {
        if (change.helpful) metrics.appendChild(makeEl("span", "vote-change-metric", "👍 " + signed(change.helpful)));
        if (change.funny) metrics.appendChild(makeEl("span", "vote-change-metric", "😂 " + signed(change.funny)));
        if (change.awards) metrics.appendChild(makeEl("span", "vote-change-metric", "🏆 " + signed(change.awards)));
      } else if (change.source === "backloggd") {
        if (change.likes) metrics.appendChild(makeEl("span", "vote-change-metric", "♥ " + signed(change.likes)));
      } else {
        if (change.votes) metrics.appendChild(makeEl("span", "vote-change-metric", "🗳 Votes " + signed(change.votes)));
        if (change.uniqueVisitors) metrics.appendChild(makeEl("span", "vote-change-metric", "👁 Visitors " + signed(change.uniqueVisitors)));
        if (change.favorites) metrics.appendChild(makeEl("span", "vote-change-metric", "★ Favorites " + signed(change.favorites)));
      }
      metrics.appendChild(makeEl("strong", "vote-change-total", "+" + formatNumber(change.total)));
      row.appendChild(left);
      row.appendChild(metrics);
      container.appendChild(row);
    });
  }

  function formatHistoryDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Unknown date";
    return date.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function renderVoteHistory() {
    const container = els.voteHistoryList;
    if (!container) return;
    clearEl(container);
    const history = state.voteHistory.filter((entry) => Array.isArray(entry.changes) && entry.changes.length > 0).slice().reverse();
    if (!history.length) {
      container.appendChild(makeEl("p", "empty-inline", "Your last five refreshes will appear here as vote changes are recorded."));
      return;
    }
    history.forEach((entry) => {
      const section = makeEl("div", "history-entry");
      const head = makeEl("div", "history-entry-head");
      head.appendChild(makeEl("strong", "", formatHistoryDate(entry.timestamp)));
      const changes = Array.isArray(entry.changes) ? entry.changes.filter((change) => change.total > 0) : [];
      head.appendChild(makeEl("span", "muted", changes.length + " gains"));
      section.appendChild(head);
      if (!changes.length) {
        section.appendChild(makeEl("p", "empty-inline", "No vote increases recorded during this refresh."));
      } else {
        const list = makeEl("div", "history-entry-changes");
        changes.slice(0, 5).forEach((change) => {
          const line = makeEl("div", "history-change-line");
          const label = change.source === "guides" ? "Guide" : change.source === "backloggd" ? "Backloggd" : "Steam";
          line.appendChild(makeEl("span", "history-change-name", label + " · " + change.title));
          const delta = [];
          if (change.helpful) delta.push("👍 " + (change.helpful > 0 ? "+" : "") + change.helpful);
          if (change.funny) delta.push("😂 " + (change.funny > 0 ? "+" : "") + change.funny);
          if (change.awards) delta.push("🏆 " + (change.awards > 0 ? "+" : "") + change.awards);
          if (change.likes) delta.push("♥ " + (change.likes > 0 ? "+" : "") + change.likes);
          if (change.votes) delta.push("🗳 Votes " + (change.votes > 0 ? "+" : "") + change.votes);
          if (change.uniqueVisitors) delta.push("👁 Visitors " + (change.uniqueVisitors > 0 ? "+" : "") + change.uniqueVisitors);
          if (change.favorites) delta.push("★ Favorites " + (change.favorites > 0 ? "+" : "") + change.favorites);
          line.appendChild(makeEl("span", "history-change-delta", delta.join("  ")));
          list.appendChild(line);
        });
        if (changes.length > 5) list.appendChild(makeEl("span", "muted", "+" + (changes.length - 5) + " more gains"));
        section.appendChild(list);
      }
      container.appendChild(section);
    });
  }

  function renderGuides() {
    const container = els.guidesList;
    if (!container) return;
    clearEl(container);
    if (!state.guides.length) {
      container.appendChild(makeEl("p", "empty-inline", "No Steam guides loaded yet. Click Refresh to sync your guides."));
      return;
    }
    state.guides.forEach((guide) => {
      const card = makeEl("article", "guide-card");
      const top = makeEl("div", "guide-card-top");
      const titleLink = makeEl("a", "guide-card-title", guide.title || "Untitled guide");
      titleLink.href = guide.url;
      titleLink.target = "_blank";
      titleLink.rel = "noopener noreferrer";
      top.appendChild(titleLink);
      if (guide.game) top.appendChild(makeEl("span", "muted", guide.game));
      card.appendChild(top);
      if (guide.statsStatus === "temporarily-unavailable") {
        const missing = Array.isArray(guide.statsErrors) && guide.statsErrors.length ? guide.statsErrors.join(". ") : "One or more public figures were not found on the rendered guide page.";
        card.appendChild(makeEl("p", "guide-sync-warning", missing + " Last saved figures are retained where available."));
      }
      if (guide.readerDiagnostics) {
        const diagnosticDetails = makeEl("details", "guide-reader-diagnostics");
        diagnosticDetails.appendChild(makeEl("summary", "", "Reader diagnostics"));
        const diagnosticText = makeEl("pre", "guide-reader-diagnostics-data", JSON.stringify(guide.readerDiagnostics, null, 2));
        diagnosticDetails.appendChild(diagnosticText);
        card.appendChild(diagnosticDetails);
      }
      const metrics = makeEl("div", "guide-metrics");
      const metric = (label, value, note) => {
        const item = makeEl("div", "guide-metric");
        item.appendChild(makeEl("span", "guide-metric-label", label));
        item.appendChild(makeEl("strong", "guide-metric-value", value === null || value === undefined ? "Not exposed" : formatNumber(value)));
        if (note) item.appendChild(makeEl("span", "guide-metric-note", note));
        metrics.appendChild(item);
      };
      metric("Votes", guide.ratingCount, "Ratings submitted");
      metric("Unique visitors", guide.uniqueVisitors, "Public visitor count");
      metric("Current favorites", guide.currentFavorites, "Public favorite count");
      card.appendChild(metrics);
      if (guide.lastCheckedAt) {
        const checked = new Date(guide.lastCheckedAt);
        if (!Number.isNaN(checked.getTime())) card.appendChild(makeEl("p", "guide-visitors", "Last checked " + checked.toLocaleString()));
      }
      container.appendChild(card);
    });
  }

  async function fetchSteamGuides() {
    const profileUrl = "https://steamcommunity.com/id/Torllay/myworkshopfiles/?section=guides";
    setStatus("Discovering Steam guides...", "syncing");
    const guideMap = new Map();
    let expectedTotal = null;

    const addGuidesFromPage = (html) => {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const bodyText = (doc.body?.textContent || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ");
      const rangeMatch = bodyText.match(/Showing\s+([\d,]+)\s*-\s*([\d,]+)\s+of\s+([\d,]+)\s+entries/i);
      if (rangeMatch) {
        const first = Number(rangeMatch[1].replace(/,/g, ""));
        const last = Number(rangeMatch[2].replace(/,/g, ""));
        expectedTotal = Number(rangeMatch[3].replace(/,/g, ""));
      }

      const addGuide = (id, title, url) => {
        if (!id || !/^\d+$/.test(String(id))) return;
        if (!guideMap.has(String(id))) {
          guideMap.set(String(id), {
            id: String(id),
            title: (title || "").trim() || "Steam guide " + id,
            url: url || "https://steamcommunity.com/sharedfiles/filedetails/?id=" + id
          });
        }
      };

      doc.querySelectorAll('a[href*="/sharedfiles/filedetails/"]').forEach((anchor) => {
        const href = anchor.getAttribute("href") || "";
        const idMatch = href.match(/[?&]id=(\d+)/);
        if (!idMatch) return;
        const id = idMatch[1];
        const card = anchor.closest(".workshopItem, .workshopItemTitle, .workshopItemDetails, .workshopItemPreviewHolder, .workshopItemDescription") || anchor.parentElement;
        const titleNode = card?.querySelector(".workshopItemTitle, .workshopItemTitle a") || (anchor.matches(".workshopItemTitle") ? anchor : null);
        const imageAlt = anchor.querySelector("img")?.getAttribute("alt") || "";
        const anchorTitle = anchor.getAttribute("title") || "";
        const anchorText = (anchor.textContent || "").trim();
        const title = (titleNode?.textContent || anchorTitle || imageAlt || anchorText).trim();
        addGuide(id, title, "https://steamcommunity.com/sharedfiles/filedetails/?id=" + id);
      });

      // Steam occasionally exposes the published file ID on the card rather than
      // on its title link. Read those IDs too, while keeping the title/link from
      // the same card whenever possible.
      doc.querySelectorAll("[data-publishedfileid], [data-published-file-id]").forEach((node) => {
        const id = node.getAttribute("data-publishedfileid") || node.getAttribute("data-published-file-id");
        const card = node.closest(".workshopItem, .workshopItemPreviewHolder") || node;
        const link = card.querySelector('a[href*="/sharedfiles/filedetails/"]');
        const titleNode = card.querySelector(".workshopItemTitle, .workshopItemTitle a, a");
        addGuide(id, titleNode?.textContent || "", link?.href || "");
      });
      return { found: guideMap.size, expectedTotal };
    };

    let listingAvailable = false;
    try {
      const listingResponse = await fetch(profileUrl, { credentials: "include" });
      if (!listingResponse.ok) throw new Error("Steam guide listing returned HTTP " + listingResponse.status);
      addGuidesFromPage(await listingResponse.text());
      listingAvailable = true;
    } catch (listingError) {
      // If Steam temporarily blocks the profile listing, still revisit every
      // guide already saved locally instead of losing the refresh entirely.
      (state.guides || []).forEach((guide) => {
        if (guide && guide.id) guideMap.set(String(guide.id), {
          id: String(guide.id),
          title: guide.title || "Steam guide " + guide.id,
          url: guide.url || "https://steamcommunity.com/sharedfiles/filedetails/?id=" + guide.id
        });
      });
    }

    // Follow every profile-list page needed to collect the complete guide set.
    // The old fixed 9-item assumption could silently miss guides if Steam's
    // page-size preference changed or the listing markup changed slightly.
    const maxListingPages = 100;
    for (let page = 2; listingAvailable && page <= maxListingPages; page += 1) {
      if (expectedTotal !== null && guideMap.size >= expectedTotal) break;
      await sleep(250);
      const pageResponse = await fetch(profileUrl + "&p=" + page, { credentials: "include" });
      if (!pageResponse.ok) {
        if (expectedTotal !== null && guideMap.size < expectedTotal) {
          throw new Error("Steam guide listing stopped at page " + page + ". Found " + guideMap.size + " of " + expectedTotal + " guides.");
        }
        break;
      }
      const beforeCount = guideMap.size;
      const result = addGuidesFromPage(await pageResponse.text());
      if (guideMap.size === beforeCount) {
        if (expectedTotal !== null && guideMap.size < expectedTotal) {
          throw new Error("Steam only returned " + guideMap.size + " of " + expectedTotal + " published guides.");
        }
        break;
      }
      if (result.expectedTotal !== null && guideMap.size >= result.expectedTotal) break;
    }

    (state.manualGuides || []).forEach((guide) => {
      if (guide && guide.id && !guideMap.has(String(guide.id))) {
        guideMap.set(String(guide.id), {
          id: String(guide.id),
          title: guide.title || "Steam guide " + guide.id,
          url: "https://steamcommunity.com/sharedfiles/filedetails/?id=" + guide.id
        });
      }
    });

    const listed = Array.from(guideMap.values());
    if (!listed.length) throw new Error("No guides could be found. Check the Steam profile listing or add a guide URL manually.");
    if (expectedTotal !== null && listed.length < expectedTotal) {
      throw new Error("Only found " + listed.length + " of " + expectedTotal + " published guides. Existing guide data was kept.");
    }

    const previousById = new Map((state.guides || []).map((guide) => [String(guide.id), guide]));
    const requestId = "steam-guides-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
    const pageResults = await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (callback, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        browser.runtime.onMessage.removeListener(listener);
        callback(value);
      };
      const listener = (message) => {
        if (!message || message.requestId !== requestId) return;
        if (message.type === "STEAM_GUIDE_SCAN_PROGRESS") {
          setStatus("Reading Steam guide " + message.current + " of " + message.total + "...", "syncing");
        } else if (message.type === "STEAM_GUIDE_SCAN_COMPLETE") {
          finish(resolve, Array.isArray(message.results) ? message.results : []);
        } else if (message.type === "STEAM_GUIDE_SCAN_ERROR") {
          finish(reject, new Error(message.error || "Steam guide page scan failed."));
        }
      };
      browser.runtime.onMessage.addListener(listener);
      const timeout = setTimeout(() => finish(reject, new Error("Timed out while reading Steam guide pages. Your previously saved guide figures have been kept.")), Math.max(120000, listed.length * 45000));
      browser.runtime.sendMessage({
        type: "START_STEAM_GUIDE_SCAN",
        requestId,
        guides: listed.map((guide) => ({ id: guide.id, title: guide.title, url: guide.url }))
      }).then((response) => {
        if (!response || !response.ok) finish(reject, new Error(response && response.error ? response.error : "Firefox could not start the Steam guide scan."));
      }).catch((error) => finish(reject, error));
    });

    const results = listed.map((guide) => {
      const previous = previousById.get(guide.id) || {};
      const page = pageResults.find((item) => String(item.id) === guide.id) || {};
      const ratingCount = Number.isFinite(page.ratingCount) ? page.ratingCount : null;
      const uniqueVisitors = Number.isFinite(page.uniqueVisitors) ? page.uniqueVisitors : null;
      const currentFavorites = Number.isFinite(page.currentFavorites) ? page.currentFavorites : null;
      const statsComplete = ratingCount !== null && uniqueVisitors !== null && currentFavorites !== null;
      return {
        id: guide.id,
        title: page.title || guide.title,
        url: guide.url,
        game: page.game || "",
        ratingCount: ratingCount !== null ? ratingCount : (previous.ratingCount ?? null),
        uniqueVisitors: uniqueVisitors !== null ? uniqueVisitors : (previous.uniqueVisitors ?? null),
        currentFavorites: currentFavorites !== null ? currentFavorites : (previous.currentFavorites ?? null),
        statsStatus: statsComplete ? "loaded" : "temporarily-unavailable",
        statsErrors: page.errors || [],
        readerDiagnostics: page.diagnostics || null,
        lastCheckedAt: page.checkedAt || null,
        previewUrl: page.previewUrl || previous.previewUrl || ""
      };
    });
    return results;
  }

  function buildSyncPayload() {
    return {
      schemaVersion: 2,
      updatedAt: new Date().toISOString(),
      settings: state.settings,
      steamReviews: state.steamReviews,
      backloggdReviews: state.backloggdReviews,
      appNameCache: state.appNameCache,
      lastUpdated: state.lastUpdated,
      diagnostics: state.diagnostics,
      voteSnapshot: state.voteSnapshot,
      voteChanges: state.voteChanges,
      voteHistory: state.voteHistory.filter((entry) => Array.isArray(entry.changes) && entry.changes.length > 0),
      guides: state.guides,
      manualGuides: state.manualGuides,
      drafts: state.drafts,
      draftTombstones: state.draftTombstones
    };
  }

  function syncRecordKey(record, source) {
    if (!record || typeof record !== "object") return "";
    if (source === "steam" || source === "backloggd") {
      const url = String(record.reviewUrl || record.gameUrl || "").trim();
      if (url) return source + "|" + url.split("#")[0].replace(/\/+$/, "").toLowerCase();
      return source + "|" + String(record.appId || "") + "|" +
        String(record.postedIso || record.title || record.rawTitle || "") + "|" + String(record.text || "");
    }
    return String(record.id || record.url || record.timestamp || "");
  }

  function mergeSyncRecords(remoteItems, localItems, keyFor, timestampField) {
    const merged = new Map();
    const add = (record, preferOnTie) => {
      if (!record || typeof record !== "object") return;
      const key = keyFor(record);
      if (!key) return;
      const previous = merged.get(key);
      if (!previous) {
        merged.set(key, record);
        return;
      }
      const previousTime = Date.parse(previous[timestampField] || previous.updatedAt || previous.updatedIso || previous.lastCheckedAt || previous.postedIso || previous.timestamp || "") || 0;
      const nextTime = Date.parse(record[timestampField] || record.updatedAt || record.updatedIso || record.lastCheckedAt || record.postedIso || record.timestamp || "") || 0;
      if (nextTime > previousTime || (nextTime === previousTime && preferOnTie)) merged.set(key, record);
    };
    (Array.isArray(remoteItems) ? remoteItems : []).forEach((item) => add(item, false));
    (Array.isArray(localItems) ? localItems : []).forEach((item) => add(item, true));
    return Array.from(merged.values());
  }

  function mergeSyncPayload(remotePayload, localPayload, preferLocalSettings) {
    const remote = remotePayload && typeof remotePayload === "object" ? remotePayload : {};
    const local = localPayload && typeof localPayload === "object" ? localPayload : {};
    const remoteLast = Date.parse(remote.lastUpdated || "") || 0;
    const localLast = Date.parse(local.lastUpdated || "") || 0;
    const localSnapshotIsNewer = localLast >= remoteLast;
    const tombstones = mergeSyncRecords(remote.draftTombstones, local.draftTombstones, (item) => String(item.id || ""), "deletedAt");
    const tombstoneById = new Map(tombstones.map((item) => [String(item.id), item]));
    const drafts = mergeSyncRecords(remote.drafts, local.drafts, (item) => String(item.id || ""), "updatedAt")
      .filter((draft) => {
        const tombstone = tombstoneById.get(String(draft.id));
        if (!tombstone) return true;
        return (Date.parse(draft.updatedAt || draft.createdAt || "") || 0) > (Date.parse(tombstone.deletedAt || "") || 0);
      });

    return {
      schemaVersion: 2,
      updatedAt: new Date().toISOString(),
      settings: preferLocalSettings
        ? Object.assign({}, DEFAULT_SETTINGS, remote.settings || {}, local.settings || {})
        : Object.assign({}, DEFAULT_SETTINGS, local.settings || {}, remote.settings || {}),
      steamReviews: localSnapshotIsNewer
        ? mergeSyncRecords(remote.steamReviews, local.steamReviews, (item) => syncRecordKey(item, "steam"), "updatedIso")
        : mergeSyncRecords(local.steamReviews, remote.steamReviews, (item) => syncRecordKey(item, "steam"), "updatedIso"),
      backloggdReviews: localSnapshotIsNewer
        ? mergeSyncRecords(remote.backloggdReviews, local.backloggdReviews, (item) => syncRecordKey(item, "backloggd"), "updatedAt")
        : mergeSyncRecords(local.backloggdReviews, remote.backloggdReviews, (item) => syncRecordKey(item, "backloggd"), "updatedAt"),
      appNameCache: Object.assign({}, remote.appNameCache || {}, local.appNameCache || {}),
      lastUpdated: localSnapshotIsNewer ? (local.lastUpdated || remote.lastUpdated || null) : (remote.lastUpdated || local.lastUpdated || null),
      diagnostics: localSnapshotIsNewer ? (local.diagnostics || remote.diagnostics || null) : (remote.diagnostics || local.diagnostics || null),
      voteSnapshot: localSnapshotIsNewer ? (local.voteSnapshot || remote.voteSnapshot || null) : (remote.voteSnapshot || local.voteSnapshot || null),
      voteChanges: localSnapshotIsNewer ? (local.voteChanges || remote.voteChanges || []) : (remote.voteChanges || local.voteChanges || []),
      voteHistory: mergeSyncRecords(remote.voteHistory, local.voteHistory, (item) => String(item.id || item.timestamp || ""), "timestamp")
        .filter((entry) => Array.isArray(entry.changes) && entry.changes.length > 0).slice(-5),
      guides: mergeSyncRecords(remote.guides, local.guides, (item) => String(item.id || ""), "lastCheckedAt"),
      manualGuides: mergeSyncRecords(remote.manualGuides, local.manualGuides, (item) => String(item.id || ""), "updatedAt"),
      drafts,
      draftTombstones: tombstones
    };
  }

  function applySyncPayload(payload) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("The GitHub sync file is not a valid Writing Pulse data object.");
    }
    state.settings = Object.assign({}, DEFAULT_SETTINGS, payload.settings || {});
    state.steamReviews = Array.isArray(payload.steamReviews) ? payload.steamReviews : [];
    state.backloggdReviews = Array.isArray(payload.backloggdReviews) ? payload.backloggdReviews : [];
    state.appNameCache = payload.appNameCache && typeof payload.appNameCache === "object" ? payload.appNameCache : {};
    state.lastUpdated = payload.lastUpdated || null;
    state.diagnostics = payload.diagnostics || null;
    state.voteSnapshot = payload.voteSnapshot || buildVoteSnapshot(state.steamReviews, state.backloggdReviews, payload.guides || []);
    state.voteChanges = Array.isArray(payload.voteChanges) ? payload.voteChanges : [];
    state.voteHistory = Array.isArray(payload.voteHistory)
      ? payload.voteHistory.filter((entry) => Array.isArray(entry.changes) && entry.changes.length > 0).slice(-5)
      : [];
    state.guides = Array.isArray(payload.guides) ? payload.guides : [];
    state.manualGuides = Array.isArray(payload.manualGuides) ? payload.manualGuides : [];
    state.drafts = Array.isArray(payload.drafts) ? payload.drafts : [];
    state.draftTombstones = Array.isArray(payload.draftTombstones) ? payload.draftTombstones : [];
    state.steamReviews = window.ReviewParsers.applyCachedSteamTitles(state.steamReviews, state.appNameCache);
    if (!state.voteSnapshot.guides) state.voteSnapshot.guides = buildVoteSnapshot([], [], state.guides).guides;
    syncSettingsForm();
  }

  function encodeBase64Utf8(value) {
    const bytes = new TextEncoder().encode(value);
    let binary = "";
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    return btoa(binary);
  }

  function decodeBase64Utf8(value) {
    const binary = atob(String(value || "").replace(/\\s/g, ""));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  async function getGitHubToken() {
    const stored = await browser.storage.local.get("rpGitHubToken");
    return stored.rpGitHubToken || "";
  }

  function githubApiHeaders(token) {
    return {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + token,
      "X-GitHub-Api-Version": "2022-11-28"
    };
  }

  async function readGitHubSyncFile(token) {
    const response = await fetch("https://api.github.com/repos/Torllay/writing-pulse-firefox-extension/contents/latest-sync.json", {
      headers: githubApiHeaders(token),
      cache: "no-store"
    });
    if (response.status === 404) return null;
    if (!response.ok) {
      const error = new Error("GitHub read failed (" + response.status + "): " + (await response.text()).slice(0, 250));
      error.status = response.status;
      throw error;
    }
    const file = await response.json();
    if (!file.content) throw new Error("The GitHub sync file has no readable content. Check that latest-sync.json is below GitHub's 1 MB Contents API limit.");
    return { sha: file.sha, payload: JSON.parse(decodeBase64Utf8(file.content)) };
  }

  async function writeGitHubSyncFile(token, payload, sha) {
    const body = {
      message: "Update Writing Pulse data",
      content: encodeBase64Utf8(JSON.stringify(payload)),
      branch: "main"
    };
    if (sha) body.sha = sha;
    const response = await fetch("https://api.github.com/repos/Torllay/writing-pulse-firefox-extension/contents/latest-sync.json", {
      method: "PUT",
      headers: Object.assign({ "Content-Type": "application/json" }, githubApiHeaders(token)),
      body: JSON.stringify(body)
    });
    if (!response.ok) {
      const error = new Error("GitHub write failed (" + response.status + "): " + (await response.text()).slice(0, 250));
      error.status = response.status;
      throw error;
    }
    const result = await response.json();
    state.githubFileSha = result.content && result.content.sha ? result.content.sha : null;
    state.githubSyncConflict = false;
    await browser.storage.local.remove([
      "rpSettings","rpSteamReviews","rpBackloggdReviews","rpAppNameCache","rpLastUpdated",
      "rpDiagnostics","rpVoteSnapshot","rpVoteChanges","rpVoteHistory","rpGuides","rpManualGuides"
    ]);
  }

  function updateGitHubStatus(message, isError) {
    if (!els.githubStatus) return;
    els.githubStatus.textContent = message;
    els.githubStatus.classList.toggle("is-over-limit", Boolean(isError));
  }

  function scheduleGitHubSync(delay) {
    if (state.githubSyncTimer) clearTimeout(state.githubSyncTimer);
    state.githubSyncTimer = setTimeout(() => {
      state.githubSyncTimer = null;
      syncToGitHubNow();
    }, Number.isFinite(delay) ? delay : 3200);
  }

  async function syncToGitHubNow(preferLocalSettings) {
    const token = await getGitHubToken();
    if (!token) {
      updateGitHubStatus("Not connected. Add a token to sync across browsers.", false);
      return false;
    }
    if (state.githubSyncBusy) {
      state.githubSyncDirty = true;
      scheduleGitHubSync(1600);
      return false;
    }

    state.githubSyncBusy = true;
    state.githubSyncDirty = false;
    let success = false;
    let retryCount = 0;
    try {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const localPayload = buildSyncPayload();
        const remote = await readGitHubSyncFile(token);
        const mergedPayload = remote
          ? mergeSyncPayload(remote.payload, localPayload, preferLocalSettings !== false)
          : localPayload;

        try {
          await writeGitHubSyncFile(token, mergedPayload, remote ? remote.sha : null);
          success = true;
          if (!state.githubSyncDirty) {
            applySyncPayload(mergedPayload);
            renderAll();
            renderDraftControls();
          }
          updateGitHubStatus(
            "Synced " + new Date().toLocaleTimeString() +
            (retryCount ? ". Changes from another browser were merged." : ".")
          );
          break;
        } catch (error) {
          if ((error.status === 409 || error.status === 422) && attempt < 3) {
            retryCount += 1;
            updateGitHubStatus("Another browser saved changes. Merging and retrying...");
            continue;
          }
          throw error;
        }
      }
      if (!success) throw new Error("GitHub changed repeatedly while syncing. Please press Sync now again.");
    } catch (error) {
      updateGitHubStatus(error.message || "GitHub sync failed.", true);
    } finally {
      state.githubSyncBusy = false;
      if (state.githubSyncDirty) scheduleGitHubSync(1200);
    }
    return success;
  }

  async function saveToStorage() {
    const token = await getGitHubToken();
    if (!token) return;
    state.githubSyncDirty = true;
    scheduleGitHubSync(3200);
    updateGitHubStatus("Changes queued. Syncing automatically...");
  }

  async function connectGitHub() {
    const token = els.githubTokenInput.value.trim();
    if (!token) {
      updateGitHubStatus("Paste your fine-grained GitHub token first.", true);
      els.githubTokenInput.focus();
      return;
    }
    updateGitHubStatus("Checking token and connecting...");
    await browser.storage.local.set({ rpGitHubToken: token });
    state.githubSyncDirty = true;
    const success = await syncToGitHubNow(state.hasLocalSettings);
    if (success) {
      els.githubTokenInput.value = "";
      els.githubTokenInput.placeholder = "Token saved in this Firefox profile";
      updateGitHubStatus("Connected. Token saved in this Firefox profile. " + new Date().toLocaleTimeString());
    } else {
      await browser.storage.local.remove("rpGitHubToken");
      els.githubTokenInput.placeholder = "Paste your github_pat_... token";
      showAlert("GitHub connection did not complete. Check the status message and confirm the token has Contents read and write permission for Torllay/writing-pulse-firefox-extension.");
    }
  }

  async function reloadGitHubData() {
    const token = await getGitHubToken();
    if (!token) {
      updateGitHubStatus("No token saved. Paste one above first.", true);
      els.githubTokenInput.focus();
      return;
    }
    state.githubSyncDirty = true;
    updateGitHubStatus("Merging latest remote data with this browser...");
    const success = await syncToGitHubNow();
    if (success) updateGitHubStatus("Latest remote data merged and synced.");
  }

  async function disconnectGitHub() {
    if (state.githubSyncTimer) clearTimeout(state.githubSyncTimer);
    state.githubSyncTimer = null;
    state.githubSyncDirty = false;
    await browser.storage.local.remove("rpGitHubToken");
    state.githubFileSha = null;
    state.githubSyncConflict = false;
    els.githubTokenInput.value = "";
    els.githubTokenInput.placeholder = "Paste your github_pat_... token";
    updateGitHubStatus("Disconnected. JSON import and export remain available.");
  }

  async function loadFromStorage() {
    const data = await browser.storage.local.get([
      "rpSettings",
      "rpSteamReviews",
      "rpBackloggdReviews",
      "rpAppNameCache",
      "rpLastUpdated",
      "rpDiagnostics",
      "rpVoteSnapshot",
      "rpVoteChanges",
      "rpVoteHistory",
      "rpGuides",
      "rpManualGuides"
    ]);
    state.hasLocalSettings = Boolean(data.rpSettings && typeof data.rpSettings === "object");
    state.settings = Object.assign({}, DEFAULT_SETTINGS, data.rpSettings || {});
    // v1.0.19 changes the default alert boundary from a quarter-star to half a star.
    // Migrate the previous untouched default so existing installs get the new behavior too.
    if (data.rpSettings && Number(data.rpSettings.scoreTolerance) === 0.5) {
      state.settings.scoreTolerance = 1.0;
      // Keep the migrated setting in memory until GitHub sync or JSON export.
    }
    const rawSteam = Array.isArray(data.rpSteamReviews) ? data.rpSteamReviews : [];
    state.backloggdReviews = Array.isArray(data.rpBackloggdReviews) ? data.rpBackloggdReviews : [];
    state.appNameCache = data.rpAppNameCache || {};
    for (const id of Object.keys(state.appNameCache)) {
      if (window.ReviewParsers.isPlaceholderSteamTitle(state.appNameCache[id])) delete state.appNameCache[id];
    }
    state.lastUpdated = data.rpLastUpdated || null;
    state.diagnostics = data.rpDiagnostics || null;
    state.voteSnapshot = data.rpVoteSnapshot || null;
    state.voteChanges = Array.isArray(data.rpVoteChanges) ? data.rpVoteChanges : [];
    state.voteHistory = Array.isArray(data.rpVoteHistory)
      ? data.rpVoteHistory.filter((entry) => Array.isArray(entry.changes) && entry.changes.length > 0).slice(-5)
      : [];
    state.guides = Array.isArray(data.rpGuides) ? data.rpGuides : [];
    state.manualGuides = Array.isArray(data.rpManualGuides) ? data.rpManualGuides : [];

    // Heal any placeholder Steam titles immediately on upgrade/launch and persist back
    state.steamReviews = window.ReviewParsers.applyCachedSteamTitles(rawSteam, state.appNameCache);
    const healed = state.steamReviews.some((r, idx) => r !== rawSteam[idx]);
    // Cached titles are healed in memory. Review data is no longer persisted locally.
    if (!state.voteSnapshot) state.voteSnapshot = buildVoteSnapshot(state.steamReviews, state.backloggdReviews, state.guides);
    if (!state.voteSnapshot.guides) state.voteSnapshot.guides = buildVoteSnapshot([], [], state.guides).guides;
    const token = await getGitHubToken();
    if (token) {
      els.githubTokenInput.placeholder = "Token saved in this Firefox profile";
      updateGitHubStatus("Loading GitHub data...");
      try {
        const remote = await readGitHubSyncFile(token);
        if (remote) {
          const mergedPayload = mergeSyncPayload(remote.payload, buildSyncPayload(), false);
          const changedCollections = [
            "steamReviews","backloggdReviews","appNameCache","voteHistory",
            "guides","manualGuides","drafts","draftTombstones"
          ];
          const mergedHasLocalChanges = Number(remote.payload.schemaVersion || 1) < 2 ||
            changedCollections.some((key) =>
              JSON.stringify(mergedPayload[key] || []) !== JSON.stringify(remote.payload[key] || [])
            );
          applySyncPayload(mergedPayload);
          state.githubFileSha = remote.sha;
          if (mergedHasLocalChanges) {
            state.githubSyncDirty = true;
            scheduleGitHubSync(1200);
            updateGitHubStatus("Connected. Local and shared data merged. Syncing updates...");
          } else {
            updateGitHubStatus("Connected. Shared data loaded.");
          }
        } else {
          state.githubFileSha = null;
          await writeGitHubSyncFile(token, buildSyncPayload(), null);
          updateGitHubStatus("Connected. Initial shared data created.");
        }
      } catch (error) {
        updateGitHubStatus(error.message || "GitHub load failed.", true);
      }
    } else {
      els.githubTokenInput.placeholder = "Paste your github_pat_... token";
      updateGitHubStatus("Not connected. JSON import and export are available without a token.");
    }
    syncSettingsForm();
  }

  function syncSettingsForm() {
    els.steamUrlInput.value = state.settings.steamUrl;
    els.backloggdUrlInput.value = state.settings.backloggdUrl;
    els.maxPagesInput.value = String(state.settings.maxPages);
    els.autoRefreshToggle.checked = Boolean(state.settings.autoRefreshOnLaunch);
    els.ignoreScoreDiffToggle.checked = Boolean(state.settings.ignoreTrailingScore);
    els.ignoreBareScoreDiffToggle.checked = Boolean(state.settings.ignoreBareTrailingScore);
    els.strictDiffToggle.checked = Boolean(state.settings.strictDiff);
    els.scoreToleranceInput.value = String(parseScoreTolerance(state.settings.scoreTolerance));
  }

  function rebuildMerged() {
    // Normalize any cached Backloggd review URLs to strip trailing /likes, /comments, etc.
    const bgUser = window.ReviewParsers.extractBackloggdUsername(state.settings.backloggdUrl);
    for (const bg of state.backloggdReviews) {
      if (bg && bg.reviewUrl) {
        bg.reviewUrl = window.ReviewParsers.canonicalizeBackloggdReviewUrl(bg.reviewUrl, bgUser);
      }
    }

    state.merged = window.ReviewParsers.matchAndMergeReviews(
      state.steamReviews,
      state.backloggdReviews,
      {
        strict: state.settings.strictDiff,
        ignoreTrailingScore: state.settings.ignoreTrailingScore,
        ignoreBareTrailingScore: state.settings.ignoreBareTrailingScore,
        scoreTolerance: parseScoreTolerance(state.settings.scoreTolerance)
      }
    );
  }

  function renderAll() {
    rebuildMerged();
    renderStats();
    renderHighlights();
    renderVoteChanges();
    renderVoteHistory();
    renderGuides();
    renderReviewsList();
    renderFooterMeta();
  }

  function renderFooterMeta() {
    if (state.lastUpdated) {
      const d = new Date(state.lastUpdated);
      els.lastUpdated.textContent = "Updated " + d.toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } else {
      els.lastUpdated.textContent = "No snapshot saved yet";
    }

    if (state.diagnostics || state.steamReviews.length > 0 || state.backloggdReviews.length > 0) {
      const dg = state.diagnostics || {
        steamCount: state.steamReviews.length,
        steamPages: 0,
        steamBoxes: 0,
        bgCount: state.backloggdReviews.length,
        bgPages: 0,
        bgMode: "cached"
      };
      const unresolvedIds = Array.from(new Set(
        state.steamReviews
          .filter((r) => !r.titleResolved || window.ReviewParsers.isPlaceholderSteamTitle(r.title))
          .map((r) => r.appId || "unknown")
      ));
      const bodyMatchedCount = state.merged.filter((m) => m.matchMethod === "body-fallback").length;
      const parts = [
        "Steam: " + dg.steamCount + " reviews (" + dg.steamPages + " pages, " + dg.steamBoxes + " page-1 boxes)",
        "Backloggd: " + dg.bgCount + " reviews (" + dg.bgPages + " pages, mode: " + dg.bgMode + ")"
      ];
      if (bodyMatchedCount > 0) {
        parts.push("Text-matched: " + bodyMatchedCount);
      }
      if (unresolvedIds.length > 0) {
        const preview = unresolvedIds.slice(0, 8).join(", ") + (unresolvedIds.length > 8 ? ", ..." : "");
        parts.push("Unresolved Steam titles: " + unresolvedIds.length + " (" + preview + ")");
      }
      els.diagnosticsText.textContent = parts.join(" | ");
    }
  }

  function renderStats() {
    const steam = state.steamReviews;
    const bg = state.backloggdReviews;
    const total = state.merged.length;
    const totalHelpful = steam.reduce((s, r) => s + (r.helpful || 0), 0);
    const totalFunny = steam.reduce((s, r) => s + (r.funny || 0), 0);
    const totalAwards = steam.reduce((s, r) => s + (Number(r.awardCount) || 0), 0);
    const avgAwards = steam.length > 0 ? totalAwards / steam.length : 0;
    const totalBgLikes = bg.reduce((s, r) => s + (r.likes || 0), 0);
    const recCount = steam.filter((r) => r.recommended).length;
    const notRecCount = steam.length - recCount;
    const recPct = steam.length > 0 ? Math.round((recCount / steam.length) * 100) : 0;
    const totalHours = steam.reduce((s, r) => s + (r.hours || 0), 0);
    const avgHours = steam.length > 0 ? totalHours / steam.length : 0;

    const scored = state.merged.filter((r) => r.scoreOutOfTen !== null);
    const avgScore = scored.length > 0
      ? scored.reduce((s, r) => s + r.scoreOutOfTen, 0) / scored.length
      : null;

    els.statTotal.textContent = formatNumber(total);
    els.statTotalMeta.textContent = steam.length + " Steam, " + bg.length + " Backloggd";

    els.statHelpful.textContent = formatNumber(totalHelpful);
    const avgHelpful = steam.length > 0 ? totalHelpful / steam.length : 0;
    const avgBgLikes = bg.length > 0 ? totalBgLikes / bg.length : 0;
    const avgFunny = steam.length > 0 ? totalFunny / steam.length : 0;
    els.statHelpfulMeta.textContent = avgHelpful.toFixed(1) + " avg per Steam review";

    els.statBgLikes.textContent = formatNumber(totalBgLikes);
    els.statBgLikesMeta.textContent = avgBgLikes.toFixed(1) + " avg per Backloggd review";

    els.statFunny.textContent = formatNumber(totalFunny);
    els.statFunnyMeta.textContent = avgFunny.toFixed(1) + " avg per Steam review";
    els.statAwards.textContent = formatNumber(totalAwards);
    els.statAwardsMeta.textContent = "Steam 🏆 avg " + avgAwards.toFixed(2) + " per review";

    els.statRecRatio.textContent = recPct + "%";
    els.ratioFill.style.width = recPct + "%";
    els.statRecMeta.textContent = recCount + " rec, " + notRecCount + " not rec";

    els.statAvgScore.textContent = avgScore !== null ? avgScore.toFixed(2) + "/10" : "N/A";
    els.statScoreMeta.textContent = scored.length > 0
      ? "From " + scored.length + " scored reviews"
      : "No scores found yet";

    els.statHours.textContent = formatNumber(totalHours) + "h";
    els.statHoursMeta.textContent = avgHours.toFixed(1) + "h avg per Steam review";
  }

  function renderCompactCard(container, items, mode) {
    clearEl(container);
    if (items.length === 0) {
      container.appendChild(makeEl("p", "empty-inline", "No reviews available yet."));
      return;
    }

    for (const item of items) {
      const row = makeEl("div", "compact-item");
      const left = makeEl("div", "compact-left");
      const titleLine = makeEl("div", "compact-title-line");
      titleLine.appendChild(makeEl("span", "compact-link", item.title));
      appendSourceLinks(titleLine, item);
      left.appendChild(titleLine);

      const detailParts = [];
      if (mode === "latest") {
        detailParts.push(formatRelativeDate(item.sortDate, item.steam && item.steam.postedLabel));
        if (item.scoreOutOfTen !== null && item.scoreOutOfTen !== undefined) detailParts.push(formatScore(item.scoreOutOfTen, true) + "/10");
      } else if (item.steam) {
        detailParts.push(formatHours(item.hours));
      }
      left.appendChild(makeEl("span", "compact-sub", detailParts.join(" · ")));

      const right = makeEl("div", "compact-votes");
      const addVote = (emoji, count, label, cls) => {
        const metric = makeEl("div", "compact-vote " + cls);
        metric.title = label;
        metric.appendChild(makeEl("span", "compact-vote-icon", emoji));
        metric.appendChild(makeEl("strong", "compact-vote-count", formatNumber(count)));
        right.appendChild(metric);
      };
      if (item.steam) {
        addVote("👍", item.helpful, "Steam helpful votes", "vote-steam-helpful");
        addVote("😂", item.funny, "Steam funny votes", "vote-steam-funny");
        addVote("🏆", item.awards, "Steam awards received by this review", "vote-steam-awards");
      }
      if (item.backloggd) addVote("👍", item.bgLikes, "Backloggd likes", "vote-backloggd");

      if (item.status === "diff") {
        const diffBtn = makeEl("button", "badge badge-diff compact-diff", "Diff " + formatDiffPct(item.diff));
        diffBtn.type = "button";
        diffBtn.title = item.diff ? item.diff.similarity + "% similar, " + item.diff.removedWords + " removed and " + item.diff.addedWords + " added words" : "Review text differs";
        diffBtn.addEventListener("click", () => openDiffModal(item));
        right.appendChild(diffBtn);
      }
      row.appendChild(left);
      row.appendChild(right);
      container.appendChild(row);
    }
  }

  function renderHighlights() {
    const steamItems = state.merged.filter((r) => Boolean(r.steam));
    const topHelpful = steamItems.slice().sort((a, b) => b.helpful - a.helpful).slice(0, 5);
    const latest = state.merged.slice().sort((a, b) => (b.sortDate || "").localeCompare(a.sortDate || "")).slice(0, 5);

    renderCompactCard(els.topHelpfulList, topHelpful, "helpful");
    renderCompactCard(els.latestList, latest, "latest");
  }

  function getFilteredSorted() {
    const qRaw = state.search.trim().toLowerCase();
    const qNorm = qRaw ? window.ReviewParsers.normalizeTitleKey(state.search) : "";
    const filtered = state.merged.filter((item) => {
      if (state.filter === "recommended" && item.recommended !== true) return false;
      if (state.filter === "not-recommended" && item.recommended !== false) return false;
      if (state.filter === "diff" && item.status !== "diff") return false;
      if (state.filter === "match" && item.status !== "match") return false;
      if (state.filter === "steam-only" && item.status !== "steam-only") return false;
      if (state.filter === "backloggd-only" && item.status !== "backloggd-only") return false;
      if (state.filter === "inline-vote" && !item.hasInlineVote) return false;
      if (state.filter === "edition" && (!item.editionInfo || (!item.editionInfo.backloggdEdition && !item.editionInfo.steamEdition))) return false;

      if (qRaw && !getSearchMatchType(item, qRaw, qNorm)) return false;
      return true;
    });

    const sorters = {
      helpful: (a, b) => a.helpful - b.helpful,
      funny: (a, b) => a.funny - b.funny,
      bgLikes: (a, b) => a.bgLikes - b.bgLikes,
      awards: (a, b) => a.awards - b.awards,
      newest: (a, b) => (a.sortDate || "").localeCompare(b.sortDate || ""),
      hours: (a, b) => a.hours - b.hours,
      title: (a, b) => a.title.localeCompare(b.title),
      steamScore: (a, b) => (a.steamScoreOutOfTen ?? -1) - (b.steamScoreOutOfTen ?? -1),
      bgScore: (a, b) => (a.backloggdScoreOutOfTen ?? -1) - (b.backloggdScoreOutOfTen ?? -1),
      bgStars: (a, b) => (a.backloggdStars ?? -1) - (b.backloggdStars ?? -1),
      recommendation: (a, b) => Number(a.recommended === true) - Number(b.recommended === true),
      scoreMatch: (a, b) => Number(a.scoreMismatch === false && a.scoreDelta !== null) - Number(b.scoreMismatch === false && b.scoreDelta !== null),
      text: (a, b) => String(a.status || "").localeCompare(String(b.status || "")),
      diffPct: (a, b) => {
        const da = a.diff && a.diff.hasDiff ? (typeof a.diff.diffPct === "number" ? a.diff.diffPct : 0.01) : -1;
        const db = b.diff && b.diff.hasDiff ? (typeof b.diff.diffPct === "number" ? b.diff.diffPct : 0.01) : -1;
        return da - db;
      }
    };
    const sorter = sorters[state.sort] || sorters.helpful;
    const direction = state.sortDirection === "asc" ? 1 : -1;
    filtered.sort((a, b) => {
      if (qRaw) {
        const priority = { title: 0, body: 1, metadata: 2 };
        const aPriority = priority[getSearchMatchType(a, qRaw, qNorm)] ?? 3;
        const bPriority = priority[getSearchMatchType(b, qRaw, qNorm)] ?? 3;
        if (aPriority !== bPriority) return aPriority - bPriority;
      }
      return direction * sorter(a, b) || a.title.localeCompare(b.title);
    });

    return filtered;
  }

  function renderReviewsList() {
    const items = getFilteredSorted();
    els.visibleCount.textContent = items.length + " review" + (items.length === 1 ? "" : "s") + " shown";
    clearEl(els.reviewsList);

    if (items.length === 0) {
      const empty = makeEl("div", "empty-state");
      empty.appendChild(makeEl("h3", "", state.merged.length === 0 ? "No reviews loaded yet" : "No matching reviews"));
      empty.appendChild(makeEl("p", "", state.merged.length === 0
        ? "Press Refresh above to pull your Steam and Backloggd reviews directly from Firefox."
        : "Try clearing the search box or switching the filter pill."));
      els.reviewsList.appendChild(empty);
      return;
    }

    const columns = [
      ["Game", "game", "title"], ["Rec", "rec", "recommendation"],
      ["/10", "steam-score", "steamScore", "steam"], ["/10", "bg-score", "bgScore", "backloggd"],
      ["★", "bg-stars", "bgStars", "backloggd"], ["Score", "score-match", "scoreMatch"],
      ["Text", "text-match", "text"], ["👍", "steam-helpful", "helpful", "steam"],
      ["😂", "steam-funny", "funny", "steam"], ["🏆", "awards", "awards", "steam"],
      ["👍", "bg-likes", "bgLikes", "backloggd"]
    ];
    const header = makeEl("div", "review-table-header");
    header.setAttribute("role", "row");
    for (const [label, key, sortKey, source] of columns) {
      const cell = makeEl("div", "review-cell review-head-cell col-" + key);
      cell.setAttribute("role", "columnheader");
      const button = makeEl("button", "table-sort-button");
      button.type = "button";
      button.dataset.sort = sortKey;
      button.title = "Sort by " + (sortKey === "title" ? "game name" : sortKey);
      if (source) appendHeaderLogo(button, source);
      if (label) button.appendChild(makeEl("span", "table-sort-label", label));
      if (state.sort === sortKey) button.appendChild(makeEl("span", "sort-indicator", state.sortDirection === "asc" ? "↑" : "↓"));
      cell.appendChild(button);
      header.appendChild(cell);
    }
    els.reviewsList.appendChild(header);

    const valueCell = (key, value, title) => {
      const cell = makeEl("div", "review-cell col-" + key, value === null || value === undefined || value === "" ? "·" : value);
      cell.title = title || "";
      cell.setAttribute("role", "cell");
      return cell;
    };

    for (const item of items) {
      const row = makeEl("div", "review-row");
      row.setAttribute("role", "row");

      const main = makeEl("div", "review-main review-cell col-game");
      main.setAttribute("role", "cell");
      if (item.coverUrl) {
        const img = makeEl("img", "cover-thumb");
        img.src = item.coverUrl;
        img.alt = "";
        img.loading = "lazy";
        main.appendChild(img);
      }
      const titleCol = makeEl("div", "review-title-col");
      const titleLine = makeEl("div", "review-title-line");
      const titleText = makeEl("span", "review-title-link");
      const searchQuery = state.search.trim().toLowerCase();
      const searchMatchType = getSearchMatchType(item, searchQuery, searchQuery ? window.ReviewParsers.normalizeTitleKey(searchQuery) : "");
      if (searchMatchType === "title") {
        titleText.classList.add("search-hit-title");
        appendSearchHighlight(titleText, item.title, searchQuery);
      } else {
        titleText.textContent = item.title;
      }
      titleLine.appendChild(titleText);
      appendSourceLinks(titleLine, item);
      titleCol.appendChild(titleLine);
      const metaLine = makeEl("div", "review-meta-line", formatRelativeDate(item.sortDate, item.steam && item.steam.postedLabel));
      if (item.steam) metaLine.appendChild(makeEl("span", "", formatHours(item.hours)));
      if (item.editionInfo && (item.editionInfo.backloggdEdition || item.editionInfo.steamEdition)) {
        const ed = item.editionInfo;
        const label = ed.status === "mismatch" ? "Edition diff" : (ed.backloggdEdition || ed.steamEdition);
        const badge = makeEl("span", "badge badge-edition", label);
        badge.title = "Steam edition: " + (ed.steamEdition || "none") + " · Backloggd edition: " + (ed.backloggdEdition || "none");
        metaLine.appendChild(badge);
      }
      if (item.matchMethod === "body-fallback") {
        const badge = makeEl("span", "badge badge-vote", "Text match");
        badge.title = "Paired by matching review text" + (item.bodyMatchScore !== null ? " (" + item.bodyMatchScore + "% body match)" : "");
        metaLine.appendChild(badge);
      }
      titleCol.appendChild(metaLine);
      main.appendChild(titleCol);
      row.appendChild(main);

      const recCell = makeEl("div", "review-cell col-rec");
      recCell.title = item.steam ? (item.recommended ? "Recommended on Steam" : "Not recommended on Steam") : "No Steam review";
      recCell.setAttribute("role", "cell");
      if (item.steam) {
        const recIcon = makeEl("span", "recommendation-icon " + (item.recommended ? "is-recommended" : "is-not-recommended"));
        recIcon.title = item.recommended ? "Recommended on Steam" : "Not recommended on Steam";
        recIcon.appendChild(createThumbSvg(Boolean(item.recommended)));
        recCell.appendChild(recIcon);
      }
      row.appendChild(recCell);

      const steamScore = item.steamScoreOutOfTen;
      const steamScoreCell = valueCell("steam-score", steamScore !== null && steamScore !== undefined ? formatScore(steamScore, true) : "·", steamScore !== null && steamScore !== undefined ? "Last explicit score written in the Steam review text, out of 10" : "No explicit Steam score found");
      if (item.scoreMismatch) steamScoreCell.classList.add("score-alert");
      row.appendChild(steamScoreCell);

      const bgScore = item.backloggdScoreOutOfTen;
      const bgComparisonScore = item.backloggdComparisonScoreOutOfTen;
      const bgScoreCell = valueCell("bg-score", bgScore !== null && bgScore !== undefined ? formatScore(bgScore, true) : "·", bgScore !== null && bgScore !== undefined ? "Explicit score written in the Backloggd review text, out of 10" : "No score explicitly written in the Backloggd review text");
      if (item.scoreMismatch) bgScoreCell.classList.add("score-alert");
      row.appendChild(bgScoreCell);

      const stars = item.backloggdStars;
      row.appendChild(valueCell("bg-stars", stars !== null && stars !== undefined ? stars.toFixed(1).replace(/\.0$/, "") + "★" : "·", stars !== null && stars !== undefined ? "Backloggd star rating, " + stars.toFixed(1) + " out of 5. This is separate from the exact score written in the review." : "No Backloggd star rating"));

      let scoreLabel = "·";
      let scoreTitle = "A score must be explicitly written in both review texts to compare them. Platform star ratings and recommendation votes are separate.";
      if (item.scoreDelta !== null && item.scoreDelta !== undefined) {
        scoreLabel = item.scoreMismatch ? "≠" : "✓";
        scoreTitle = "Steam " + formatScore(steamScore, true) + "/10 vs Backloggd " + formatScore(bgComparisonScore, true) + "/10, both explicitly written in review text. Difference " + formatScore(item.scoreDelta, true) + ", alert threshold " + formatScore(parseScoreTolerance(state.settings.scoreTolerance), true) + "/10";
      }
      row.appendChild(valueCell("score-match", scoreLabel, scoreTitle));

      const textCell = makeEl("div", "review-cell col-text-match");
      textCell.setAttribute("role", "cell");
      if (searchMatchType === "body") {
        textCell.classList.add("search-hit-text");
        textCell.title = "Your search term appears in the review text.";
      }
      if (item.status === "diff") {
        const btn = makeEl("button", "badge badge-diff", "Diff " + formatDiffPct(item.diff));
        btn.type = "button";
        btn.title = item.diff ? item.diff.similarity + "% similar, " + item.diff.removedWords + " removed and " + item.diff.addedWords + " added words" : "Review text differs";
        btn.addEventListener("click", () => openDiffModal(item));
        textCell.appendChild(btn);
      } else if (item.status === "match") {
        const btn = makeEl("button", "badge badge-match", "Match");
        btn.type = "button";
        btn.title = "Open the saved review text";
        btn.addEventListener("click", () => openDiffModal(item));
        textCell.appendChild(btn);
      } else {
        textCell.appendChild(makeEl("span", "muted", item.status === "steam-only" ? "Steam only" : "BG only"));
      }
      if (searchMatchType === "body") {
        textCell.appendChild(makeEl("span", "search-hit-indicator", "Text match"));
      }
      row.appendChild(textCell);

      row.appendChild(valueCell("steam-helpful", item.steam ? formatNumber(item.helpful) : "·", item.steam ? "Steam helpful votes" : "No Steam review"));
      row.appendChild(valueCell("steam-funny", item.steam ? formatNumber(item.funny) : "·", item.steam ? "Steam funny votes" : "No Steam review"));
      row.appendChild(valueCell("awards", item.steam ? formatNumber(item.awards) : "·", item.steam ? "Steam awards received by this review" : "No Steam review"));
      row.appendChild(valueCell("bg-likes", item.backloggd ? formatNumber(item.bgLikes) : "·", item.backloggd ? "Backloggd likes" : "No Backloggd review"));
      els.reviewsList.appendChild(row);
    }
  }

  function openDiffModal(item) {
    state.activeDiffItem = item;
    els.diffModalTitle.textContent = item.title;

    const diff = item.diff || window.ReviewDiff.compareReviews(
      item.steam ? item.steam.text : "",
      item.backloggd ? item.backloggd.text : "",
      {
        strict: state.settings.strictDiff,
        ignoreTrailingScore: state.settings.ignoreTrailingScore,
        ignoreBareTrailingScore: state.settings.ignoreBareTrailingScore
      }
    );

    let metaText =
      formatDiffPct(diff) + " different (" + diff.similarity + "% similar), " +
      diff.removedWords + " removed vs Steam, " +
      diff.addedWords + " added on Backloggd (" +
      diff.steamWordCount + " vs " + diff.backloggdWordCount + " words)";
    if (diff.steamWordCount === 0 || diff.backloggdWordCount === 0) {
      metaText += ", one side has no parsed text";
    }
    if (item.editionInfo && (item.editionInfo.backloggdEdition || item.editionInfo.steamEdition)) {
      metaText += ", Edition: Steam " + (item.editionInfo.steamEdition || "none") +
        " vs Backloggd " + (item.editionInfo.backloggdEdition || "none");
    }
    if (item.matchMethod === "body-fallback") {
      metaText += ", Paired by review text";
      if (item.titleFallbackSource) {
        metaText += " (title from " + item.titleFallbackSource + ")";
      }
    }
    if (item.hasInlineVote) {
      metaText += ", Vote: Steam " + (item.steamVote ? item.steamVote.raw : "none") +
        " vs Backloggd " + (item.backloggdVote ? item.backloggdVote.raw : "none");
    }
    const modalStScore = (item.steamVote && item.steamVote.outOfTen !== null)
      ? item.steamVote.outOfTen
      : (item.steam ? item.steam.inlineScore : null);
    const modalBgScore = item.backloggdScoreOutOfTen;
    if (modalStScore !== null && modalBgScore !== null && Math.abs(modalStScore - modalBgScore) >= 0.01) {
      metaText += ", Score: Steam " + formatScore(modalStScore, true) + "/10 vs Backloggd " + formatScore(modalBgScore, true) + "/10" +
        (item.scoreMismatch ? " (differs)" : " (within tolerance)");
    }
    els.diffModalMeta.textContent = metaText;

    clearEl(els.diffModalLinks);
    if (item.steam && item.steam.reviewUrl) {
      const sLink = makeEl("a", "btn btn-sm btn-ghost", "Open on Steam");
      sLink.href = item.steam.reviewUrl;
      sLink.target = "_blank";
      sLink.rel = "noopener noreferrer";
      els.diffModalLinks.appendChild(sLink);
    }
    if (item.backloggd && item.backloggd.reviewUrl) {
      const bLink = makeEl("a", "btn btn-sm btn-ghost", "Open on Backloggd");
      bLink.href = item.backloggd.reviewUrl;
      bLink.target = "_blank";
      bLink.rel = "noopener noreferrer";
      els.diffModalLinks.appendChild(bLink);
    }

    clearEl(els.diffModalBody);
    diff.tokens.forEach((seg, idx) => {
      const next = diff.tokens[idx + 1];
      const trailingSpace = state.settings.strictDiff && next && !seg.value.endsWith("\n") && !/^[,.;:!?%\)\]\}\n]/.test(next.value) ? " " : "";
      if (seg.type === "equal") {
        els.diffModalBody.appendChild(document.createTextNode(seg.value + trailingSpace));
      } else {
        const cls = seg.type === "removed" ? "diff-removed" : "diff-added";
        els.diffModalBody.appendChild(makeEl("span", cls, seg.value));
        if (trailingSpace) els.diffModalBody.appendChild(document.createTextNode(trailingSpace));
      }
    });

    els.diffModal.classList.remove("hidden");
  }

  function closeDiffModal() {
    els.diffModal.classList.add("hidden");
    state.activeDiffItem = null;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function resolveSteamAppName(appId) {
    const isUsableTitle = (value) => {
      const title = String(value || "").trim();
      return title && !window.ReviewParsers.isPlaceholderSteamTitle(title) ? title : "";
    };

    // Try Valve's appdetails endpoint first, but always continue if the request itself fails.
    try {
      let response = await fetch("https://store.steampowered.com/api/appdetails?appids=" + encodeURIComponent(appId) + "&l=english");
      if (response.status === 429) {
        await sleep(1200);
        response = await fetch("https://store.steampowered.com/api/appdetails?appids=" + encodeURIComponent(appId) + "&l=english");
      }
      if (response.ok) {
        const json = await response.json();
        const name = json[appId] && json[appId].success && json[appId].data && json[appId].data.name;
        const title = isUsableTitle(name);
        if (title) return title;
      }
    } catch (_err) {
      // Continue to the next source when the official Store endpoint is unavailable.
    }

    // The Community hub can expose titles omitted by appdetails.
    try {
      const pageResp = await fetch("https://steamcommunity.com/app/" + encodeURIComponent(appId) + "/", { credentials: "include" });
      if (pageResp.ok) {
        const doc = window.ReviewParsers.parseHtml(await pageResp.text());
        const hubTitle = doc.querySelector(".apphub_AppName");
        const title = isUsableTitle(hubTitle && hubTitle.textContent);
        if (title) return title;

        const og = doc.querySelector('meta[property="og:title"]');
        const metaTitle = (og && og.getAttribute("content")) || doc.title || "";
        const cleaned = String(metaTitle).replace(/^Steam Community\s*::\s*/i, "").trim();
        const communityTitle = isUsableTitle(cleaned);
        if (communityTitle && !/^(steam community|error|welcome to steam)$/i.test(communityTitle)) return communityTitle;
      }
    } catch (_err) {
      // Continue to SteamDB when the Community request fails or is blocked.
    }

    // SteamDB is the required fallback for demos and other non-standard app IDs.
    try {
      const steamDbResp = await fetch("https://steamdb.info/app/" + encodeURIComponent(appId) + "/", {
        credentials: "omit",
        cache: "no-store"
      });
      if (steamDbResp.ok) {
        const steamDbDoc = window.ReviewParsers.parseHtml(await steamDbResp.text());
        const heading = steamDbDoc.querySelector('h1[itemprop="name"]') || steamDbDoc.querySelector("h1");
        const headingTitle = isUsableTitle(heading && heading.textContent);
        if (headingTitle) return headingTitle;

        const appName = steamDbDoc.querySelector(".app-name, [data-app-name]");
        const appNameTitle = isUsableTitle(appName && (appName.getAttribute("data-app-name") || appName.textContent));
        if (appNameTitle) return appNameTitle;

        const meta = steamDbDoc.querySelector('meta[property="og:title"]');
        const metaTitle = (meta && meta.getAttribute("content")) || steamDbDoc.title || "";
        const cleaned = String(metaTitle)
          .replace(/\s*[·|]\s*SteamDB\s*$/i, "")
          .replace(/\s*-\s*SteamDB\s*$/i, "")
          .trim();
        const steamDbTitle = isUsableTitle(cleaned);
        if (steamDbTitle) return steamDbTitle;
      }
    } catch (_err) {
      // Keep the unresolved App ID if SteamDB is unavailable.
    }
    return "";
  }
  async function fetchSteamReviews() {
    const baseUrl = window.ReviewParsers.normalizeSteamReviewsUrl(state.settings.steamUrl);
    const maxPagesCap = Math.max(1, Math.min(50, state.settings.maxPages || 25));

    setStatus("Syncing Steam p.1...", "syncing");
    const resp1 = await fetch(baseUrl + "?p=1", { credentials: "include" });
    if (!resp1.ok) {
      throw new Error("Steam returned HTTP " + resp1.status);
    }
    const html1 = await resp1.text();
    const page1 = window.ReviewParsers.parseSteamPage(html1, baseUrl);
    const allReviews = page1.reviews.slice();
    const totalPages = Math.min(maxPagesCap, Math.max(1, page1.maxPage));

    let pagesFetched = 1;
    for (let p = 2; p <= totalPages; p += 1) {
      setStatus("Syncing Steam p." + p + "/" + totalPages + "...", "syncing");
      await sleep(350);
      const resp = await fetch(baseUrl + "?p=" + p, { credentials: "include" });
      if (!resp.ok) break;
      const html = await resp.text();
      const parsed = window.ReviewParsers.parseSteamPage(html, baseUrl);
      if (parsed.reviews.length === 0) break;
      allReviews.push(...parsed.reviews);
      pagesFetched += 1;
    }

    // Resolve official game names for any missing appId titles using Steam's public appdetails endpoint
    // Re-check every unresolved App ID on every refresh. A stale cached title must
    // never suppress the SteamDB fallback for an entry Steam could not resolve.
    const missingIds = Array.from(new Set(
      allReviews
        .filter((r) => r.appId && (!r.titleResolved || window.ReviewParsers.isPlaceholderSteamTitle(r.title)))
        .map((r) => String(r.appId))
    ));

    if (missingIds.length > 0) {
      setStatus("Resolving " + missingIds.length + " game titles...", "syncing");
      for (let i = 0; i < missingIds.length; i += 1) {
        const appId = missingIds[i];
        try {
          const resolvedName = await resolveSteamAppName(appId);
          if (resolvedName) {
            state.appNameCache[appId] = resolvedName;
          }
        } catch (_err) {
          // Keep existing fallback title for body-fallback matching and diagnostics
        }
        if (i < missingIds.length - 1) await sleep(150);
      }
    }

    // Apply cached and newly resolved Steam names BEFORE returning so storage never holds stale placeholders
    const resolvedReviews = window.ReviewParsers.applyCachedSteamTitles(allReviews, state.appNameCache);
    const unresolvedAppIds = getUnresolvedSteamIds(resolvedReviews);

    return {
      reviews: resolvedReviews,
      pages: pagesFetched,
      boxesPage1: page1.boxCount,
      unresolvedCount: unresolvedAppIds.length,
      unresolvedAppIds
    };
  }

  async function fetchBackloggdDirect() {
    const baseUrl = window.ReviewParsers.normalizeBackloggdReviewsUrl(state.settings.backloggdUrl);
    const maxPagesCap = Math.max(1, Math.min(50, state.settings.maxPages || 25));

    setStatus("Syncing Backloggd p.1...", "syncing");
    const resp1 = await fetch(baseUrl + "?page=1", { credentials: "include" });
    const html1 = await resp1.text();
    const check = window.ReviewParsers.isChallengePage(html1, resp1.status);
    if (check.blocked) {
      return { blocked: true, reason: check.reason };
    }

    const page1 = window.ReviewParsers.parseBackloggdPage(html1, baseUrl);
    if (page1.reviews.length === 0) {
      return { blocked: true, reason: resp1.ok ? "No reviews parsed from background HTML" : ("HTTP " + resp1.status) };
    }

    const allReviews = page1.reviews.slice();
    const totalPages = Math.min(maxPagesCap, Math.max(1, page1.maxPage));
    let pagesFetched = 1;

    for (let p = 2; p <= totalPages; p += 1) {
      setStatus("Syncing Backloggd p." + p + "/" + totalPages + "...", "syncing");
      await sleep(550);
      const resp = await fetch(baseUrl + "?page=" + p, { credentials: "include" });
      if (!resp.ok) break;
      const html = await resp.text();
      if (window.ReviewParsers.isChallengePage(html, resp.status).blocked) break;
      const parsed = window.ReviewParsers.parseBackloggdPage(html, baseUrl);
      if (parsed.reviews.length === 0) break;
      allReviews.push(...parsed.reviews);
      pagesFetched += 1;
    }

    return { blocked: false, reviews: allReviews, pages: pagesFetched };
  }

  async function startBackloggdTabSync(makeActive) {
    const url = window.ReviewParsers.normalizeBackloggdReviewsUrl(state.settings.backloggdUrl);
    const requestId = "rp-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
    state.activeBackloggdRequestId = requestId;
    setStatus("Waiting for Backloggd tab...", "syncing");
    await browser.runtime.sendMessage({
      type: "START_BACKLOGGD_TAB_SYNC",
      requestId,
      url,
      active: Boolean(makeActive),
      maxPages: state.settings.maxPages
    });
  }

  async function refreshAll() {
    if (state.syncing) return;
    state.syncing = true;
    state.activeBackloggdRequestId = null;
    if (state.backloggdFallbackTimer !== null) {
      clearTimeout(state.backloggdFallbackTimer);
      state.backloggdFallbackTimer = null;
    }
    els.refreshBtn.disabled = true;
    hideAlert();

    let steamResult = null;
    let guidesSynced = false;
    state.activeRefreshId = "refresh-" + Date.now();
    state.voteChanges = [];
    let bgMode = "direct";

    try {
      steamResult = await fetchSteamReviews();
      state.steamReviews = steamResult.reviews;
    } catch (err) {
      showAlert("Steam sync failed: " + (err && err.message ? err.message : String(err)));
    }

    try {
      state.guides = await fetchSteamGuides();
      guidesSynced = true;
    } catch (err) {
      showAlert("Steam guides could not be refreshed. Existing guide data has been kept. " + (err && err.message ? err.message : ""));
    }

    try {
      const bgRes = await fetchBackloggdDirect();
      if (bgRes.blocked) {
        bgMode = "tab-fallback";
        showAlert(
          "Backloggd asked for a browser check (" + bgRes.reason + "). Click Open tab to finish syncing through Firefox directly.",
          "Sync Backloggd tab",
          () => startBackloggdTabSync(true)
        );
        // Also kick off a silent background tab attempt in case clearance passes silently
        await startBackloggdTabSync(false);
      } else {
        state.backloggdReviews = bgRes.reviews;
        state.diagnostics = {
          steamCount: state.steamReviews.length,
          steamPages: steamResult ? steamResult.pages : (state.diagnostics ? state.diagnostics.steamPages : 0),
          steamBoxes: steamResult ? steamResult.boxesPage1 : (state.diagnostics ? state.diagnostics.steamBoxes : 0),
          bgCount: state.backloggdReviews.length,
          bgPages: bgRes.pages,
          bgMode,
          unresolvedSteamCount: steamResult ? steamResult.unresolvedCount : 0,
          unresolvedAppIds: steamResult ? steamResult.unresolvedAppIds.slice(0, 20) : []
        };
      }
    } catch (err) {
      showAlert(
        "Direct Backloggd fetch hit a network block. Use the Backloggd tab sync button instead.",
        "Sync Backloggd tab",
        () => startBackloggdTabSync(true)
      );
    }

    state.lastUpdated = new Date().toISOString();
    if (steamResult && bgMode === "tab-fallback") {
      state.diagnostics = Object.assign({}, state.diagnostics || {}, {
        steamCount: state.steamReviews.length,
        steamPages: steamResult.pages,
        steamBoxes: steamResult.boxesPage1,
        bgCount: state.backloggdReviews.length,
        bgPages: state.diagnostics ? state.diagnostics.bgPages : 0,
        bgMode,
        unresolvedSteamCount: steamResult.unresolvedCount,
        unresolvedAppIds: steamResult.unresolvedAppIds.slice(0, 20)
      });
    } else if (!state.diagnostics && steamResult) {
      state.diagnostics = {
        steamCount: state.steamReviews.length,
        steamPages: steamResult.pages,
        steamBoxes: steamResult.boxesPage1,
        bgCount: state.backloggdReviews.length,
        bgPages: 0,
        bgMode,
        unresolvedSteamCount: steamResult.unresolvedCount,
        unresolvedAppIds: steamResult.unresolvedAppIds.slice(0, 20)
      };
    }

    commitVoteSnapshot({ steam: Boolean(steamResult), backloggd: bgMode !== "tab-fallback", guides: guidesSynced }, state.activeRefreshId);
    await saveToStorage();
    renderAll();

    if (bgMode !== "tab-fallback") {
      setStatus("Synced", "ok");
      state.syncing = false;
      els.refreshBtn.disabled = false;
    } else {
      // Tab listener will finish unlocking refresh
      if (state.backloggdFallbackTimer !== null) clearTimeout(state.backloggdFallbackTimer);
      state.backloggdFallbackTimer = setTimeout(() => {
        state.backloggdFallbackTimer = null;
        if (state.syncing) {
          state.syncing = false;
          els.refreshBtn.disabled = false;
          setStatus("Steam synced", "warn");
        }
      }, 40000);
    }
  }

  function handleRuntimeMessage(msg) {
    if (!msg || typeof msg.type !== "string") return;

    if (msg.type === "BACKLOGGD_SYNC_PROGRESS") {
      if (!state.activeBackloggdRequestId || msg.requestId !== state.activeBackloggdRequestId) return;
      setStatus("Syncing Backloggd p." + msg.page + "/" + msg.totalPages + "...", "syncing");
    } else if (msg.type === "BACKLOGGD_SYNC_CHALLENGE") {
      if (!state.activeBackloggdRequestId || msg.requestId !== state.activeBackloggdRequestId) return;
      showAlert(msg.message, "Focus Backloggd tab", async () => {
        const tabs = await browser.tabs.query({ url: ["*://backloggd.com/u/*/reviews*", "*://www.backloggd.com/u/*/reviews*"] });
        if (tabs.length > 0 && tabs[0].id !== undefined) {
          browser.tabs.update(tabs[0].id, { active: true });
        } else {
          startBackloggdTabSync(true);
        }
      });
    } else if (msg.type === "BACKLOGGD_SYNC_RESULT") {
      if (!state.activeBackloggdRequestId || msg.requestId !== state.activeBackloggdRequestId) return;
      if (state.backloggdFallbackTimer !== null) {
        clearTimeout(state.backloggdFallbackTimer);
        state.backloggdFallbackTimer = null;
      }
      state.syncing = false;
      els.refreshBtn.disabled = false;
      if (msg.ok && Array.isArray(msg.reviews)) {
        state.backloggdReviews = msg.reviews;
        const unresolvedAppIds = getUnresolvedSteamIds(state.steamReviews);
        state.lastUpdated = new Date().toISOString();
        state.diagnostics = Object.assign({}, state.diagnostics || {}, {
          steamCount: state.steamReviews.length,
          bgCount: msg.reviews.length,
          bgPages: msg.pagesFetched || 1,
          bgMode: "tab",
          unresolvedSteamCount: unresolvedAppIds.length,
          unresolvedAppIds: unresolvedAppIds.slice(0, 20)
        });
        hideAlert();
        commitVoteSnapshot({ steam: false, backloggd: true, guides: false }, state.activeRefreshId);
        saveToStorage().then(() => {
          renderAll();
          setStatus("Synced", "ok");
        });
      } else {
        setStatus("Backloggd error", "warn");
        showAlert("Backloggd tab sync could not read reviews. Make sure the page loads normally and try again.");
      }
    }
  }

  function exportJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      settings: state.settings,
      steamReviews: state.steamReviews,
      backloggdReviews: state.backloggdReviews,
      appNameCache: state.appNameCache,
      lastUpdated: state.lastUpdated,
      diagnostics: state.diagnostics,
      voteSnapshot: state.voteSnapshot,
      voteChanges: state.voteChanges,
      voteHistory: state.voteHistory.filter((entry) => Array.isArray(entry.changes) && entry.changes.length > 0),
      guides: state.guides,
      manualGuides: state.manualGuides,
      drafts: state.drafts,
      draftTombstones: state.draftTombstones
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "writing-pulse-backup.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function importJson(file) {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        if (Array.isArray(parsed.steamReviews)) state.steamReviews = parsed.steamReviews;
        if (Array.isArray(parsed.backloggdReviews)) state.backloggdReviews = parsed.backloggdReviews;
        if (parsed.appNameCache !== undefined) {
          if (!parsed.appNameCache || Object.getPrototypeOf(parsed.appNameCache) !== Object.prototype) {
            throw new Error("Invalid appNameCache");
          }
          state.appNameCache = parsed.appNameCache;
        }
        if (parsed.settings && typeof parsed.settings === "object" && !Array.isArray(parsed.settings)) {
          state.settings = Object.assign({}, DEFAULT_SETTINGS, parsed.settings);
          syncSettingsForm();
        }
        if (parsed.lastUpdated) state.lastUpdated = parsed.lastUpdated;
        if (parsed.diagnostics !== undefined) state.diagnostics = parsed.diagnostics;
        if (parsed.voteSnapshot && typeof parsed.voteSnapshot === "object") state.voteSnapshot = parsed.voteSnapshot;
        if (Array.isArray(parsed.voteChanges)) state.voteChanges = parsed.voteChanges;
        else state.voteChanges = [];
        if (Array.isArray(parsed.voteHistory)) state.voteHistory = parsed.voteHistory
          .filter((entry) => Array.isArray(entry.changes) && entry.changes.length > 0).slice(-5);
        if (Array.isArray(parsed.guides)) state.guides = parsed.guides;
        if (Array.isArray(parsed.manualGuides)) state.manualGuides = parsed.manualGuides;
        if (Array.isArray(parsed.drafts)) state.drafts = parsed.drafts;
        if (Array.isArray(parsed.draftTombstones)) state.draftTombstones = parsed.draftTombstones;
        state.steamReviews = window.ReviewParsers.applyCachedSteamTitles(state.steamReviews, state.appNameCache);
        if (!parsed.voteSnapshot) state.voteSnapshot = buildVoteSnapshot(state.steamReviews, state.backloggdReviews, state.guides);
        if (!state.voteSnapshot.guides) state.voteSnapshot.guides = buildVoteSnapshot([], [], state.guides).guides;
        await saveToStorage();
        renderAll();
        setStatus("Imported", "ok");
      } catch (_err) {
        showAlert("Could not parse that JSON backup file.");
      } finally {
        els.importFileInput.value = "";
      }
    };
    reader.readAsText(file);
  }


  function escapePreviewHtml(value) {
    return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function renderSteamPreview(source) {
    let html = escapePreviewHtml(source);
    html = html.replace(/\[h1\]([\s\S]*?)\[\/h1\]/gi, "<h1>$1</h1>")
      .replace(/\[h2\]([\s\S]*?)\[\/h2\]/gi, "<h2>$1</h2>")
      .replace(/\[b\]([\s\S]*?)\[\/b\]/gi, "<strong>$1</strong>")
      .replace(/\[i\]([\s\S]*?)\[\/i\]/gi, "<em>$1</em>")
      .replace(/\[u\]([\s\S]*?)\[\/u\]/gi, "<u>$1</u>")
      .replace(/\[strike\]([\s\S]*?)\[\/strike\]/gi, "<s>$1</s>")
      .replace(/\[spoiler\]([\s\S]*?)\[\/spoiler\]/gi, '<span class="steam-preview-spoiler">$1</span>')
      .replace(/\[quote\]([\s\S]*?)\[\/quote\]/gi, "<blockquote>$1</blockquote>")
      .replace(/\[code\]([\s\S]*?)\[\/code\]/gi, "<pre>$1</pre>")
      .replace(/\[hr\]/gi, "<hr>");
    html = html.replace(/\[url=(https?:\/\/[^\]\s]+)\]([\s\S]*?)\[\/url\]/gi, (_m, url, label) =>
      '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + label + '</a>');
    html = html.replace(/\[url\](https?:\/\/[^\[]+)\[\/url\]/gi, (_m, url) =>
      '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + url + '</a>');
    html = html.replace(/\[list\]([\s\S]*?)\[\/list\]/gi, (_m, body) => {
      const items = body.split(/\[\*\]/i).map((part) => part.trim()).filter(Boolean);
      return '<ul>' + items.map((item) => '<li>' + item.replace(/\n/g, '<br>') + '</li>').join('') + '</ul>';
    });
    html = html.replace(/\[\*\]/g, '• ')
      .replace(/\[\/?(?:h[1-6]|b|i|u|strike|spoiler|quote|code|list|url)(?:=[^\]]*)?\]/gi, '')
      .replace(/\n/g, '<br>');
    return html.trim() ? html : '<p class="muted">Your formatted review will appear here.</p>';
  }

  function updatePlayground() {
    const source = els.playgroundInput.value;
    const count = source.length;
    const over = count > 8000;
    els.playgroundCount.textContent = count.toLocaleString("en-US") + " / 8,000 characters";
    els.playgroundCount.classList.toggle("is-over-limit", over);
    els.playgroundCountStatus.textContent = over
      ? (count - 8000).toLocaleString("en-US") + " characters over Steam's limit"
      : "Within Steam's limit, " + (8000 - count).toLocaleString("en-US") + " remaining";
    els.playgroundCountStatus.classList.toggle("is-over-limit", over);
    els.playgroundPreview.innerHTML = renderSteamPreview(source);
  }

  function insertPlaygroundTag(template) {
    const parts = String(template || "").split("|");
    const before = parts[0] || "";
    const after = parts[1] || "";
    const input = els.playgroundInput;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const selected = input.value.slice(start, end);
    const insertion = before + selected + after;
    input.setRangeText(insertion, start, end, "select");
    if (!selected) input.setSelectionRange(start + before.length, start + before.length);
    input.focus();
    updatePlayground();
  }

  function renderDraftControls() {
    const selected = state.currentDraftId;
    els.draftSelect.textContent = "";
    state.drafts.forEach((draft) => {
      const option = document.createElement("option");
      option.value = draft.id;
      option.textContent = draft.title || "Untitled review";
      els.draftSelect.appendChild(option);
    });
    if (selected && state.drafts.some((draft) => draft.id === selected)) els.draftSelect.value = selected;
    const active = state.drafts.find((draft) => draft.id === state.currentDraftId);
    els.deleteDraftBtn.disabled = !active;
    if (active) {
      els.draftTitleInput.value = active.title || "";
      els.draftGameInput.value = active.game || "";
      els.draftStatusSelect.value = active.status || "draft";
    }
  }

  function createDraft() {
    const draft = {
      id: "draft-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
      title: "Untitled review",
      game: "",
      text: "",
      status: "draft",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    state.drafts.unshift(draft);
    state.currentDraftId = draft.id;
    renderDraftControls();
    els.playgroundInput.value = "";
    updatePlayground();
    saveToStorage();
    els.playgroundInput.focus();
  }

  function saveCurrentDraftFromEditor() {
    let draft = state.drafts.find((item) => item.id === state.currentDraftId);
    if (!draft) {
      createDraft();
      draft = state.drafts.find((item) => item.id === state.currentDraftId);
    }
    draft.title = els.draftTitleInput.value.trim() || "Untitled review";
    draft.game = els.draftGameInput.value.trim();
    draft.text = els.playgroundInput.value;
    draft.status = els.draftStatusSelect.value;
    draft.updatedAt = new Date().toISOString();
    renderDraftControls();
    saveToStorage();
  }

  function loadDraftIntoEditor(id) {
    const draft = state.drafts.find((item) => item.id === id);
    if (!draft) return;
    state.currentDraftId = draft.id;
    els.draftTitleInput.value = draft.title || "";
    els.draftGameInput.value = draft.game || "";
    els.draftStatusSelect.value = draft.status || "draft";
    els.playgroundInput.value = draft.text || "";
    updatePlayground();
    renderDraftControls();
  }

  function deleteCurrentDraft() {
    if (!state.currentDraftId) return;
    const deletedId = state.currentDraftId;
    state.drafts = state.drafts.filter((draft) => draft.id !== deletedId);
    state.draftTombstones = mergeSyncRecords(state.draftTombstones, [{
      id: deletedId,
      deletedAt: new Date().toISOString()
    }], (item) => String(item.id || ""), "deletedAt");
    state.currentDraftId = state.drafts[0] ? state.drafts[0].id : null;
    if (state.currentDraftId) loadDraftIntoEditor(state.currentDraftId);
    else {
      els.playgroundInput.value = "";
      els.draftTitleInput.value = "";
      els.draftGameInput.value = "";
      updatePlayground();
    }
    renderDraftControls();
    saveToStorage();
  }

  function openPlayground() {
    if (!state.currentDraftId && state.drafts.length) loadDraftIntoEditor(state.drafts[0].id);
    else if (!state.currentDraftId) createDraft();
    els.playgroundModal.classList.remove("hidden");
    renderDraftControls();
    updatePlayground();
    els.playgroundInput.focus();
  }

  function setPlaygroundReadingMode(enabled) {
    const active = Boolean(enabled);
    els.playgroundModal.classList.toggle("is-reading", active);
    els.playgroundModal.querySelector(".playground-card").classList.toggle("is-reading", active);
    els.playgroundReadingBtn.textContent = active ? "Exit full screen" : "Read full screen";
    els.playgroundReadingBtn.setAttribute("aria-pressed", String(active));
    if (active) els.playgroundPreview.setAttribute("tabindex", "-1");
    else els.playgroundPreview.removeAttribute("tabindex");
  }

  function closePlayground() {
    saveCurrentDraftFromEditor();
    setPlaygroundReadingMode(false);
    els.playgroundModal.classList.add("hidden");
  }

  function bindEvents() {
    els.refreshBtn.addEventListener("click", refreshAll);
    els.playgroundBtn.addEventListener("click", openPlayground);
    els.closePlaygroundBtn.addEventListener("click", closePlayground);
    els.playgroundReadingBtn.addEventListener("click", () => {
      setPlaygroundReadingMode(!els.playgroundModal.classList.contains("is-reading"));
    });
    els.playgroundModal.addEventListener("click", (event) => {
      if (event.target === els.playgroundModal) closePlayground();
    });
    els.playgroundInput.addEventListener("input", () => {
      updatePlayground();
      saveCurrentDraftFromEditor();
    });
    els.draftSelect.addEventListener("change", () => loadDraftIntoEditor(els.draftSelect.value));
    els.newDraftBtn.addEventListener("click", createDraft);
    els.deleteDraftBtn.addEventListener("click", deleteCurrentDraft);
    els.draftTitleInput.addEventListener("input", saveCurrentDraftFromEditor);
    els.draftGameInput.addEventListener("input", saveCurrentDraftFromEditor);
    els.draftStatusSelect.addEventListener("change", saveCurrentDraftFromEditor);
    els.githubConnectBtn.addEventListener("click", connectGitHub);
    els.githubSyncNowBtn.addEventListener("click", async () => {
      state.githubSyncDirty = true;
      updateGitHubStatus("Syncing now...");
      await syncToGitHubNow();
    });
    els.githubReloadBtn.addEventListener("click", reloadGitHubData);
    els.githubDisconnectBtn.addEventListener("click", disconnectGitHub);
    els.playgroundModal.querySelectorAll("[data-insert]").forEach((button) => {
      button.addEventListener("click", () => insertPlaygroundTag(button.dataset.insert));
    });
    els.copyPlaygroundBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(els.playgroundInput.value);
        els.copyPlaygroundBtn.textContent = "Copied";
        setTimeout(() => { els.copyPlaygroundBtn.textContent = "Copy review"; }, 1400);
      } catch (_error) {
        els.playgroundInput.focus();
        els.playgroundInput.select();
        showAlert("Clipboard access was unavailable. The review text is selected so you can copy it manually.");
      }
    });
    els.addGuideBtn.addEventListener("click", async () => {
      const raw = els.guideUrlInput.value.trim();
      try {
        const url = new URL(raw);
        const id = url.searchParams.get("id");
        if (!["steamcommunity.com", "www.steamcommunity.com"].includes(url.hostname) || !url.pathname.includes("/sharedfiles/filedetails") || !id || !/^\d+$/.test(id)) {
          throw new Error("Paste a valid Steam Community guide URL.");
        }
        if (!(state.manualGuides || []).some((guide) => String(guide.id) === id)) {
          state.manualGuides.push({ id, url: "https://steamcommunity.com/sharedfiles/filedetails/?id=" + id });
        }
        await saveToStorage();
        els.guideUrlInput.value = "";
        await refreshAll();
      } catch (error) {
        showAlert(error && error.message ? error.message : "Could not add that Steam guide URL.");
      }
    });
    els.guideUrlInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") els.addGuideBtn.click();
    });

    const openSettings = (focusGitHub) => {
      els.settingsPanel.classList.remove("hidden");
      els.settingsBtn.setAttribute("aria-expanded", "true");
      if (focusGitHub) {
        els.githubSyncPanel.scrollIntoView({ behavior: "smooth", block: "center" });
        els.githubTokenInput.focus({ preventScroll: true });
      }
    };
    els.settingsBtn.addEventListener("click", () => {
      const open = els.settingsPanel.classList.toggle("hidden") === false;
      els.settingsBtn.setAttribute("aria-expanded", String(open));
    });
    els.githubSettingsBtn.addEventListener("click", () => openSettings(true));

    els.closeSettingsBtn.addEventListener("click", () => {
      els.settingsPanel.classList.add("hidden");
      els.settingsBtn.setAttribute("aria-expanded", "false");
    });

    els.saveSettingsBtn.addEventListener("click", async () => {
      state.settings.steamUrl = els.steamUrlInput.value.trim() || DEFAULT_SETTINGS.steamUrl;
      state.settings.backloggdUrl = els.backloggdUrlInput.value.trim() || DEFAULT_SETTINGS.backloggdUrl;
      state.settings.maxPages = Math.max(1, Math.min(50, parseInt(els.maxPagesInput.value, 10) || 25));
      state.settings.autoRefreshOnLaunch = els.autoRefreshToggle.checked;
      state.settings.ignoreTrailingScore = els.ignoreScoreDiffToggle.checked;
      state.settings.ignoreBareTrailingScore = els.ignoreBareScoreDiffToggle.checked;
      state.settings.strictDiff = els.strictDiffToggle.checked;
      state.settings.scoreTolerance = parseScoreTolerance(els.scoreToleranceInput.value);
      els.scoreToleranceInput.value = String(state.settings.scoreTolerance);
      await saveToStorage();
      renderAll();
      setStatus("Settings saved", "ok");
    });

    els.ignoreScoreDiffToggle.addEventListener("change", () => {
      state.settings.ignoreTrailingScore = els.ignoreScoreDiffToggle.checked;
      saveToStorage();
      renderAll();
    });

    els.ignoreBareScoreDiffToggle.addEventListener("change", () => {
      state.settings.ignoreBareTrailingScore = els.ignoreBareScoreDiffToggle.checked;
      saveToStorage();
      renderAll();
    });

    els.strictDiffToggle.addEventListener("change", () => {
      state.settings.strictDiff = els.strictDiffToggle.checked;
      saveToStorage();
      renderAll();
    });

    els.scoreToleranceInput.addEventListener("change", () => {
      state.settings.scoreTolerance = parseScoreTolerance(els.scoreToleranceInput.value);
      els.scoreToleranceInput.value = String(state.settings.scoreTolerance);
      saveToStorage();
      renderAll();
    });

    els.syncBgTabBtn.addEventListener("click", () => {
      state.activeRefreshId = "refresh-" + Date.now();
      state.voteChanges = [];
      startBackloggdTabSync(true);
    });
    els.exportBtn.addEventListener("click", exportJson);
    els.importBtn.addEventListener("click", () => els.importFileInput.click());
    els.importFileInput.addEventListener("change", () => {
      if (els.importFileInput.files && els.importFileInput.files[0]) {
        importJson(els.importFileInput.files[0]);
      }
    });

    els.clearCacheBtn.addEventListener("click", async () => {
      state.steamReviews = [];
      state.backloggdReviews = [];
      state.voteSnapshot = { steam: {}, backloggd: {}, guides: {} };
      state.voteChanges = [];
      state.voteHistory = [];
      state.guides = [];
      state.manualGuides = [];
      // Preserve resolved Steam titles to avoid unnecessary appdetails requests and rate limits.
      state.lastUpdated = null;
      state.diagnostics = null;
      await saveToStorage();
      renderAll();
      setStatus("Cache cleared", "");
    });

    const applySearch = () => {
      state.search = els.searchInput.value;
      renderReviewsList();
    };
    els.searchInput.addEventListener("input", applySearch);
    els.searchInput.addEventListener("change", applySearch);
    els.searchInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        applySearch();
        els.searchInput.blur();
      }
    });

    els.reviewsList.addEventListener("click", (ev) => {
      const sortButton = ev.target.closest(".table-sort-button");
      if (!sortButton) return;
      const nextSort = sortButton.dataset.sort;
      if (state.sort === nextSort) {
        state.sortDirection = state.sortDirection === "asc" ? "desc" : "asc";
      } else {
        state.sort = nextSort;
        state.sortDirection = nextSort === "title" ? "asc" : "desc";
      }
      renderReviewsList();
    });

    els.filterPills.addEventListener("click", (ev) => {
      const target = ev.target.closest(".pill");
      if (!target) return;
      state.filter = target.getAttribute("data-filter") || "all";
      els.filterPills.querySelectorAll(".pill").forEach((p) => p.classList.remove("active"));
      target.classList.add("active");
      renderReviewsList();
    });

    els.closeDiffModalBtn.addEventListener("click", closeDiffModal);
    els.diffModal.addEventListener("click", (ev) => {
      if (ev.target === els.diffModal) closeDiffModal();
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && !els.playgroundModal.classList.contains("hidden") && els.playgroundModal.classList.contains("is-reading")) {
        setPlaygroundReadingMode(false);
      } else if (ev.key === "Escape" && !els.playgroundModal.classList.contains("hidden")) {
        closePlayground();
      } else if (ev.key === "Escape" && !els.diffModal.classList.contains("hidden")) {
        closeDiffModal();
      }
    });

    browser.runtime.onMessage.addListener(handleRuntimeMessage);
  }

  async function init() {
    document.querySelectorAll("[id]").forEach((el) => {
      els[el.id] = el;
    });

    bindEvents();
    await loadFromStorage();
    renderAll();
    renderDraftControls();
    if (state.drafts.length) loadDraftIntoEditor(state.drafts[0].id);

    if (state.settings.autoRefreshOnLaunch) {
      refreshAll();
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
