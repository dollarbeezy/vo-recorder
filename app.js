// ---------- State ----------
let cues = [];           // [{id, filename, text, character, notes, status, blob, url}]
let activeIndex = -1;
let mediaStream = null;
let mediaRecorder = null;
let recordedChunks = [];
let audioCtx = null;
let playbackAudio = null;
let actorMode = false;   // true when opened via a #actor= link (simplified, locked-down UI)

// ---------- DOM refs ----------
const sheetInput = document.getElementById("sheetInput");
const projectLabel = document.getElementById("projectLabel");
const downloadTemplateBtn = document.getElementById("downloadTemplateBtn");
const exportZipBtn = document.getElementById("exportZipBtn");
const cueListEl = document.getElementById("cueList");
const boothEmpty = document.getElementById("boothEmpty");
const boothActive = document.getElementById("boothActive");
const cueFilenameEl = document.getElementById("cueFilename");
const cueStatusEl = document.getElementById("cueStatus");
const cueTextEl = document.getElementById("cueText");
const cueNotesEl = document.getElementById("cueNotes");
const cueTargetEl = document.getElementById("cueTarget");
const recordBtn = document.getElementById("recordBtn");
const stopBtn = document.getElementById("stopBtn");
const playBtn = document.getElementById("playBtn");
const rerecordBtn = document.getElementById("rerecordBtn");
const transportStatus = document.getElementById("transportStatus");
const prevBtn = document.getElementById("prevBtn");
const nextBtn = document.getElementById("nextBtn");
const statusbar = document.getElementById("statusbar");
const settingsToggleBtn = document.getElementById("settingsToggleBtn");
const clearSessionBtn = document.getElementById("clearSessionBtn");
const githubSettings = document.getElementById("githubSettings");
const ghOwnerEl = document.getElementById("ghOwner");
const ghRepoEl = document.getElementById("ghRepo");
const ghTokenEl = document.getElementById("ghToken");
const ghSaveBtn = document.getElementById("ghSaveBtn");
const ghStatusEl = document.getElementById("ghStatus");
const resumeBanner = document.getElementById("resumeBanner");
const resumeText = document.getElementById("resumeText");
const resumeBtn = document.getElementById("resumeBtn");
const discardBtn = document.getElementById("discardBtn");
const generateLinkBtn = document.getElementById("generateLinkBtn");
const syncStatusEl = document.getElementById("syncStatusEl");
const retrySyncBtn = document.getElementById("retrySyncBtn");

function setStatus(msg) {
  statusbar.textContent = msg;
}

// ---------- GitHub settings (localStorage only, never committed) ----------
const GH_SETTINGS_KEY = "vo-recorder-github";

function loadGithubSettings() {
  try {
    return JSON.parse(localStorage.getItem(GH_SETTINGS_KEY) || "null");
  } catch {
    return null;
  }
}

function saveGithubSettings(owner, repo, token) {
  localStorage.setItem(GH_SETTINGS_KEY, JSON.stringify({ owner, repo, token }));
}

function refreshGithubStatus() {
  const s = loadGithubSettings();
  if (s && s.owner && s.repo && s.token) {
    ghStatusEl.textContent = `Will push exports to ${s.owner}/${s.repo}`;
  } else {
    ghStatusEl.textContent = "Not configured — exports will only download locally.";
  }
}

settingsToggleBtn.addEventListener("click", () => {
  githubSettings.hidden = !githubSettings.hidden;
});

ghSaveBtn.addEventListener("click", () => {
  const owner = ghOwnerEl.value.trim();
  const repo = ghRepoEl.value.trim();
  const token = ghTokenEl.value.trim();
  saveGithubSettings(owner, repo, token);
  refreshGithubStatus();
  setStatus(owner && repo && token ? "GitHub settings saved." : "GitHub settings cleared.");
});

(function initGithubFields() {
  const s = loadGithubSettings();
  if (s) {
    ghOwnerEl.value = s.owner || "";
    ghRepoEl.value = s.repo || "";
    ghTokenEl.value = s.token || "";
  }
  refreshGithubStatus();
})();

