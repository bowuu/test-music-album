import {
  ALBUM_META,
  FORMATS,
  SR,
  TRACKS,
  buildFfmpegTrackArgs,
  encodeWav,
  formatDuration,
  isValidIsoDate,
  parseSeedInput,
  sanitizePathPart,
} from './album_core.mjs?v=4';

if (location.protocol === 'file:') {
  document.getElementById('fileProtocolWarn').hidden = false;
}

const coverCanvas = document.getElementById('coverCanvas');
const coverCtx = coverCanvas.getContext('2d');
const coverStatus = document.getElementById('coverStatus');
const customCoverText = document.getElementById('customCoverText');
const downloadCoverBtn = document.getElementById('downloadCoverBtn');
const retryCoverBtn = document.getElementById('retryCoverBtn');
const formatList = document.getElementById('formatList');
const formatHint = document.getElementById('formatHint');
const generateBtn = document.getElementById('generateBtn');
const cancelBtn = document.getElementById('cancelBtn');
const progressWrap = document.getElementById('progressWrap');
const progressBar = document.getElementById('progressBar');
const statusText = document.getElementById('statusText');
const pctText = document.getElementById('pctText');
const logEl = document.getElementById('log');
const tracklistWrap = document.getElementById('tracklistWrap');
const cliCmdEl = document.getElementById('cliCmd');
const copyCliBtn = document.getElementById('copyCliBtn');
const validationMsg = document.getElementById('validationMsg');

const metaAlbum = document.getElementById('metaAlbum');
const metaArtist = document.getElementById('metaArtist');
const metaAlbumArtist = document.getElementById('metaAlbumArtist');
const metaYear = document.getElementById('metaYear');
const metaSeed = document.getElementById('metaSeed');
const rerollSeedBtn = document.getElementById('rerollSeedBtn');

const WORKER_URL = './synth.worker.js?v=4';

function randomSeed() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % 1000000;
}

function estimateDurationSec(tr) {
  const totalBars = tr.bars.reduce((a, b) => a + b, 0);
  const tailSec = tr.style === 'classical' ? 3.2 : 2.4;
  return totalBars * 4 * (60 / tr.bpm) + tailSec;
}

function quoteShellArg(s) {
  const str = String(s).replace(/[\r\n]+/g, ' ');
  if (/^[a-zA-Z0-9._-]+$/.test(str)) return str;
  return `"${str.replace(/["\\$`]/g, '\\$&')}"`;
}

metaAlbum.value = ALBUM_META.album;
metaArtist.value = ALBUM_META.artist;
metaAlbumArtist.value = ALBUM_META.albumArtist;
metaYear.value = ALBUM_META.year;
metaSeed.value = String(randomSeed());

let albumArtistTouched = false;
metaAlbumArtist.addEventListener('input', () => {
  albumArtistTouched = true;
});
metaArtist.addEventListener('input', () => {
  if (!albumArtistTouched) {
    metaAlbumArtist.value = metaArtist.value;
  }
});

const BROWSER_FORMAT_META = {
  mp3: {
    label: 'MP3 CBR 256 kbps',
    description: '44.1 kHz stereo MP3 (vendored lamejs CBR 256 in browser, ID3v2.3, embedded cover; CLI uses V0)',
    estSize: '~31 MB',
  },
  flac: {
    label: 'FLAC 16-bit (~800 kbps)',
    description: '44.1 kHz 16-bit stereo lossless FLAC (vendored ffmpeg.wasm, level 5, embedded cover)',
    estSize: '~90 MB',
  },
  opus: {
    label: 'Opus 128 kbps',
    description: '48 kHz stereo Opus at 128 kbps (FFmpeg native opus in browser, folder cover.jpg; CLI uses libopus)',
    estSize: '~16 MB',
  },
  wav: {
    label: 'WAV 16-bit (1411 kbps)',
    description: '44.1 kHz 16-bit stereo PCM with RIFF INFO tags & folder cover.jpg (uses ~340 MB peak RAM)',
    estSize: '~170 MB',
  },
};

