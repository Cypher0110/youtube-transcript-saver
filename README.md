# YouTube Transcript Saver

A Chrome extension: paste a YouTube link (or just search words) and get a clean, formatted transcript saved as a `.txt` file ready for Notepad.

## Features
- Paste a link (`watch`, `youtu.be`, `shorts`, `live`) **or** type a search — it picks the top result
- Saves to `Downloads/YouTube Transcripts/<title> - transcript.txt`
- Header with title, channel, link, publish date, duration, views, category, languages
- Quick stats: word count, reading time, speaking pace, top keywords, tags
- Chapters (from YouTube or description timestamps), transcript grouped under them
- Readable paragraphs with `[mm:ss]` timestamps, or line-by-line mode
- Preferred language + optional auto-translate
- Right-click menu on any YouTube link, shortcut `Alt+Shift+Y`, copy to clipboard
- 4 fallback methods (caption track → transcript API → player captions → transcript panel)

## Install
1. Download or clone this repo.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select this folder.
4. Pin the extension and click it.

Works in Chrome, Edge and Brave. Videos with no captions at all can't be transcribed.

## Files
| File | Purpose |
|---|---|
| `manifest.json` | Extension config (Manifest V3) |
| `popup.html/css/js` | The popup UI |
| `background.js` | Opens the video, runs extraction, downloads the file |
| `extractor.js` | Code injected into YouTube to read metadata and transcript |
| `formatter.js` | Builds the formatted Notepad text |