async function pushFileToGithub(path, blob, message) {
  const settings = loadGithubSettings();
  if (!settings || !settings.owner || !settings.repo || !settings.token) {
    return { pushed: false, reason: "not configured" };
  }
  const base64 = await blobToBase64(blob);
  const url = `https://api.github.com/repos/${settings.owner}/${settings.repo}/contents/${encodeURIComponent(path).replace(/%2F/g, "/")}`;

  // If the file already exists, GitHub requires its current sha to update it (re-takes).
  let sha;
  try {
    const getRes = await fetch(url, {
      headers: { Authorization: `Bearer ${settings.token}`, Accept: "application/vnd.github+json" },
    });
    if (getRes.ok) {
      const info = await getRes.json();
      sha = info.sha;
    }
  } catch {
    // treat as a new file
  }

  const body = { message, content: base64 };
  if (sha) body.sha = sha;

  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${settings.token}`,
      Accept: "application/vnd.github+json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub push failed (${res.status}): ${text.slice(0, 200)}`);
  }
  return { pushed: true };
}

async function blobToBase64(blob) {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

// ---------- Local session persistence (IndexedDB) ----------
const DB_NAME = "vo-recorder-db";
const DB_STORE = "session";
const DB_KEY = "current";

function openSessionDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveSessionToDb() {
  try {
    const db = await openSessionDb();
    const payload = {
      projectLabel: projectLabel.value,
      cues: cues.map((c) => ({ ...c, url: undefined })),
      savedAt: Date.now(),
    };
    await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, "readwrite");
      tx.objectStore(DB_STORE).put(payload, DB_KEY);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.error("Failed to save session locally", err);
  }
}

async function loadSessionFromDb() {
  try {
    const db = await openSessionDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, "readonly");
      const req = tx.objectStore(DB_STORE).get(DB_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.error("Failed to load saved session", err);
    return null;
  }
}

async function clearSessionInDb() {
  try {
    const db = await openSessionDb();
    const tx = db.transaction(DB_STORE, "readwrite");
    tx.objectStore(DB_STORE).delete(DB_KEY);
  } catch (err) {
    console.error("Failed to clear saved session", err);
  }
}

clearSessionBtn.addEventListener("click", async () => {
  await clearSessionInDb();
  setStatus("Saved session cleared.");
});

async function tryResumeSession() {
  const saved = await loadSessionFromDb();
  if (!saved || !saved.cues || !saved.cues.length) return;
  const recordedCount = saved.cues.filter((c) => c.status === "recorded").length;
  if (recordedCount === 0) return; // nothing recorded yet — no point offering to "resume"
  resumeText.textContent = `Found a saved session ("${saved.projectLabel || "Untitled"}") with ${recordedCount} of ${saved.cues.length} line(s) recorded.`;
  resumeBanner.hidden = false;

  resumeBtn.onclick = () => {
    cues = saved.cues.map((c, i) => ({
      ...c,
      id: i,
      url: c.blob ? URL.createObjectURL(c.blob) : null,
      // A sync interrupted by closing the tab is unconfirmed — treat it as failed so Retry shows up.
      syncState: c.syncState === "syncing" ? "error" : c.syncState,
    }));
    projectLabel.value = saved.projectLabel || "";
    activeIndex = -1;
    renderCueList();
    showEmptyBooth();
    updateExportButton();
    resumeBanner.hidden = true;
    setStatus("Resumed previous session.");
  };

  discardBtn.onclick = async () => {
    await clearSessionInDb();
    resumeBanner.hidden = true;
  };
}

// ---------- Spreadsheet import ----------
sheetInput.addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const rows = await parseSheet(file);
    loadCues(rows);
    setStatus(`Loaded ${cues.length} cue(s) from ${file.name}.`);
  } catch (err) {
    console.error(err);
    setStatus(`Failed to read ${file.name}: ${err.message}`);
  }
});

async function parseSheet(file) {
  const data = await file.arrayBuffer();
  const workbook = XLSX.read(data, { type: "array" });
  const firstSheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });
  return rows;
}

function findCol(row, candidates) {
  const keys = Object.keys(row);
  for (const cand of candidates) {
    const hit = keys.find((k) => k.trim().toLowerCase() === cand);
    if (hit) return hit;
  }
  // fallback: partial match
  for (const cand of candidates) {
    const hit = keys.find((k) => k.trim().toLowerCase().includes(cand));
    if (hit) return hit;
  }
  return null;
}

