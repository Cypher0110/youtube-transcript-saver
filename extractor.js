// extractor.js — functions injected into YouTube pages (MAIN world).
// They must be fully self-contained: no references to anything outside the function body.

/* eslint-disable no-unused-vars */

// Runs on a YouTube search results page; returns the first real video.
async function ytFindFirstResult() {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const findFirst = (obj, key, depth = 0) => {
    if (!obj || typeof obj !== "object" || depth > 40) return null;
    if (Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
    for (const k in obj) { const r = findFirst(obj[k], key, depth + 1); if (r) return r; }
    return null;
  };
  for (let i = 0; i < 60; i++) {
    try {
      const vr = findFirst(window.ytInitialData, "videoRenderer");
      if (vr && vr.videoId) {
        const title = vr.title?.runs?.map(r => r.text).join("") || vr.title?.simpleText || "";
        return { videoId: vr.videoId, title };
      }
    } catch (e) {}
    const a = document.querySelector('ytd-video-renderer a#video-title[href*="watch?v="]');
    if (a) {
      try { return { videoId: new URL(a.href).searchParams.get("v"), title: a.textContent.trim() }; } catch (e) {}
    }
    await sleep(250);
  }
  return null;
}

// Runs on a watch page. Returns metadata + transcript segments.
async function ytExtractTranscript(videoId, opts) {
  opts = opts || {};
  const phase = opts.phase || "background";
  const lang = String(opts.lang || "en").toLowerCase().split("-")[0];
  const log = [];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const waitFor = async (fn, timeout = 10000, step = 250) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      try { const v = await fn(); if (v) return v; } catch (e) {}
      await sleep(step);
    }
    return null;
  };
  const findFirst = (obj, key, depth = 0) => {
    if (!obj || typeof obj !== "object" || depth > 60) return null;
    if (Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
    for (const k in obj) { const r = findFirst(obj[k], key, depth + 1); if (r) return r; }
    return null;
  };
  const findAll = (obj, key, out = [], depth = 0) => {
    if (!obj || typeof obj !== "object" || depth > 60) return out;
    if (Object.prototype.hasOwnProperty.call(obj, key)) out.push(obj[key]);
    for (const k in obj) findAll(obj[k], key, out, depth + 1);
    return out;
  };
  const extractJson = (html, name) => {
    const m = new RegExp(name + "\\s*=\\s*\\{").exec(html);
    if (!m) return null;
    const i = m.index + m[0].length - 1;
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < html.length; j++) {
      const c = html[j];
      if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === "{") depth++;
      else if (c === "}") { depth--; if (depth === 0) { try { return JSON.parse(html.slice(i, j + 1)); } catch (e) { return null; } } }
    }
    return null;
  };
  const decode = s => String(s)
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  const tsToSec = ts => ts.split(":").map(Number).reduce((a, b) => a * 60 + b, 0);
  const textOf = t => (t ? t.simpleText || (t.runs || []).map(r => r.text).join("") : "");

  // ---------- 1. Video data ----------
  let pr = await waitFor(() => {
    const p = document.getElementById("movie_player");
    const r = p && p.getPlayerResponse && p.getPlayerResponse();
    if (r && r.videoDetails && r.videoDetails.videoId === videoId) return r;
    const w = window.ytInitialPlayerResponse;
    if (w && w.videoDetails && w.videoDetails.videoId === videoId) return w;
    return null;
  }, 12000);
  let initialData = null;
  try {
    const d = window.ytInitialData;
    if (d && d.currentVideoEndpoint && d.currentVideoEndpoint.watchEndpoint &&
        d.currentVideoEndpoint.watchEndpoint.videoId === videoId) initialData = d;
  } catch (e) {}
  if (!pr || !initialData) {
    try {
      const html = await (await fetch(`/watch?v=${videoId}`, { credentials: "include" })).text();
      if (!pr) pr = extractJson(html, "ytInitialPlayerResponse");
      if (!initialData) initialData = extractJson(html, "ytInitialData");
    } catch (e) { log.push("watch-html: " + e.message); }
  }
  if (!pr || !pr.videoDetails) {
    const reason = pr && pr.playabilityStatus && pr.playabilityStatus.reason;
    return { error: "Could not load this video's data." + (reason ? " YouTube says: " + reason : " Check the link and that the video is public.") };
  }

  const vd = pr.videoDetails || {};
  const mf = (pr.microformat && pr.microformat.playerMicroformatRenderer) || {};

  // Chapters: from the player bar data, else from timestamps in the description.
  let chapters = [];
  try {
    chapters = findAll(initialData, "chapterRenderer").map(c => ({
      title: textOf(c.title), start: (c.timeRangeStartMillis || 0) / 1000
    })).filter(c => c.title);
    if (!chapters.length) {
      chapters = findAll(initialData, "macroMarkersListItemRenderer").map(c => ({
        title: textOf(c.title), start: (c.onTap && c.onTap.watchEndpoint && c.onTap.watchEndpoint.startTimeSeconds) || 0
      })).filter(c => c.title);
    }
  } catch (e) {}
  if (!chapters.length && vd.shortDescription) {
    const re = /^\s*[\-•*▶►]?\s*\(?((?:\d{1,2}:)?\d{1,2}:\d{2})\)?\s*[-–—:|)]?\s*(.+)$/;
    const found = vd.shortDescription.split("\n").map(l => l.match(re)).filter(Boolean)
      .map(m => ({ start: tsToSec(m[1]), title: m[2].trim() }));
    if (found.length >= 2 && found[0].start === 0) chapters = found;
  }
  const seen = new Set();
  chapters = chapters.filter(c => { const k = c.start + "|" + c.title; if (seen.has(k)) return false; seen.add(k); return true; });

  // ---------- 2. Caption tracks ----------
  const tracks = (pr.captions && pr.captions.playerCaptionsTracklistRenderer &&
                  pr.captions.playerCaptionsTracklistRenderer.captionTracks) || [];
  const nameOf = t => (textOf(t.name) || t.languageCode || "Unknown") + (t.kind === "asr" && !/auto/i.test(textOf(t.name)) ? " (auto-generated)" : "");
  const isLang = t => String(t.languageCode || "").toLowerCase().split("-")[0] === lang;
  const track = tracks.find(t => isLang(t) && t.kind !== "asr") || tracks.find(isLang) ||
                tracks.find(t => t.kind !== "asr") || tracks[0] || null;
  const translate = !!(track && !isLang(track) && opts.translate && track.isTranslatable);

  const parseJson3 = j => (j.events || []).filter(e => e.segs).map(e => ({
    start: (e.tStartMs || 0) / 1000, dur: (e.dDurationMs || 0) / 1000,
    text: e.segs.map(s => s.utf8 || "").join("")
  })).filter(s => s.text.trim());
  const parseXmlText = xml => {
    const out = [];
    let m;
    const re1 = /<text[^>]*\bstart="([\d.]+)"(?:[^>]*\bdur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g;
    while ((m = re1.exec(xml))) out.push({ start: +m[1], dur: +(m[2] || 0), text: decode(decode(m[3]).replace(/<[^>]+>/g, "")) });
    if (out.length) return out;
    const re2 = /<p[^>]*\bt="(\d+)"(?:[^>]*\bd="(\d+)")?[^>]*>([\s\S]*?)<\/p>/g;
    while ((m = re2.exec(xml))) out.push({ start: +m[1] / 1000, dur: +(m[2] || 0) / 1000, text: decode(m[3].replace(/<[^>]+>/g, "")) });
    return out.filter(s => s.text.trim());
  };
  const fetchCaptionUrl = async (rawUrl, setTlang) => {
    const u = new URL(rawUrl, location.origin);
    u.searchParams.set("fmt", "json3");
    if (setTlang) u.searchParams.set("tlang", lang); else if (!opts.keepTlang) u.searchParams.delete("tlang");
    const r = await fetch(u.toString(), { credentials: "include" });
    const t = (await r.text()).trim();
    if (!t) return [];
    if (t.startsWith("{")) return parseJson3(JSON.parse(t));
    return parseXmlText(t);
  };

  // Method A — caption track URL straight from the player data.
  const viaCaptionTrack = () => fetchCaptionUrl(track.baseUrl, translate);

  // Method B — YouTube's own "Show transcript" API.
  const viaTranscriptApi = async () => {
    const ep = findFirst(initialData, "getTranscriptEndpoint");
    const cfg = window.ytcfg;
    if (!ep || !ep.params || !cfg || !cfg.get) return [];
    const ctx = cfg.get("INNERTUBE_CONTEXT");
    if (!ctx) return [];
    const key = cfg.get("INNERTUBE_API_KEY");
    const r = await fetch(`/youtubei/v1/get_transcript?prettyPrint=false${key ? "&key=" + key : ""}`, {
      method: "POST", credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-Youtube-Client-Name": String(cfg.get("INNERTUBE_CONTEXT_CLIENT_NAME") || 1),
        "X-Youtube-Client-Version": String(cfg.get("INNERTUBE_CONTEXT_CLIENT_VERSION") || (ctx.client && ctx.client.clientVersion) || "")
      },
      body: JSON.stringify({ context: ctx, params: ep.params })
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    return findAll(j, "transcriptSegmentRenderer").map(s => ({
      start: (+s.startMs || 0) / 1000,
      dur: ((+s.endMs || 0) - (+s.startMs || 0)) / 1000,
      text: textOf(s.snippet)
    })).filter(s => s.text.trim());
  };

  // Method C — let the player request captions itself, then reuse its signed URL.
  const viaPlayerCaptions = async wait => {
    const p = document.getElementById("movie_player");
    if (!p) return [];
    const findUrl = () => performance.getEntriesByType("resource").map(e => e.name).reverse()
      .find(n => n.includes("/api/timedtext") && n.includes("v=" + videoId));
    let url = findUrl();
    if (!url) {
      let wasMuted = true, wasPlaying = false, ccWasOff = true;
      try { wasMuted = p.isMuted(); } catch (e) {}
      try { wasPlaying = p.getPlayerState() === 1; } catch (e) {}
      try { const o = p.getOption("captions", "track"); ccWasOff = !o || !o.languageCode; } catch (e) {}
      try { p.mute(); } catch (e) {}
      try { p.loadModule("captions"); } catch (e) {}
      try { if (track) p.setOption("captions", "track", { languageCode: track.languageCode }); } catch (e) {}
      try { p.toggleSubtitlesOn && p.toggleSubtitlesOn(); } catch (e) {}
      try { if (!wasPlaying) p.playVideo(); } catch (e) {}
      url = await waitFor(findUrl, wait, 300);
      try { if (!wasPlaying) p.pauseVideo(); } catch (e) {}
      try { if (!wasMuted) p.unMute(); } catch (e) {}
      try { if (ccWasOff) p.unloadModule("captions"); } catch (e) {}
    }
    if (!url) return [];
    return fetchCaptionUrl(url, translate);
  };

  // Method D — open the transcript panel on the page and read it.
  const viaPanel = async wait => {
    const segSel = "ytd-transcript-segment-renderer, transcript-segment-view-model";
    if (!document.querySelector(segSel)) {
      const expand = document.querySelector("ytd-watch-metadata #description-inline-expander #expand, ytd-text-inline-expander #expand");
      if (expand) { expand.click(); await sleep(600); }
      const btn = document.querySelector("ytd-video-description-transcript-section-renderer button") ||
        [...document.querySelectorAll("button, tp-yt-paper-button")].find(b =>
          /show transcript|transcript/i.test((b.getAttribute("aria-label") || "") + " " + (b.textContent || "")));
      if (!btn) { log.push("panel: no transcript button"); return []; }
      btn.click();
    }
    const ok = await waitFor(() => document.querySelectorAll(segSel).length > 0, wait, 300);
    if (!ok) return [];
    await sleep(900);
    const out = [];
    document.querySelectorAll(segSel).forEach(el => {
      const lines = String(el.innerText || el.textContent || "").split("\n").map(s => s.trim()).filter(Boolean);
      const tsIdx = lines.findIndex(l => /^\d{1,2}(:\d{2}){1,2}$/.test(l));
      if (tsIdx < 0) return;
      const text = lines.filter((l, i) => i !== tsIdx &&
        !/^(\d+\s+(hours?|minutes?|seconds?),?\s*)+$/i.test(l)).join(" ");
      if (text) out.push({ start: tsToSec(lines[tsIdx]), dur: 0, text });
    });
    return out;
  };

  // ---------- 3. Try methods in order ----------
  let segments = [], source = "";
  const attempt = async (name, fn) => {
    if (segments.length) return;
    try {
      const s = await fn();
      if (s && s.length) { segments = s; source = name; } else log.push(name + ": empty");
    } catch (e) { log.push(name + ": " + (e && e.message || e)); }
  };

  if (phase === "background") {
    if (track) await attempt("caption-track", viaCaptionTrack);
    await attempt("transcript-api", viaTranscriptApi);
    if (track) await attempt("player-captions", () => viaPlayerCaptions(6000));
    await attempt("transcript-panel", () => viaPanel(tracks.length ? 8000 : 3000));
  } else {
    if (track) await attempt("player-captions", () => viaPlayerCaptions(12000));
    await attempt("transcript-panel", () => viaPanel(15000));
    if (track) await attempt("caption-track", viaCaptionTrack);
  }

  let trackLabel = track ? nameOf(track) : "";
  if (source === "transcript-api" || source === "transcript-panel") trackLabel = trackLabel ? trackLabel + " — via YouTube transcript panel" : "YouTube transcript panel";

  return {
    videoId,
    title: vd.title || "",
    channel: vd.author || mf.ownerChannelName || "",
    channelUrl: mf.ownerProfileUrl || (vd.channelId ? "https://www.youtube.com/channel/" + vd.channelId : ""),
    lengthSeconds: +vd.lengthSeconds || 0,
    viewCount: vd.viewCount ? +vd.viewCount : null,
    description: vd.shortDescription || "",
    keywords: vd.keywords || [],
    publishDate: mf.publishDate || "",
    uploadDate: mf.uploadDate || "",
    category: mf.category || "",
    isLive: !!vd.isLiveContent,
    chapters,
    trackLabel,
    translatedTo: translate && (source === "caption-track" || source === "player-captions") ? lang : "",
    availableTracks: tracks.map(nameOf),
    hasCaptions: tracks.length > 0,
    segments,
    source,
    log
  };
}
