(function (global) {
  "use strict";

  const NAMED_ENTITIES = {
    nbsp: " ",
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    ndash: "-",
    mdash: "-",
    minus: "-",
    hellip: "...",
    lsquo: "'",
    rsquo: "'",
    ldquo: '"',
    rdquo: '"',
    bull: "•",
    middot: " ",
    copy: "©",
    reg: "®",
    trade: "™",
    times: "x"
  };

  function decodeHtmlEntitiesOnce(text) {
    return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
      const lower = entity.toLowerCase();
      if (lower.startsWith("#x")) {
        const cp = parseInt(lower.slice(2), 16);
        if (Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff) {
          try {
            return String.fromCodePoint(cp);
          } catch (_err) {
            return match;
          }
        }
        return match;
      }
      if (lower.startsWith("#")) {
        const cp = parseInt(lower.slice(1), 10);
        if (Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff) {
          try {
            return String.fromCodePoint(cp);
          } catch (_err) {
            return match;
          }
        }
        return match;
      }
      return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower)
        ? NAMED_ENTITIES[lower]
        : match;
    });
  }

  function decodeHtmlEntities(input) {
    let text = String(input || "");
    // Up to two passes to unwrap double-escaped entities like &amp;amp; or &amp;quot;
    for (let pass = 0; pass < 2; pass += 1) {
      const decoded = decodeHtmlEntitiesOnce(text);
      if (decoded === text) break;
      text = decoded;
    }
    return text;
  }

  function stripHtmlTags(input) {
    let text = String(input || "");
    text = text.replace(/<!--[\s\S]*?-->/g, "");
    text = text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
    text = text.replace(/<br\s*\/?>/gi, "\n");
    text = text.replace(/<hr\s*\/?>/gi, "\n\n");
    text = text.replace(/<img\b[^>]*>/gi, "");
    text = text.replace(/<\/?(?:td|th)\b[^>]*>/gi, " ");
    text = text.replace(
      /<\/?(?:p|div|h[1-6]|ul|ol|li|blockquote|pre|table|thead|tbody|tfoot|tr|section|article|header|footer|details|summary|figure|figcaption|center|dl|dt|dd)\b[^>]*>/gi,
      "\n"
    );
    text = text.replace(
      /<\/?(?:a|b|i|u|s|em|strong|strike|del|ins|sub|sup|span|font|mark|small|big|code|q|cite|abbr|time|label|button)\b[^>]*>/gi,
      ""
    );
    return text;
  }

  function stripSteamBBCode(input) {
    let text = String(input || "");
    text = text.replace(/\[url=[^\]]*\]([\s\S]*?)\[\/url\]/gi, "$1");
    text = text.replace(/\[url\]([\s\S]*?)\[\/url\]/gi, "$1");
    text = text.replace(/\[img\][\s\S]*?\[\/img\]/gi, "");
    text = text.replace(/\[previewyoutube=[^\]]*\][\s\S]*?\[\/previewyoutube\]/gi, "");

    // Strip paired inline tags only (up to 4 passes for nesting) so standalone [B], [I], [U], [S] stay intact
    const pairedInlineRe = /\[(b|i|u|s|strike|spoiler|noparse|email|color|size|dynamiclink)(?:=[^\]]*)?\]([\s\S]*?)\[\/\1\]/gi;
    for (let pass = 0; pass < 4; pass += 1) {
      const next = text.replace(pairedInlineRe, "$2");
      if (next === text) break;
      text = next;
    }

    // Block tags replaced with newline so headings and list items never glue together
    text = text.replace(/\[\/?(?:h[1-6]|quote|code|list|olist|\*|table|tr|th|td|hr)(?:=[^\]]*)?\]/gi, "\n");
    // Steam external link host suffix badges like [youtube.com] or [store.steampowered.com]
    text = text.replace(/\s*\[(?:[a-z0-9-]+\.)+(?:com|org|net|io|co|gg|me|tv|be|uk|de|fr|it|jp|eu|edu|gov|info|app|dev|site|xyz|ly|ai|ca|nl|es|pl|ru|br)\]/gi, "");
    return text;
  }

  function stripMarkdownFormatting(input) {
    let text = String(input || "");
    // Markdown links: [label](https://...) -> label
    text = text.replace(/\[([^\]\n]+)\]\((?:https?:\/\/|mailto:)[^)\s]+\)/gi, "$1");
    // Horizontal rules on their own line
    text = text.replace(/^[ \t]*(?:[-*=_][ \t]*){3,}$/gm, "");
    // Heading hashes, blockquote markers, and plain-text bullet prefixes
    text = text.replace(/^[ \t]*#{1,6}[ \t]+/gm, "");
    text = text.replace(/^[ \t]*>+[ \t]*/gm, "");
    text = text.replace(/^[ \t]*[-*+•●▪◦‣⁃–—][ \t]+/gm, "");
    // Exact spoiler UI label lines
    text = text.replace(/^[ \t]*(?:show|hide)\s+spoilers?[ \t]*$/gim, "");
    // Inline emphasis / strikethrough / code wrappers
    text = text.replace(/\*\*\*([^\s*](?:[^*]*?[^\s*])?)\*\*\*/g, "$1");
    text = text.replace(/\*\*([^\s*](?:[^*]*?[^\s*])?)\*\*/g, "$1");
    text = text.replace(/__([^\s_](?:[^_]*?[^\s_])?)__/g, "$1");
    text = text.replace(/~~([^\s~](?:[^~]*?[^\s~])?)~~/g, "$1");
    text = text.replace(/`([^`\n]+)`/g, "$1");
    text = text.replace(/(^|[\s([{"'])\*([^\s*](?:[^*\n]*?[^\s*])?)\*(?=$|[\s)\]}"',.;:!?])/g, "$1$2");
    text = text.replace(/(^|[\s([{"'])_([^\s_](?:[^_\n]*?[^\s_])?)_(?=$|[\s)\]}"',.;:!?])/g, "$1$2");
    return text;
  }

  function normalizeUnicode(input) {
    return String(input || "")
      .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "")
      .replace(/\r\n|\r|\u2028|\u2029/g, "\n")
      .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ")
      .replace(/[\u2018\u2019\u201A\u201B\u2032`]/g, "'")
      .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
      .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, "-")
      .replace(/\u2026/g, "...")
      .replace(/\uFB01/g, "fi")
      .replace(/\uFB02/g, "fl");
  }

  const NON_VOTE_PREV_WORD_RE = /\b(?:part|chapter|ch|act|episode|ep|season|level|top|vol|volume|no|number|patch|update|version|ver|hotfix|build|beta|alpha|dlss|fsr|unreal|ue|directx|dx|windows|macos|ios|android|proton)\.?$/i;

  function cleanTextForVoteScan(input) {
    let text = decodeHtmlEntities(input);
    text = stripHtmlTags(text);
    text = stripSteamBBCode(text);
    text = normalizeUnicode(text);
    text = stripMarkdownFormatting(text);
    return text
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function parseNumericToken(token) {
    const val = parseFloat(String(token || "").replace(",", "."));
    return Number.isFinite(val) ? val : null;
  }

  function formatVoteValue(val) {
    if (val === null || val === undefined || !Number.isFinite(val)) return "";
    return Number(val.toFixed(2)).toString();
  }

  const RATIO_CORE = "(10(?:[.,]0+)?|[0-9](?:[.,][0-9]+)?)[ \\t]*\\/[ \\t]*(10|5)";

  function makeVote(raw, format, base, value, labeled, bodyEndIndex, tokenEndIndex) {
    const vote = {
      raw: String(raw || "").trim(),
      format,
      label: base === 10 ? "/10" : "/5",
      isBare: false,
      labeled: Boolean(labeled),
      value,
      base,
      outOfTen: Number(((value / base) * 10).toFixed(2)),
      bodyEndIndex
    };
    if (tokenEndIndex !== undefined) vote.tokenEndIndex = tokenEndIndex;
    return vote;
  }

  const TRAILING_LINK_LINE_RE = /^[ \t]*(?:(?:read|see|check|view|open|my|another|other|steam(?: community)?)\s+)(?:[A-Za-z0-9:'"&(), \-]|\d+(?:\.\d+)?){1,80}\breview(?:\s+here)?[ \t]*[.!?]?$/i;

  function stripTrailingReviewLinks(input) {
    const lines = String(input || "").split("\n");
    while (lines.length > 0) {
      const last = lines[lines.length - 1].trim();
      if (!last) {
        lines.pop();
        continue;
      }
      if (TRAILING_LINK_LINE_RE.test(last)) {
        lines.pop();
        continue;
      }
      break;
    }
    return lines.join("\n").trim();
  }

  function detectTrailingVoteFromClean(cleanedText) {
    const text = String(cleanedText || "").trim();
    if (!text) return null;

    // 1. Ratio format: 9.5/10, 10 / 10, 9,5/10, 4.5/5 stars, Score: 8/10
    const ratioRe = new RegExp("(?:^|\\n|[ \\t]+)(?:[-|][ \\t]+)?((?:(?:final|overall|my)[ \\t]+)?(?:score|rating|verdict|vote|voto)[ \\t]*:?[ \\t]*)?" + RATIO_CORE + "(?:[ \\t]+stars?)?[ \\t]*(?:[★☆⭐]+[ \\t]*)?[.,!?;:]*[ \\t]*$", "iu");
    let m = text.match(ratioRe);
    if (m) {
      const val = parseNumericToken(m[2]);
      const base = parseFloat(m[3]);
      if (val !== null && base > 0 && val >= 0 && val <= base) {
        return makeVote(m[0], base === 10 ? "ratio10" : "ratio5", base, val, m[1], m.index);
      }
    }

    // 2. "out of 10" or "out of 5"
    const outOfRe = /(?:^|\n|[ \t]+)(?:[-|][ \t]+)?((?:(?:final|overall|my)[ \t]+)?(?:score|rating|verdict|vote|voto)[ \t]*:?[ \t]*)?(10(?:[.,]0+)?|[0-9](?:[.,][0-9]+)?)[ \t]+out[ \t]+of[ \t]+(10|5)(?:[ \t]+stars?)?[ \t]*[.,!?;:]*[ \t]*$/iu;
    m = text.match(outOfRe);
    if (m) {
      const val = parseNumericToken(m[2]);
      const base = parseFloat(m[3]);
      if (val !== null && base > 0 && val >= 0 && val <= base) {
        return makeVote(m[0], base === 10 ? "outOf10" : "outOf5", base, val, m[1], m.index);
      }
    }

    // 3. Explicitly labeled bare vote: Score: 9.5, Vote: 9, Rating: 8, Voto: 9,5
    const labeledBareRe = /(?:^|\n|[ \t]+)(?:[-|][ \t]+)?((?:(?:final|overall|my)[ \t]+)?(?:score|rating|verdict|vote|voto)[ \t]*:?[ \t]+)(10(?:[.,]0+)?|[0-9](?:[.,][0-9]{1,2})?)[ \t]*\.?[ \t]*$/iu;
    m = text.match(labeledBareRe);
    if (m) {
      const val = parseNumericToken(m[2]);
      if (val !== null && val >= 0 && val <= 10) {
        return {
          raw: m[0].trim(),
          format: "bare",
          label: formatVoteValue(val),
          isBare: true,
          labeled: true,
          value: val,
          base: 10,
          outOfTen: Number(val.toFixed(2)),
          bodyEndIndex: m.index
        };
      }
    }

    // 4. Standalone bare number on its own final line: \n9.5, \n9,5, \n9, \n10
    const standaloneBareRe = /(?:^|\n)[ \t]*(10(?:[.,]0+)?|[0-9](?:[.,][0-9]{1,2})?)[ \t]*\.?[ \t]*$/u;
    m = text.match(standaloneBareRe);
    if (m) {
      const val = parseNumericToken(m[1]);
      const before = text.slice(0, m.index).trim();
      const prevLine = (before.split("\n").pop() || "").trim();
      if (val !== null && val >= 0 && val <= 10 && !NON_VOTE_PREV_WORD_RE.test(prevLine)) {
        return {
          raw: m[0].trim(),
          format: "bare",
          label: formatVoteValue(val),
          isBare: true,
          labeled: false,
          value: val,
          base: 10,
          outOfTen: Number(val.toFixed(2)),
          bodyEndIndex: m.index
        };
      }
    }

    // 5. Inline decimal bare vote after sentence punctuation or comma/colon: "Great game. 9.5"
    const inlineDecPunctRe = /([.!?,:])[ \t]+(10[.,]0+|[0-9][.,][0-9]{1,2})[ \t]*\.?[ \t]*$/u;
    m = text.match(inlineDecPunctRe);
    if (m) {
      const val = parseNumericToken(m[2]);
      const beforePunct = text.slice(0, m.index).trim();
      if (val !== null && val >= 0 && val <= 10 && !NON_VOTE_PREV_WORD_RE.test(beforePunct)) {
        return {
          raw: m[2].trim(),
          format: "bare",
          label: formatVoteValue(val),
          isBare: true,
          labeled: false,
          value: val,
          base: 10,
          outOfTen: Number(val.toFixed(2)),
          bodyEndIndex: m.index + 1
        };
      }
    }

    // 6. Inline decimal bare vote after separator: "Great game - 9.5" or "Great game | 9.5"
    const inlineDecSepRe = /(?:[ \t]*\||[ \t]+-)[ \t]+(10[.,]0+|[0-9][.,][0-9]{1,2})[ \t]*\.?[ \t]*$/u;
    m = text.match(inlineDecSepRe);
    if (m) {
      const val = parseNumericToken(m[1]);
      if (val !== null && val >= 0 && val <= 10) {
        return {
          raw: m[1].trim(),
          format: "bare",
          label: formatVoteValue(val),
          isBare: true,
          labeled: false,
          value: val,
          base: 10,
          outOfTen: Number(val.toFixed(2)),
          bodyEndIndex: m.index
        };
      }
    }

    // 7. Ratio vote on one of the last 3 lines (with short sign-off/commentary after it)
    const lines = text.split("\n");
    const nonEmptyIndices = [];
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].trim().length > 0) nonEmptyIndices.push(i);
    }
    const lineRatioRe = /^(?:[-|][ \t]+)?((?:(?:final|overall|my)[ \t]+)?(?:score|rating|verdict|vote|voto)[ \t]*:?[ \t]*)?(10(?:[.,]0+)?|[0-9](?:[.,][0-9]+)?)[ \t]*\/[ \t]*(10|5)(?:[ \t]+stars?)?[ \t]*(?:[★☆⭐]+[ \t]*)?[.,!?;:]*(?:[ \t]+.{1,100})?$/iu;
    const maxCheck = Math.min(3, nonEmptyIndices.length);
    for (let back = 0; back < maxCheck; back += 1) {
      const li = nonEmptyIndices[nonEmptyIndices.length - 1 - back];
      const tailOk = nonEmptyIndices
        .slice(nonEmptyIndices.length - back)
        .every((idx) => lines[idx].trim().length <= 120);
      if (!tailOk) continue;

      const lineText = lines[li];
      const lm = lineText.match(lineRatioRe);
      if (lm) {
        const val = parseNumericToken(lm[2]);
        const base = parseFloat(lm[3]);
        if (val !== null && base > 0 && val >= 0 && val <= base) {
          let lineStart = 0;
          for (let k = 0; k < li; k += 1) lineStart += lines[k].length + 1;
          const tokenRel = lineText.match(/((?:(?:final|overall|my)[ \t]+)?(?:score|rating|verdict|vote|voto)[ \t]*:?[ \t]*)?(10(?:[.,]0+)?|[0-9](?:[.,][0-9]+)?)[ \t]*\/[ \t]*(10|5)(?:[ \t]+stars?)?[ \t]*(?:[★☆⭐]+[ \t]*)?[.,!?;:]*/iu);
          const startOffset = lineStart + (tokenRel ? tokenRel.index : 0);
          const endOffset = tokenRel ? startOffset + tokenRel[0].length : lineStart + lineText.length;
          const outOfTen = Number(((val / base) * 10).toFixed(2));
          return {
            raw: tokenRel ? tokenRel[0].trim() : lm[2] + "/" + lm[3],
            format: base === 10 ? "ratio10" : "ratio5",
            label: base === 10 ? "/10" : "/5",
            isBare: false,
            labeled: Boolean(lm[1]),
            value: val,
            base,
            outOfTen,
            bodyEndIndex: startOffset,
            tokenEndIndex: endOffset
          };
        }
      }
    }

    return null;
  }

  function detectTrailingVote(input) {
    const baseClean = cleanTextForVoteScan(input);
    let cleaned = baseClean;
    const starsRe = /(?:\n+[ \t]*[★☆⭐]{1,10}[ \t]*)$/u;
    const hasStars = starsRe.test(cleaned);
    if (hasStars) {
      cleaned = cleaned.replace(starsRe, "").trim();
    }
    const vote = detectTrailingVoteFromClean(cleaned);
    if (vote) {
      return Object.assign({}, vote, { hasStars });
    }
    if (hasStars) {
      const starMatch = baseClean.match(starsRe);
      return {
        raw: starMatch ? starMatch[0].trim() : "",
        format: "stars",
        label: "stars",
        isBare: false,
        labeled: false,
        value: null,
        base: 5,
        outOfTen: null,
        hasStars: true,
        bodyEndIndex: cleaned.length
      };
    }
    return null;
  }

  function stripTrailingScore(input, options) {
    const opts = options || {};
    const ignoreRatio = opts.ignoreTrailingScore !== undefined ? Boolean(opts.ignoreTrailingScore) : true;
    const ignoreBare = opts.ignoreBareTrailingScore !== undefined ? Boolean(opts.ignoreBareTrailingScore) : ignoreRatio;

    let text = String(input || "").trim();
    if (ignoreRatio) {
      text = text.replace(/(?:\n+[ \t]*[★☆⭐]{1,10}[ \t]*)$/u, "").trim();
    }

    const vote = detectTrailingVoteFromClean(text);
    if (vote) {
      const shouldStrip = vote.isBare ? ignoreBare : ignoreRatio;
      if (shouldStrip) {
        if (vote.tokenEndIndex !== undefined && vote.tokenEndIndex < text.length) {
          const before = text.slice(0, vote.bodyEndIndex);
          const after = text.slice(vote.tokenEndIndex);
          const separator = before.endsWith("\n") || after.startsWith("\n") ? "" : " ";
          text = (before + separator + after)
            .replace(/[ \t]{2,}/g, " ")
            .replace(/\n[ \t]+/g, "\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
        } else {
          text = text.slice(0, vote.bodyEndIndex).trim();
        }
      }
    }
    return text;
  }

  function normalizeForCompare(input, options) {
    const opts = options || {};
    let text = decodeHtmlEntities(input);
    text = stripHtmlTags(text);
    text = stripSteamBBCode(text);
    text = normalizeUnicode(text);

    if (!opts.strict) {
      text = stripMarkdownFormatting(text);
    }

    text = text
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    if (!opts.strict) {
      text = stripTrailingReviewLinks(text);
    }

    if (opts.ignoreTrailingScore || opts.ignoreBareTrailingScore) {
      text = stripTrailingScore(text, opts);
    }

    return text;
  }

  function tokenizeWordEntries(text) {
    const entries = [];
    if (!text) return { leading: "", entries };

    // Match Unicode words/numbers with internal apostrophes (e.g., don't, Pokémon, 2026)
    const re = /[\p{L}\p{N}]+(?:['][\p{L}\p{N}]+)*/gu;
    let leading = "";
    let lastEnd = 0;
    let m;

    while ((m = re.exec(text)) !== null) {
      const gap = text.slice(lastEnd, m.index);
      if (entries.length === 0) {
        leading = gap;
      } else {
        entries[entries.length - 1].post = gap;
      }
      const raw = m[0];
      entries.push({
        key: raw.toLowerCase(),
        raw,
        post: ""
      });
      lastEnd = re.lastIndex;
    }

    if (entries.length > 0 && lastEnd < text.length) {
      entries[entries.length - 1].post = text.slice(lastEnd);
    }

    return { leading, entries };
  }

  function normalizeAmpersandWord(text) {
    return String(text || "").replace(/(^|[\s([{"'])&(?=[\s)\]}"',.;:!?]|$)/g, "$1and");
  }

  function tokenizeStrict(text) {
    if (!text) return [];
    const tokens = text.match(/[\p{L}\p{N}']+|[\n]+|[^\s\p{L}\p{N}']+/gu);
    return tokens ? tokens : [];
  }

  function computeLCSKeys(keysA, keysB) {
    let start = 0;
    const minLen = Math.min(keysA.length, keysB.length);
    while (start < minLen && keysA[start] === keysB[start]) {
      start += 1;
    }

    let endA = keysA.length - 1;
    let endB = keysB.length - 1;
    while (endA >= start && endB >= start && keysA[endA] === keysB[endB]) {
      endA -= 1;
      endB -= 1;
    }

    const ops = [];
    for (let k = 0; k < start; k += 1) {
      ops.push({ type: "equal", idxA: k, idxB: k });
    }

    const midLenA = endA - start + 1;
    const midLenB = endB - start + 1;

    if (midLenA > 0 && midLenB > 0) {
      // Map unique tokens to integer IDs via Map so prototype names like "constructor" are safe
      const strToId = new Map();
      const a = new Int32Array(midLenA);
      const b = new Int32Array(midLenB);
      const aIdSet = new Set();
      let nextId = 1;
      let hasCommon = false;

      for (let i = 0; i < midLenA; i += 1) {
        const key = keysA[start + i];
        let id = strToId.get(key);
        if (id === undefined) {
          id = nextId;
          nextId += 1;
          strToId.set(key, id);
        }
        a[i] = id;
        aIdSet.add(id);
      }

      for (let j = 0; j < midLenB; j += 1) {
        const key = keysB[start + j];
        let id = strToId.get(key);
        if (id === undefined) {
          id = nextId;
          nextId += 1;
          strToId.set(key, id);
        } else if (aIdSet.has(id)) {
          hasCommon = true;
        }
        b[j] = id;
      }

      if (!hasCommon) {
        for (let i = 0; i < midLenA; i += 1) {
          ops.push({ type: "removed", idxA: start + i, idxB: -1 });
        }
        for (let j = 0; j < midLenB; j += 1) {
          ops.push({ type: "added", idxA: -1, idxB: start + j });
        }
      } else {
        // Linear-space Myers O(ND) divide-and-conquer: exact optimal LCS with O(N + M) memory
        const maxCap = Math.ceil((midLenA + midLenB) / 2) + 2;
        const offset = maxCap + 1;
        const vf = new Int32Array(2 * maxCap + 4);
        const vb = new Int32Array(2 * maxCap + 4);
        const midOps = [];

        function emitEqual(aPos, bPos, count) {
          for (let t = 0; t < count; t += 1) {
            midOps.push({ type: "equal", idxA: start + aPos + t, idxB: start + bPos + t });
          }
        }

        function diffRange(aStart, aEnd, bStart, bEnd) {
          let pre = 0;
          while (aStart + pre < aEnd && bStart + pre < bEnd && a[aStart + pre] === b[bStart + pre]) {
            pre += 1;
          }
          if (pre > 0) {
            emitEqual(aStart, bStart, pre);
            aStart += pre;
            bStart += pre;
          }

          let suf = 0;
          while (aEnd - 1 - suf >= aStart && bEnd - 1 - suf >= bStart && a[aEnd - 1 - suf] === b[bEnd - 1 - suf]) {
            suf += 1;
          }
          const aMidEnd = aEnd - suf;
          const bMidEnd = bEnd - suf;
          const n = aMidEnd - aStart;
          const m = bMidEnd - bStart;

          if (n === 0) {
            for (let j = bStart; j < bMidEnd; j += 1) {
              midOps.push({ type: "added", idxA: -1, idxB: start + j });
            }
          } else if (m === 0) {
            for (let i = aStart; i < aMidEnd; i += 1) {
              midOps.push({ type: "removed", idxA: start + i, idxB: -1 });
            }
          } else {
            const maxD = Math.ceil((n + m) / 2);
            const delta = n - m;
            const odd = (delta & 1) !== 0;
            vf[offset + 1] = 0;
            vb[offset + 1] = 0;

            let found = false;
            let side = "";
            let e0x = 0;
            let e0y = 0;
            let stepDownOrUp = false;
            let px = 0;
            let py = 0;
            let ex = 0;
            let ey = 0;

            for (let d = 0; d <= maxD; d += 1) {
              for (let k = -d; k <= d; k += 2) {
                const goDown = k === -d || (k !== d && vf[offset + k - 1] < vf[offset + k + 1]);
                let curPx;
                let curPy;
                let x0;
                let y0;
                if (goDown) {
                  curPx = vf[offset + k + 1];
                  curPy = curPx - k;
                  x0 = curPx;
                  y0 = curPy - 1;
                } else {
                  curPx = vf[offset + k - 1] + 1;
                  curPy = curPx - k;
                  x0 = curPx - 1;
                  y0 = curPy;
                }
                let x = curPx;
                let y = curPy;
                while (x < n && y < m && a[aStart + x] === b[bStart + y]) {
                  x += 1;
                  y += 1;
                }
                vf[offset + k] = x;
                if (odd && k >= delta - (d - 1) && k <= delta + (d - 1)) {
                  const bk = delta - k;
                  if (vf[offset + k] + vb[offset + bk] >= n) {
                    side = "fwd";
                    e0x = x0;
                    e0y = y0;
                    stepDownOrUp = goDown;
                    px = curPx;
                    py = curPy;
                    ex = x;
                    ey = y;
                    found = true;
                    break;
                  }
                }
              }
              if (found) break;

              for (let bk = -d; bk <= d; bk += 2) {
                const goUp = bk === -d || (bk !== d && vb[offset + bk - 1] < vb[offset + bk + 1]);
                let curPbx;
                let curPby;
                let bx0;
                let by0;
                if (goUp) {
                  curPbx = vb[offset + bk + 1];
                  curPby = curPbx - bk;
                  bx0 = curPbx;
                  by0 = curPby - 1;
                } else {
                  curPbx = vb[offset + bk - 1] + 1;
                  curPby = curPbx - bk;
                  bx0 = curPbx - 1;
                  by0 = curPby;
                }
                let bx = curPbx;
                let by = curPby;
                while (bx < n && by < m && a[aStart + n - 1 - bx] === b[bStart + m - 1 - by]) {
                  bx += 1;
                  by += 1;
                }
                vb[offset + bk] = bx;
                if (!odd) {
                  const k = delta - bk;
                  if (k >= -d && k <= d && vf[offset + k] + vb[offset + bk] >= n) {
                    side = "bwd";
                    e0x = bx0;
                    e0y = by0;
                    stepDownOrUp = goUp;
                    px = curPbx;
                    py = curPby;
                    ex = bx;
                    ey = by;
                    found = true;
                    break;
                  }
                }
              }
              if (found) break;
            }

            if (side === "fwd") {
              diffRange(aStart, aStart + e0x, bStart, bStart + e0y);
              if (stepDownOrUp) {
                midOps.push({ type: "added", idxA: -1, idxB: start + bStart + e0y });
              } else {
                midOps.push({ type: "removed", idxA: start + aStart + e0x, idxB: -1 });
              }
              if (ex > px) {
                emitEqual(aStart + px, bStart + py, ex - px);
              }
              diffRange(aStart + ex, aMidEnd, bStart + ey, bMidEnd);
            } else if (side === "bwd") {
              diffRange(aStart, aStart + (n - ex), bStart, bStart + (m - ey));
              if (ex > px) {
                emitEqual(aStart + (n - ex), bStart + (m - ey), ex - px);
              }
              if (stepDownOrUp) {
                midOps.push({ type: "added", idxA: -1, idxB: start + bStart + (m - py) });
              } else {
                midOps.push({ type: "removed", idxA: start + aStart + (n - px), idxB: -1 });
              }
              diffRange(aStart + (n - e0x), aMidEnd, bStart + (m - e0y), bMidEnd);
            }
          }

          if (suf > 0) {
            emitEqual(aMidEnd, bMidEnd, suf);
          }
        }

        diffRange(0, midLenA, 0, midLenB);

        // Group each contiguous non-equal hunk so removed words always precede added words
        let idx = 0;
        while (idx < midOps.length) {
          if (midOps[idx].type === "equal") {
            ops.push(midOps[idx]);
            idx += 1;
          } else {
            const rems = [];
            const adds = [];
            while (idx < midOps.length && midOps[idx].type !== "equal") {
              if (midOps[idx].type === "removed") rems.push(midOps[idx]);
              else adds.push(midOps[idx]);
              idx += 1;
            }
            for (const r of rems) ops.push(r);
            for (const ad of adds) ops.push(ad);
          }
        }
      }
    } else {
      for (let i = start; i <= endA; i += 1) {
        ops.push({ type: "removed", idxA: i, idxB: -1 });
      }
      for (let j = start; j <= endB; j += 1) {
        ops.push({ type: "added", idxA: -1, idxB: j });
      }
    }

    const tailCount = keysA.length - 1 - endA;
    for (let k = 0; k < tailCount; k += 1) {
      ops.push({ type: "equal", idxA: endA + 1 + k, idxB: endB + 1 + k });
    }

    return ops;
  }

  function needsSpaceBeforeStrict(tokenValue) {
    if (!tokenValue) return false;
    return !/^[,.;:!?%)\]}\n]/.test(tokenValue);
  }

  function mergeStrictTokens(rawTokens) {
    const merged = [];
    for (const tok of rawTokens) {
      const prev = merged[merged.length - 1];
      if (prev && prev.type === tok.type) {
        const sep = (!prev.value.endsWith("\n") && !/[(\[{]$/.test(prev.value) && needsSpaceBeforeStrict(tok.value)) ? " " : "";
        prev.value += sep + tok.value;
      } else {
        merged.push({ type: tok.type, value: tok.value });
      }
    }
    return merged;
  }

  function appendSegment(segments, type, text) {
    if (!text) return;
    const prev = segments[segments.length - 1];
    if (prev && prev.type === type) {
      prev.value += text;
    } else {
      segments.push({ type, value: text });
    }
  }

  function buildWordDiffSegments(parsedA, parsedB, ops) {
    const segments = [];
    if (parsedA.leading && parsedA.entries.length > 0 && ops.length > 0 && ops[0].type !== "added") {
      appendSegment(segments, "equal", parsedA.leading);
    }

    for (let opIdx = 0; opIdx < ops.length; opIdx += 1) {
      const op = ops[opIdx];
      if (op.type === "equal") {
        const entry = parsedA.entries[op.idxA];
        appendSegment(segments, "equal", entry.raw + (entry.post || " "));
      } else if (op.type === "removed") {
        const entry = parsedA.entries[op.idxA];
        const post = entry.post || " ";
        const wsMatch = post.match(/^([^\s]*)([\s]*)$/);
        if (wsMatch) {
          appendSegment(segments, "removed", entry.raw + wsMatch[1]);
          if (wsMatch[2]) appendSegment(segments, "equal", wsMatch[2]);
        } else {
          appendSegment(segments, "removed", entry.raw);
          appendSegment(segments, "equal", post);
        }
        const nextOp = ops[opIdx + 1];
        if (nextOp && nextOp.type === "added") {
          const lastSeg = segments[segments.length - 1];
          if (lastSeg && !/\s$/.test(lastSeg.value)) {
            appendSegment(segments, "equal", " ");
          }
        }
      } else if (op.type === "added") {
        const entry = parsedB.entries[op.idxB];
        const post = entry.post || " ";
        const wsMatch = post.match(/^([^\s]*)([\s]*)$/);
        if (wsMatch) {
          appendSegment(segments, "added", entry.raw + wsMatch[1]);
          if (wsMatch[2]) appendSegment(segments, "equal", wsMatch[2]);
        } else {
          appendSegment(segments, "added", entry.raw);
          appendSegment(segments, "equal", post);
        }
      }
    }

    if (segments.length > 0 && segments[segments.length - 1].type === "equal") {
      segments[segments.length - 1].value = segments[segments.length - 1].value.replace(/[ \t\n]+$/, "");
      if (!segments[segments.length - 1].value) segments.pop();
    }
    return segments;
  }

  function compareReviews(steamText, backloggdText, options) {
    const opts = options || {};
    const normSteam = normalizeForCompare(steamText, opts);
    const normBackloggd = normalizeForCompare(backloggdText, opts);
    const steamVote = detectTrailingVote(steamText);
    const backloggdVote = detectTrailingVote(backloggdText);
    const voteFormatDiffers = Boolean(
      (steamVote && !backloggdVote) ||
      (!steamVote && backloggdVote) ||
      (steamVote && backloggdVote && (
        steamVote.format !== backloggdVote.format ||
        (steamVote.outOfTen !== null && backloggdVote.outOfTen !== null && Math.abs(steamVote.outOfTen - backloggdVote.outOfTen) >= 0.01)
      ))
    );

    if (opts.strict) {
      if (normSteam === normBackloggd) {
        const wc = tokenizeWordEntries(normSteam).entries.length;
        return {
          hasDiff: false,
          addedWords: 0,
          removedWords: 0,
          similarity: 100,
          diffPct: 0,
          steamWordCount: wc,
          backloggdWordCount: wc,
          steamVote,
          backloggdVote,
          voteFormatDiffers,
          tokens: [{ type: "equal", value: normSteam }]
        };
      }
      const tokA = tokenizeStrict(normSteam);
      const tokB = tokenizeStrict(normBackloggd);
      const ops = computeLCSKeys(tokA, tokB);
      let equalCount = 0;
      let addedCount = 0;
      let removedCount = 0;
      const rawDiff = [];
      for (const op of ops) {
        if (op.type === "equal") {
          equalCount += 1;
          rawDiff.push({ type: "equal", value: tokA[op.idxA] });
        } else if (op.type === "removed") {
          removedCount += 1;
          rawDiff.push({ type: "removed", value: tokA[op.idxA] });
        } else {
          addedCount += 1;
          rawDiff.push({ type: "added", value: tokB[op.idxB] });
        }
      }
      const denom = Math.max(tokA.length, tokB.length, 1);
      const totalTokens = Math.max(tokA.length + tokB.length, 1);
      const diffPct = Number((((addedCount + removedCount) / totalTokens) * 100).toFixed(1));
      return {
        hasDiff: true,
        addedWords: addedCount,
        removedWords: removedCount,
        similarity: Math.round((equalCount / denom) * 100),
        diffPct,
        steamWordCount: tokenizeWordEntries(normSteam).entries.length,
        backloggdWordCount: tokenizeWordEntries(normBackloggd).entries.length,
        steamVote,
        backloggdVote,
        voteFormatDiffers,
        tokens: mergeStrictTokens(rawDiff)
      };
    }

    // Default wording-only mode: ignores HTML/BBCode/Markdown, entities, punctuation, casing, and line breaks
    const parsedA = tokenizeWordEntries(normalizeAmpersandWord(normSteam));
    const parsedB = tokenizeWordEntries(normalizeAmpersandWord(normBackloggd));
    const keysA = parsedA.entries.map((e) => e.key);
    const keysB = parsedB.entries.map((e) => e.key);

    const sameWords = keysA.length === keysB.length && keysA.every((k, i) => k === keysB[i]);
    if (sameWords) {
      return {
        hasDiff: false,
        addedWords: 0,
        removedWords: 0,
        similarity: 100,
        diffPct: 0,
        steamWordCount: keysA.length,
        backloggdWordCount: keysB.length,
        steamVote,
        backloggdVote,
        voteFormatDiffers,
        tokens: [{ type: "equal", value: normSteam || normBackloggd }]
      };
    }

    // Build display entries using original text (keeping "&" in display while comparing as "and")
    const displayA = tokenizeWordEntries(normSteam);
    const displayB = tokenizeWordEntries(normBackloggd);
    const useDisplay = displayA.entries.length === keysA.length && displayB.entries.length === keysB.length;
    const ops = computeLCSKeys(keysA, keysB);

    let equalCount = 0;
    let addedCount = 0;
    let removedCount = 0;
    for (const op of ops) {
      if (op.type === "equal") equalCount += 1;
      else if (op.type === "added") addedCount += 1;
      else if (op.type === "removed") removedCount += 1;
    }

    const denom = Math.max(keysA.length, keysB.length, 1);
    const similarity = Math.round((equalCount / denom) * 100);
    const totalWords = Math.max(keysA.length + keysB.length, 1);
    const diffPct = Number((((addedCount + removedCount) / totalWords) * 100).toFixed(1));
    const tokens = buildWordDiffSegments(
      useDisplay ? displayA : parsedA,
      useDisplay ? displayB : parsedB,
      ops
    );

    return {
      hasDiff: true,
      addedWords: addedCount,
      removedWords: removedCount,
      similarity,
      diffPct,
      steamWordCount: keysA.length,
      backloggdWordCount: keysB.length,
      steamVote,
      backloggdVote,
      voteFormatDiffers,
      tokens
    };
  }

  global.ReviewDiff = {
    decodeHtmlEntities,
    stripHtmlTags,
    stripSteamBBCode,
    stripMarkdownFormatting,
    detectTrailingVote,
    stripTrailingScore,
    normalizeForCompare,
    compareReviews
  };
})(typeof window !== "undefined" ? window : self);
