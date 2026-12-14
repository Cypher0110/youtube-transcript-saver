YOUTUBE TRANSCRIPT SAVER — Chrome extension
===========================================

INSTALL (one time, about 1 minute)
1. Unzip this folder somewhere permanent (e.g. Documents\yt-transcript).
2. Open Chrome and go to:  chrome://extensions
3. Turn ON "Developer mode" (top-right switch).
4. Click "Load unpacked" and select the unzipped "yt-transcript" folder.
5. Click the puzzle icon in the toolbar and pin "YouTube Transcript Saver".
   (Works in Edge and Brave too: edge://extensions / brave://extensions)

USE
- Click the icon (or press Alt+Shift+Y), paste a YouTube link, press Enter.
- Or type search words instead of a link (e.g. "andrew huberman sleep") and
  it will pick the top YouTube result.
- If you are already on a YouTube video, the link is filled in for you.
- Or right-click any YouTube link / video page -> "Save transcript of this video".

The file is saved to:  Downloads\YouTube Transcripts\<video title> - transcript.txt

WHAT'S IN THE FILE
- Title, channel, link, publish date, duration, views, category
- Quick stats: word count, reading time, speaking pace, top keywords, tags
- Chapters (from YouTube, or from timestamps in the description)
- Full video description (optional)
- The transcript as readable paragraphs with [mm:ss] timestamps, grouped
  under chapter headings. You can switch to line-by-line or no timestamps.

OPTIONS (click "Options" in the popup)
- Timestamps on/off, paragraphs vs line-by-line
- Stats and description on/off
- Preferred language (e.g. en, hi, es) and auto-translate if it's missing
- "Ask where to save each file"

HOW IT WORKS
It opens the video in a hidden, muted tab and tries four ways to get the
transcript: (1) the caption track, (2) YouTube's own transcript API,
(3) the player's caption request, (4) the "Show transcript" panel.
If all fail in the background, it shows the tab for a moment and tries again.
Videos with no captions at all can't be transcribed by this tool.

TROUBLESHOOTING
- "No captions": the uploader turned captions off and YouTube has none.
- Fails right after install: refresh any YouTube tabs that were already open.
- After editing files, click the reload icon on chrome://extensions.