for (const fmt of Object.values(FORMATS)) {
  const uiMeta = BROWSER_FORMAT_META[fmt.id] || fmt;
  const label = document.createElement('label');
  label.className = 'format-opt';
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'format';
  input.value = fmt.id;
  if (fmt.id === 'mp3') input.checked = true;
  const body = document.createElement('div');
  const head = document.createElement('div');
  head.className = 'format-opt-head';
  const strong = document.createElement('strong');
  strong.textContent = `${uiMeta.label} (.${fmt.ext})`;
  const est = document.createElement('span');
  est.className = 'est-size';
  est.textContent = uiMeta.estSize || '';
  head.append(strong, est);
  const desc = document.createElement('span');
  desc.className = 'desc';
  desc.textContent = uiMeta.description;
  body.append(head, desc);
  label.append(input, body);
  formatList.appendChild(label);
}

function getSelectedFormat() {
  const selectedEl = document.querySelector('input[name="format"]:checked');
  return selectedEl ? FORMATS[selectedEl.value] || null : null;
}

function getEffectiveMeta() {
  const artist = metaArtist.value.trim() || ALBUM_META.artist;
  const albumArtist = metaAlbumArtist.value.trim() || artist;
  return {
    ...ALBUM_META,
    album: metaAlbum.value.trim() || ALBUM_META.album,
    artist,
    albumArtist,
    year: metaYear.value.trim() || ALBUM_META.year,
  };
}

function validateInputs() {
  const messages = [];
  let hasError = false;
  metaSeed.removeAttribute('aria-invalid');

  const parsedSeed = parseSeedInput(metaSeed.value);
  if (parsedSeed === null) {
    hasError = true;
    metaSeed.setAttribute('aria-invalid', 'true');
    messages.push('Seed must be a whole number from 0 to 4294967295.');
  }

  const yearRaw = metaYear.value.trim();
  if (yearRaw && !/^\d{4}(-\d{2}-\d{2})?$/.test(yearRaw)) {
    messages.push('ID3v2.3 TYER expects a 4-digit year (e.g. 2026) or YYYY-MM-DD.');
  } else if (yearRaw && /^\d{4}-\d{2}-\d{2}$/.test(yearRaw) && !isValidIsoDate(yearRaw)) {
    messages.push('Invalid calendar date; ID3v2.3 will write TYER only (skipping TDAT).');
  }

  if (messages.length > 0) {
    validationMsg.textContent = messages.join(' ');
    validationMsg.className = `field-msg ${hasError ? 'error-text' : 'warn-text'}`;
  } else {
    validationMsg.textContent = '';
    validationMsg.className = 'field-msg';
  }
  return { valid: !hasError, seed: parsedSeed };
}

function updateCliAndHints() {
  const fmt = getSelectedFormat();
  const meta = getEffectiveMeta();
  const seed = parseSeedInput(metaSeed.value);
  const parts = ['node', 'generate_album.mjs'];
  if (fmt && fmt.id !== 'mp3') parts.push('--format', fmt.id);
  if (seed !== null && seed !== 1337) parts.push('--seed', String(seed));
  if (meta.album !== ALBUM_META.album) parts.push('--album', quoteShellArg(meta.album));
  if (meta.artist !== ALBUM_META.artist) parts.push('--artist', quoteShellArg(meta.artist));
  if (meta.albumArtist !== meta.artist) {
    parts.push('--album-artist', quoteShellArg(meta.albumArtist));
  }
  if (meta.year !== ALBUM_META.year) parts.push('--year', quoteShellArg(meta.year));
  cliCmdEl.textContent = parts.join(' ');

  if (fmt?.id === 'wav') {
    formatHint.innerHTML = 'WAV encodes instantly in pure JS with RIFF INFO tags. Peak browser RAM is ~340 MB while building the uncompressed .zip.';
  } else if (fmt?.id === 'mp3') {
    formatHint.innerHTML = 'MP3 encodes offline with vendored <code>lamejs</code> (CBR 256 kbps, ID3v2.3 + embedded cover). CLI &amp; Releases use V0.';
  } else {
    formatHint.innerHTML = 'FLAC &amp; Opus use vendored <code>ffmpeg.wasm</code> (~32 MB local fetch on first run, cached by the browser).';
  }
}

