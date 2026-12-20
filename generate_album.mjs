#!/usr/bin/env node
/**
 * Self-contained 2-Disc, 10-Track Test Music Album Generator for Plex & Music Players
 * - Zero npm dependencies (Node.js 18+ & ffmpeg on PATH)
 * - Generates flat multi-disc Plex folder layout, .plexignore, 1024x1024 cover.jpg,
 *   and 10 distinct multi-section synthesized tracks (1:25-1:43 each) with loudnorm (-14 LUFS)
 *   and metadata tags in your choice of MP3 V0 (--format mp3), FLAC (--format flac),
 *   or 128 kbps Opus (--format opus).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import {
  ALBUM_META,
  FORMATS,
  TRACKS,
  buildFfmpegTrackArgs,
  formatDuration,
  renderCoverPixels,
  synthesizeTrack,
} from './album_core.mjs';

const DEFAULT_JOBS = Math.max(1, Math.min(4, os.cpus().length || 2));

function printHelp() {
  const formatLines = Object.values(FORMATS)
    .map((f) => `  ${f.id.padEnd(6)} ${f.label.padEnd(24)} ${f.description}`)
    .join('\n');

  console.log(`Usage: node generate_album.mjs [options]

Options:
  -f, --format <name>     Output format: mp3, flac, opus, wav, all, or comma-separated (default: mp3)
  -j, --jobs <n>          Concurrent ffmpeg encodes (default: ${DEFAULT_JOBS})
  -o, --out <dir>         Custom output album directory
  -s, --seed <n>          Variation seed (non-negative integer, default: 1337)
      --album <name>      Custom album tag (default: "${ALBUM_META.album}")
      --artist <name>     Custom artist tag (default: "${ALBUM_META.artist}")
      --album-artist <s>  Custom album artist tag (default: "${ALBUM_META.albumArtist}")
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

function parseFormats(raw) {
  const tokens = raw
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

function parseArgs(argv) {
  let formatSpec = 'mp3';
  let jobs = DEFAULT_JOBS;
  let outDir = null;
  let seed = 1337;
  let regenCover = false;
  let loudnorm = false;
  let album = ALBUM_META.album;
  let artist = ALBUM_META.artist;
  let albumArtist = ALBUM_META.albumArtist;
  let year = ALBUM_META.year;
  let help = false;

  const takeValue = (flag, idx) => {
    const val = argv[idx + 1];
    if (!val || val.startsWith('-')) {
      throw new Error(`Missing value for ${flag}.`);
    }
    return val;
  };

  const parsePositiveInt = (flag, raw) => {
    const v = Number(raw);
    if (!Number.isInteger(v) || v < 1) {
      throw new Error(`Invalid value for ${flag}: "${raw}". Expected a positive integer.`);
    }
    return v;
  };

  const parseSeed = (flag, raw) => {
    const v = Number(raw);
    if (!Number.isInteger(v) || v < 0 || v > 4294967295) {
      throw new Error(`Invalid value for ${flag}: "${raw}". Expected an integer from 0 to 4294967295.`);
    }
    return v >>> 0;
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
      jobs = parsePositiveInt(arg, takeValue(arg, i++));
    } else if (arg.startsWith('--jobs=')) {
      jobs = parsePositiveInt('--jobs', arg.slice('--jobs='.length));
    } else if (arg === '-o' || arg === '--out') {
      outDir = takeValue(arg, i++);
    } else if (arg.startsWith('--out=')) {
      outDir = arg.slice('--out='.length);
      if (!outDir) throw new Error('Missing value for --out.');
    } else if (arg === '-s' || arg === '--seed') {
      seed = parseSeed(arg, takeValue(arg, i++));
    } else if (arg.startsWith('--seed=')) {
      seed = parseSeed('--seed', arg.slice('--seed='.length));
    } else if (arg === '--album') {
      album = takeValue(arg, i++);
    } else if (arg.startsWith('--album=')) {
      album = arg.slice('--album='.length) || ALBUM_META.album;
    } else if (arg === '--artist') {
      artist = takeValue(arg, i++);
    } else if (arg.startsWith('--artist=')) {
      artist = arg.slice('--artist='.length) || ALBUM_META.artist;
    } else if (arg === '--album-artist') {
      albumArtist = takeValue(arg, i++);
    } else if (arg.startsWith('--album-artist=')) {
      albumArtist = arg.slice('--album-artist='.length) || ALBUM_META.albumArtist;
    } else if (arg === '--year') {
      year = takeValue(arg, i++);
    } else if (arg.startsWith('--year=')) {
      year = arg.slice('--year='.length) || ALBUM_META.year;
    } else {
      throw new Error(`Unknown option: ${arg}. Run with --help to see supported options.`);
    }
  }

  return {
    formats: parseFormats(formatSpec),
    jobs,
    outDir,
    seed,
    regenCover,
    loudnorm,
    albumMeta: { ...ALBUM_META, album, artist, albumArtist, year },
    help,
  };
}

// ============================================================================
// FFMPEG PROCESS HELPER (Streams Float32 PCM cleanly with backpressure)
// ============================================================================
const activeTempFiles = new Set();
const activeChildren = new Set();

function cleanupTempFiles() {
  for (const tmp of activeTempFiles) {
    try { fs.rmSync(tmp, { force: true }); } catch {}
  }
  activeTempFiles.clear();
}

function makeTmpPath(targetPath, ext) {
  return `${targetPath}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 8)}.${ext}`;
}

let exiting = false;
process.on('exit', cleanupTempFiles);
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    if (exiting) return;
    exiting = true;
    const code = sig === 'SIGINT' ? 130 : 143;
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

let wasmCorePromise = null;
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
    })();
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
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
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
      if (memCover) core.FS.writeFile(memCover, fs.readFileSync(coverHostPath));
      try {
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
        if (memCover) { try { core.FS.unlink(memCover); } catch {} }
      }
    });
    fs.writeFileSync(tmpPath, outData);
    fs.renameSync(tmpPath, outPath);
  } finally {
    activeTempFiles.delete(tmpPath);
    try { fs.rmSync(tmpPath, { force: true }); } catch {}
  }
}

async function generateCoverArt(coverPath, backend, projectRoot) {
  if (backend === 'wasm') {
    const repoCover = path.join(projectRoot, ALBUM_META.artist, `${ALBUM_META.album} (${ALBUM_META.year})`, 'cover.jpg');
    if (fs.existsSync(coverPath)) {
      console.log('(WASM fallback cannot encode MJPEG directly; keeping existing cover.jpg)');
      return;
    }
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

// ============================================================================
// MAIN ENTRYPOINT
// ============================================================================
async function main() {
  const { formats, jobs, outDir, seed, regenCover, loudnorm, albumMeta, help } = parseArgs(process.argv.slice(2));
  if (help) {
    printHelp();
    return;
  }

  const projectRoot = path.dirname(fileURLToPath(import.meta.url));
  const ffmpegBackend = await ensureFfmpegBackend(projectRoot);

  const defaultAlbumDir = path.join(projectRoot, albumMeta.artist, `${albumMeta.album} (${albumMeta.year})`);
  const albumDir = outDir ? path.resolve(outDir) : defaultAlbumDir;
  const coverPath = path.join(albumDir, 'cover.jpg');
  const plexIgnorePath = path.join(projectRoot, '.plexignore');

  fs.mkdirSync(albumDir, { recursive: true });
  const formatSummary = formats.map((f) => `${f.label} (${f.id})`).join(', ');
  const backendLabel = ffmpegBackend === 'wasm' ? 'FFmpeg WASM (vendored fallback)' : 'native ffmpeg';
  console.log(`Formats: ${formatSummary} | Jobs: ${jobs} | Seed: ${seed} | Encoder: ${backendLabel}${loudnorm ? ' | loudnorm: on' : ''}`);

  // 1. Create .plexignore when writing inside the repository root (preserve user customizations)
  const resolvedRoot = path.resolve(projectRoot);
  if ((albumDir === resolvedRoot || albumDir.startsWith(resolvedRoot + path.sep)) && !fs.existsSync(plexIgnorePath)) {
    const plexIgnoreContent = [
      '# Ignore generator scripts, web app, docs, and temporary files',
      'generate_album.mjs',
      'album_core.mjs',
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
    await generateCoverArt(coverPath, ffmpegBackend, projectRoot);
    console.log('done.');
  } else {
    console.log(`Using existing cover art: ${coverPath}`);
  }

  // 3. Synthesize and encode all tracks with bounded ffmpeg concurrency
  const startAll = Date.now();
  const totalTasks = TRACKS.length * formats.length;
  const countWidth = String(totalTasks).length;
  const trackConcurrency = ffmpegBackend === 'wasm'
    ? 1
    : Math.min(TRACKS.length, Math.max(1, Math.ceil(jobs / formats.length)));
  const withEncodeSlot = createSemaphore(ffmpegBackend === 'wasm' ? 1 : jobs);
  let nextTrackIdx = 0;
  let completedTasks = 0;

  const runTrackWorker = async () => {
    while (nextTrackIdx < TRACKS.length) {
      const idx = nextTrackIdx++;
      const tr = TRACKS[idx];
      const numStr = String(tr.num).padStart(2, '0');
      const { samples, durationSec } = synthesizeTrack(tr, idx, seed);
      const durStr = formatDuration(durationSec);

      await Promise.all(
        formats.map((format) =>
          withEncodeSlot(async () => {
            const fileName = `${tr.disc}-${numStr} - ${tr.title}.${format.ext}`;
            const outPath = path.join(albumDir, fileName);
            const t0 = Date.now();
            await encodeTrack(tr, samples, coverPath, outPath, format, ffmpegBackend, projectRoot, albumMeta, loudnorm);
            const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
            const done = ++completedTasks;
            console.log(
              `[${String(done).padStart(countWidth, '0')}/${totalTasks}] ${fileName.padEnd(36)} | ${durStr} | ${tr.bpm} BPM | ${tr.genre.padEnd(20)} (${elapsed}s)`
            );
          })
        )
      );
    }
  };

  await Promise.all(Array.from({ length: trackConcurrency }, runTrackWorker));

  const totalTime = ((Date.now() - startAll) / 1000).toFixed(1);
  console.log(`\nComplete! Generated ${totalTasks} track files at:\n${albumDir} (${totalTime}s)`);
}

main().catch((err) => {
  cleanupTempFiles();
  console.error('\nError:', err.message);
  process.exit(1);
});