function loadCues(rows) {
  if (!rows.length) {
    setStatus("Sheet appears empty.");
    return;
  }
  const sample = rows[0];
  const filenameCol = findCol(sample, ["filename", "file name", "file", "output filename"]);
  const textCol = findCol(sample, ["text", "line", "dialogue", "prompt", "script"]);
  const charCol = findCol(sample, ["character", "speaker", "actor"]);
  const notesCol = findCol(sample, ["notes", "note", "direction"]);
  const minCol = findCol(sample, ["min time (s)", "min time", "min seconds", "min sec", "min duration", "minimum time", "minimum", "min"]);
  const maxCol = findCol(sample, ["max time (s)", "max time", "max seconds", "max sec", "max duration", "maximum time", "maximum", "max"]);

  if (!filenameCol || !textCol) {
    setStatus('Could not find "filename" and "text" columns. Check your sheet headers.');
    return;
  }

  const parsed = rows
    .filter((r) => String(r[filenameCol]).trim() !== "")
    .map((r, idx) => ({
      id: idx,
      filename: sanitizeFilename(String(r[filenameCol]).trim()),
      text: String(r[textCol] || "").trim(),
      character: charCol ? String(r[charCol] || "").trim() : "",
      notes: notesCol ? String(r[notesCol] || "").trim() : "",
      minSec: minCol ? parseSeconds(r[minCol]) : null,
      maxSec: maxCol ? parseSeconds(r[maxCol]) : null,
      status: "pending",
      duration: null,
      durationWarning: null,
      blob: null,
      url: null,
      syncState: null,
    }));

  setCues(parsed);
}

function setCues(parsed) {
  // revoke any previous object URLs
  cues.forEach((c) => c.url && URL.revokeObjectURL(c.url));
  cues = parsed;
  activeIndex = -1;
  renderCueList();
  showEmptyBooth();
  updateExportButton();
  saveSessionToDb();
}

// ---------- Actor link (self-contained URL: cues + GitHub config, no setup needed) ----------
function encodeActorLinkPayload(payload) {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeActorLinkPayload(str) {
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes));
}

function parseActorLink() {
  const match = window.location.hash.match(/actor=([^&]+)/);
  if (!match) return null;
  try {
    return decodeActorLinkPayload(decodeURIComponent(match[1]));
  } catch (err) {
    console.error("Failed to parse actor link", err);
    return null;
  }
}

function enterActorMode(data) {
  actorMode = true;
  document.body.classList.add("actor-mode");
  exportZipBtn.textContent = "Submit My Lines";

  if (data.gh && data.gh.owner && data.gh.repo && data.gh.token) {
    saveGithubSettings(data.gh.owner, data.gh.repo, data.gh.token);
    refreshGithubStatus();
  }

  projectLabel.value = data.label || "";
  projectLabel.readOnly = true;

  const parsed = (data.cues || []).map((o, idx) => ({
    id: idx,
    filename: sanitizeFilename(String(o.filename || `line_${idx + 1}`)),
    text: o.text || "",
    character: o.character || "",
    notes: o.notes || "",
    minSec: o.minSec ?? null,
    maxSec: o.maxSec ?? null,
    status: "pending",
    duration: null,
    durationWarning: null,
    blob: null,
    url: null,
    syncState: null,
  }));
  setCues(parsed);

  // Keep the token out of the visible URL / browser history going forward.
  history.replaceState(null, "", window.location.pathname + window.location.search);
  setStatus(`Loaded ${parsed.length} line(s)${data.label ? ` for ${data.label}` : ""}. Record each line, then Submit when you're done.`);
}

generateLinkBtn.addEventListener("click", () => {
  if (!cues.length) {
    setStatus("Load a cue sheet first, then generate the actor link.");
    return;
  }
  const settings = loadGithubSettings();
  if (!settings || !settings.owner || !settings.repo || !settings.token) {
    setStatus("Set up GitHub settings first so the actor's link can auto-submit.");
    return;
  }
  const payload = {
    label: projectLabel.value.trim() || "VO_Export",
    gh: settings,
    cues: cues.map((c) => ({
      filename: c.filename,
      text: c.text,
      character: c.character,
      notes: c.notes,
      minSec: c.minSec,
      maxSec: c.maxSec,
    })),
  };
  const encoded = encodeActorLinkPayload(payload);
  const link = `${window.location.origin}${window.location.pathname}#actor=${encoded}`;

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(link).then(
      () => setStatus("Actor link copied to clipboard. This link is the only thing they need — treat it like a password."),
      () => setStatus("Could not copy automatically — link is logged to the browser console (F12).")
    );
  } else {
    setStatus("Clipboard unavailable — link is logged to the browser console (F12).");
  }
  console.log("Actor link:", link);
});

