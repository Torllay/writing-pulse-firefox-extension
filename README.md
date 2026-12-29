# Writing Pulse (Firefox Extension v1.0.22)

A local, zero-server Firefox Manifest V3 extension that brings together your Steam and Backloggd reviews and all published Steam guides, tracks engagement over time, highlights wording differences, and caches snapshots locally inside Firefox storage.

## Quick install (for immediate testing)

1. Unzip `writing-pulse-firefox-v1.0.22.zip` into a permanent folder.
2. Open Firefox and go to `about:debugging`.
3. Click **This Firefox** in the left menu.
4. Click **Load Temporary Add-on...**.
5. Pick `manifest.json` inside the unzipped folder.
6. Click the **Writing Pulse** toolbar icon to open the dashboard tab. Existing saved data is kept automatically under the same extension ID, and cached Steam titles are healed on load.

Temporary add-ons stay loaded until Firefox closes.

## What changed in v1.0.7

- **Steam title cache hygiene:** rejects generic fallback titles such as `Steam Store`, `Site Error`, `Age Check`, and `Sign In`, re-resolves invalid cached titles, and preserves the title cache when clearing review data.
- **Reliable Backloggd tab sync:** correlates progress and result messages with request IDs, clears the 40-second fallback timer when a result arrives, rejects stale tab messages, aligns the sync TTL at 120 seconds, and reports pages actually fetched.
- **Accurate diagnostics and backups:** counts pages actually fetched by direct Steam and Backloggd sync, exports diagnostics, restores settings and diagnostics on import, validates `appNameCache`, and resets the file input after import.
- **Parsing and comparison safeguards:** avoids treating generic `.text-muted` content as a date, strips cross-review link lines containing decimal versions such as `2.0`, and preserves line breaks when removing a mid-tail vote.
- **Matching and rendering performance:** caches review matching metadata and wording diffs, precomputes search indexes per review, and avoids rerunning Myers diffs when only score tolerance changes.
- **Code cleanup:** centralizes element collection, unresolved Steam ID collection, score formatting and mismatch logic, and the diff modal token renderer.

## What changed in v1.0.10

- Replaced placeholder source marks with recognizable Steam and Backloggd brand marks.
- Steam uses its familiar mechanical-link symbol. Backloggd uses its white B and light-blue underline on a dark tile.
- Both marks are embedded inline, so the dashboard remains fully offline-capable. Existing Firefox extension icons remain unchanged.

## What changed in v1.0.9

- **Direct review shortcuts:** Steam and Backloggd logos are now compact icon buttons beside each game title in the main review table and highlight lists. Each opens that specific review in a new tab. Removed the separate Backloggd likes button to avoid repeating counts already shown with the review metrics.
- **Explicit scores only:** scores are extracted from an explicit `/10` or `out of 10` expression in the review text. Backloggd star metadata is never converted into a vote or used in score comparison. A review without an explicit score remains unscored. Scores embedded within the review body, such as `10/10` followed by more text, are detected.
- **Clear recommendation states:** positive Steam recommendations use a green thumbs-up, while negative recommendations use a yellow thumbs-down.
- **Cleaner review rows:** source shortcuts are grouped with the title, while helpful, funny, and Backloggd like counts remain in the metrics line and comparison columns.

## What changed in v1.0.8

- **Consistent vote reporting:** Steam helpful and funny votes and Backloggd likes are shown together in both highlight lists and the review comparison table. Summary cards show totals and per-review averages for each vote type.
- **Fixed comparison columns:** each review now has dedicated columns for Steam recommendation, Steam text score, Backloggd text score, Backloggd star rating, score agreement, wording status, Steam helpful votes, Steam funny votes, and Backloggd likes. Compact emoji headers keep the vote columns narrow.
- **Correct score matching:** exact `/10` votes written in review text are compared against each other. Backloggd's rounded star rating is displayed separately and is no longer incorrectly treated as the review's exact score.
- **Responsive table layout:** columns stay aligned and compact, with horizontal scrolling on narrower windows instead of changing the meaning or order of columns.

## Previous changes in v1.0.6

- **Paired BBCode inline tag stripping:** `stripSteamBBCode` in `diff.js` now only strips paired inline tags (up to 4 nesting passes), preserving standalone stylized letters like `[B]` in `[F]eatures [B]eyond [C]ontrol`.
- **Trailing vote punctuation, commentary, and link footer handling:** `detectTrailingVoteFromClean` allows trailing punctuation (`[.,!?;:]*`) and scans the last 3 non-empty lines for ratio votes followed by short sign-offs, `stripTrailingScore` removes only the matched score token span, and `normalizeForCompare` strips trailing Steam cross-review link lines in wording-only mode.
- **Edition splitting fixes:** `parsers.js` adds `ultra deluxe` before `deluxe`, allows optional leading `the ` before edition phrases, and adds `EDITION_GEN_SPACE_RE` for space-separated names like `WINDOWS EDITION`.
- **Steam Community title fallback:** `resolveSteamAppName` in `dashboard.js` queries `appdetails` with `&l=english` and falls back to the Steam Community app page title when `appdetails` returns `success: false` (covering demos and delisted apps).

## Permanent install in standard Firefox

Standard Firefox release builds require extensions to be signed by Mozilla. You can keep it private (not listed publicly) using an unlisted signature on `addons.mozilla.org`:

1. Create a free developer account on `addons.mozilla.org`.
2. Run `web-ext sign --source-dir ext_v115 --channel unlisted` (or upload `writing-pulse-firefox-v1.0.22.zip` under **On your own** in the Developer Hub).
3. Install the signed `.xpi` file Mozilla returns. It will stay permanently installed across restarts.

