# Knowledge clips: plan v3 (build on dev-2027)

**Capture what you learn. Remember what matters. Apply it to your trading.**

Students watch the Sunday breakdown, the midweek review and trade recaps in a browser, Zoom webinars, and Discord
videos. They save short clips and tag them, and the clips come back when reviewing trades and setups.

## Principles
1. Capture without interruption: never pull the student away from the webinar.
2. Organisation happens on its own: shared tags, remembered source. No second database to maintain.
3. Knowledge resurfaces at the right moment: in the Trading plan and the weekly review, only when relevant.

## Capture: a watching session (Chrome and Edge)
1. Press **C** or **Clip** in Tradelens. The browser's picker opens **once**: pick the webinar tab and tick "Share tab audio".
2. A small floating **Clip** button stays on top of the webinar (Document Picture-in-Picture).
   No switching back to Tradelens.
3. Tap **Clip** to start and tap again to stop. It stops by itself at 2:00 (amber at 1:45).
   The clip **saves straight away**, with no form; the button shows "3 saved". Repeat as often as you like:
   no new picker, because the shared tab stays open for the session.
4. **End** (or close the tab) brings up **"3 clips from Sunday breakdown"**: one row per clip with a looping
   preview, a title you can edit in place, tag suggestions, and "Why is this worth remembering?". Done or Later.
   Tagging happens once, at the end, when attention is free.
- **Source:** asked once per session as one chip with suggestions (Sunday breakdown · Midweek review ·
  Trade recap · Webinar · Discord). It defaults to the last one used and is never required.
  The browser can't read the shared tab's address, so detecting it automatically isn't possible.
- **Never lose a clip:** each clip is kept in the browser (IndexedDB) until its upload succeeds, then retried.
- **Without PiP or sound (Safari):** the session runs with the controls in the Tradelens tab, picture only,
  and a one-time hint: "For sound, use Chrome or Edge, or add a video."
- **Add a video:** drop a file or choose one on a phone (Zoom recordings, Discord downloads, iPhone screen recordings).
  It goes straight to the same review sheet, with a trim bar if it's longer than 2:00.

## Knowledge (Lab › Knowledge, which already exists)
- **One list** of the existing written lessons and the new clips, newest first. "Written knowledge" is there from day one.
- One search field (searches title, note, source and tags) and one row of tag pills, most used first.
  **One tag at a time**, so filtering can never end empty by accident; search narrows further.
  An "Untagged" pill appears only when some clips have no tags.
- A card shows: poster, title, source · date, tags, length.
- Opening a clip shows the video, title, tags, note, source, Download, Edit and Delete. That's all.

## Resurfacing
- **Trading plan › setup:** "Related knowledge · 12" with the top 2 and "View all".
- **Weekly review › each trade:** a collapsed row "Related lessons · 4", only when something matches.
  Ranking: setup match, then mistake match (e.g. FOMO), then other tags. Nothing appears on weak matches.
- **Log trade:** nothing. It stays fast.
- Clips never feed analytics or psychology.

## Data
- New table **`clips`**, with the same columns as the other synced tables (id, user_id, version, seq, created_at,
  updated_at, deleted_at) plus:
  - `media_id` (images row; R2), `poster_id`, `duration`;
  - `title`, `note`, `tags` (JSON of names), `source` (`{label, day}`), `page_id` (optional);
  - `kind` ('video' for now; 'image' later).
- It's added to TABLES so it syncs like the rest; media stays in R2 through the images table.
- **Tags:** trades store tag *names* (Notion multi-select), and no tag IDs exist anywhere in Tradelens.
  Clips use the same names, so they match trades. When a tag is renamed, clips are renamed with it.
  `shortcut: names, not ids, move both trades and clips to a tag registry if renames get frequent`.
- **Media:**
  - Upload accepts video/mp4 or webm up to 60 MB, streamed to R2.
  - GET answers **Range** requests, or Safari and iPhone won't play or seek.
  - `BlobStore.get` takes an optional range.
- **Recording:** 720p, 15 fps, about 550 kbps + 64 kbps audio, so 2:00 is about 9 MB.
  That's under Discord's 10 MB, so Download can be posted straight into Discord.

## Build today
1. **Capture:** server video and Range; `clips` table and sync; the session recorder with PiP pill and
   auto-save; IndexedDB retry; Add a video; the end-of-session tagging sheet.
2. **Knowledge:** the merged list, search, tag pills, player sheet, edit, delete, download.
3. **Resurfacing:** Trading plan setup and weekly review (collapsed, ranked).
4. **Test:**
   - Chrome: tab sound, PiP, three clips in one session, an upload that fails and then retries.
   - Safari: picture only, plus Add a video.
   - iPhone: playback and Add a video.

   Then Louis tests on the 2027 site. Live only on his say-so.

## Deferred
- Timestamped notes; clips inside Pages ("Add to page").
- Share links and publishing. (Download covers Discord for now.)
- Collections, favourites, stats, AI summaries.
- "Clip the last 60 seconds" (easier later, since the session stream is already open).