function parseSeconds(value) {
  const n = parseFloat(String(value).trim());
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function sanitizeFilename(name) {
  let base = name.replace(/[\\/:*?"<>|]/g, "_").trim();
  if (!/\.wav$/i.test(base)) base += ".wav";
  return base;
}

// ---------- Cue list rendering ----------
function renderCueList() {
  cueListEl.innerHTML = "";
  if (!cues.length) {
    cueListEl.innerHTML = '<p class="empty-hint">Load a cue sheet to see your lines here.</p>';
    return;
  }
  cues.forEach((cue, i) => {
    const row = document.createElement("div");
    row.className = "cue-row" + (i === activeIndex ? " active" : "");
    let dotClass = "";
    if (cue.status === "recorded") {
      dotClass = cue.durationWarning ? "warn" : "recorded";
    }
    const syncBadge = syncBadgeHtml(cue.syncState);
    row.innerHTML = `
      <span class="cue-row-name">${cue.filename}</span>
      <span class="cue-row-indicators">
        <span class="dot ${dotClass}"></span>
        ${syncBadge}
      </span>
    `;
    row.addEventListener("click", () => selectCue(i));
    cueListEl.appendChild(row);
  });
}

function syncBadgeHtml(syncState) {
  if (syncState === "syncing") return '<span class="sync-badge syncing" title="Syncing to GitHub...">…</span>';
  if (syncState === "synced") return '<span class="sync-badge synced" title="Synced to GitHub">☁</span>';
  if (syncState === "error") return '<span class="sync-badge error" title="Sync failed">⚠</span>';
  return "";
}

function updateExportButton() {
  exportZipBtn.disabled = !cues.some((c) => c.status === "recorded");
}

// ---------- Booth ----------
function showEmptyBooth() {
  boothEmpty.hidden = false;
  boothActive.hidden = true;
}

function selectCue(i) {
  stopPlayback();
  activeIndex = i;
  const cue = cues[i];
  boothEmpty.hidden = true;
  boothActive.hidden = false;

  cueFilenameEl.textContent = cue.filename;
  cueTextEl.textContent = cue.text || "(no line text provided)";
  cueNotesEl.textContent = [cue.character, cue.notes].filter(Boolean).join(" — ");
  cueTargetEl.textContent = formatTargetRange(cue);
  renderCueStatus(cue);
  renderSyncStatus(cue);

  recordBtn.disabled = false;
  stopBtn.disabled = true;
  playBtn.disabled = !cue.blob;
  rerecordBtn.disabled = !cue.blob;
  transportStatus.textContent = "";

  renderCueList();
}

function formatTargetRange(cue) {
  if (cue.minSec != null && cue.maxSec != null) {
    return `Target length: ${cue.minSec}s – ${cue.maxSec}s`;
  }
  if (cue.minSec != null) return `Target length: at least ${cue.minSec}s`;
  if (cue.maxSec != null) return `Target length: at most ${cue.maxSec}s`;
  return "";
}

function checkDurationWarning(cue) {
  if (cue.duration == null) return null;
  if (cue.minSec != null && cue.duration < cue.minSec) {
    return `Take is ${cue.duration.toFixed(1)}s — shorter than minimum ${cue.minSec}s`;
  }
  if (cue.maxSec != null && cue.duration > cue.maxSec) {
    return `Take is ${cue.duration.toFixed(1)}s — longer than maximum ${cue.maxSec}s`;
  }
  return null;
}

function renderCueStatus(cue) {
  if (cue.status !== "recorded") {
    cueStatusEl.textContent = "Not recorded";
    cueStatusEl.classList.remove("warn");
    return;
  }
  const durText = cue.duration != null ? ` (${cue.duration.toFixed(1)}s)` : "";
  if (cue.durationWarning) {
    cueStatusEl.textContent = `Recorded${durText} — ⚠ ${cue.durationWarning}`;
    cueStatusEl.classList.add("warn");
  } else {
    cueStatusEl.textContent = `Recorded${durText}`;
    cueStatusEl.classList.remove("warn");
  }
}

function renderSyncStatus(cue) {
  if (!actorMode || cue.status !== "recorded") {
    syncStatusEl.textContent = "";
    retrySyncBtn.hidden = true;
    return;
  }
  if (cue.syncState === "syncing") {
    syncStatusEl.textContent = "Syncing...";
    retrySyncBtn.hidden = true;
  } else if (cue.syncState === "synced") {
    syncStatusEl.textContent = "☁ Synced";
    retrySyncBtn.hidden = true;
  } else if (cue.syncState === "error") {
    syncStatusEl.textContent = "⚠ Sync failed";
    retrySyncBtn.hidden = false;
  } else {
    syncStatusEl.textContent = "";
    retrySyncBtn.hidden = true;
  }
}

retrySyncBtn.addEventListener("click", () => {
  if (activeIndex >= 0) syncCueToGithub(cues[activeIndex]);
});

async function syncCueToGithub(cue) {
  if (!cue.blob) return;
  const settings = loadGithubSettings();
  if (!settings || !settings.owner || !settings.repo || !settings.token) return;

  cue.syncState = "syncing";
  renderCueList();
  if (cues[activeIndex] === cue) renderSyncStatus(cue);

  try {
    const label = sanitizeFolderName(projectLabel.value.trim() || "VO_Export");
    await pushFileToGithub(`exports/${label}/${cue.filename}`, cue.blob, `Record ${cue.filename}`);
    cue.syncState = "synced";
  } catch (err) {
    console.error(err);
    cue.syncState = "error";
  }
  renderCueList();
  if (cues[activeIndex] === cue) renderSyncStatus(cue);
  saveSessionToDb();
}

prevBtn.addEventListener("click", () => {
  if (activeIndex > 0) selectCue(activeIndex - 1);
});
nextBtn.addEventListener("click", () => {
  if (activeIndex < cues.length - 1) selectCue(activeIndex + 1);
});

// ---------- Recording ----------
recordBtn.addEventListener("click", startRecording);
stopBtn.addEventListener("click", stopRecording);
rerecordBtn.addEventListener("click", () => {
  startRecording();
});
playBtn.addEventListener("click", playRecording);

async function startRecording() {
  if (activeIndex < 0) return;
  try {
    if (!mediaStream || mediaStream.getTracks().every((t) => t.readyState === "ended")) {
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    }
  } catch (err) {
    setStatus("Microphone access denied or unavailable: " + err.message);
    return;
  }

  recordedChunks = [];
  const mimeType = pickMimeType();
  mediaRecorder = new MediaRecorder(mediaStream, mimeType ? { mimeType } : undefined);

  mediaRecorder.ondataavailable = (e) => {
    if (e.data.size > 0) recordedChunks.push(e.data);
  };
  mediaRecorder.onstop = onRecordingStopped;
  mediaRecorder.start();

  recordBtn.disabled = true;
  stopBtn.disabled = false;
  playBtn.disabled = true;
  rerecordBtn.disabled = true;
  transportStatus.textContent = "Recording...";
}

function pickMimeType() {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
  for (const c of candidates) {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(c)) return c;
  }
  return null;
}

function stopRecording() {
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    mediaRecorder.stop();
  }
  // Keep mediaStream open so the next take reuses it instead of re-prompting for mic access.
  stopBtn.disabled = true;
}

function releaseMicrophone() {
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }
}

