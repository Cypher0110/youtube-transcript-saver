// background.js — does the work so it keeps going even if the popup closes.
importScripts("formatter.js", "extractor.js");

const DEFAULT_OPTS = {
  timestamps: true,
  layout: "paragraphs",
  includeDescription: true,
  includeStats: true,
  lang: "en",
  translate: false,
  saveAs: false
};

let running = false;

function progress(msg, extra) {
  chrome.runtime.sendMessage(Object.assign({ type: "progress", msg }, extra || {})).catch(() => {});
  chrome.storage.session?.set({ status: { msg, at: Date.now(), running } }).catch(() => {});
}

async function getOpts(overrides) {
  const { opts } = await chrome.storage.local.get("opts");
  return Object.assign({}, DEFAULT_OPTS, opts || {}, overrides || {});
}

function waitForTabComplete(tabId, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, v) => { if (done) return; done = true; chrome.tabs.onUpdated.removeListener(listener); clearTimeout(timer); fn(v); };
    const listener = (id, info) => { if (id === tabId && info.status === "complete") finish(resolve); };
    const timer = setTimeout(() => finish(reject, new Error("YouTube took too long to load. Check your internet and try again.")), timeoutMs);
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId).then(t => { if (t.status === "complete") finish(resolve); }).catch(e => finish(reject, e));
  });
}

async function openTab(url) {
  const tab = await chrome.tabs.create({ url, active: false });
  chrome.tabs.update(tab.id, { muted: true }).catch(() => {});
  await waitForTabComplete(tab.id);
  return tab;
}

async function findExistingTab(videoId) {
  const tabs = await chrome.tabs.query({ url: ["https://www.youtube.com/*", "https://m.youtube.com/*"] });
  return tabs.find(t => t.url && parseVideoId(t.url) === videoId && /\/watch|\/shorts\/|\/live\//.test(t.url)) || null;
}

async function inject(tabId, func, args) {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func, args: args || [] });
  return res && res.result;
}

function downloadText(text, filename, saveAs) {
  const url = "data:text/plain;charset=utf-8," + encodeURIComponent(text);
  return chrome.downloads.download({ url, filename, saveAs: !!saveAs, conflictAction: "uniquify" });
}

async function run(input, optOverrides) {
  if (running) throw new Error("Already working on a transcript — please wait a moment.");
  running = true;
  const opts = await getOpts(optOverrides);
  const created = [];
  try {
    input = String(input || "").trim();
    if (!input) throw new Error("Paste a YouTube link or type what to search for.");

    let videoId = parseVideoId(input);
    if (!videoId) {
      progress(`Searching YouTube for “${input}”…`);
      const st = await openTab("https://www.youtube.com/results?search_query=" + encodeURIComponent(input));
      created.push(st.id);
      const found = await inject(st.id, ytFindFirstResult);
      if (!found || !found.videoId) throw new Error("No video found for that search.");
      videoId = found.videoId;
      progress(`Found: ${found.title || videoId}`);
    }

    let tab = await findExistingTab(videoId);
    if (!tab) {
      progress("Opening the video in a background tab…");
      tab = await openTab(`https://www.youtube.com/watch?v=${videoId}`);
      created.push(tab.id);
    }

    progress("Reading the transcript…");
    let data = await inject(tab.id, ytExtractTranscript, [videoId, Object.assign({}, opts, { phase: "background" })]);
    if (!data) throw new Error("Could not read the YouTube page.");
    if (data.error) throw new Error(data.error);

    if (!data.segments.length) {
      // Some methods only work in a visible tab. Bring it to front briefly and retry.
      progress("Trying again with the video tab visible…");
      const [prevActive] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      await chrome.tabs.update(tab.id, { active: true });
      const retry = await inject(tab.id, ytExtractTranscript, [videoId, Object.assign({}, opts, { phase: "foreground" })]);
      if (retry && !retry.error) data = retry;
      if (prevActive && prevActive.id !== tab.id && !created.includes(tab.id)) chrome.tabs.update(prevActive.id, { active: true }).catch(() => {});
    }

    if (!data.segments.length) {
      const why = data.hasCaptions
        ? "YouTube didn't return the captions. Try again in a few seconds, or open the video and play it for a moment first."
        : "This video has no captions or transcript on YouTube.";
      throw new Error(`${why}\n(Details: ${data.log.join("; ")})`);
    }

    progress("Formatting your file…");
    const text = buildTranscriptText(data, opts);
    const filename = makeFilename(data.title, videoId);
    await downloadText(text, filename, opts.saveAs);

    const words = (data.segments.map(s => s.text).join(" ").match(/\S+/g) || []).length;
    const result = { title: data.title, channel: data.channel, videoId, filename, words, source: data.source, track: data.trackLabel, text, at: Date.now() };
    await chrome.storage.local.set({ last: result });
    return result;
  } finally {
    running = false;
    for (const id of created) chrome.tabs.remove(id).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
  if (req && req.type === "start") {
    run(req.input, req.opts)
      .then(r => { progress("Done!", { done: true }); sendResponse({ ok: true, result: Object.assign({}, r, { text: undefined }) }); })
      .catch(e => { progress("Error", { failed: true }); sendResponse({ ok: false, error: e.message || String(e) }); });
    return true;
  }
  if (req && req.type === "redownload") {
    chrome.storage.local.get("last").then(({ last }) => {
      if (!last) return sendResponse({ ok: false, error: "Nothing saved yet." });
      downloadText(last.text, last.filename, true).then(() => sendResponse({ ok: true }))
        .catch(e => sendResponse({ ok: false, error: e.message }));
    });
    return true;
  }
  if (req && req.type === "isRunning") { sendResponse({ running }); return false; }
});

// Right-click menu on any YouTube link or page.
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "yt-transcript-link", title: "Save transcript of this video", contexts: ["link"],
      targetUrlPatterns: ["*://*.youtube.com/watch*", "*://*.youtube.com/shorts/*", "*://youtu.be/*", "*://*.youtube.com/live/*"]
    });
    chrome.contextMenus.create({
      id: "yt-transcript-page", title: "Save transcript of this video", contexts: ["page"],
      documentUrlPatterns: ["*://*.youtube.com/watch*", "*://*.youtube.com/shorts/*", "*://*.youtube.com/live/*"]
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const url = info.menuItemId === "yt-transcript-link" ? info.linkUrl : (info.pageUrl || (tab && tab.url));
  run(url).catch(e => console.warn("Transcript failed:", e));
});