## Files included

- `manifest.json` - Firefox Manifest V3 configuration (`v1.0.17`, Firefox 140+, `data_collection_permissions: none`).
- `background.js` - Toolbar action launcher and Backloggd tab sync relay.
- `dashboard.html`, `styles.css`, `dashboard.js` - Dashboard interface, stats, sorting, filtering, normalized search, diagnostics, and diff modal.
- `parsers.js` - Safe `DOMParser` extractors for Steam and Backloggd HTML, Roman numeral normalization, Steam cache helper, and two-pass title plus body-fallback matching.
- `diff.js` - Linear-space Myers O(ND) word-level diff utility, word diff percentage calculator, and BBCode normalizer.
- `backloggd_sync.js` - Passive content script used only when syncing Backloggd via an active tab.
- `icons/` - Toolbar and Add-ons Manager icons (16, 32, 48, 96, 128 px).


## v1.0.11
- Replaced recommendation emoji with clean inline thumbs-up/down icons, green for recommended and red for not recommended.
- Reworked Most Helpful and Latest Reviews so engagement counts sit in a right-aligned metric strip with larger icons and numbers.
- Replaced the separate sort selector with clickable table headers. Every comparison column, including Game, can now be sorted directly, with direction toggled by clicking again.
- Shortened platform column headers using embedded Steam and Backloggd brand marks.
- Consolidated duplicate Backloggd edition entries for the same title and identical review text into one game row while preserving both review links and combined likes.


## v1.0.12

- Fixed the recommendation column placeholder so no stray dot appears beside the thumbs-up or thumbs-down icon.
- Added a persistent vote-change leaderboard comparing each review with the previous refresh. Steam helpful and funny votes and Backloggd likes are tracked separately, with the largest gains shown first.


## v1.0.13

- Retains the last five refreshes with timestamps and per-review/per-guide vote changes.
- Adds a Steam Guides widget for published guides discovered from the profile.
- Adds guide metrics to the vote-change leaderboard and refresh history.
- Guide statistics are read from each individual public guide page.


## v1.0.14

- Moves the Steam gaming guides widget directly below the Most Helpful and Latest Reviews quick-glance cards, before vote history and the full review table.
- Simplifies each guide to the three requested public metrics: Votes (the rating count shown on the guide page), Unique Visitors, and Current Favorites.
- Reads these metrics from their exact labels on each public Steam guide page, avoiding API fields that can represent different statistics.
- Adds changes in votes, unique visitors, and current favorites to the guide refresh leaderboard and five-refresh history.
- Uses new snapshot field names for guide metrics so the first refresh after upgrading establishes a clean baseline instead of comparing incompatible values from v1.0.13.


## v1.0.17

- Renames the dashboard and Firefox add-on to **Writing Pulse**, while preserving the existing extension ID and all locally stored data.
- Reworks Steam guide discovery to collect every guide listed on the profile, following additional listing pages and checking the discovered count before accepting a sync.
- Opens every discovered guide's individual public detail page in English and extracts the exact **Votes**, **Unique Visitors**, and **Current Favorites** values shown there.
- Keeps each guide linked directly to its Steam guide page. Newly published guides are discovered automatically on the next refresh.
- If Steam temporarily fails to load an individual guide page, the last known values for that guide are retained rather than replaced with misleading zeros.
- Exports backups as `writing-pulse-backup.json`. Existing backups remain import-compatible.


### Steam guide statistics in 1.0.16

Guide statistics are now read from each guide's rendered Steam Community page in a background Firefox tab. The extension discovers the published guide IDs from the configured Steam profile listing, visits each individual guide page, reads the public Votes, Unique Visitors, and Current Favorites labels from the page DOM, then closes the temporary tab. The figures and refresh history remain in Firefox local extension storage. No external service or database is used.

You can also add an individual Steam guide URL manually. Manually added guide IDs are saved in local extension storage and included in future refreshes and JSON backups.


## v1.0.18

- Added per-guide reader diagnostics, including document readiness, visible page text length, nearby metric text, selector snapshots, extraction method, and message delivery status.
- Improved Steam metric parsing to handle numbers before or after labels and labels separated from their values by a line break.
- Added an explicit acknowledgement from the background script and diagnostic rejection reasons for unexpected tabs or guide IDs.
- Added an expandable Reader diagnostics section to each guide card when diagnostic data is available.


## v1.0.19

- Added the Review playground to the dashboard header. It includes a Steam BBCode toolbar, live formatted preview, copy action, and an exact 8,000-character counter that includes spaces and line breaks.
- Review score extraction now uses the last explicit score out of 10 in the review text, rather than the first one. This avoids treating a story-only score as the overall review score when a later overall score is provided.
- Score comparisons use an explicit score written in the Backloggd review when available, otherwise the Backloggd star rating converted to /10.
- The default score mismatch alert threshold is 1.0/10, equivalent to half a Backloggd star. Scores involved in a mismatch are highlighted in red. The threshold remains adjustable in Settings.


## v1.0.22

- Adds a Firefox for Android minimum version of 142 to match support for the required data collection declaration, while keeping desktop Firefox 140 as the minimum.
- Makes the toolbar launcher locate an existing dashboard by its full extension URL, or open a new active tab. Adds explicit background error logging if the launch fails.


- Replaced the Steam preview's hardcoded blue-grey panel with the dashboard's existing dark surface color and text color.
- Fixed full-screen reading mode so the preview container grows with the complete formatted review instead of stretching or clipping inside a fixed-height flex area. Long reviews scroll in the reading workspace while the preview itself keeps its natural content height.
- Preserved the editor, formatting toolbar, character counter, and Escape or Exit full screen behavior.