async function onRecordingStopped() {
  transportStatus.textContent = "Processing...";
  const rawBlob = new Blob(recordedChunks, { type: recordedChunks[0]?.type || "audio/webm" });

  try {
    const { blob: wavBlob, duration } = await encodeBlobToWav(rawBlob);
    const cue = cues[activeIndex];
    if (cue.url) URL.revokeObjectURL(cue.url);
    cue.blob = wavBlob;
    cue.url = URL.createObjectURL(wavBlob);
    cue.status = "recorded";
    cue.duration = duration;
    cue.durationWarning = checkDurationWarning(cue);
    cue.syncState = null;

    renderCueStatus(cue);
    renderSyncStatus(cue);
    playBtn.disabled = false;
    rerecordBtn.disabled = false;
    recordBtn.disabled = false;
    transportStatus.textContent = cue.durationWarning
      ? "Take captured, but outside the target length — review above."
      : "Take captured. Review with Play, or Re-record.";
    renderCueList();
    updateExportButton();
    saveSessionToDb();
    if (actorMode) syncCueToGithub(cue);
  } catch (err) {
    console.error(err);
    transportStatus.textContent = "Failed to process recording: " + err.message;
    recordBtn.disabled = false;
  }
}

function playRecording() {
  const cue = cues[activeIndex];
  if (!cue.url) return;
  stopPlayback();
  playbackAudio = new Audio(cue.url);
  playbackAudio.play();
  transportStatus.textContent = "Playing...";
  playbackAudio.onended = () => {
    transportStatus.textContent = "Take captured. Review with Play, or Re-record.";
  };
}

function stopPlayback() {
  if (playbackAudio) {
    playbackAudio.pause();
    playbackAudio = null;
  }
}

