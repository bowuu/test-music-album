#!/usr/bin/env node
/**
 * Self-contained 2-Disc, 10-Track Test Music Album Generator for Plex & Music Players
 * - Zero npm dependencies (Node.js 18+; uses ffmpeg on PATH, vendored WASM fallback,
 *   and pure-JS RIFF/WAVE encoding directly for --format wav)
 * - Generates flat multi-disc Plex folder layout, .plexignore, 1024x1024 cover.jpg,
 *   and 10 distinct multi-section synthesized tracks (1:25-1:43 each) normalized to -14 LUFS
 *   with metadata tags in MP3 V0 (--format mp3), FLAC (--format flac), Opus 128k (--format opus),
 *   or WAV 16-bit (--format wav).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import {
  ALBUM_META,
  FORMATS,
  SR,
  TRACKS,
  buildFfmpegTrackArgs,
  encodeWav,
  formatDuration,
  parseSeedInput,
  renderCoverPixels,
  sanitizePathPart,
  synthesizeTrack,
} from './album_core.mjs';

const THIS_FILE = fileURLToPath(import.meta.url);
const DEFAULT_JOBS = Math.max(1, Math.min(4, os.cpus().length || 2));

// Worker-thread mode for parallel track synthesis
if (!isMainThread && workerData?.__albumSynthWorker) {
  parentPort.on('message', ({ id, index, seed }) => {
    try {
      const track = TRACKS[index];
      const t0 = Date.now();
      const { samples, durationSec } = synthesizeTrack(track, index, seed);
      const synthMs = Date.now() - t0;
      parentPort.postMessage(
        { id, ok: true, index, buffer: samples.buffer, durationSec, synthMs },
        [samples.buffer]
      );
    } catch (err) {
      parentPort.postMessage({ id, ok: false, error: err?.message || String(err) });
    }
  });
}

function printHelp() {
  const formatLines = Object.values(FORMATS)
    .map((f) => `  ${f.id.padEnd(6)} ${f.label.padEnd(24)} ${f.description}`)
    .join('\n');

  console.log(`Usage: node generate_album.mjs [options]

Options:
  -f, --format <name>     Output format: mp3, flac, opus, wav, all, or comma-separated (default: mp3)
  -j, --jobs <n>          Concurrent synthesis/encode jobs (default: ${DEFAULT_JOBS}; synthesis capped at 4)
  -o, --out <dir>         Custom output album directory
  -s, --seed <n>          Variation seed (non-negative integer, default: 1337)
      --album <name>      Custom album tag (default: "${ALBUM_META.album}")
      --artist <name>     Custom artist tag (default: "${ALBUM_META.artist}")
      --album-artist <s>  Custom album artist tag (defaults to --artist when set)
      --year <year>       Custom year/date tag (default: "${ALBUM_META.year}")
      --loudnorm          Enable optional FFmpeg single-pass loudnorm filter (pure-JS BS.1770 runs by default)
      --regen-cover       Force-regenerate cover.jpg even if it already exists
  -h, --help              Show this help message and exit

Available formats:
${formatLines}

Examples:
  node generate_album.mjs
  node generate_album.mjs --format flac
  node generate_album.mjs --format all --jobs 4
  node generate_album.mjs --format opus --regen-cover --out ./output`);
}

export function parseFormats(raw) {
  const tokens = String(raw ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) {
    throw new Error(`Empty format value. Expected one of: ${Object.keys(FORMATS).join(', ')}, all`);
  }

  const selected = [];
  const seen = new Set();
  for (const token of tokens) {
    const ids = token === 'all' ? Object.keys(FORMATS) : [token];
    for (const id of ids) {
      const format = FORMATS[id];
      if (!format) {
        throw new Error(`Unsupported format "${id}". Expected one of: ${Object.keys(FORMATS).join(', ')}, all`);
      }
      if (!seen.has(id)) {
        seen.add(id);
        selected.push(format);
      }
    }
  }
  return selected;
}

export function parseArgs(argv) {
  let formatSpec = 'mp3';
  let jobs = DEFAULT_JOBS;
  let outDir = null;
  let seed = 1337;
  let regenCover = false;
  let loudnorm = false;
  let album = ALBUM_META.album;
  let artist = ALBUM_META.artist;
  let albumArtist = null;
  let artistExplicit = false;
  let year = ALBUM_META.year;
  let help = false;

  // Allow negative numbers and hyphen-prefixed strings for text/seed flags
  const KNOWN_FLAGS = new Set([
    '-h', '--help', '--regen-cover', '--loudnorm',
    '-f', '--format', '-j', '--jobs', '-o', '--out', '-s', '--seed',
    '--album', '--artist', '--album-artist', '--year',
  ]);
  const takeValue = (flag, idx, allowHyphen = false) => {
    const val = argv[idx + 1];
    if (val === undefined || val === '') {
      throw new Error(`Missing value for ${flag}.`);
    }
    if (!allowHyphen && val.startsWith('-') && KNOWN_FLAGS.has(val.split('=')[0])) {
      throw new Error(`Missing value for ${flag}.`);
    }
    if (!allowHyphen && val.startsWith('-')) {
      throw new Error(`Missing value for ${flag}.`);
    }
    return val;
  };

  const parsePositiveInt = (flag, raw) => {
    const trimmed = String(raw).trim();
    if (!/^\d+$/.test(trimmed)) {
      throw new Error(`Invalid value for ${flag}: "${raw}". Expected a positive integer.`);
    }
    const v = Number(trimmed);
    if (!Number.isSafeInteger(v) || v < 1) {
      throw new Error(`Invalid value for ${flag}: "${raw}". Expected a positive integer.`);
    }
    return v;
  };

  const parseSeed = (flag, raw) => {
    const parsed = parseSeedInput(raw);
    if (parsed === null) {
      throw new Error(`Invalid value for ${flag}: "${raw}". Expected an integer from 0 to 4294967295.`);
    }
    return parsed;
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      help = true;
    } else if (arg === '--regen-cover') {
      regenCover = true;
    } else if (arg === '--loudnorm') {
      loudnorm = true;
    } else if (arg === '-f' || arg === '--format') {
      formatSpec = takeValue(arg, i++);
    } else if (arg.startsWith('--format=')) {
      formatSpec = arg.slice('--format='.length);
      if (!formatSpec) throw new Error('Missing value for --format.');
    } else if (arg === '-j' || arg === '--jobs') {
      jobs = parsePositiveInt(arg, takeValue(arg, i++, true));
    } else if (arg.startsWith('--jobs=')) {
      jobs = parsePositiveInt('--jobs', arg.slice('--jobs='.length));
    } else if (arg === '-o' || arg === '--out') {
      outDir = takeValue(arg, i++, true);
    } else if (arg.startsWith('--out=')) {
      outDir = arg.slice('--out='.length);
      if (!outDir) throw new Error('Missing value for --out.');
    } else if (arg === '-s' || arg === '--seed') {
      seed = parseSeed(arg, takeValue(arg, i++, true));
    } else if (arg.startsWith('--seed=')) {
      seed = parseSeed('--seed', arg.slice('--seed='.length));
    } else if (arg === '--album') {
      album = takeValue(arg, i++, true).trim() || ALBUM_META.album;
    } else if (arg.startsWith('--album=')) {
      album = arg.slice('--album='.length).trim() || ALBUM_META.album;
    } else if (arg === '--artist') {
      artist = takeValue(arg, i++, true).trim() || ALBUM_META.artist;
      artistExplicit = true;
    } else if (arg.startsWith('--artist=')) {
      artist = arg.slice('--artist='.length).trim() || ALBUM_META.artist;
      artistExplicit = true;
    } else if (arg === '--album-artist') {
      albumArtist = takeValue(arg, i++, true).trim() || null;
    } else if (arg.startsWith('--album-artist=')) {
      albumArtist = arg.slice('--album-artist='.length).trim() || null;
    } else if (arg === '--year') {
      year = takeValue(arg, i++, true).trim() || ALBUM_META.year;
    } else if (arg.startsWith('--year=')) {
      year = arg.slice('--year='.length).trim() || ALBUM_META.year;
    } else {
      throw new Error(`Unknown option: ${arg}. Run with --help to see supported options.`);
    }
  }

  const effectiveAlbumArtist = albumArtist ?? (artistExplicit ? artist : ALBUM_META.albumArtist);

  return {
    formats: parseFormats(formatSpec),
    jobs,
    outDir,
    seed,
    regenCover,
    loudnorm,
    albumMeta: { ...ALBUM_META, album, artist, albumArtist: effectiveAlbumArtist, year },
    help,
  };
}

// ============================================================================
// PROCESS & WORKER HELPERS
// ============================================================================
const activeTempFiles = new Set();
const activeChildren = new Set();
const activeWorkers = new Set();

function cleanupTempFiles() {
  for (const tmp of activeTempFiles) {
    try { fs.rmSync(tmp, { force: true }); } catch {}
  }
  activeTempFiles.clear();
}

function makeTmpPath(targetPath, ext) {
  return `${targetPath}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 8)}.${ext}`;
}

function createSemaphore(limit) {
  let active = 0;
  const queue = [];
  return async (fn) => {
    if (active >= limit) {
      await new Promise((resolve) => queue.push(resolve));
    }
    active++;
    try {
      return await fn();
    } finally {
      active--;
      if (queue.length > 0) queue.shift()();
    }
  };
}

export function isInsideDir(childPath, parentDir) {
  const normChild = process.platform === 'win32' ? path.resolve(childPath).toLowerCase() : path.resolve(childPath);
  const normParent = process.platform === 'win32' ? path.resolve(parentDir).toLowerCase() : path.resolve(parentDir);
  const rel = path.relative(normParent, normChild);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

function createSynthPool(size) {
  if (size <= 1) {
    return {
      async synthesize(index, seed) {
        const t0 = Date.now();
        const { samples, durationSec } = synthesizeTrack(TRACKS[index], index, seed);
        return { samples, durationSec, synthMs: Date.now() - t0 };
      },
      async close() {},
    };
  }

  const workers = [];
  const idle = [];
  const waiters = [];
  const pending = new Map();
  let nextId = 1;
  let closed = false;

  const removeFromIdle = (w) => {
    const idx = idle.indexOf(w);
    if (idx !== -1) idle.splice(idx, 1);
  };

  const failWorker = (w, err) => {
    activeWorkers.delete(w);
    removeFromIdle(w);
    for (const [id, entry] of pending) {
      if (entry.worker === w) {
        pending.delete(id);
        entry.reject(err);
      }
    }
    if (activeWorkers.size === 0 && waiters.length > 0) {
      while (waiters.length > 0) waiters.shift().reject(err);
    }
  };

  const spawnOne = () => {
    const w = new Worker(THIS_FILE, { workerData: { __albumSynthWorker: true } });
    activeWorkers.add(w);
    w.on('message', (msg) => {
      const entry = pending.get(msg.id);
      if (entry) {
        pending.delete(msg.id);
        if (msg.ok) {
          entry.resolve({
            samples: new Float32Array(msg.buffer),
            durationSec: msg.durationSec,
            synthMs: msg.synthMs,
          });
        } else {
          entry.reject(new Error(msg.error));
        }
      }
      if (!closed && activeWorkers.has(w)) {
        if (waiters.length > 0) waiters.shift().resolve(w);
        else idle.push(w);
      }
    });
    w.on('error', (err) => {
      failWorker(w, err);
    });
    w.on('exit', (code) => {
      if (!closed) {
        failWorker(w, new Error(`Synthesis worker exited unexpectedly (code ${code}).`));
      } else {
        activeWorkers.delete(w);
        removeFromIdle(w);
      }
    });
    workers.push(w);
    idle.push(w);
  };

  for (let i = 0; i < size; i++) spawnOne();

  const acquire = () => {
    if (idle.length > 0) return Promise.resolve(idle.pop());
    if (activeWorkers.size === 0) return Promise.reject(new Error('All synthesis workers exited.'));
    return new Promise((resolve, reject) => waiters.push({ resolve, reject }));
  };

  return {
    async synthesize(index, seed) {
      if (closed) throw new Error('Synth pool closed');
      const w = await acquire();
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { worker: w, resolve, reject });
        w.postMessage({ id, index, seed });
      });
    },
    async close() {
      closed = true;
      const err = new Error('Synth pool closed');
      while (waiters.length > 0) waiters.shift().reject(err);
      for (const [id, entry] of pending) {
        pending.delete(id);
        entry.reject(err);
      }
      await Promise.all(
        workers.map(async (w) => {
          activeWorkers.delete(w);
          await w.terminate();
        })
      );
    },
  };
}

let wasmCorePromise = null;
let wasmCachedCoverPath = null;
let wasmHasCover = false;
const withWasmLock = createSemaphore(1);

async function getWasmCore(projectRoot) {
  if (!wasmCorePromise) {
    wasmCorePromise = (async () => {
      const corePath = path.join(projectRoot, 'vendor', 'ffmpeg', 'ffmpeg-core.js');
      const wasmPath = path.join(projectRoot, 'vendor', 'ffmpeg', 'ffmpeg-core.wasm');
      if (!globalThis.self) {
        globalThis.self = { location: { href: pathToFileURL(corePath).href } };
      }
      const mod = await import(pathToFileURL(corePath).href);
      const createFFmpegCore = mod.default;
      const wasmBinary = fs.readFileSync(wasmPath);
      const core = await createFFmpegCore({ wasmBinary });
      const logs = [];
      core.setLogger(({ message }) => {
        if (message) {
          logs.push(message);
          if (logs.length > 40) logs.shift();
        }
      });
      core._recentLogs = logs;
      return core;
    })().catch((err) => {
      wasmCorePromise = null;
      throw err;
    });
  }
  return wasmCorePromise;
}

function hasVendorCore(projectRoot) {
  const corePath = path.join(projectRoot, 'vendor', 'ffmpeg', 'ffmpeg-core.js');
  const wasmPath = path.join(projectRoot, 'vendor', 'ffmpeg', 'ffmpeg-core.wasm');
  return fs.existsSync(corePath) && fs.existsSync(wasmPath);
}

function ensureFfmpegBackend(projectRoot) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', ['-version'], { stdio: 'ignore' });
    proc.on('error', () => {
      if (hasVendorCore(projectRoot)) resolve('wasm');
      else reject(new Error('ffmpeg is required on PATH and vendored vendor/ffmpeg/ffmpeg-core.js was not found.'));
    });
    proc.on('close', (code) => {
      if (code === 0) resolve('native');
      else if (hasVendorCore(projectRoot)) resolve('wasm');
      else reject(new Error(`ffmpeg check failed with code ${code}.`));
    });
  });
}

function runFfmpegWithInput(args, bufferOrView) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
    activeChildren.add(proc);
    let stderr = '';
    let settled = false;
    const finish = (fn) => {
      if (settled) return;
      settled = true;
      activeChildren.delete(proc);
      fn();
    };
    proc.stderr.on('data', (d) => {
      if (stderr.length < 32768) stderr += d.toString();
    });
    proc.on('error', (err) => {
      finish(() => reject(new Error(`Failed to start ffmpeg: ${err.message}`)));
    });
    let streamClosed = false;
    proc.stdin.on('error', (err) => {
      streamClosed = true;
      if (err.code !== 'EPIPE') {
        try { proc.kill('SIGTERM'); } catch {}
        finish(() => reject(err));
      }
    });
    proc.stdin.on('close', () => { streamClosed = true; });

    proc.on('close', (code) => {
      finish(() => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg exited with code ${code}:\n${stderr.trim()}`));
      });
    });

    const bytes = Buffer.isBuffer(bufferOrView)
      ? bufferOrView
      : Buffer.from(bufferOrView.buffer, bufferOrView.byteOffset, bufferOrView.byteLength);

    const CHUNK = 65536;
    let offset = 0;
    const pump = () => {
      while (offset < bytes.length && !streamClosed) {
        const end = Math.min(offset + CHUNK, bytes.length);
        const ok = proc.stdin.write(bytes.subarray(offset, end));
        offset = end;
        if (!ok) {
          proc.stdin.once('drain', pump);
          return;
        }
      }
      if (!streamClosed) proc.stdin.end();
    };
    pump();
  });
}

async function runFfmpegAtomic(buildArgs, outPath, tmpPath, bufferOrView) {
  activeTempFiles.add(tmpPath);
  try {
    await runFfmpegWithInput(buildArgs(tmpPath), bufferOrView);
    fs.renameSync(tmpPath, outPath);
  } finally {
    activeTempFiles.delete(tmpPath);
    try { fs.rmSync(tmpPath, { force: true }); } catch {}
  }
}

async function runFfmpegWasmAtomic(projectRoot, buildArgs, outPath, tmpPath, bufferOrView, coverHostPath = null) {
  const bytes = Buffer.isBuffer(bufferOrView)
    ? bufferOrView
    : new Uint8Array(bufferOrView.buffer, bufferOrView.byteOffset, bufferOrView.byteLength);
  const ext = path.extname(outPath) || '.bin';
  const memIn = 'input.raw';
  const memOut = `output${ext}`;
  const memCover = coverHostPath ? 'cover.jpg' : null;

  activeTempFiles.add(tmpPath);
  try {
    const outData = await withWasmLock(async () => {
      const core = await getWasmCore(projectRoot);
      core._recentLogs.length = 0;
      const args = buildArgs(memIn, memCover, memOut);
      core.FS.writeFile(memIn, bytes);
      try {
        // Cache cover.jpg inside WASM MEMFS across tracks instead of re-reading per encode
        if (memCover && (!wasmHasCover || wasmCachedCoverPath !== coverHostPath)) {
          core.FS.writeFile(memCover, fs.readFileSync(coverHostPath));
          wasmCachedCoverPath = coverHostPath;
          wasmHasCover = true;
        }
        core.setTimeout(-1);
        core.exec(...args);
        const ret = core.ret;
        if (ret !== 0) {
          throw new Error(`ffmpeg-wasm exited with code ${ret}:\n${core._recentLogs.slice(-10).join('\n')}`);
        }
        return core.FS.readFile(memOut);
      } finally {
        try { core.reset(); } catch {}
        try { core.FS.unlink(memOut); } catch {}
        try { core.FS.unlink(memIn); } catch {}
      }
    });
    fs.writeFileSync(tmpPath, outData);
    fs.renameSync(tmpPath, outPath);
  } finally {
    activeTempFiles.delete(tmpPath);
    try { fs.rmSync(tmpPath, { force: true }); } catch {}
  }
}

async function generateCoverArt(coverPath, backend, projectRoot, forceRegen = false) {
  if (backend !== 'native') {
    if (forceRegen) {
      throw new Error('--regen-cover requires native ffmpeg on PATH (vendored WASM core lacks MJPEG encode support).');
    }
    const repoCover = path.join(projectRoot, ALBUM_META.artist, `${ALBUM_META.album} (${ALBUM_META.year})`, 'cover.jpg');
    if (fs.existsSync(coverPath)) return;
    if (fs.existsSync(repoCover)) {
      fs.copyFileSync(repoCover, coverPath);
      console.log('(copied repo cover.jpg; native ffmpeg required to re-encode from pixels)');
      return;
    }
    throw new Error('Generating cover.jpg from pixels requires native ffmpeg on PATH (vendored WASM core lacks MJPEG encode support).');
  }
  const rgb = renderCoverPixels(3);
  await runFfmpegAtomic(
    (tmpPath) => [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '1024x1024', '-i', 'pipe:0',
      '-frames:v', '1', '-q:v', '2', tmpPath,
    ],
    coverPath,
    makeTmpPath(coverPath, 'jpg'),
    rgb
  );
}

async function encodeTrack(track, pcmFloat32, coverPath, outPath, format, backend, projectRoot, albumMeta, loudnorm) {
  // Use pure-JS RIFF/WAVE encoder directly when loudnorm is off (zero dependency, matches browser)
  if (format.id === 'wav' && !loudnorm) {
    const tmpPath = makeTmpPath(outPath, format.ext);
    activeTempFiles.add(tmpPath);
    try {
      const wavBytes = encodeWav(pcmFloat32, format.bitDepth || 16, format.sampleRate || SR, {
        title: track.title,
        artist: albumMeta.artist,
        album: albumMeta.album,
        year: albumMeta.year,
        genre: track.genre,
        trackNum: track.num,
      });
      fs.writeFileSync(tmpPath, wavBytes);
      fs.renameSync(tmpPath, outPath);
    } finally {
      activeTempFiles.delete(tmpPath);
      try { fs.rmSync(tmpPath, { force: true }); } catch {}
    }
    return;
  }

  if (backend === 'wasm') {
    const wasmFormat = format.id === 'opus'
      ? { ...format, codecArgs: ['-c:a', 'opus', '-strict', '-2', '-b:a', '128k'] }
      : format;
    await runFfmpegWasmAtomic(
      projectRoot,
      (inName, covName, outName) =>
        buildFfmpegTrackArgs(track, wasmFormat, {
          inputPath: inName,
          coverInputPath: covName,
          outputPath: outName,
          albumMeta,
          loudnorm,
        }),
      outPath,
      makeTmpPath(outPath, format.ext),
      pcmFloat32,
      format.embedCover ? coverPath : null
    );
    return;
  }

  const buildArgs = (targetPath) =>
    buildFfmpegTrackArgs(track, format, {
      inputPath: 'pipe:0',
      coverInputPath: coverPath,
      outputPath: targetPath,
      albumMeta,
      loudnorm,
    });

  await runFfmpegAtomic(buildArgs, outPath, makeTmpPath(outPath, format.ext), pcmFloat32);
}

// ============================================================================
// MAIN ENTRYPOINT
// ============================================================================
async function main() {
  const { formats, jobs, outDir, seed, regenCover, loudnorm, albumMeta, help } = parseArgs(process.argv.slice(2));
  if (help) {
    printHelp();
    return;
  }

  const projectRoot = path.dirname(THIS_FILE);
  const resolvedRoot = path.resolve(projectRoot);
  const needsFfmpeg = loudnorm || formats.some((f) => f.id !== 'wav');
  const ffmpegBackend = needsFfmpeg
    ? await ensureFfmpegBackend(projectRoot)
    : 'none';

  const artistDir = sanitizePathPart(albumMeta.artist, ALBUM_META.artist);
  const albumDirName = `${sanitizePathPart(albumMeta.album, ALBUM_META.album)} (${sanitizePathPart(albumMeta.year, ALBUM_META.year)})`;
  const defaultAlbumDir = path.resolve(projectRoot, artistDir, albumDirName);
  if (!outDir && !isInsideDir(defaultAlbumDir, resolvedRoot)) {
    throw new Error(`Resolved default output directory escapes repository root: ${defaultAlbumDir}`);
  }
  const albumDir = outDir ? path.resolve(outDir) : defaultAlbumDir;
  const coverPath = path.join(albumDir, 'cover.jpg');
  const plexIgnorePath = path.join(projectRoot, '.plexignore');

  fs.mkdirSync(albumDir, { recursive: true });
  const formatSummary = formats.map((f) => `${f.label} (${f.id})`).join(', ');
  const backendLabel =
    ffmpegBackend === 'none' ? 'pure-JS WAV' :
    ffmpegBackend === 'wasm' ? 'FFmpeg WASM (vendored fallback)' : 'native ffmpeg';
  console.log(`Formats: ${formatSummary} | Jobs: ${jobs} | Seed: ${seed} | Encoder: ${backendLabel}${loudnorm ? ' | loudnorm: on' : ''}`);

  // 1. Create .plexignore when writing inside the repository root (preserve user customizations)
  if (isInsideDir(albumDir, resolvedRoot) && !fs.existsSync(plexIgnorePath)) {
    const plexIgnoreContent = [
      '# Ignore generator scripts, web app, docs, and temporary files',
      'generate_album.mjs',
      'album_core.mjs',
      'app.js',
      'index.html',
      'vendor/',
      '*.wasm',
      '*.md',
      'LICENSE',
      '*.mjs',
      '*.js',
      '*.html',
      '*.py',
      '*.ps1',
      '*.sh',
      '*.tmp',
      '*.wav',
      '*.raw',
      '*.log',
      '',
    ].join('\n');
    fs.writeFileSync(plexIgnorePath, plexIgnoreContent, 'utf8');
    console.log(`Created: ${plexIgnorePath}`);
  }

  // 2. Create or reuse 1024x1024 cover.jpg
  if (regenCover || !fs.existsSync(coverPath)) {
    process.stdout.write('Generating 1024x1024 cover.jpg ("Album Art")... ');
    await generateCoverArt(coverPath, ffmpegBackend, projectRoot, regenCover);
    console.log('done.');
  } else {
    console.log(`Using existing cover art: ${coverPath}`);
  }

  // 3. Synthesize tracks in parallel worker threads & encode with bounded concurrency
  const startAll = Date.now();
  const totalTasks = TRACKS.length * formats.length;
  const countWidth = String(totalTasks).length;
  const synthWorkers = Math.min(TRACKS.length, Math.max(1, Math.min(jobs, 4)));
  const synthPool = createSynthPool(synthWorkers);
  const withEncodeSlot = createSemaphore(ffmpegBackend === 'wasm' ? 1 : jobs);
  let nextTrackIdx = 0;
  let completedTasks = 0;

  try {
    const runTrackWorker = async () => {
      while (nextTrackIdx < TRACKS.length) {
        const idx = nextTrackIdx++;
        const tr = TRACKS[idx];
        const numStr = String(tr.num).padStart(2, '0');
        const { samples, durationSec, synthMs } = await synthPool.synthesize(idx, seed);
        const durStr = formatDuration(durationSec);
        const synthSec = (synthMs / 1000).toFixed(1);

        await Promise.all(
          formats.map((format) =>
            withEncodeSlot(async () => {
              const fileName = `${tr.disc}-${numStr} - ${tr.title}.${format.ext}`;
              const outPath = path.join(albumDir, fileName);
              const t0 = Date.now();
              await encodeTrack(tr, samples, coverPath, outPath, format, ffmpegBackend, projectRoot, albumMeta, loudnorm);
              const encSec = ((Date.now() - t0) / 1000).toFixed(1);
              const done = ++completedTasks;
              console.log(
                `[${String(done).padStart(countWidth, '0')}/${totalTasks}] ${fileName.padEnd(36)} | ${durStr} | ${tr.bpm} BPM | ${tr.genre.padEnd(20)} (synth ${synthSec}s, enc ${encSec}s)`
              );
            })
          )
        );
      }
    };

    const trackConcurrency = Math.min(TRACKS.length, synthWorkers);
    await Promise.all(Array.from({ length: trackConcurrency }, runTrackWorker));
  } finally {
    await synthPool.close();
    if (wasmCorePromise && wasmHasCover) {
      try {
        const core = await wasmCorePromise;
        core.FS.unlink('cover.jpg');
      } catch {}
      wasmHasCover = false;
      wasmCachedCoverPath = null;
    }
  }

  const totalTime = ((Date.now() - startAll) / 1000).toFixed(1);
  console.log(`\nComplete! Generated ${totalTasks} track files at:\n${albumDir} (${totalTime}s)`);
}

const resolvedArg1 = process.argv[1] ? path.resolve(process.argv[1]) : '';
const isMain = isMainThread && resolvedArg1 !== '' && (
  process.platform === 'win32'
    ? resolvedArg1.toLowerCase() === THIS_FILE.toLowerCase()
    : resolvedArg1 === THIS_FILE
);
if (isMain) {
  let exiting = false;
  process.on('exit', cleanupTempFiles);
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      if (exiting) return;
      exiting = true;
      const code = sig === 'SIGINT' ? 130 : 143;
      for (const w of activeWorkers) {
        try { w.terminate(); } catch {}
      }
      if (activeChildren.size === 0) {
        cleanupTempFiles();
        process.exit(code);
      }
      for (const proc of activeChildren) {
        try { proc.kill('SIGTERM'); } catch {}
      }
      setTimeout(() => {
        cleanupTempFiles();
        process.exit(code);
      }, 200).unref();
    });
  }

  main().catch((err) => {
    for (const w of activeWorkers) {
      try { w.terminate(); } catch {}
    }
    for (const proc of activeChildren) {
      try { proc.kill('SIGTERM'); } catch {}
    }
    cleanupTempFiles();
    console.error('\nError:', err.message);
    process.exit(1);
  });
}