for (const el of [metaAlbum, metaArtist, metaAlbumArtist, metaYear, metaSeed]) {
  el.addEventListener('input', () => {
    validateInputs();
    updateCliAndHints();
  });
}
formatList.addEventListener('change', updateCliAndHints);
rerollSeedBtn.addEventListener('click', () => {
  metaSeed.value = String(randomSeed());
  validateInputs();
  updateCliAndHints();
});
let copyResetTimer = null;
copyCliBtn.addEventListener('click', async () => {
  clearTimeout(copyResetTimer);
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
    await navigator.clipboard.writeText(cliCmdEl.textContent);
    copyCliBtn.textContent = 'Copied!';
    copyResetTimer = setTimeout(() => { copyCliBtn.textContent = 'Copy'; }, 1500);
  } catch {
    copyCliBtn.textContent = 'Copy failed';
    copyResetTimer = setTimeout(() => { copyCliBtn.textContent = 'Copy'; }, 1500);
  }
});
updateCliAndHints();

// Logging & progress helpers
const MAX_LOG_LINES = 400;
let logLines = [];
let logFlushScheduled = false;
let runStartMs = 0;
let elapsedTimer = null;
let currentPct = 0;

function formatElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function resetLog() {
  logLines = [];
  logEl.textContent = '';
}
function appendLog(line) {
  logLines.push(line);
  if (logLines.length > MAX_LOG_LINES) logLines.splice(0, logLines.length - MAX_LOG_LINES);
  if (!logFlushScheduled) {
    logFlushScheduled = true;
    requestAnimationFrame(() => {
      logFlushScheduled = false;
      logEl.textContent = logLines.join('\n');
      logEl.scrollTop = logEl.scrollHeight;
    });
  }
}

function setProgress(pct, text) {
  currentPct = pct;
  progressBar.value = pct;
  pctText.textContent = `${Math.round(pct)}% · ${runStartMs ? formatElapsed(Date.now() - runStartMs) : '0:00'}`;
  statusText.textContent = text;
}

function startElapsedTimer() {
  runStartMs = Date.now();
  clearInterval(elapsedTimer);
  elapsedTimer = setInterval(() => {
    pctText.textContent = `${Math.round(currentPct)}% · ${formatElapsed(Date.now() - runStartMs)}`;
  }, 1000);
}
function stopElapsedTimer() {
  clearInterval(elapsedTimer);
  elapsedTimer = null;
}

function createWorkerClient() {
  const w = new Worker(WORKER_URL, { type: 'module' });
  let nextId = 1;
  const pending = new Map();
  let dead = false;

  const failAll = (err) => {
    dead = true;
    for (const p of pending.values()) p.reject(err);
    pending.clear();
  };

  w.addEventListener('message', (e) => {
    const data = e.data || {};
    const entry = pending.get(data.id);
    if (!entry) return;
    pending.delete(data.id);
    if (data.type === 'error') entry.reject(new Error(data.message));
    else entry.resolve(data);
  });
  w.addEventListener('messageerror', () => {
    failAll(new Error('Worker failed to deserialize message.'));
  });
  w.addEventListener('error', (err) => {
    failAll(new Error(err.message || 'Worker error'));
  });

  return {
    get isDead() { return dead; },
    run(payload, transfer = [], signal = null) {
      if (dead) return Promise.reject(new Error('Worker terminated'));
      if (signal?.aborted) return Promise.reject(new DOMException('Cancelled', 'AbortError'));
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const onAbort = () => {
          pending.delete(id);
          reject(new DOMException('Cancelled', 'AbortError'));
        };
        if (signal) signal.addEventListener('abort', onAbort, { once: true });
        pending.set(id, {
          resolve: (val) => {
            if (signal) signal.removeEventListener('abort', onAbort);
            resolve(val);
          },
          reject: (err) => {
            if (signal) signal.removeEventListener('abort', onAbort);
            reject(err);
          },
        });
        w.postMessage({ ...payload, id }, transfer);
      });
    },
    terminate() {
      failAll(new DOMException('Cancelled', 'AbortError'));
      w.terminate();
    },
  };
}

