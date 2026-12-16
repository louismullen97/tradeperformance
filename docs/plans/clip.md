# Clip — plan (build on dev-2027 first)

Record up to 2 minutes of a webinar into a Lab page or lesson, take timestamped notes on it,
link it to lessons and trades, and share it with the trading community (the coach asks
members to clip and share webinar moments in Discord).

## Shape
A clip is a block in a Lab page or lesson, not a new kind of record. It reuses the pages table
(BlockNote doc), the images table and R2, and the Lessons tag that already links trades to lessons.

## Getting a clip in: two ways, one block
1. **Record in the browser.** A Clip button in the top bar (only where `getDisplayMedia` exists).
   - A pill shows the timer; it turns amber at 1:45 and stops at 2:00. The tab title shows "● 1:23".
     The browser's "Stop sharing" also ends the clip. A warning appears if you leave the page mid-recording.
   - Sound:
     - Chrome, Edge and Arc record a **tab's** sound ("Share tab audio").
     - On a Mac they don't reliably record an app window's sound (the Zoom or Discord apps).
     - Safari records no sound from a page at all.
     - So the hint before the picker says: *"For sound, open the webinar in a Chrome tab
       (app.zoom.us or discord.com/app) and pick that tab."*
2. **Drop in a recording.** Drag a video file onto the page or the block.
   - For Safari, the Zoom and Discord desktop apps, or a phone.
   - The file can come from Zoom's own Record, OBS, or the Mac's recorder.
   - A trim bar picks up to 2:00. Trimming happens in the browser before upload.

## Size: fits Discord's free upload limit
- Record at 720p, 15 fps, about 550 kbps video plus 64 kbps audio, so 2:00 is about 9 MB. That's under Discord's
  10 MB free limit, so a clip can be downloaded and posted straight into Discord. Charts and slides stay sharp at this rate.
- Use MP4 where the browser supports it (Safari, recent Chrome), otherwise WebM. Server cap: 60 MB, video/mp4 or video/webm only.
- Dropped-in files over 10 MB are re-encoded in the browser while trimming.
  `shortcut: browser re-encode is slow on long files, move to a server job if it hurts`.

## Server
- Extend `POST /api/db/images` to take video (stream to R2, don't buffer it in memory) and record its duration.
- `GET /api/db/images/:id` must answer **Range requests** (206), or Safari and iPhone won't play or seek.
  `BlobStore.get` gains an optional range; this needs to be done for both R2 and FileBlobStore.
- Per-user folder in R2, as images are now.

## Notes and links
- Notes sit beside the player. Typing a note stamps the current time; clicking a stamp jumps the video.
  Notes show as marks on the seek bar. They're stored in the clip block's props: `[{t, text}]`.
- **Make lesson** on a note creates a lesson at the Note stage that remembers the clip and the second.
  Opening the lesson plays from there.
- **Trades:** they link to lessons as now (Lessons tag). The trade detail shows a thumbnail of the
  lesson's clip, and clicking it plays that moment.
- **Setup and tags** on a clip use the same TagPicker, suggested from the setup. "Clips for V-Shape" shows in the Trading plan.
- Clips never feed analytics or psychology.

## Sharing
- **Publish page** reuses ShareButton.
  - A live read, as forecasts are: `page-share:<token>` stores the pageId and user.
  - The public page shows the title, the clip, the timestamped notes (clickable) and the rest of the page.
  - Turning it off kills the link and the video with it.
  - Video is served only through that token, and only for clips on that page, with Range support.
  - Add `og:video` meta so a link pasted in Discord shows a playable preview.
- **Share clip** gives one clip its own link, plus **Download MP4** for posting straight into Discord.
- "Include clips" in the Publish menu is **on** by default, since clips are made to be shared.
  The menu adds the line "Share webinar clips where your coach allows it".

## Notion
The Notion page gets a line: "▶ Clip 1:48 — open in Tradelens". The video file isn't copied to Notion.

## Build order
1. **Session 1: record, drop and play**
   - Server: video upload (streamed), Range GET.
   - Client: recorder with bitrate cap, pill, 2:00 stop, Stop-sharing handling; drop-in file with trim.
   - The clip block with replay.
   - Tests: range parsing, MIME choice, size and type checks.
2. **Session 2: notes, links and sharing**
   - Timestamped notes, seek marks, Make lesson.
   - Setup and tags on a clip; the trade thumbnail.
   - Publish page, Share clip, Download MP4, og:video; the Notion line.
3. **Test** on the 2027 site in Safari (drop-in), in Chrome (tab plus sound), and on an iPhone (playback).
   It only goes live once Louis says so.

## Open decisions
- Microphone: off by default, with an option to add your own voice-over?
- Is the 2:00 cap fixed, or a setting?
- Later: "Clip the last 60 seconds" (a rolling buffer). It's the most useful for webinars, but harder to build.
- Later: a small desktop helper app to record Zoom or Discord app sound on a Mac. It's big; only worth it if the drop-in route proves too clunky.
