// formatter.js — turns raw transcript data into a clean, Notepad-friendly text file.
// Loaded by background.js via importScripts (also testable in Node).

(function (root) {
  const WRAP = 92;

  const STOPWORDS = new Set((
    "a about above after again against all also am an and any are aren't as at be because been before being below " +
    "between both but by can can't cannot could couldn't did didn't do does doesn't doing don't down during each few " +
    "for from further get got gonna gotta had hadn't has hasn't have haven't having he he'd he'll he's her here here's hers " +
    "herself him himself his how how's i i'd i'll i'm i've if in into is isn't it it's its itself just know kind let's like " +
    "lot me more most mustn't my myself no nor not now of off oh ok okay on once one only or other ought our ours ourselves " +
    "out over own really right same say said see shan't she she'd she'll she's should shouldn't so some something such " +
    "than that that's the their theirs them themselves then there there's these they they'd they'll they're they've thing " +
    "things think this those through to too um uh under until up us very want was wasn't we we'd we'll we're we've well " +
    "were weren't what what's when when's where where's which while who who's whom why why's will with won't would " +
    "wouldn't yeah yes you you'd you'll you're you've your yours yourself yourselves going go actually maybe even way " +
    "back much many make makes made also still need us mean means because cause gonna wanna really very good great"
  ).split(/\s+/));

  function pad(n) { return String(n).padStart(2, "0"); }

  function fmtTime(sec, longForm) {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return longForm || h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }

  function fmtDuration(sec) {
    sec = Math.floor(sec || 0);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const parts = [];
    if (h) parts.push(`${h}h`);
    if (h || m) parts.push(`${m}m`);
    parts.push(`${s}s`);
    return `${parts.join(" ")}  (${fmtTime(sec)})`;
  }

  function fmtNumber(n) {
    if (n === null || n === undefined || isNaN(n)) return "";
    return Number(n).toLocaleString("en-US");
  }

  function fmtDate(d) {
    if (!d) return "";
    const dt = new Date(d);
    if (isNaN(dt)) return String(d);
    return dt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  }

  function decodeEntities(s) {
    return String(s)
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
      .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
      .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&");
  }

  function cleanText(s) {
    return decodeEntities(s).replace(/<[^>]+>/g, "").replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  }

  // Word-wrap a block of text; first line gets `prefix`, later lines get same-width indent.
  function wrap(text, prefix = "", width = WRAP) {
    const indent = " ".repeat(prefix.length);
    const words = text.split(/\s+/).filter(Boolean);
    const lines = [];
    let line = prefix;
    let lineHasWord = false;
    for (const w of words) {
      if (lineHasWord && line.length + 1 + w.length > width) {
        lines.push(line);
        line = indent + w;
      } else {
        line += (lineHasWord ? " " : "") + w;
      }
      lineHasWord = true;
    }
    if (lineHasWord || prefix) lines.push(line);
    return lines.join("\n");
  }

  function prepareSegments(raw) {
    const out = [];
    for (const s of raw || []) {
      const text = cleanText(s.text || "");
      if (!text) continue;
      const prev = out[out.length - 1];
      if (prev && prev.text === text && Math.abs(prev.start - s.start) < 2) continue; // rolling duplicates
      out.push({ start: +s.start || 0, dur: +s.dur || 0, text });
    }
    out.sort((a, b) => a.start - b.start);
    return out;
  }

  function buildParagraphs(segs, chapters) {
    const bounds = (chapters || []).map(c => c.start).filter(t => t > 0);
    const paras = [];
    let cur = null;
    const flush = () => { if (cur && cur.parts.length) paras.push({ start: cur.start, text: cur.parts.join(" ") }); cur = null; };
    for (const s of segs) {
      if (cur) {
        const elapsed = s.start - cur.start;
        const lastText = cur.parts[cur.parts.length - 1];
        const endsSentence = /[.?!…]["')\]]?$/.test(lastText);
        const crossesChapter = bounds.some(b => b > cur.start && s.start >= b);
        if (crossesChapter || (elapsed >= 25 && endsSentence) || elapsed >= 45) flush();
      }
      if (!cur) cur = { start: s.start, parts: [] };
      cur.parts.push(s.text);
    }
    flush();
    // Capitalize the first letter of each paragraph (auto captions are often lowercase).
    for (const p of paras) p.text = p.text.charAt(0).toUpperCase() + p.text.slice(1);
    return paras;
  }

  function topKeywords(text, n = 12) {
    const counts = new Map();
    const words = text.toLowerCase().replace(/\[[^\]]*\]/g, " ").match(/[a-z][a-z'’-]{2,}/g) || [];
    for (let w of words) {
      w = w.replace(/[’]/g, "'").replace(/^'+|'+$/g, "");
      if (w.length < 3 || STOPWORDS.has(w)) continue;
      counts.set(w, (counts.get(w) || 0) + 1);
    }
    return [...counts.entries()].filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1]).slice(0, n);
  }

  function rule(char = "─", width = WRAP) { return char.repeat(width); }
  function section(title) { return `\n${rule("─")}\n  ${title}\n${rule("─")}`; }

  function buildTranscriptText(data, opts = {}) {
    const o = Object.assign({ timestamps: true, layout: "paragraphs", includeDescription: true, includeStats: true }, opts);
    const segs = prepareSegments(data.segments);
    const chapters = (data.chapters || []).slice().sort((a, b) => a.start - b.start);
    const duration = data.lengthSeconds || (segs.length ? segs[segs.length - 1].start + segs[segs.length - 1].dur : 0);
    const longForm = duration >= 3600;
    const url = `https://www.youtube.com/watch?v=${data.videoId}`;
    const fullText = segs.map(s => s.text).join(" ");
    const wordCount = (fullText.match(/\S+/g) || []).length;

    const L = [];
    L.push(rule("═"));
    L.push(wrap(data.title || "Untitled video", "  "));
    L.push(rule("═"));
    const field = (k, v) => { if (v !== undefined && v !== null && String(v).trim() !== "") L.push(wrap(String(v), `  ${(k + ":").padEnd(14)}`)); };
    field("Channel", data.channel);
    field("Channel URL", data.channelUrl);
    field("Video URL", url);
    field("Published", fmtDate(data.publishDate || data.uploadDate));
    field("Duration", duration ? fmtDuration(duration) : "");
    field("Views", fmtNumber(data.viewCount));
    field("Category", data.category);
    field("Transcript", data.trackLabel ? `${data.trackLabel}${data.translatedTo ? ` (translated to ${data.translatedTo})` : ""}` : "");
    if (data.availableTracks && data.availableTracks.length > 1) field("Other langs", data.availableTracks.join(", "));
    field("Saved on", new Date().toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" }));

    if (o.includeStats) {
      L.push(section("QUICK STATS"));
      const mins = duration / 60;
      L.push(`  Words in transcript : ${fmtNumber(wordCount)}`);
      L.push(`  Reading time        : ~${Math.max(1, Math.round(wordCount / 238))} min`);
      if (mins > 0.2) L.push(`  Speaking pace       : ~${Math.round(wordCount / mins)} words per minute`);
      if (chapters.length) L.push(`  Chapters            : ${chapters.length}`);
      const kw = topKeywords(fullText);
      if (kw.length) L.push(wrap(kw.map(([w, c]) => `${w} (${c})`).join(", "), "  Top keywords        : "));
      if (data.keywords && data.keywords.length) L.push(wrap(data.keywords.slice(0, 15).join(", "), "  Video tags          : "));
    }

    if (chapters.length) {
      L.push(section("CHAPTERS"));
      for (const c of chapters) L.push(wrap(c.title, `  ${fmtTime(c.start, longForm).padStart(longForm ? 8 : 5)}   `));
    }

    if (o.includeDescription && data.description && data.description.trim()) {
      L.push(section("VIDEO DESCRIPTION"));
      for (const line of data.description.replace(/\r/g, "").split("\n")) L.push(line.trim() ? wrap(line, "  ") : "");
    }

    L.push(section("TRANSCRIPT"));
    L.push("");

    const stamp = t => (o.timestamps ? `[${fmtTime(t, longForm)}]  ` : "");
    let chapterIdx = -1;
    const chapterHeader = t => {
      if (!chapters.length) return;
      while (chapterIdx + 1 < chapters.length && chapters[chapterIdx + 1].start <= t + 0.5) {
        chapterIdx++;
        const c = chapters[chapterIdx];
        if (L[L.length - 1] !== "") L.push("");
        L.push(`  ▌ ${c.title.toUpperCase()}  (${fmtTime(c.start, longForm)})`);
        L.push("");
      }
    };

    if (o.layout === "lines") {
      for (const s of segs) {
        chapterHeader(s.start);
        L.push(wrap(s.text, "  " + stamp(s.start)));
      }
    } else {
      for (const p of buildParagraphs(segs, chapters)) {
        chapterHeader(p.start);
        L.push(wrap(p.text, "  " + stamp(p.start)));
        L.push("");
      }
    }

    L.push("");
    L.push(rule("═"));
    L.push("  End of transcript — saved with YouTube Transcript Saver");
    L.push(rule("═"));

    // CRLF line endings + BOM so classic Windows Notepad shows it perfectly.
    return "﻿" + L.join("\n").replace(/\n/g, "\r\n") + "\r\n";
  }

  function makeFilename(title, videoId) {
    let base = String(title || videoId || "transcript")
      .replace(/[\\/:*?"<>|#%&{}$!'`@+=~^]/g, " ")
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .replace(/\s+/g, " ").trim().slice(0, 90).replace(/[. ]+$/, "");
    if (!base) base = "transcript";
    return `YouTube Transcripts/${base} - transcript.txt`;
  }

  function parseVideoId(input) {
    const s = String(input || "").trim();
    if (/^[\w-]{11}$/.test(s) && /[\d_-]/.test(s)) return s;
    let u;
    try { u = new URL(/^https?:\/\//i.test(s) ? s : "https://" + s); } catch (e) { return null; }
    if (!u.hostname.includes(".")) return null;
    const host = u.hostname.replace(/^(www|m|music)\./, "");
    if (host === "youtu.be") {
      const m = u.pathname.match(/^\/([\w-]{11})/);
      return m ? m[1] : null;
    }
    if (host === "youtube.com" || host === "youtube-nocookie.com") {
      const v = u.searchParams.get("v");
      if (v && /^[\w-]{11}/.test(v)) return v.slice(0, 11);
      const m = u.pathname.match(/\/(?:shorts|embed|live|v|e)\/([\w-]{11})/);
      if (m) return m[1];
    }
    return null;
  }

  const api = { buildTranscriptText, makeFilename, parseVideoId, fmtTime, prepareSegments, buildParagraphs, topKeywords, cleanText };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  Object.assign(root, api);
})(typeof self !== "undefined" ? self : globalThis);