let synthClient = createWorkerClient();
let mp3Client = null;
function getSynthClient() {
  if (!synthClient || synthClient.isDead) synthClient = createWorkerClient();
  return synthClient;
}
function getMp3Client() {
  if (!mp3Client || mp3Client.isDead) mp3Client = createWorkerClient();
  return mp3Client;
}

// Cover rendering + optional custom text overlay
let baseCoverImageData = null;
let coverJpegBytes = null;
let coverEncodeSeq = 0;

function wrapAndDrawText(ctx, text, y, maxWidth, fontSize) {
  ctx.font = `700 ${fontSize}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
  const chars = Array.from(String(text));
  let len = chars.length;
  let label = text;
  while (ctx.measureText(label).width > maxWidth && len > 2) {
    len -= 1;
    label = `${chars.slice(0, len).join('')}…`;
  }
  ctx.fillText(label, 512, y);
}

async function encodeCurrentCover() {
  if (!baseCoverImageData) return null;
  const seq = ++coverEncodeSeq;
  coverCtx.putImageData(baseCoverImageData, 0, 0);
  if (customCoverText.checked) {
    const meta = getEffectiveMeta();
    coverCtx.save();
    // Soft translucent band over vinyl center for readable custom title/artist
    coverCtx.fillStyle = 'rgba(17, 19, 24, 0.72)';
    coverCtx.fillRect(0, 628, 1024, 158);
    coverCtx.textAlign = 'center';
    coverCtx.textBaseline = 'middle';
    coverCtx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    coverCtx.shadowBlur = 12;
    coverCtx.fillStyle = '#fcf7ef';
    wrapAndDrawText(coverCtx, meta.album, 682, 920, 52);
    coverCtx.fillStyle = '#f3caa1';
    wrapAndDrawText(coverCtx, meta.artist, 742, 920, 34);
    coverCtx.restore();
    coverCanvas.setAttribute('aria-label', `Generated album cover art: burnt-orange vinyl labeled ${meta.album} by ${meta.artist}`);
  } else {
    coverCanvas.setAttribute('aria-label', 'Generated album cover art preview: burnt-orange vinyl record labeled ALBUM ART');
  }
  const blob = await new Promise((res) => coverCanvas.toBlob(res, 'image/jpeg', 0.92));
  if (!blob) throw new Error('Failed to encode 1024×1024 cover JPEG.');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (seq === coverEncodeSeq) {
    coverJpegBytes = bytes;
    downloadCoverBtn.disabled = false;
    generateBtn.disabled = activeAbort !== null;
    coverStatus.classList.remove('error-text');
    coverStatus.textContent = '1024×1024 cover.jpg ready';
  }
  return bytes;
}

function handleCoverEncodeError(err) {
  coverStatus.textContent = `Cover error: ${err?.message || String(err)}`;
  coverStatus.classList.add('error-text');
  retryCoverBtn.hidden = false;
  if (!coverJpegBytes) generateBtn.disabled = true;
}

async function renderCover() {
  retryCoverBtn.hidden = true;
  downloadCoverBtn.disabled = true;
  coverStatus.classList.remove('error-text');
  coverStatus.textContent = 'Rendering 1024×1024 cover art…';
  try {
    const { buffer } = await getSynthClient().run({ type: 'cover' });
    baseCoverImageData = new ImageData(new Uint8ClampedArray(buffer), 1024, 1024);
    await encodeCurrentCover();
  } catch (err) {
    handleCoverEncodeError(err);
  }
}

retryCoverBtn.addEventListener('click', renderCover);
customCoverText.addEventListener('change', () => {
  encodeCurrentCover().catch(handleCoverEncodeError);
});
for (const el of [metaAlbum, metaArtist]) {
  el.addEventListener('input', () => {
    if (customCoverText.checked && baseCoverImageData) {
      encodeCurrentCover().catch(handleCoverEncodeError);
    }
  });
}
downloadCoverBtn.addEventListener('click', () => {
  if (!coverJpegBytes) return;
  const blob = new Blob([coverJpegBytes], { type: 'image/jpeg' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'cover.jpg';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});

// Tracklist & 10s Audio Preview
let previewCtx = null;
let previewSource = null;
let previewBtnActive = null;
let previewAbort = null;
const previewCache = new Map();
const previewButtons = [];

function setPreviewButtonsDisabled(disabled) {
  for (const b of previewButtons) b.disabled = disabled;
}

function stopPreview() {
  if (previewAbort) {
    previewAbort.abort();
    previewAbort = null;
  }
  if (previewSource) {
    try { previewSource.stop(); } catch {}
    previewSource.disconnect();
    previewSource = null;
  }
  if (previewBtnActive) {
    previewBtnActive.textContent = 'Preview';
    previewBtnActive.disabled = activeAbort !== null;
    previewBtnActive = null;
  }
}

async function startPreview(trackIdx, btn) {
  const wasSame = previewBtnActive === btn;
  stopPreview();
  if (wasSame || activeAbort) return;

  const { valid, seed } = validateInputs();
  if (!valid) {
    metaSeed.focus();
    return;
  }

  // Create and resume AudioContext synchronously within the click gesture (Safari autoplay safety)
  try {
    if (!previewCtx) {
      try {
        previewCtx = new AudioContext({ sampleRate: SR });
      } catch {
        previewCtx = new AudioContext();
      }
    }
    if (previewCtx.state === 'suspended') {
      previewCtx.resume().catch(() => {});
    }
  } catch (err) {
    btn.textContent = 'Error';
    setTimeout(() => { if (previewBtnActive !== btn) btn.textContent = 'Preview'; }, 2000);
    return;
  }

  const abort = new AbortController();
  previewAbort = abort;
  previewBtnActive = btn;
  btn.textContent = 'Loading…';

  try {
    const cacheKey = `${trackIdx}:${seed}`;
    let interleaved = previewCache.get(cacheKey);
    if (!interleaved) {
      const { buffer } = await getSynthClient().run({ type: 'track', index: trackIdx, seed }, [], abort.signal);
      if (abort.signal.aborted) return;
      interleaved = new Float32Array(buffer);
      if (previewCache.size >= 4) previewCache.delete(previewCache.keys().next().value);
      previewCache.set(cacheKey, interleaved);
    }

    if (previewCtx.state === 'suspended') await previewCtx.resume();
    if (abort.signal.aborted) return;

    // Jump to ~18s (chorus entrance) for a representative 10s excerpt
    const totalFrames = interleaved.length / 2;
    const startFrame = Math.min(Math.max(0, Math.floor(18 * SR)), Math.max(0, totalFrames - Math.floor(10 * SR)));
    const clipFrames = Math.min(Math.floor(10 * SR), totalFrames - startFrame);
    const audioBuf = previewCtx.createBuffer(2, clipFrames, SR);
    const chL = audioBuf.getChannelData(0);
    const chR = audioBuf.getChannelData(1);
    const fade = Math.min(Math.floor(0.25 * SR), Math.floor(clipFrames / 4));
    for (let i = 0; i < clipFrames; i++) {
      const g = i < fade ? i / fade : i > clipFrames - fade ? (clipFrames - i) / fade : 1;
      const base = (startFrame + i) * 2;
      chL[i] = interleaved[base] * g;
      chR[i] = interleaved[base + 1] * g;
    }

    const src = previewCtx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(previewCtx.destination);
    previewSource = src;
    btn.textContent = 'Stop';
    src.onended = () => {
      if (previewSource === src) stopPreview();
    };
    src.start();
  } catch (err) {
    if (previewAbort === abort) previewAbort = null;
    if (previewBtnActive === btn) previewBtnActive = null;
    if (err?.name !== 'AbortError') {
      btn.textContent = 'Error';
      setTimeout(() => { if (previewBtnActive !== btn) btn.textContent = 'Preview'; }, 2000);
    }
  }
}

function renderTracklist() {
  for (const disc of [1, 2]) {
    const h = document.createElement('h3');
    h.className = 'disc-heading';
    h.textContent = `Disc ${disc}`;
    tracklistWrap.appendChild(h);

    const table = document.createElement('table');
    table.className = 'track-table';
    table.innerHTML = `<caption class="sr-only">Disc ${disc} tracks</caption><thead><tr><th scope="col">#</th><th scope="col">Title</th><th scope="col">Genre</th><th scope="col" class="num">BPM</th><th scope="col" class="num">Length</th><th scope="col" class="num">Audio</th></tr></thead>`;
    const tbody = document.createElement('tbody');

    TRACKS.forEach((tr, idx) => {
      if (tr.disc !== disc) return;
      const row = document.createElement('tr');
      const numCell = document.createElement('td');
      numCell.textContent = String(tr.num).padStart(2, '0');
      const titleCell = document.createElement('td');
      titleCell.textContent = tr.title;
      const genreCell = document.createElement('td');
      genreCell.textContent = tr.genre;
      const bpmCell = document.createElement('td');
      bpmCell.className = 'num';
      bpmCell.textContent = String(tr.bpm);
      const durCell = document.createElement('td');
      durCell.className = 'num';
      durCell.textContent = formatDuration(estimateDurationSec(tr));
      const actCell = document.createElement('td');
      actCell.className = 'num';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'secondary tiny';
      btn.textContent = 'Preview';
      btn.setAttribute('aria-label', `Preview 10 seconds of ${tr.title}`);
      btn.addEventListener('click', () => startPreview(idx, btn));
      previewButtons.push(btn);
      actCell.appendChild(btn);
      row.append(numCell, titleCell, genreCell, bpmCell, durCell, actCell);
      tbody.appendChild(row);
    });
    table.appendChild(tbody);
    tracklistWrap.appendChild(table);
  }
}

