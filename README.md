# Writing Pulse (Firefox Extension v2.0.5)

Writing Pulse combines your Steam and Backloggd reviews, tracks engagement, Steam review awards and guide statistics, compares review wording, and provides the Writing Den, a Steam BBCode editor with saved drafts. Review search covers game titles, App IDs, review URLs and IDs, review text, and edition names. Numeric review scores are counted only when explicitly written in the review text. Backloggd star ratings and Steam recommendation status remain separate platform ratings. When Steam's own endpoints cannot resolve an App ID, it also checks SteamDB's direct App ID page, which helps identify demos and other non-standard entries.

## GitHub sync

GitHub sync is optional. Without a token, use JSON import/export. With a token, the shared dataset is stored in `latest-sync.json` in this public repository.

1. Create a fine-grained Personal Access Token restricted to `Torllay/writing-pulse-firefox-extension`.
2. Grant **Contents: Read and write** permission.
3. GitHub sync remains automatic in Firefox profiles that already have a saved token. Its controls are hidden from the dashboard.
4. Paste the token and select **Save token and connect**. The token is saved only in that Firefox profile.
5. Repeat once in each Firefox profile or browser.

The token is never included in `latest-sync.json`. The sync file, saved drafts, and Git commit history are public because this repository is public.

Writing Pulse merges reviews, guides, drafts, and draft deletions when another browser has updated the shared file. If two browsers save at almost the same time, it retries against the latest GitHub version instead of leaving the extension blocked in a conflict state. Use **Sync now** to trigger a manual sync. **Merge latest remote data** also preserves local additions while bringing in remote changes.

## Saved drafts

The Writing Den supports multiple drafts, a title, optional game association, and Draft, Ready to publish, or Published status. Drafts are included in GitHub sync and JSON backups.

## Install

Download the repository ZIP, extract it, then package the extension files themselves so `manifest.json` is at the ZIP root before uploading to Mozilla Developer Hub. For temporary testing, use **about:debugging → This Firefox → Load Temporary Add-on** and select the extracted `manifest.json`.

## Storage

Review data is no longer written to Firefox local storage by the dashboard. The GitHub token and temporary browser workflow state are stored locally. Without GitHub sync, use Export JSON and Import JSON to keep data between sessions.


## Search and written review scores

The review search filters as you type and when you press Enter. It searches game titles, Steam App IDs, review IDs and URLs, review text, and edition information.

Only numeric scores explicitly written in a Steam or Backloggd review count as review scores. Backloggd's star rating remains visible in its own column and is not substituted into the written-score comparison. Steam's Recommended / Not Recommended status also remains a separate platform recommendation.