// ---------- WAV encoding ----------
async function encodeBlobToWav(blob) {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const arrayBuffer = await blob.arrayBuffer();
  const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
  return {
    blob: audioBufferToWavBlob(audioBuffer),
    duration: audioBuffer.duration,
  };
}

function audioBufferToWavBlob(audioBuffer) {
  const numChannels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const numFrames = audioBuffer.length;

  // Interleave channels
  const interleaved = new Float32Array(numFrames * numChannels);
  for (let ch = 0; ch < numChannels; ch++) {
    const channelData = audioBuffer.getChannelData(ch);
    for (let i = 0; i < numFrames; i++) {
      interleaved[i * numChannels + ch] = channelData[i];
    }
  }

  const bytesPerSample = 2; // 16-bit PCM
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = interleaved.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);          // fmt chunk size
  view.setUint16(20, 1, true);           // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true); // byte rate
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);          // bits per sample
  writeString(view, 36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < interleaved.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, interleaved[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  return new Blob([buffer], { type: "audio/wav" });
}

function writeString(view, offset, str) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

// ---------- Template download ----------
downloadTemplateBtn.addEventListener("click", () => {
  const csv = [
    "Filename,Character,Text,Notes,Min Time (s),Max Time (s)",
    "player_greeting_01.wav,Player,\"Hey, good to see you!\",Friendly tone,1,2.5",
    "npc_shopkeeper_hello.wav,Shopkeeper,\"Welcome to my shop, traveler.\",Warm and welcoming,,",
    "sfx_door_open.wav,,\"(grunt while pushing open a heavy door)\",Non-verbal SFX line,0.5,1.5",
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  triggerDownload(blob, "cue_sheet_template.csv");
});

// ---------- ZIP export ----------
exportZipBtn.addEventListener("click", async () => {
  const recordedCues = cues.filter((c) => c.status === "recorded");
  if (!recordedCues.length) return;

  if (actorMode && recordedCues.length < cues.length) {
    const missing = cues.length - recordedCues.length;
    if (!confirm(`${missing} line(s) aren't recorded yet. Submit anyway?`)) return;
  }

  const label = sanitizeFolderName(projectLabel.value.trim() || "VO_Export");
  setStatus(actorMode ? "Submitting..." : "Building ZIP...");
  exportZipBtn.disabled = true;

  try {
    const zip = new JSZip();
    const folder = zip.folder(label);
    for (const cue of recordedCues) {
      folder.file(cue.filename, cue.blob);
    }
    const content = await zip.generateAsync({ type: "blob" });
    const zipFilename = `${label}-${Date.now()}.zip`;
    if (!actorMode) triggerDownload(content, `${label}.zip`);
    const warnCount = recordedCues.filter((c) => c.durationWarning).length;
    const warnNote = warnCount ? ` (${warnCount} outside target length — check before submitting)` : "";

    let githubNote = "";
    try {
      const result = await pushFileToGithub(`exports/${zipFilename}`, content, `Add ${zipFilename}`);
      githubNote = result.pushed ? " · pushed to GitHub" : "";
      if (actorMode && result.pushed) {
        const summary = `Submitted ${recordedCues.length} of ${cues.length} line(s) at ${new Date().toLocaleString()}.`;
        await pushFileToGithub(`exports/${label}/_SUBMITTED.txt`, new Blob([summary], { type: "text/plain" }), "Mark submission complete");
      }
    } catch (ghErr) {
      console.error(ghErr);
      githubNote = " · GitHub push failed (see console)";
    }

    setStatus(actorMode
      ? `Submitted ${recordedCues.length} of ${cues.length} line(s).${warnNote}${githubNote || " — submission failed, please let the project owner know"}`
      : `Exported ${recordedCues.length} file(s) to ${label}.zip${warnNote}${githubNote}`);
  } catch (err) {
    console.error(err);
    setStatus((actorMode ? "Submit failed: " : "ZIP export failed: ") + err.message);
  } finally {
    updateExportButton();
  }
});

function sanitizeFolderName(name) {
  return name.replace(/[\\/:*?"<>|]/g, "_");
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Warn before leaving with unsaved takes ----------
window.addEventListener("beforeunload", (e) => {
  if (cues.some((c) => c.status === "recorded")) {
    e.preventDefault();
    e.returnValue = "";
  }
});

window.addEventListener("unload", releaseMicrophone);

// ---------- Startup ----------
const actorLinkData = parseActorLink();
if (actorLinkData) enterActorMode(actorLinkData);
tryResumeSession();