renderTracklist();
renderCover();

// FFmpeg WASM lazy loader with safe in-flight cancellation
let ffmpegInstance = null;
let ffmpegLoading = null;

async function getFFmpeg(signal) {
  if (ffmpegInstance) return ffmpegInstance;
  appendLog('Loading vendored ffmpeg.wasm (~32 MB on first load)…');
  const { FFmpeg } = await import('./vendor/ffmpeg/index.js');
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const ffmpeg = new FFmpeg();
  ffmpegLoading = ffmpeg;
  ffmpeg.on('log', ({ type, message }) => {
    if (type === 'fferr' && message.trim()) appendLog(`[ffmpeg] ${message}`);
  });
  const baseURL = new URL('./vendor/ffmpeg', window.location.href).href;
  try {
    await ffmpeg.load({
      coreURL: `${baseURL}/ffmpeg-core.js?v=0.12.10`,
      wasmURL: `${baseURL}/ffmpeg-core.wasm?v=0.12.10`,
    });
    if (signal?.aborted || ffmpegLoading !== ffmpeg) {
      ffmpeg.terminate();
      throw new DOMException('Cancelled', 'AbortError');
    }
    ffmpegInstance = ffmpeg;
    appendLog('ffmpeg.wasm loaded.');
    return ffmpeg;
  } catch (err) {
    try { ffmpeg.terminate(); } catch {}
    throw err;
  } finally {
    if (ffmpegLoading === ffmpeg) ffmpegLoading = null;
  }
}

