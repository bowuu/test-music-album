#!/usr/bin/env node
/**
 * Self-contained 2-Disc, 10-Track Test Music Album Generator for Plex & Music Players
 * - Zero npm dependencies (Node.js 18+ & ffmpeg on PATH)
 * - Generates flat multi-disc Plex folder layout, .plexignore, 1024x1024 cover.jpg,
 *   and 10 distinct multi-section synthesized tracks (1:25-1:43 each) with loudnorm (-14 LUFS)
 *   and metadata tags in your choice of MP3 V0 (--format mp3), FLAC (--format flac),
 *   or 192 kbps Opus (--format opus).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
    .map((f) => `  ${f.id.padEnd(6)} ${f.label.padEnd(18)} ${f.description}`)
    .join('\n');

  console.log(`Usage: node generate_album.mjs [options]

Options:
  -f, --format <name>   Output format: mp3, flac, opus, all, or comma-separated (default: mp3)
  -j, --jobs <n>        Concurrent ffmpeg encodes (default: ${DEFAULT_JOBS})
  -o, --out <dir>       Custom output album directory
      --regen-cover     Force-regenerate cover.jpg even if it already exists
  -h, --help            Show this help message and exit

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
  let regenCover = false;
  let help = false;

  const takeValue = (flag, idx) => {
    const val = argv[idx + 1];
    if (!val || val.startsWith('-')) {
      throw new Error(`Missing value for ${flag}.`);
    }
    return val;
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      help = true;
    } else if (arg === '--regen-cover') {
      regenCover = true;
    } else if (arg === '-f' || arg === '--format') {
      formatSpec = takeValue(arg, i++);
    } else if (arg.startsWith('--format=')) {
      formatSpec = arg.slice('--format='.length);
    } else if (arg === '-j' || arg === '--jobs') {
      const rawJobs = takeValue(arg, i++);
      jobs = Number(rawJobs);
      if (!Number.isInteger(jobs) || jobs < 1) {
        throw new Error(`Invalid value for ${arg}: "${rawJobs}". Expected a positive integer.`);
      }
    } else if (arg.startsWith('--jobs=')) {
      const rawJobs = arg.slice('--jobs='.length);
      jobs = Number(rawJobs);
      if (!Number.isInteger(jobs) || jobs < 1) {
        throw new Error(`Invalid value for --jobs: "${rawJobs}". Expected a positive integer.`);
      }
    } else if (arg === '-o' || arg === '--out') {
      outDir = takeValue(arg, i++);
    } else if (arg.startsWith('--out=')) {
      outDir = arg.slice('--out='.length);
      if (!outDir) throw new Error('Missing value for --out.');
    } else {
      throw new Error(`Unknown option: ${arg}. Run with --help to see supported options.`);
    }
  }

  return { formats: parseFormats(formatSpec), jobs, outDir, regenCover, help };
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

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    for (const proc of activeChildren) {
      try { proc.kill('SIGTERM'); } catch {}
    }
    cleanupTempFiles();
    process.exit(sig === 'SIGINT' ? 130 : 143);
  });
}

function ensureFfmpegAvailable() {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', ['-version'], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', (err) => {
      reject(new Error(`ffmpeg is required on PATH (${err.message}). Install ffmpeg and try again.`));
    });
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg check failed with code ${code}${stderr ? `:\n${stderr.trim()}` : ''}`));
    });
  });
}

function runFfmpegWithInput(args, bufferOrView) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
    activeChildren.add(proc);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', (err) => {
      activeChildren.delete(proc);
      reject(new Error(`Failed to start ffmpeg: ${err.message}`));
    });
    proc.stdin.on('error', (err) => {
      if (err.code !== 'EPIPE') reject(err);
    });

    proc.on('close', (code) => {
      activeChildren.delete(proc);
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}:\n${stderr.trim()}`));
    });

    const bytes = Buffer.isBuffer(bufferOrView)
      ? bufferOrView
      : Buffer.from(bufferOrView.buffer, bufferOrView.byteOffset, bufferOrView.byteLength);

    const CHUNK = 65536;
    let offset = 0;
    const pump = () => {
      while (offset < bytes.length) {
        const end = Math.min(offset + CHUNK, bytes.length);
        const ok = proc.stdin.write(bytes.subarray(offset, end));
        offset = end;
        if (!ok) {
          proc.stdin.once('drain', pump);
          return;
        }
      }
      proc.stdin.end();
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

async function generateCoverArt(coverPath) {
  const rgb = renderCoverPixels(3);
  await runFfmpegAtomic(
    (tmpPath) => [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '1024x1024', '-i', 'pipe:0',
      '-frames:v', '1', '-q:v', '2', tmpPath,
    ],
    coverPath,
    `${coverPath}.tmp.jpg`,
    rgb
  );
}

async function encodeTrack(track, pcmFloat32, coverPath, outPath, format) {
  const buildArgs = (targetPath) =>
    buildFfmpegTrackArgs(track, format, {
      inputPath: 'pipe:0',
      coverInputPath: coverPath,
      outputPath: targetPath,
      albumMeta: ALBUM_META,
    });

  await runFfmpegAtomic(buildArgs, outPath, `${outPath}.tmp.${format.ext}`, pcmFloat32);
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
  const { formats, jobs, outDir, regenCover, help } = parseArgs(process.argv.slice(2));
  if (help) {
    printHelp();
    return;
  }

  await ensureFfmpegAvailable();

  const projectRoot = path.dirname(fileURLToPath(import.meta.url));
  const defaultAlbumDir = path.join(projectRoot, ALBUM_META.artist, `${ALBUM_META.album} (${ALBUM_META.year})`);
  const albumDir = outDir ? path.resolve(outDir) : defaultAlbumDir;
  const coverPath = path.join(albumDir, 'cover.jpg');
  const plexIgnorePath = path.join(projectRoot, '.plexignore');

  fs.mkdirSync(albumDir, { recursive: true });
  const formatSummary = formats.map((f) => `${f.label} (${f.id})`).join(', ');
  console.log(`Formats: ${formatSummary} | Jobs: ${jobs}`);

  // 1. Create .plexignore when writing inside the repository root
  const resolvedRoot = path.resolve(projectRoot);
  if (albumDir === resolvedRoot || albumDir.startsWith(resolvedRoot + path.sep)) {
    const plexIgnoreContent = [
      '# Ignore generator scripts, web app, docs, and temporary files',
      'generate_album.mjs',
      'album_core.mjs',
      'index.html',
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
    await generateCoverArt(coverPath);
    console.log('done.');
  } else {
    console.log(`Using existing cover art: ${coverPath}`);
  }

  // 3. Synthesize and encode all tracks with bounded ffmpeg concurrency
  const startAll = Date.now();
  const totalTasks = TRACKS.length * formats.length;
  const countWidth = String(totalTasks).length;
  const trackConcurrency = Math.min(TRACKS.length, Math.max(1, Math.ceil(jobs / formats.length)));
  const withEncodeSlot = createSemaphore(jobs);
  let nextTrackIdx = 0;
  let completedTasks = 0;

  const runTrackWorker = async () => {
    while (nextTrackIdx < TRACKS.length) {
      const idx = nextTrackIdx++;
      const tr = TRACKS[idx];
      const numStr = String(tr.num).padStart(2, '0');
      const { samples, durationSec } = synthesizeTrack(tr, idx);
      const durStr = formatDuration(durationSec);

      await Promise.all(
        formats.map((format) =>
          withEncodeSlot(async () => {
            const fileName = `${tr.disc}-${numStr} - ${tr.title}.${format.ext}`;
            const outPath = path.join(albumDir, fileName);
            const t0 = Date.now();
            await encodeTrack(tr, samples, coverPath, outPath, format);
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
