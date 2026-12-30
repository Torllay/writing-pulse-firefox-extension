# Writing Pulse (Firefox Extension v2.0.1)

Writing Pulse combines your Steam and Backloggd reviews, tracks engagement and guide statistics, compares review wording, and provides a Steam BBCode writing playground with saved drafts. Review search covers game titles, App IDs, review URLs and IDs, review text, and edition names. Numeric review scores are counted only when explicitly written in the review text. Backloggd star ratings and Steam recommendation status remain separate platform ratings. When Steam's own endpoints cannot resolve an App ID, it also checks SteamDB's direct App ID page, which helps identify demos and other non-standard entries.

## GitHub sync

GitHub sync is optional. Without a token, use the extension with JSON import/export. With a token, the extension stores the shared dataset in `latest-sync.json` in this repository.

1. Create a fine-grained Personal Access Token for this repository.
2. Grant **Contents: Read and write** permission.
3. In Writing Pulse, open **Settings**, enter the token under **GitHub data sync**, then select **Connect and sync**.
4. Repeat on each Firefox installation.

The token is stored only in that Firefox installation's extension storage. It is not written to `latest-sync.json`. The sync file itself is public because this repository is public, including saved drafts and Git history.

Steam title resolution checks Steam Store API and Steam Community first, then uses the matching SteamDB App ID page as a final fallback. For example, App ID 3351700 resolves to The First Berserker: Khazan Demo. The extension checks the GitHub file SHA before uploading. If another browser has changed the file since this browser last loaded it, Writing Pulse stops rather than silently overwriting the remote version. Use **Reload remote data** after exporting any local changes you want to preserve.

## Saved drafts

The Review playground supports multiple drafts, a title, optional game association, and Draft, Ready to publish, or Published status. Drafts are included in GitHub sync and JSON backups.

## Install

Download the repository ZIP, extract it, then package the extension files themselves so `manifest.json` is at the ZIP root before uploading to Mozilla Developer Hub. For temporary testing, use **about:debugging → This Firefox → Load Temporary Add-on** and select the extracted `manifest.json`.

## Storage

Review data is no longer written to Firefox local storage by the dashboard. The GitHub token and temporary browser workflow state are stored locally. Without GitHub sync, use Export JSON and Import JSON to keep data between sessions.


## Search and written review scores

The review search filters as you type and when you press Enter. It searches game titles, Steam App IDs, review IDs and URLs, review text, and edition information.

Only numeric scores explicitly written in a Steam or Backloggd review count as review scores. Backloggd's star rating remains visible in its own column and is not substituted into the written-score comparison. Steam's Recommended / Not Recommended status also remains a separate platform recommendation.