let activeAbort = null;
cancelBtn.addEventListener('click', () => {
  if (!activeAbort) return;
  activeAbort.abort();
  if (synthClient) { synthClient.terminate(); synthClient = null; }
  if (mp3Client) { mp3Client.terminate(); mp3Client = null; }
  if (ffmpegLoading) { ffmpegLoading.terminate(); ffmpegLoading = null; }
  if (ffmpegInstance) { ffmpegInstance.terminate(); ffmpegInstance = null; }
});

generateBtn.addEventListener('click', async () => {
  if (activeAbort) return;
  stopPreview();
  const format = getSelectedFormat();
  if (!format) {
    statusText.textContent = 'Please select an output format.';
    progressWrap.classList.add('visible');
    return;
  }
  const { valid, seed } = validateInputs();
  if (!valid) {
    metaSeed.focus();
    return;
  }

  const needsFfmpeg = format.id === 'flac' || format.id === 'opus';
  const needsLame = format.id === 'mp3';
  const albumMeta = getEffectiveMeta();

  const abort = new AbortController();
  activeAbort = abort;
  const { signal } = abort;

  generateBtn.disabled = true;
  generateBtn.textContent = 'Generating…';
  generateBtn.setAttribute('aria-busy', 'true');
  setPreviewButtonsDisabled(true);
  previewCache.clear();
  cancelBtn.hidden = false;
  progressWrap.classList.add('visible');
  resetLog();
  startElapsedTimer();
  appendLog(`Using variation seed: ${seed}`);
  setProgress(2, 'Initializing…');

  let pendingSynth = null;
  try {
    const runCoverBytes = customCoverText.checked
      ? await encodeCurrentCover()
      : coverJpegBytes;
    if (!runCoverBytes) throw new Error('Cover art is not ready yet.');
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');

    const [{ Zip, ZipPassThrough }, ffmpeg] = await Promise.all([
      import('./vendor/fflate/browser.js'),
      needsFfmpeg ? getFFmpeg(signal) : Promise.resolve(null),
      needsLame ? getMp3Client().run({ type: 'prefetchMp3' }, [], signal).catch(() => {}) : Promise.resolve(),
    ]);
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    if (needsLame) appendLog('Using off-thread vendored lamejs worker (CBR 256 kbps)…');

    const artistDir = sanitizePathPart(albumMeta.artist, ALBUM_META.artist);
    const albumDirName = `${sanitizePathPart(albumMeta.album, ALBUM_META.album)} (${sanitizePathPart(albumMeta.year, ALBUM_META.year)})`;
    const folderPath = `${artistDir}/${albumDirName}`;

    const zipChunks = [];
    let zipStream;
    const zipDone = new Promise((resolve, reject) => {
      zipStream = new Zip((err, data, final) => {
        if (err) reject(err);
        else {
          if (data && data.length) zipChunks.push(data);
          if (final) resolve();
        }
      });
    });
    const addZipEntry = (entryName, bytes) => {
      const entry = new ZipPassThrough(entryName);
      zipStream.add(entry);
      entry.push(bytes, true);
    };
    addZipEntry(`${folderPath}/cover.jpg`, runCoverBytes);

    if (ffmpeg && format.embedCover) {
      await ffmpeg.writeFile('cover.jpg', runCoverBytes.slice());
    }

    const totalSteps = TRACKS.length;
    const synth = getSynthClient();
    pendingSynth = synth.run({ type: 'track', index: 0, seed }, [], signal);
    pendingSynth.catch(() => {});

    try {
      for (let idx = 0; idx < totalSteps; idx++) {
        if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
        const tr = TRACKS[idx];
        const numStr = String(tr.num).padStart(2, '0');
        setProgress(((idx + 0.1) / totalSteps) * 94 + 3, `Synthesizing ${tr.title}…`);

        const { buffer, durationSec } = await pendingSynth;
        pendingSynth = null;
        if (idx + 1 < totalSteps) {
          pendingSynth = synth.run({ type: 'track', index: idx + 1, seed }, [], signal);
          pendingSynth.catch(() => {});
        }

        const durStr = formatDuration(durationSec);
        const fileName = `${tr.disc}-${numStr} - ${tr.title}.${format.ext}`;
        setProgress(((idx + 0.55) / totalSteps) * 94 + 3, `Encoding ${fileName}…`);

        let encoded;
        if (format.ext === 'wav') {
          encoded = encodeWav(new Float32Array(buffer), format.bitDepth, format.sampleRate, {
            title: tr.title,
            artist: albumMeta.artist,
            album: albumMeta.album,
            year: albumMeta.year,
            genre: tr.genre,
            trackNum: tr.num,
          });
        } else if (needsLame) {
          const coverCopy = runCoverBytes.slice().buffer;
          const res = await getMp3Client().run(
            { type: 'encodeMp3', buffer, track: tr, albumMeta, coverBuffer: coverCopy },
            [buffer, coverCopy],
            signal
          );
          encoded = new Uint8Array(res.buffer);
        } else {
          const outName = `out.${format.ext}`;
          // Use FFmpeg's built-in opus encoder in WASM (libopus triggers WASM memory errors)
          const browserFormat = format.id === 'opus'
            ? { ...format, codecArgs: ['-c:a', 'opus', '-strict', '-2', '-b:a', '128k'] }
            : format;
          const args = buildFfmpegTrackArgs(tr, browserFormat, {
            inputPath: 'input.f32',
            coverInputPath: 'cover.jpg',
            outputPath: outName,
            albumMeta,
            loudnorm: false,
          });
          try {
            await ffmpeg.writeFile('input.f32', new Uint8Array(buffer));
            const exitCode = await ffmpeg.exec(args);
            if (exitCode !== 0) {
              throw new Error(`ffmpeg failed on ${fileName} (exit code ${exitCode})`);
            }
            encoded = await ffmpeg.readFile(outName);
          } finally {
            if (ffmpegInstance === ffmpeg) {
              await ffmpeg.deleteFile(outName).catch(() => {});
              await ffmpeg.deleteFile('input.f32').catch(() => {});
            }
          }
        }

        addZipEntry(`${folderPath}/${fileName}`, encoded);
        encoded = null;
        appendLog(`[${idx + 1}/${totalSteps}] ${fileName} (${durStr} | ${tr.genre})`);
      }
    } finally {
      if (ffmpeg && format.embedCover && ffmpegInstance === ffmpeg) {
        await ffmpeg.deleteFile('cover.jpg').catch(() => {});
      }
    }

    setProgress(98, 'Finalizing .zip archive…');
    zipStream.end();
    await zipDone;
    const zipBlob = new Blob(zipChunks, { type: 'application/zip' });
    const zipName = `test-music-album-${format.id}.zip`;
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = zipName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);

    setProgress(100, `Done! Downloaded ${zipName}`);
    appendLog(`\nComplete! Downloaded ${zipName}.`);
  } catch (err) {
    if (err?.name === 'AbortError' || signal.aborted) {
      appendLog('\nCancelled.');
      setProgress(0, 'Cancelled.');
    } else {
      abort.abort();
      console.error(err);
      const msg = err?.message || String(err);
      appendLog(`\nError: ${msg}`);
      statusText.textContent = `Error: ${msg}`;
    }
  } finally {
    stopElapsedTimer();
    activeAbort = null;
    cancelBtn.hidden = true;
    generateBtn.textContent = 'Generate & Download .zip';
    generateBtn.removeAttribute('aria-busy');
    generateBtn.disabled = !coverJpegBytes;
    setPreviewButtonsDisabled(false);
  }
});
