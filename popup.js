const $ = id => document.getElementById(id);
const OPT_KEYS = ["timestamps", "layout", "includeStats", "includeDescription", "lang", "translate", "saveAs"];
const DEFAULTS = { timestamps: true, layout: "paragraphs", includeDescription: true, includeStats: true, lang: "en", translate: false, saveAs: false };

let currentTabUrl = "";

function setStatus(text, state) {
  const box = $("status");
  box.classList.remove("hidden", "done");
  if (state === "done") box.classList.add("done");
  $("statusText").textContent = text;
}
function hideStatus() { $("status").classList.add("hidden"); }
function showError(msg) { const e = $("error"); e.textContent = msg; e.classList.toggle("hidden", !msg); }

function readOpts() {
  const o = {};
  for (const k of OPT_KEYS) {
    const el = $(k);
    o[k] = el.type === "checkbox" ? el.checked : el.value.trim();
  }
  if (!o.lang) o.lang = "en";
  return o;
}
async function saveOpts() { await chrome.storage.local.set({ opts: readOpts() }); }

function renderLast(last) {
  if (!last) return;
  $("last").classList.remove("hidden");
  $("lastTitle").textContent = last.title || last.videoId;
  const when = new Date(last.at).toLocaleString();
  $("lastMeta").textContent = `${last.channel ? last.channel + " · " : ""}${(last.words || 0).toLocaleString()} words · ${when}`;
}

async function init() {
  const { opts, last } = await chrome.storage.local.get(["opts", "last"]);
  const o = Object.assign({}, DEFAULTS, opts || {});
  for (const k of OPT_KEYS) {
    const el = $(k);
    if (el.type === "checkbox") el.checked = !!o[k]; else el.value = o[k];
    el.addEventListener("change", saveOpts);
  }
  renderLast(last);

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTabUrl = (tab && tab.url) || "";
    if (parseVideoId(currentTabUrl)) $("input").value = currentTabUrl;
    else $("useTab").disabled = true;
  } catch (e) { $("useTab").disabled = true; }

  const { running } = await chrome.runtime.sendMessage({ type: "isRunning" }).catch(() => ({}));
  if (running) { $("go").disabled = true; setStatus("Still working on the previous video…"); }

  $("input").focus();
  $("input").select();
}

async function go() {
  const input = $("input").value.trim();
  showError("");
  if (!input) { showError("Paste a YouTube link or type something to search."); return; }
  await saveOpts();
  $("go").disabled = true;
  setStatus(parseVideoId(input) ? "Starting…" : "Searching YouTube…");
  const res = await chrome.runtime.sendMessage({ type: "start", input, opts: readOpts() }).catch(e => ({ ok: false, error: e.message }));
  $("go").disabled = false;
  if (res && res.ok) {
    setStatus(`Saved! ${res.result.words.toLocaleString()} words → Downloads/YouTube Transcripts`, "done");
    const { last } = await chrome.storage.local.get("last");
    renderLast(last);
  } else {
    hideStatus();
    showError((res && res.error) || "Something went wrong.");
  }
}

chrome.runtime.onMessage.addListener(m => {
  if (m && m.type === "progress" && !m.done && !m.failed) setStatus(m.msg);
});

$("go").addEventListener("click", go);
$("input").addEventListener("keydown", e => { if (e.key === "Enter") go(); });
$("useTab").addEventListener("click", () => { $("input").value = currentTabUrl; $("input").focus(); });
$("copy").addEventListener("click", async () => {
  const { last } = await chrome.storage.local.get("last");
  if (!last) return;
  await navigator.clipboard.writeText(last.text.replace(/^﻿/, "").replace(/\r\n/g, "\n"));
  $("copy").textContent = "Copied ✓";
  setTimeout(() => ($("copy").textContent = "Copy text"), 1500);
});
$("again").addEventListener("click", () => chrome.runtime.sendMessage({ type: "redownload" }));

init();
