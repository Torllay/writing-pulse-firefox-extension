# Writing Pulse (Firefox Extension v2.0.8)

Writing Pulse combines your Steam and Backloggd reviews, tracks engagement, Steam review awards and guide statistics, compares review wording, and provides the Writing Den, a Steam BBCode editor with saved drafts. Steam review award counts appear in a sortable trophy column. Review search covers game titles, App IDs, review URLs and IDs, review text, and edition names. Numeric review scores are counted only when explicitly written in the review text. Backloggd star ratings and Steam recommendation status remain separate platform ratings. When Steam's own endpoints cannot resolve an App ID, it retries the unresolved ID and attempts the SteamDB App ID page as a fallback for demos and other non-standard entries.

## GitHub sync

GitHub sync continues automatically in Firefox profiles that already have a saved token. Its connection controls are available inside the dashboard Settings panel. Open Settings to add or replace the token, check the connection status, sync immediately, merge the latest remote data, or forget the saved token. The standalone GitHub Sync button is hidden. The shared dataset is stored in `latest-sync.json` in this public repository.

The token is never included in `latest-sync.json`. The sync file, saved drafts, and Git commit history are public because this repository is public.

Writing Pulse merges reviews, guides, drafts, and draft deletions when another browser has updated the shared file. If two browsers save at almost the same time, it retries against the latest GitHub version instead of leaving the extension blocked in a conflict state. Sync runs automatically in connected profiles. The Settings panel exposes the manual sync controls.

## Saved drafts

The Writing Den supports multiple drafts, a title, optional game association, and Draft, Ready to publish, or Published status. Drafts are included in GitHub sync and JSON backups.

## Install

Download the repository ZIP, extract it, then package the extension files themselves so `manifest.json` is at the ZIP root before uploading to Mozilla Developer Hub. For temporary testing, use **about:debugging → This Firefox → Load Temporary Add-on** and select the extracted `manifest.json`.

## Storage

Review data is no longer written to Firefox local storage by the dashboard. The GitHub token and temporary browser workflow state are stored locally. Without GitHub sync, use Export JSON and Import JSON to keep data between sessions.


## Search and written review scores

The review search filters as you type and when you press Enter. It searches game titles, Steam App IDs, review IDs and URLs, review text, and edition information.

Only numeric scores explicitly written in a Steam or Backloggd review count as review scores. Backloggd's star rating remains visible in its own column and is not substituted into the written-score comparison. Steam's Recommended / Not Recommended status also remains a separate platform recommendation.


Version 2.0.6 adds Steam award totals and averages, Steam-branded award sorting, compact award counters in quick views, a dashboard tab icon, and a more reliable SteamDB title fallback.


## v2.0.7
- Compact dashboard statistics and split Steam helpful votes from Backloggd likes into separate counters, for eight total cards.
- Re-check unresolved Steam App IDs on each refresh so cached titles cannot prevent another fallback attempt.
- Improve SteamDB title extraction using additional page selectors.


## v2.0.8
- Restore GitHub token and sync management inside Settings. The standalone GitHub Sync button remains hidden.
