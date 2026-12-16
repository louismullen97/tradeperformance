# Clips — plan v2 (build on dev-2027)

**The job.** A student watches coaching content: the Sunday market breakdown, the midweek review and trade recaps
(in a browser), Zoom webinars, and short videos in Discord. They cut the moments that matter into short clips,
tag them (FOMO, 2 Touch, ...) and build their own library. That library comes back on its own during weekly reviews.

**Three things only:** Clip (capture) → Page (the source, with notes) → Library (find by tag).
Tags are the one link, so nothing is ever linked by hand.

## 1. Capture: one button, one sheet
- **Clip button** in the top bar (shortcut **C**). Press it while watching, then press again or **Stop** to end.
  - It stops by itself at 2:00 (amber at 1:45). The tab title shows "● 0:42".
  - The browser's "Stop sharing" also ends it.
- **Save sheet** opens with the clip already playing. Every field is filled in; Enter saves.
  - **Title:** "Clip 3", editable.
  - **Tags:** recent tags first, then search; type to create a new one.
  - **Page:** defaults to the page you clipped into in the last 3 hours; otherwise "New page". A new page asks only:
    - its type: Sunday breakdown · Midweek review · Trade recap · Webinar · Discord video · Other (remembered);
    - its title, prefilled "<type> · <date>".
  - **Note:** optional, one line.
- No confirm dialogs. "Saved to Sunday breakdown · 14 Dec" comes with **Undo**.
- **Add a video instead.** Drop a file on the Clip button or on a page, or choose one on a phone.
  It goes to the same sheet, plus a trim bar (up to 2:00).

### Sound, by browser (stated once, in the first-time hint)
| Source | How |
|---|---|
| Chrome or Edge tab (breakdowns, recaps, web Zoom, web Discord) | Pick the tab and tick "Share tab audio". Full sound. |
| Safari | Picture only. The hint offers "Open in Chrome for sound" or **Add a video**. |
| Zoom app | Zoom's own Record (if the host allows), then Add a video; or join in the browser. |
| Discord short videos | Download, then Add a video (they're files already). |
| iPhone | The phone's own Screen Recording (it records the app's sound), then Add a video in Tradelens. |

## 2. Page: the source
- A Lab page (the existing pages table and BlockNote editor). Clips are blocks in it, in the order they were cut,
  with free notes around them. The page is the record of the webinar or video.
- **Clip block:** player, title, tag chips, timestamped notes. Typing a note stamps the time; clicking a stamp jumps there.
  Notes show as marks on the seek bar.
- The page header shows all its clips' tags as chips (worked out from the clips, not entered).

## 3. Library: Lab › Knowledge › Clips
- A search field plus one row of tag pills (most used first). Tap a tag to filter; tap two to narrow (AND).
- A grid of cards: thumbnail, title, length, tags, source page and date.
- Tap a card and it plays in a sheet with its notes, plus "Open page".
- Empty state: "Press C while watching to clip your first moment."

## 4. It comes back on its own
- **Weekly review:** each trade shows "Clips · 2 Touch (4)" for its setup, tags and mistakes. Tapping plays in the sheet.
- **Trading plan:** each setup shows its clips.
- **Log trade:** none. It stays fast.
- No analytics and no psychology from clips.

## Tags
One tag list shared with trades (setups, trade tags, mistakes such as FOMO). Clips and trades meet through it:
a trade tagged 2 Touch finds 2 Touch clips with no linking step.
`shortcut: match by tag name, add tag ids if renames become common`.

## Under the hood
- **Recording:** `getDisplayMedia` + `MediaRecorder` at 720p, 15 fps, about 550 kbps + 64 kbps audio,
  so 2:00 is about 9 MB (fits Discord's 10 MB free upload). MP4 where supported, otherwise WebM.
- **Storage:**
  - Video goes in R2 through the images table and route (video/mp4 or webm, 60 MB cap, streamed upload).
  - `GET /api/db/images/:id` answers **Range requests** (206), or Safari and iPhone won't play or seek.
  - `BlobStore.get` gets an optional range, in R2 and in FileBlobStore.
- **Clip data:** lives in the clip block's props `{mediaId, title, tags, notes:[{t,text}], duration, poster}`.
  The Library and the review find clips by scanning page docs on the client.
  `shortcut: client scan, add a clips index table past ~1,000 clips`.
- **Poster:** one frame grabbed in the browser at save and uploaded as an image (for cards).
- **Notion:** the page gets the line "▶ Clip · 2 Touch · 1:48 — open in Tradelens".

## Sharing (the coach asks for clips in Discord)
- **Download** on any clip: an MP4 of about 9 MB to post in Discord.
- **Share clip:** a link with `og:video`, so Discord shows a player.
- **Publish page:** live read like forecasts. It shows the clips and notes and turns off with one switch.
- One small line: "Share webinar clips where your coach allows it."

## Build order (today)
1. **P1 Capture**
   - Server: video upload, Range GET.
   - Client: recorder, Save sheet, Add a video (with trim), clip block with timestamped notes.
   - Tests: Range parsing, MIME pick, size and type checks, the page-default rule.
2. **P2 Library:** the Clips view with search, tag pills and the play sheet.
3. **P3 Comes back:** clips on trades in the weekly review, and on setups in the Trading plan.
4. **P4 Share:** Download, Share clip link with og:video, Publish page; the Notion line.
5. **Test:**
   - Chrome tab with sound;
   - Safari picture plus Add a video;
   - iPhone playback and Add a video.

   Live only when Louis says so.

## Not in v1
- "Clip the last 60 seconds" (a rolling buffer).
- A desktop helper for Zoom or Discord app sound.
- Pasting a Discord link to import it.
- Trimming after save.
