(function (global) {
  "use strict";

  function parseHtml(html) {
    const parser = new DOMParser();
    return parser.parseFromString(String(html || ""), "text/html");
  }

  function cleanText(node) {
    if (!node) return "";
    return node.textContent.replace(/\u00A0/g, " ").replace(/[ \t]+/g, " ").trim();
  }

  function extractFormattedText(node) {
    if (!node) return "";
    const clone = node.cloneNode(true);
    // Remove script/style/UI chrome and Steam external link host badges like [youtube.com]
    clone.querySelectorAll(
      "script, style, button, .spoiler-button, .spoiler-warning, .spoiler-alert, " +
      ".spoiler-overlay, .read-more, .show-more, .review-more, .bb_link_host"
    ).forEach((el) => el.remove());

    clone.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
    clone.querySelectorAll("hr").forEach((hr) => hr.replaceWith("\n\n"));

    clone.querySelectorAll("td, th, .bb_table_td, .bb_table_th").forEach((cell) => {
      if (cell !== clone) cell.after(" ");
    });

    // Separate all block elements so words across headings, lists, and quotes never glue together
    const blocks = clone.querySelectorAll(
      "p, div, h1, h2, h3, h4, h5, h6, li, blockquote, pre, tr, section, article, " +
      "header, footer, dl, dt, dd, .bb_h1, .bb_h2, .bb_h3, .bb_blockquote, .bb_code, .bb_table_tr"
    );
    blocks.forEach((block) => {
      if (block !== clone && block.textContent.trim().length > 0) {
        block.before("\n");
        block.after("\n");
      }
    });

    return clone.textContent
      .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "")
      .replace(/\u00A0/g, " ")
      .replace(/\r\n|\r|\u2028|\u2029/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  // Leaf selectors only for exclusions so wrapper cards with "edition" in class names never wipe review text
  const EDITION_LEAF_SELECTORS = [
    ".edition-name",
    ".game-edition",
    ".edition-badge",
    ".edition-tag",
    ".log-edition",
    ".review-edition",
    ".version-name"
  ];
  const EDITION_EXCLUDE_CSS = EDITION_LEAF_SELECTORS.join(", ");
  const EDITION_SEARCH_SELECTORS = EDITION_LEAF_SELECTORS.concat(["[class*='edition' i]"]);

  function extractFormattedTextClean(node) {
    if (!node) return "";
    const clone = node.cloneNode(true);
    clone.querySelectorAll(EDITION_EXCLUDE_CSS).forEach((el) => {
      if (el !== clone) el.remove();
    });
    return extractFormattedText(clone);
  }

  function extractBackloggdBodyText(card) {
    const prioritySelectors = [
      ".review-body",
      ".review-content",
      ".card-text",
      ".formatted-text"
    ];
    for (const sel of prioritySelectors) {
      const matches = Array.from(card.querySelectorAll(sel));
      if (matches.length > 0) {
        const top = matches.filter((el) => !matches.some((other) => other !== el && other.contains(el)));
        const joined = top.map((el) => extractFormattedTextClean(el)).filter(Boolean).join("\n\n").trim();
        if (joined) return joined;
      }
    }

    const overflowMatches = Array.from(card.querySelectorAll(".overflow-wrap")).filter((el) => {
      return !el.closest(
        "header, footer, nav, button, .game-cover, .rating-stars, .like-btn, " +
        ".game-name, .game-title, .date-text, .review-date, .log-date, " +
        EDITION_EXCLUDE_CSS
      );
    });
    if (overflowMatches.length > 0) {
      const top = overflowMatches.filter((el) => !overflowMatches.some((other) => other !== el && other.contains(el)));
      const joined = top.map((el) => extractFormattedTextClean(el)).filter(Boolean).join("\n\n").trim();
      if (joined) return joined;
    }

    // Fallback: collect all non-metadata paragraphs instead of only the first <p>
    const paragraphs = Array.from(card.querySelectorAll("p")).filter((p) => {
      if (p.closest(
        "button, nav, header, footer, .spoiler-warning, .review-meta, " +
        ".game-cover, .like-btn, .rating-stars, " + EDITION_EXCLUDE_CSS
      )) {
        return false;
      }
      return cleanText(p).length > 0;
    });
    if (paragraphs.length > 0) {
      return paragraphs.map((p) => extractFormattedTextClean(p)).filter(Boolean).join("\n\n").trim();
    }

    return "";
  }

  function normalizeSteamReviewsUrl(rawUrl) {
    let url = String(rawUrl || "").trim();
    if (!url) url = "https://steamcommunity.com/id/Torllay/reviews";
    url = url.replace(/\/+$/, "");
    if (/\/reviews$/i.test(url)) {
      url = url.replace(/\/reviews$/i, "/recommended");
    } else if (!/\/recommended$/i.test(url)) {
      url = url + "/recommended";
    }
    return url;
  }

  function normalizeBackloggdReviewsUrl(rawUrl) {
    let url = String(rawUrl || "").trim();
    if (!url) url = "https://backloggd.com/u/Torllay/reviews/";
    url = url.split(/[?#]/)[0].replace(/\/+$/, "");
    const userMatch = url.match(/^(https?:\/\/(?:www\.)?backloggd\.com\/u\/[^/?#]+)/i);
    if (userMatch && /\/review\/\d+(?:\/.*)?$/i.test(url)) {
      return userMatch[1] + "/reviews/";
    }
    url = url.replace(/\/reviews\/(?:likes|comments)$/i, "/reviews");
    if (!/\/reviews$/i.test(url)) {
      url = url + "/reviews";
    }
    return url + "/";
  }

  function canonicalizeBackloggdReviewUrl(rawUrl, fallbackUser) {
    const raw = String(rawUrl || "").trim();
    if (!raw) return "";
    const abs = raw.startsWith("http") ? raw : "https://backloggd.com" + (raw.startsWith("/") ? raw : "/" + raw);
    const cleaned = abs.split(/[?#]/)[0];
    const m = cleaned.match(/^https?:\/\/(?:www\.)?backloggd\.com\/u\/([^/?#]+)\/review\/(\d+)(?:\/(?:likes|comments|edit|history).*)?\/?$/i);
    if (m) {
      return "https://backloggd.com/u/" + m[1] + "/review/" + m[2] + "/";
    }
    const idOnly = cleaned.match(/\/review\/(\d+)(?:\/(?:likes|comments|edit|history).*)?\/?$/i);
    if (idOnly && fallbackUser) {
      return "https://backloggd.com/u/" + fallbackUser + "/review/" + idOnly[1] + "/";
    }
    return cleaned;
  }

  function extractBackloggdUsername(rawUrl) {
    const match = String(rawUrl || "").match(/backloggd\.com\/u\/([^/?#]+)/i);
    return match ? match[1] : "Torllay";
  }

  function isChallengePage(html, status) {
    if (status === 403 || status === 503 || status === 429) {
      return { blocked: true, reason: "HTTP " + status };
    }
    const sample = String(html || "").slice(0, 6000).toLowerCase();
    if (
      sample.includes("anubis") ||
      sample.includes("making sure you're not a bot") ||
      sample.includes("ohnoes") ||
      sample.includes("cf-browser-verification") ||
      sample.includes("challenge-platform") ||
      sample.includes("just a moment...") ||
      sample.includes("attention required! | cloudflare")
    ) {
      return { blocked: true, reason: "Bot verification challenge detected" };
    }
    return { blocked: false, reason: "" };
  }

  function parseNumber(str) {
    if (!str) return 0;
    const cleaned = String(str).replace(/,/g, "").trim();
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : 0;
  }

  function parseSteamDate(rawStr) {
    if (!rawStr) return null;
    const text = rawStr
      .replace(/^posted\s*:?\s*/i, "")
      .replace(/^updated\s*:?\s*/i, "")
      .replace(/@.*$/, "")
      .replace(/\.$/, "")
      .trim();

    if (!text) return null;

    // Handle dates without a year like "Dec 29" or "29 Dec"
    let candidate = text;
    if (!/\b20\d{2}\b/.test(candidate)) {
      const nowYear = new Date().getFullYear();
      candidate = candidate + ", " + nowYear;
      const parsedCurrent = Date.parse(candidate);
      if (!Number.isNaN(parsedCurrent)) {
        if (parsedCurrent > Date.now() + 86400000 * 7) {
          candidate = text + ", " + (nowYear - 1);
        }
      }
    }

    const ts = Date.parse(candidate);
    if (!Number.isNaN(ts)) {
      return new Date(ts).toISOString();
    }
    return null;
  }

  const EDITION_PHRASE =
    "(?:game of the year(?: edition)?|goty(?: edition)?|director'?s cut(?: edition)?|" +
    "the final cut|final cut|ultra deluxe(?: edition)?|super deluxe(?: edition)?|" +
    "digital deluxe(?: edition)?|deluxe(?: edition)?|ultimate(?: edition)?|" +
    "complete(?: edition)?|definitive(?: edition)?|enhanced(?: edition)?|" +
    "extended(?: edition)?|expanded(?: edition)?|gold(?: edition)?|golden(?: edition)?|" +
    "platinum(?: edition)?|collector'?s(?: edition)?|special(?: edition)?|" +
    "limited(?: edition)?|anniversary(?: edition)?|legendary(?: edition)?|" +
    "phantom(?: edition)?|standard(?: edition)?|launch(?: edition)?|" +
    "day one(?: edition)?|royal(?: edition)?|next[- ]gen(?: edition| update| upgrade)?|" +
    "windows(?: edition)?|pc(?: edition)?|console(?: edition)?|legacy(?: edition)?|" +
    "classic(?: edition)?|original(?: edition)?|hd edition|" +
    "scholar of the first sin|prepare to die(?: edition)?|" +
    "hd remaster(?:ed)?|remaster(?:ed)?|remake|redux|final mix)";

  // Known edition phrases run first so titles like "The Witcher 3: Wild Hunt - Complete Edition" keep their subtitle
  const EDITION_KNOWN_PAREN_RE = new RegExp("\\s*[\\(\\[]\\s*((?:the\\s+)?" + EDITION_PHRASE + ")\\s*[\\)\\]]\\s*$", "i");
  const EDITION_KNOWN_SEP_RE = new RegExp("\\s*[:\\-\u2013\u2014]\\s*((?:the\\s+)?" + EDITION_PHRASE + ")\\s*$", "i");
  const EDITION_KNOWN_TRAIL_RE = new RegExp("\\s+((?:the\\s+)?" + EDITION_PHRASE + ")\\s*$", "i");

  // Generic "... Edition" fallback disallows hyphens inside the captured name so it stays on the rightmost segment
  const EDITION_GEN_PAREN_RE = /\s*[\(\[]\s*([a-z0-9' ]{2,32}\bedition)\s*[\)\]]\s*$/i;
  const EDITION_GEN_SEP_RE = /\s*[:\-\u2013\u2014]\s*([a-z0-9' ]{2,32}\bedition)\s*$/i;

  function splitEditionFromTitle(rawTitle) {
    const original = String(rawTitle || "").replace(/\s+/g, " ").trim();
    if (!original) return { baseTitle: "", edition: "" };

    const patterns = [
      EDITION_KNOWN_PAREN_RE,
      EDITION_KNOWN_SEP_RE,
      EDITION_KNOWN_TRAIL_RE,
      EDITION_GEN_PAREN_RE,
      EDITION_GEN_SEP_RE
    ];
    for (const re of patterns) {
      const m = original.match(re);
      if (m && m.index !== undefined) {
        const base = original.slice(0, m.index).replace(/[:\-\u2013\u2014\s]+$/, "").trim();
        const ed = m[1].replace(/\s+/g, " ").trim();
        if (base.length >= 2 && ed) {
          return { baseTitle: base, edition: ed };
        }
      }
    }
    return { baseTitle: original, edition: "" };
  }

  function normalizeEditionKey(edition) {
    return String(edition || "")
      .toLowerCase()
      .replace(/[\u2122\u00AE\u00A9]/g, "")
      .replace(/['"`’]/g, "")
      .replace(/\bgame of the year\b/g, "goty")
      .replace(/\bdirectors cut\b/g, "director cut")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\b(the|edition|version|ver)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function extractBackloggdEdition(card) {
    const cardAttr = card.getAttribute("data-edition");
    if (cardAttr && cardAttr.trim() && !/^(none|null|undefined)$/i.test(cardAttr.trim())) {
      return cardAttr.trim();
    }

    const attrNodes = Array.from(card.querySelectorAll("[data-edition]"));
    for (const attrNode of attrNodes) {
      if (attrNode.closest(".review-body, .review-content, .card-text, .formatted-text")) continue;
      const val = (attrNode.getAttribute("data-edition") || "").trim();
      if (val && val.length <= 64 && !/^(none|null|undefined)$/i.test(val)) return val;
    }

    for (const sel of EDITION_SEARCH_SELECTORS) {
      const nodes = Array.from(card.querySelectorAll(sel));
      for (const el of nodes) {
        if (el.closest(".review-body, .review-content, .card-text, .formatted-text, button, nav")) continue;
        // Skip wrapper containers that happen to have "edition" in their class name
        if (el.querySelector(".review-body, .review-content, .card-text, .formatted-text, p")) continue;
        const txt = cleanText(el).replace(/^(?:edition|version)\s*:?\s*/i, "").trim();
        if (txt && txt.length <= 64 && !/^(editions?|versions?)$/i.test(txt)) {
          return txt;
        }
      }
    }

    const metaNodes = Array.from(card.querySelectorAll("span, small, div, p")).filter((el) => {
      if (el.children.length > 1) return false;
      return !el.closest(".review-body, .review-content, .card-text, .formatted-text, button, nav");
    });
    for (const el of metaNodes) {
      const txt = cleanText(el);
      const m = txt.match(/^(?:edition|version)\s*:\s*(.{2,60})$/i);
      if (m) return m[1].trim();
    }

    return "";
  }

  function extractInlineScoreOutOfTen(text) {
    if (!text) return null;
    if (global.ReviewDiff && typeof global.ReviewDiff.detectTrailingVote === "function") {
      const v = global.ReviewDiff.detectTrailingVote(text);
      if (v && v.outOfTen !== null) return v.outOfTen;
    }
    const cleaned = String(text).replace(/\[[^\]]+\]/g, " ");
    const endMatch = cleaned.match(/(?:^|\n|\s)(?:score|rating|verdict|vote|voto)?\s*:?\s*(10(?:[.,]0+)?|[0-9](?:[.,][0-9]+)?)\s*\/\s*(10|5)\s*\.?\s*$/i);
    if (endMatch) {
      const val = parseFloat(endMatch[1].replace(",", "."));
      const base = parseFloat(endMatch[2]);
      if (Number.isFinite(val) && base > 0 && val <= base) {
        return Number(((val / base) * 10).toFixed(2));
      }
    }
    const labeled = cleaned.match(/(?:score|rating|final\s+score|verdict|vote|voto)\s*:?\s*(10(?:[.,]0+)?|[0-9](?:[.,][0-9]+)?)\s*\/\s*(10|5)\b/i);
    if (labeled) {
      const val = parseFloat(labeled[1].replace(",", "."));
      const base = parseFloat(labeled[2]);
      if (Number.isFinite(val) && base > 0 && val <= base) {
        return Number(((val / base) * 10).toFixed(2));
      }
    }
    return null;
  }

  function parseSteamPage(htmlOrDoc, profileBaseUrl) {
    const doc = typeof htmlOrDoc === "string" ? parseHtml(htmlOrDoc) : htmlOrDoc;
    const reviews = [];

    const boxes = doc.querySelectorAll(".review_box");
    for (const box of boxes) {
      const leftCol = box.querySelector(".leftcol");
      const rightCol = box.querySelector(".rightcol") || box;

      // App ID & direct review link
      let appId = "";
      let reviewUrl = "";
      let coverUrl = "";
      let title = "";

      const recLink = box.querySelector('a[href*="/recommended/"]');
      if (recLink) {
        const href = recLink.getAttribute("href") || "";
        reviewUrl = href.startsWith("http") ? href : "https://steamcommunity.com" + href;
        const m = href.match(/\/recommended\/(\d+)/);
        if (m) appId = m[1];
      }

      const appLink = box.querySelector('.leftcol a[href*="/app/"], a.game_capsule_ctn[href*="/app/"], a[href*="store.steampowered.com/app/"]');
      if (appLink) {
        const href = appLink.getAttribute("href") || "";
        const m = href.match(/\/app\/(\d+)/);
        if (m && !appId) appId = m[1];
        const img = appLink.querySelector("img");
        if (img) {
          coverUrl = img.getAttribute("src") || "";
          const alt = (img.getAttribute("alt") || img.getAttribute("title") || "").trim();
          if (alt && !/^https?:/i.test(alt)) title = alt;
        }
        const linkText = cleanText(appLink);
        if (!title && linkText) title = linkText;
      }

      if (!coverUrl && leftCol) {
        const img = leftCol.querySelector("img");
        if (img) {
          coverUrl = img.getAttribute("src") || "";
          if (!title) {
            title = (img.getAttribute("alt") || img.getAttribute("title") || "").trim();
          }
        }
      }

      if (!reviewUrl && appId && profileBaseUrl) {
        reviewUrl = profileBaseUrl.replace(/\/+$/, "") + "/" + appId + "/";
      }

      // Check title candidates inside rightCol header
      const gameNameEl = box.querySelector(".game_name a, .apphub_AppName, .review_game_title");
      if (gameNameEl && cleanText(gameNameEl)) {
        title = cleanText(gameNameEl);
      }

      // Recommended / Not Recommended
      const recTitleEl = rightCol.querySelector(".title");
      const recText = cleanText(recTitleEl).toLowerCase();
      let recommended = true;
      if (recText.includes("not recommended")) {
        recommended = false;
      } else if (recText.includes("recommended")) {
        recommended = true;
      } else {
        const thumb = rightCol.querySelector(".thumb img");
        if (thumb && (thumb.getAttribute("src") || "").toLowerCase().includes("down")) {
          recommended = false;
        }
      }

      // Helpful and funny votes
      const headerEl = box.querySelector(".header") || rightCol.querySelector(".vote_header");
      const headerText = headerEl ? headerEl.textContent : box.textContent;
      const helpfulMatch = headerText.match(/([\d,]+)\s+pe(?:ople|rson)\s+found\s+this\s+review\s+helpful/i);
      const funnyMatch = headerText.match(/([\d,]+)\s+pe(?:ople|rson)\s+found\s+this\s+review\s+funny/i);
      const helpful = helpfulMatch ? parseNumber(helpfulMatch[1]) : 0;
      const funny = funnyMatch ? parseNumber(funnyMatch[1]) : 0;
      const awardCount = Array.from(box.querySelectorAll(".review_award_ctn .review_award_count"))
        .filter((countEl) => !countEl.closest(".more_btn"))
        .reduce((total, countEl) => total + parseNumber(countEl.textContent), 0);

      // Hours played
      const hoursEl = rightCol.querySelector(".hours");
      const hoursText = hoursEl ? hoursEl.textContent : "";
      const hoursRecordMatch = hoursText.match(/([\d.,]+)\s*hrs?\s+on\s+record/i);
      const hoursReviewMatch = hoursText.match(/([\d.,]+)\s*hrs?\s+at\s+review\s+time/i);
      const hoursFallback = hoursText.match(/([\d.,]+)\s*hrs?/i);
      const hours = hoursRecordMatch
        ? parseNumber(hoursRecordMatch[1])
        : (hoursReviewMatch ? parseNumber(hoursReviewMatch[1]) : (hoursFallback ? parseNumber(hoursFallback[1]) : 0));
      const hoursAtReview = hoursReviewMatch ? parseNumber(hoursReviewMatch[1]) : hours;

      // Posted / Updated dates
      const postedEl = rightCol.querySelector(".posted");
      const postedRaw = postedEl ? postedEl.textContent : "";
      const postedMatch = postedRaw.match(/Posted\s*:?\s*([^.\n]+?)(?:\.?\s+Last\s+edited|\.?\s+Updated|\.?$|\n)/i);
      const updatedMatch = postedRaw.match(/(?:Updated|Last\s+edited)\s*:?\s*([^.\n]+)/i);
      const postedLabel = postedMatch ? postedMatch[1].trim() : postedRaw.replace(/\s+/g, " ").trim();
      const postedIso = parseSteamDate(postedMatch ? postedMatch[1] : postedRaw);
      const updatedIso = updatedMatch ? parseSteamDate(updatedMatch[1]) : null;

      // Review text
      const contentEl = rightCol.querySelector(".content");
      const text = extractFormattedText(contentEl);

      // Trailing vote detection and edition hint from Steam title
      const trailingVote = global.ReviewDiff && typeof global.ReviewDiff.detectTrailingVote === "function"
        ? global.ReviewDiff.detectTrailingVote(text)
        : null;
      const inlineScore = (trailingVote && trailingVote.outOfTen !== null)
        ? trailingVote.outOfTen
        : extractInlineScoreOutOfTen(text);
      const steamSplit = splitEditionFromTitle(title || "");

      reviews.push({
        source: "steam",
        appId: appId || "",
        title: title || (appId ? "Steam App " + appId : "Unknown Game"),
        editionHint: steamSplit.edition,
        titleResolved: Boolean(title),
        reviewUrl: reviewUrl || "",
        coverUrl: coverUrl || "",
        recommended,
        helpful,
        funny,
        awardCount,
        hours,
        hoursAtReview,
        postedLabel,
        postedIso,
        updatedIso,
        text,
        inlineScore,
        trailingVote
      });
    }

    // Pagination calculation
    let totalEntries = 0;
    const subtext = doc.querySelector(".workshopBrowsePagingInfo, .review_pagination_count, body");
    const pageInfoText = subtext ? subtext.textContent : "";
    const showingMatch = pageInfoText.match(/Showing\s+\d+\s*-\s*\d+\s+of\s+([\d,]+)\s+entr(?:y|ies)/i);
    if (showingMatch) {
      totalEntries = parseNumber(showingMatch[1]);
    }

    let maxPage = 1;
    if (totalEntries > 0) {
      maxPage = Math.max(1, Math.ceil(totalEntries / 10));
    }
    doc.querySelectorAll(".workshopBrowsePagingControls a.pagelink, a.pagelink").forEach((a) => {
      const p = parseInt(a.textContent.trim(), 10);
      if (Number.isFinite(p) && p > maxPage) maxPage = p;
      const href = a.getAttribute("href") || "";
      const pm = href.match(/[?&]p=(\d+)/);
      if (pm) {
        const pn = parseInt(pm[1], 10);
        if (Number.isFinite(pn) && pn > maxPage) maxPage = pn;
      }
    });

    return {
      reviews,
      totalEntries,
      maxPage,
      boxCount: boxes.length
    };
  }

  function parseBackloggdRating(card) {
    // Primary: data-rating attribute (Backloggd stores 1-10 for 0.5-5.0 stars)
    const ratedEl = card.querySelector("[data-rating]");
    if (ratedEl) {
      const raw = parseFloat(ratedEl.getAttribute("data-rating") || "");
      if (Number.isFinite(raw) && raw > 0) {
        const outOfTen = raw > 5 ? raw : raw * 2;
        return Number(Math.min(10, outOfTen).toFixed(2));
      }
    }

    // Fallback 1: .stars-top inline width percentage
    const starsTop = card.querySelector(".stars-top, .rating-stars .stars-top, [style*='width'][class*='star']");
    if (starsTop) {
      const style = starsTop.getAttribute("style") || "";
      const wm = style.match(/width\s*:\s*([\d.]+)\s*%/i);
      if (wm) {
        const pct = parseFloat(wm[1]);
        if (Number.isFinite(pct) && pct > 0) {
          return Number(((pct / 100) * 10).toFixed(2));
        }
      }
    }

    // Fallback 2: aria-label or title containing stars
    const ariaEl = card.querySelector("[aria-label*='star' i], [title*='star' i]");
    if (ariaEl) {
      const lbl = (ariaEl.getAttribute("aria-label") || ariaEl.getAttribute("title") || "");
      const sm = lbl.match(/([\d.]+)\s*(?:out of|\/)\s*5/i);
      if (sm) {
        return Number((parseFloat(sm[1]) * 2).toFixed(2));
      }
    }

    // Fallback 3: count filled star icons
    const fullStars = card.querySelectorAll(".fa-star:not(.fa-star-o):not(.far), i.bi-star-fill").length;
    const halfStars = card.querySelectorAll(".fa-star-half, .fa-star-half-alt, i.bi-star-half").length;
    if (fullStars > 0 || halfStars > 0) {
      const stars = Math.min(5, fullStars + halfStars * 0.5);
      return Number((stars * 2).toFixed(2));
    }

    return null;
  }

  function readLikeCountFromEl(el) {
    if (!el) return null;
    const attr = el.getAttribute("data-likes-count") || el.getAttribute("data-count");
    if (attr !== null && attr !== "") {
      return parseNumber(attr);
    }
    const m = el.textContent.match(/([\d,]+)/);
    return m ? parseNumber(m[1]) : null;
  }

  function parseBackloggdLikes(card) {
    // Prefer dedicated count/button selectors before any anchor fallback
    const primarySelectors = [
      ".like-count",
      ".likes-count",
      "[data-likes-count]",
      ".review-likes",
      "button.like-btn span",
      ".like-btn"
    ];
    for (const sel of primarySelectors) {
      const val = readLikeCountFromEl(card.querySelector(sel));
      if (val !== null) return val;
    }

    // Next: look for number adjacent to heart icon
    const heart = card.querySelector(".fa-heart, .bi-heart, .bi-heart-fill, svg[class*='heart']");
    if (heart && heart.parentElement) {
      const m = heart.parentElement.textContent.match(/([\d,]+)/);
      if (m) return parseNumber(m[1]);
    }

    // Last resort: read count text only from a /likes anchor (never used as reviewUrl)
    const likesLink = card.querySelector("a[href*='/likes']");
    const linkVal = readLikeCountFromEl(likesLink);
    if (linkVal !== null) return linkVal;

    return 0;
  }

  function parseBackloggdPage(htmlOrDoc, baseReviewsUrl) {
    const doc = typeof htmlOrDoc === "string" ? parseHtml(htmlOrDoc) : htmlOrDoc;
    const origin = "https://backloggd.com";
    const reviews = [];

    const candidateSelectors = [
      ".review-card",
      "[id^='review-']",
      ".user-review-card",
      ".review-body-container"
    ];

    let cards = [];
    for (const sel of candidateSelectors) {
      const found = Array.from(doc.querySelectorAll(sel));
      if (found.length > 0) {
        // Filter out nested duplicates
        cards = found.filter((el) => !found.some((other) => other !== el && other.contains(el)));
        break;
      }
    }

    // Generic structural fallback if class names changed: group around canonical /review/<id>/ links
    if (cards.length === 0) {
      let anchors = Array.from(doc.querySelectorAll('a[href*="/review/"]:not([href*="/likes"]):not([href*="/comments"]):not([href*="/edit"])'));
      if (anchors.length === 0) {
        anchors = Array.from(doc.querySelectorAll('a[href*="/review/"]'));
      }
      const seen = new Set();
      for (const a of anchors) {
        const href = a.getAttribute("href") || "";
        if (!/\/review\/\d+/i.test(href)) continue;
        let cur = a.closest(".row, article, .card, div.col-12, div");
        if (cur && !seen.has(cur) && cur.querySelector('a[href^="/games/"], a[href*="backloggd.com/games/"]')) {
          seen.add(cur);
          cards.push(cur);
        }
      }
    }

    for (const card of cards) {
      const gameLink = card.querySelector('a[href^="/games/"]:not([href*="/review"]), a[href*="backloggd.com/games/"]');
      const gameHref = gameLink ? (gameLink.getAttribute("href") || "") : "";
      const gameUrl = gameHref ? (gameHref.startsWith("http") ? gameHref : origin + gameHref) : "";

      let title = "";
      const titleEl = card.querySelector(".game-name, .game-title, h1, h2, h3, h4, h5");
      if (titleEl) {
        const titleClone = titleEl.cloneNode(true);
        titleClone.querySelectorAll(EDITION_EXCLUDE_CSS + ", .badge, small.text-muted").forEach((n) => n.remove());
        const cleanedTitle = cleanText(titleClone);
        if (cleanedTitle) title = cleanedTitle;
      }
      if (!title && gameLink) {
        const lt = cleanText(gameLink);
        if (lt) title = lt;
        else {
          const img = gameLink.querySelector("img");
          if (img && img.getAttribute("alt")) title = img.getAttribute("alt").trim();
        }
      }
      if (!title) {
        const anyImg = card.querySelector(".game-cover img, img.card-img, img[alt]");
        if (anyImg && anyImg.getAttribute("alt")) title = anyImg.getAttribute("alt").trim();
      }
      if (!title) continue;

      const rawTitle = title;
      const domEdition = extractBackloggdEdition(card);
      const titleSplit = splitEditionFromTitle(rawTitle);
      const edition = domEdition || titleSplit.edition || "";
      if (!domEdition && titleSplit.edition && titleSplit.baseTitle) {
        title = titleSplit.baseTitle;
      }

      const fallbackUser = extractBackloggdUsername(baseReviewsUrl);
      const revCandidates = Array.from(card.querySelectorAll('a[href*="/review/"]'));
      const exactRevLink = revCandidates.find((a) => {
        const rh = (a.getAttribute("href") || "").split(/[?#]/)[0];
        return /\/u\/[^/?#]+\/review\/\d+\/?$/i.test(rh);
      });
      const anyRevIdLink = exactRevLink || revCandidates.find((a) => {
        const rh = (a.getAttribute("href") || "").split(/[?#]/)[0];
        return /\/u\/[^/?#]+\/review\/\d+/i.test(rh);
      });

      let reviewUrl = "";
      if (anyRevIdLink) {
        reviewUrl = canonicalizeBackloggdReviewUrl(anyRevIdLink.getAttribute("href") || "", fallbackUser);
      } else if (card.id && /^review-(\d+)$/.test(card.id)) {
        const rid = card.id.replace("review-", "");
        reviewUrl = origin + "/u/" + fallbackUser + "/review/" + rid + "/";
      } else if (card.getAttribute("data-review-id")) {
        const rid = String(card.getAttribute("data-review-id")).replace(/\D+/g, "");
        if (rid) reviewUrl = origin + "/u/" + fallbackUser + "/review/" + rid + "/";
      }
      if (!reviewUrl) {
        reviewUrl = gameUrl || baseReviewsUrl || "";
      }

      const coverImg = card.querySelector(".game-cover img, img.card-img, img");
      let coverUrl = "";
      if (coverImg) {
        const src = coverImg.getAttribute("src") || coverImg.getAttribute("data-src") || "";
        if (src && !src.startsWith("data:")) {
          coverUrl = src.startsWith("http") ? src : origin + src;
        }
      }

      const text = extractBackloggdBodyText(card);

      const ratingOutOfTen = parseBackloggdRating(card);
      const likes = parseBackloggdLikes(card);

      let postedIso = null;
      let postedLabel = "";
      const timeEl = card.querySelector("time[datetime], .date-text, .review-date, .log-date");
      if (timeEl) {
        const dt = timeEl.getAttribute("datetime") || "";
        const candidateLabel = cleanText(timeEl);
        const ts = Date.parse(dt || candidateLabel);
        if (!Number.isNaN(ts)) {
          postedLabel = candidateLabel;
          postedIso = new Date(ts).toISOString();
        }
      }

      const trailingVote = global.ReviewDiff && typeof global.ReviewDiff.detectTrailingVote === "function"
        ? global.ReviewDiff.detectTrailingVote(text)
        : null;

      reviews.push({
        source: "backloggd",
        title,
        rawTitle,
        edition,
        gameUrl,
        reviewUrl,
        coverUrl,
        ratingOutOfTen,
        likes,
        text,
        trailingVote,
        postedIso,
        postedLabel
      });
    }

    // Pagination
    let maxPage = 1;
    doc.querySelectorAll("nav.pagination a, .pagination a, a[href*='page=']").forEach((a) => {
      const href = a.getAttribute("href") || "";
      const pm = href.match(/[?&]page=(\d+)/);
      if (pm) {
        const n = parseInt(pm[1], 10);
        if (Number.isFinite(n) && n > maxPage) maxPage = n;
      }
      const txt = parseInt(a.textContent.trim(), 10);
      if (Number.isFinite(txt) && txt > maxPage && txt < 500) maxPage = txt;
    });

    return {
      reviews,
      maxPage,
      cardCount: cards.length
    };
  }

  const ROMAN_NUMERAL_MAP = {
    ii: "2",
    iii: "3",
    iv: "4",
    v: "5",
    vi: "6",
    vii: "7",
    viii: "8",
    ix: "9",
    x: "10",
    xi: "11",
    xii: "12",
    xiii: "13",
    xiv: "14",
    xv: "15",
    xvi: "16"
  };

  function isPlaceholderSteamTitle(title) {
    const t = String(title || "").trim();
    return !t || /^steam app\s*\d+$/i.test(t) || /^unknown game$/i.test(t) || /^(?:steam store|site error|age check|sign in)$/i.test(t);
  }

  function applyCachedSteamTitles(steamReviews, appNameCache) {
    if (!Array.isArray(steamReviews)) return [];
    const cache = appNameCache && typeof appNameCache === "object" ? appNameCache : {};
    return steamReviews.map((r) => {
      if (!r || typeof r !== "object") return r;
      const id = String(r.appId || "").trim();
      const cached = id && cache[id] ? String(cache[id]).trim() : "";
      if (cached && !isPlaceholderSteamTitle(cached) && (!r.titleResolved || isPlaceholderSteamTitle(r.title))) {
        const split = splitEditionFromTitle(cached);
        return Object.assign({}, r, {
          title: cached,
          titleResolved: true,
          editionHint: r.editionHint || split.edition || ""
        });
      }
      return r;
    });
  }

  function normalizeTitleKeyNoRoman(title) {
    const cleaned = String(title || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[\u2122\u00AE\u00A9]/g, "")
      .replace(/['"`\u2018\u2019\u02BC\u2032]/g, "")
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const noArticles = cleaned.replace(/\b(the|a|an)\b/g, " ").replace(/\s+/g, " ").trim();
    return noArticles || cleaned;
  }

  function convertRomanTokens(key) {
    if (!key) return "";
    const tokens = key.split(" ").filter(Boolean);
    const nonSequelPrev = new Set(["and", "or", "as", "than", "am", "when", "that", "if", "so", "but"]);
    const forceOnePrev = new Set(["part", "vol", "volume", "chapter", "ch", "act", "book", "episode", "ep"]);
    const out = tokens.map((tok, idx) => {
      if (ROMAN_NUMERAL_MAP[tok]) {
        return ROMAN_NUMERAL_MAP[tok];
      }
      if (tok === "i" && idx > 0) {
        const prev = tokens[idx - 1];
        if (forceOnePrev.has(prev)) return "1";
        if (idx === tokens.length - 1 && !nonSequelPrev.has(prev) && prev.length >= 2) {
          return "1";
        }
      }
      return tok;
    });
    return out.join(" ");
  }

  function normalizeTitleKey(title) {
    return convertRomanTokens(normalizeTitleKeyNoRoman(title));
  }

  function hasConflictingNumbers(keyA, keyB) {
    const numsA = String(keyA || "").match(/\b\d+\b/g) || [];
    const numsB = String(keyB || "").match(/\b\d+\b/g) || [];
    if (numsA.length === 0 || numsB.length === 0) return false;
    const setB = new Set(numsB);
    return numsA.some((n) => !setB.has(n)) || numsB.some((n) => !new Set(numsA).has(n));
  }

  function normalizeBodyForMatch(text) {
    let body = String(text || "");
    if (global.ReviewDiff && typeof global.ReviewDiff.normalizeForCompare === "function") {
      body = global.ReviewDiff.normalizeForCompare(body, {
        strict: false,
        ignoreTrailingScore: true,
        ignoreBareTrailingScore: true
      });
    } else {
      body = body.replace(/<[^>]+>/g, " ").replace(/\[[^\]]+\]/g, " ");
    }
    return body
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function computeBodyFallbackScore(normA, normB) {
    if (!normA || !normB) return 0;
    const minLen = Math.min(normA.length, normB.length);
    const maxLen = Math.max(normA.length, normB.length);
    if (minLen < 80) return 0;
    if (normA === normB) return 1;
    if (minLen >= 180 && normA.slice(0, 180) === normB.slice(0, 180)) {
      return 0.99;
    }
    if (minLen / maxLen < 0.45) return 0;

    const tokA = new Set((normA.match(/[a-z0-9]{3,}/g) || []));
    const tokB = new Set((normB.match(/[a-z0-9]{3,}/g) || []));
    if (tokA.size < 12 || tokB.size < 12) return 0;

    let common = 0;
    for (const w of tokA) {
      if (tokB.has(w)) common += 1;
    }
    const union = tokA.size + tokB.size - common;
    return union > 0 ? common / union : 0;
  }

  function tokenOverlap(a, b, tokenize) {
    if (!a || !b) return 0;
    const setA = new Set(tokenize(a));
    const setB = new Set(tokenize(b));
    if (setA.size === 0 || setB.size === 0) return 0;
    let common = 0;
    for (const token of setA) if (setB.has(token)) common += 1;
    return common / Math.max(setA.size, setB.size);
  }

  function titleSimilarity(a, b) {
    if (a === b && a) return 1;
    return tokenOverlap(a, b, (value) => String(value).split(" ").filter(Boolean));
  }

  function fastTextOverlap(a, b) {
    return tokenOverlap(a, b, (value) => String(value).toLowerCase().match(/[a-z0-9]{2,}/g) || []);
  }

  function isScoreMismatch(scoreDelta, scoreTolerance) {
    return scoreDelta !== null && scoreDelta + 1e-6 >= scoreTolerance;
  }

  function evaluateEditionPair(steamEdKey, bgEdKey, hasSiblings) {
    if (!steamEdKey && !bgEdKey) return { status: "none", bonus: hasSiblings ? 12 : 20 };
    if (steamEdKey && bgEdKey && steamEdKey === bgEdKey) return { status: "matched", bonus: 30 };
    if (!steamEdKey && bgEdKey) return { status: "backloggd-only", bonus: 8 };
    if (steamEdKey && !bgEdKey) return { status: "steam-only", bonus: 6 };
    return { status: "mismatch", bonus: -20 };
  }

  const reviewDiffCache = new Map();
  const reviewMatchMetaCache = new WeakMap();

  function getReviewMatchMeta(review, source) {
    if (review && typeof review === "object" && reviewMatchMetaCache.has(review)) {
      return reviewMatchMetaCache.get(review);
    }
    const title = source === "steam" ? review.title : (review.rawTitle || review.title);
    const split = splitEditionFromTitle(title);
    const explicitEdition = source === "backloggd" ? (review.edition || "") : "";
    const edition = explicitEdition || review.editionHint || split.edition || "";
    const baseTitle = explicitEdition ? review.title : (split.baseTitle || review.title);
    const trailingVote = global.ReviewDiff && typeof global.ReviewDiff.detectTrailingVote === "function"
      ? global.ReviewDiff.detectTrailingVote(review.text)
      : (review.trailingVote || null);
    const meta = {
      split,
      edition,
      baseKey: source === "steam" && (!review.titleResolved || isPlaceholderSteamTitle(review.title)) ? "" : normalizeTitleKey(baseTitle),
      rawKey: normalizeTitleKeyNoRoman(baseTitle),
      bodyNorm: normalizeBodyForMatch(review.text),
      editionKey: normalizeEditionKey(edition),
      trailingVote,
      inlineScore: trailingVote && trailingVote.outOfTen !== null
        ? trailingVote.outOfTen
        : (review.inlineScore !== undefined ? review.inlineScore : null)
    };
    if (review && typeof review === "object") reviewMatchMetaCache.set(review, meta);
    return meta;
  }

  function getCachedReviewDiff(steamText, backloggdText, diffOptions) {
    const key = JSON.stringify([String(steamText || ""), String(backloggdText || ""), Boolean(diffOptions && diffOptions.strict), Boolean(diffOptions && diffOptions.ignoreTrailingScore), Boolean(diffOptions && diffOptions.ignoreBareTrailingScore)]);
    if (reviewDiffCache.has(key)) return reviewDiffCache.get(key);
    const value = global.ReviewDiff.compareReviews(steamText, backloggdText, diffOptions);
    if (reviewDiffCache.size > 500) reviewDiffCache.clear();
    reviewDiffCache.set(key, value);
    return value;
  }

  function extractExplicitReviewScore(text, trailingVote) {
    if (trailingVote && trailingVote.outOfTen !== null && trailingVote.outOfTen !== undefined &&
        (Number(trailingVote.base) === 10 || Number(trailingVote.base) === 5) &&
        (trailingVote.format === "ratio10" || trailingVote.format === "ratio5" ||
         trailingVote.format === "outOf10" || trailingVote.format === "outOf5" || trailingVote.labeled === true)) {
      return Number(trailingVote.outOfTen);
    }
    const source = String(text || "");
    // Explicit /10 and /5 scores written in review text are normalised to /10.
    // Platform star metadata is deliberately not considered a written review score.
    const ratio = /(^|[^0-9])((?:10(?:[.,]0+)?|[0-9](?:[.,][0-9]{1,2})?))[ \t]*\/[ \t]*(10|5)(?:\.0+)?(?![0-9])/gim;
    const outOf = /(^|[^0-9])((?:10(?:[.,]0+)?|[0-9](?:[.,][0-9]{1,2})?))[ \t]+out[ \t]+of[ \t]+(10|5)(?![0-9])/gim;
    const candidates = [];
    let match;
    while ((match = ratio.exec(source)) !== null) {
      const value = Number(match[2].replace(",", "."));
      const base = Number(match[3]);
      if (Number.isFinite(value) && Number.isFinite(base) && value >= 0 && value <= base) {
        candidates.push({ index: match.index + match[1].length, value: Number(((value / base) * 10).toFixed(2)) });
      }
    }
    while ((match = outOf.exec(source)) !== null) {
      const value = Number(match[2].replace(",", "."));
      const base = Number(match[3]);
      if (Number.isFinite(value) && Number.isFinite(base) && value >= 0 && value <= base) {
        candidates.push({ index: match.index + match[1].length, value: Number(((value / base) * 10).toFixed(2)) });
      }
    }
    candidates.sort((a, b) => a.index - b.index);
    return candidates.length ? candidates[candidates.length - 1].value : null;
  }

  function matchAndMergeReviews(steamReviews, backloggdReviews, diffOptions) {
    const rawTol = diffOptions && diffOptions.scoreTolerance !== undefined
      ? parseFloat(diffOptions.scoreTolerance)
      : 0.5;
    const scoreTolerance = Number.isFinite(rawTol) && rawTol >= 0 ? rawTol : 0.5;

    const stMeta = steamReviews.map((st) => {
      const cached = getReviewMatchMeta(st, "steam");
      return Object.assign({ st, isUnresolved: !st.titleResolved || isPlaceholderSteamTitle(st.title) }, cached);
    });

    const bgMeta = backloggdReviews.map((bg) => Object.assign({ bg }, getReviewMatchMeta(bg, "backloggd")));

    const bgBaseCounts = new Map();
    for (const item of bgMeta) {
      if (!item.baseKey) continue;
      bgBaseCounts.set(item.baseKey, (bgBaseCounts.get(item.baseKey) || 0) + 1);
    }

    // Scored two-pass candidate matrix so multiple Backloggd edition reviews match by edition and text overlap
    const candidates = [];
    for (let si = 0; si < stMeta.length; si += 1) {
      const sm = stMeta[si];
      if (!sm.baseKey) continue;
      for (let bi = 0; bi < bgMeta.length; bi += 1) {
        const bm = bgMeta[bi];
        if (!bm.baseKey) continue;
        if (hasConflictingNumbers(sm.baseKey, bm.baseKey)) continue;
        const titleSim = sm.baseKey === bm.baseKey ? 1 : titleSimilarity(sm.baseKey, bm.baseKey);
        if (titleSim < 0.72) continue;
        const hasSiblings = (bgBaseCounts.get(bm.baseKey) || 0) > 1;
        const edEval = evaluateEditionPair(sm.editionKey, bm.editionKey, hasSiblings);
        const rawBonus = (sm.rawKey && bm.rawKey && sm.rawKey === bm.rawKey) ? 3 : 0;
        const textSim = (hasSiblings || titleSim < 1)
          ? fastTextOverlap(sm.st.text, bm.bg.text)
          : 0;
        const textWeight = hasSiblings ? 60 : 25;
        const totalScore = titleSim * 100 + edEval.bonus + rawBonus + textSim * textWeight;
        candidates.push({ si, bi, totalScore, edStatus: edEval.status, matchMethod: "title" });
      }
    }

    candidates.sort((a, b) => b.totalScore - a.totalScore);
    const matchedSt = new Map();
    const usedBg = new Set();
    for (const c of candidates) {
      if (matchedSt.has(c.si) || usedBg.has(c.bi)) continue;
      matchedSt.set(c.si, c);
      usedBg.add(c.bi);
    }

    // Pass 2: review-body fallback for unresolved Steam titles or completely different cross-site names
    const bodyCandidates = [];
    for (let si = 0; si < stMeta.length; si += 1) {
      if (matchedSt.has(si)) continue;
      const sm = stMeta[si];
      if (!sm.bodyNorm || sm.bodyNorm.length < 80) continue;
      for (let bi = 0; bi < bgMeta.length; bi += 1) {
        if (usedBg.has(bi)) continue;
        const bm = bgMeta[bi];
        if (!bm.bodyNorm || bm.bodyNorm.length < 80) continue;
        const bodyScore = computeBodyFallbackScore(sm.bodyNorm, bm.bodyNorm);
        if (bodyScore >= 0.72) {
          const hasSiblings = (bgBaseCounts.get(bm.baseKey) || 0) > 1;
          const edEval = evaluateEditionPair(sm.editionKey, bm.editionKey, hasSiblings);
          bodyCandidates.push({
            si,
            bi,
            totalScore: bodyScore * 100 + edEval.bonus * 0.1,
            edStatus: edEval.status,
            matchMethod: "body-fallback",
            bodySimilarity: Number((bodyScore * 100).toFixed(1))
          });
        }
      }
    }

    bodyCandidates.sort((a, b) => b.totalScore - a.totalScore);
    for (const c of bodyCandidates) {
      if (matchedSt.has(c.si) || usedBg.has(c.bi)) continue;
      matchedSt.set(c.si, c);
      usedBg.add(c.bi);
    }

    // Group duplicate edition records for the same game when the review body is effectively identical.
    // This keeps Anniversary Edition / Special Edition entries together without discarding either review URL.
    const groupedBgBySteam = new Map();
    for (const [si, pair] of matchedSt.entries()) {
      const primary = bgMeta[pair.bi];
      if (!primary || !primary.baseKey) continue;
      const related = [];
      for (let bi = 0; bi < bgMeta.length; bi += 1) {
        if (bi === pair.bi || usedBg.has(bi)) continue;
        const candidate = bgMeta[bi];
        if (candidate.baseKey !== primary.baseKey || !candidate.bodyNorm || !primary.bodyNorm) continue;
        const overlap = computeBodyFallbackScore(primary.bodyNorm, candidate.bodyNorm);
        if (overlap >= 0.88) {
          related.push(candidate);
          usedBg.add(bi);
        }
      }
      if (related.length) groupedBgBySteam.set(si, related);
    }

    const merged = [];
    for (let si = 0; si < stMeta.length; si += 1) {
      const sm = stMeta[si];
      const st = sm.st;
      const pair = matchedSt.get(si) || null;
      const bm = pair ? bgMeta[pair.bi] : null;
      const bg = bm ? bm.bg : null;

      let diff = null;
      let status = "steam-only";
      if (bg) {
        if (global.ReviewDiff) {
          diff = getCachedReviewDiff(st.text, bg.text, diffOptions);
          status = diff.hasDiff ? "diff" : "match";
        } else {
          status = st.text.trim() === bg.text.trim() ? "match" : "diff";
        }
      }

      // Only scores explicitly written in review text count as review votes.
      // Backloggd's platform star rating remains separate and is never substituted for a written score.
      const steamScoreOutOfTen = extractExplicitReviewScore(st.text, sm.trailingVote);
      const backloggdScoreOutOfTen = bm ? extractExplicitReviewScore(bg.text, bm.trailingVote) : null;
      const backloggdStars = bg && bg.ratingOutOfTen !== null
        ? Number((bg.ratingOutOfTen / 2).toFixed(2))
        : null;
      const scoreOutOfTen = steamScoreOutOfTen !== null ? steamScoreOutOfTen : backloggdScoreOutOfTen;
      const scoreSource = steamScoreOutOfTen !== null
        ? "Steam review text"
        : (backloggdScoreOutOfTen !== null ? "Backloggd review text" : null);
      const backloggdComparisonScoreOutOfTen = backloggdScoreOutOfTen;
      const scoreDelta = (steamScoreOutOfTen !== null && backloggdComparisonScoreOutOfTen !== null)
        ? Number(Math.abs(backloggdComparisonScoreOutOfTen - steamScoreOutOfTen).toFixed(2))
        : null;
      const scoreMismatch = isScoreMismatch(scoreDelta, scoreTolerance);

      const hasInlineVote = Boolean(sm.trailingVote || (bm && bm.trailingVote));
      const voteFormatDiffers = Boolean(diff && diff.voteFormatDiffers);

      const editionInfo = {
        steamEdition: sm.edition || "",
        backloggdEdition: bm ? bm.edition : "",
        status: pair ? pair.edStatus : (sm.edition ? "steam-only" : "none"),
        hasSiblingEdition: bm ? ((bgBaseCounts.get(bm.baseKey) || 0) > 1) : false
      };

      const useBgDisplayTitle = Boolean(bg && sm.isUnresolved && bg.title);
      const displayTitle = useBgDisplayTitle ? bg.title : st.title;

      merged.push({
        id: "st-" + (st.appId || sm.baseKey || merged.length),
        title: displayTitle,
        titleFallbackSource: useBgDisplayTitle ? "Backloggd" : null,
        matchMethod: pair ? pair.matchMethod : null,
        bodyMatchScore: pair && pair.bodySimilarity !== undefined ? pair.bodySimilarity : null,
        coverUrl: st.coverUrl || (bg ? bg.coverUrl : ""),
        appId: st.appId,
        steam: st,
        backloggd: bg,
        backloggdAlternates: (groupedBgBySteam.get(si) || []).map((entry) => entry.bg),
        status,
        diff,
        scoreOutOfTen,
        scoreSource,
        steamScoreOutOfTen,
        backloggdScoreOutOfTen,
        backloggdStars,
        backloggdComparisonScoreOutOfTen,
        scoreDelta,
        scoreMismatch,
        steamVote: sm.trailingVote,
        backloggdVote: bm ? bm.trailingVote : null,
        hasInlineVote,
        voteFormatDiffers,
        editionInfo,
        sortDate: st.postedIso || (bg ? bg.postedIso : null) || "",
        hours: st.hours || 0,
        helpful: st.helpful || 0,
        funny: st.funny || 0,
        bgLikes: bg ? (bg.likes || 0) + (groupedBgBySteam.get(si) || []).reduce((sum, entry) => sum + (entry.bg.likes || 0), 0) : 0,
        awards: Number(st.awardCount) || 0,
        recommended: st.recommended
      });
    }

    // Keep unmatched Backloggd reviews (including sibling edition reviews) visible
    for (let bi = 0; bi < bgMeta.length; bi += 1) {
      if (usedBg.has(bi)) continue;
      const bm = bgMeta[bi];
      const bg = bm.bg;
      merged.push({
        id: "bg-" + bm.baseKey + "-" + bi,
        title: bg.title,
        titleFallbackSource: null,
        matchMethod: null,
        bodyMatchScore: null,
        coverUrl: bg.coverUrl || "",
        appId: "",
        steam: null,
        backloggd: bg,
        status: "backloggd-only",
        diff: null,
        scoreOutOfTen: extractExplicitReviewScore(bg.text, bm.trailingVote),
        scoreSource: extractExplicitReviewScore(bg.text, bm.trailingVote) !== null ? "Backloggd review text" : null,
        steamScoreOutOfTen: null,
        backloggdScoreOutOfTen: extractExplicitReviewScore(bg.text, bm.trailingVote),
        backloggdStars: bg.ratingOutOfTen !== null ? Number((bg.ratingOutOfTen / 2).toFixed(2)) : null,
        backloggdComparisonScoreOutOfTen: null,
        scoreDelta: null,
        scoreMismatch: false,
        steamVote: null,
        backloggdVote: bm.trailingVote,
        hasInlineVote: Boolean(bm.trailingVote),
        voteFormatDiffers: false,
        editionInfo: {
          steamEdition: "",
          backloggdEdition: bm.edition || "",
          status: bm.edition ? "backloggd-only" : "none",
          hasSiblingEdition: (bgBaseCounts.get(bm.baseKey) || 0) > 1
        },
        sortDate: bg.postedIso || "",
        hours: 0,
        helpful: 0,
        funny: 0,
        bgLikes: bg.likes || 0,
        awards: 0,
        recommended: null
      });
    }

    return merged;
  }

  global.ReviewParsers = {
    parseHtml,
    normalizeSteamReviewsUrl,
    normalizeBackloggdReviewsUrl,
    canonicalizeBackloggdReviewUrl,
    extractBackloggdUsername,
    isChallengePage,
    parseSteamPage,
    parseBackloggdPage,
    splitEditionFromTitle,
    normalizeEditionKey,
    extractBackloggdEdition,
    normalizeTitleKey,
    isPlaceholderSteamTitle,
    applyCachedSteamTitles,
    matchAndMergeReviews
  };
})(typeof window !== "undefined" ? window : self);
