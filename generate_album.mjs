#!/usr/bin/env node
/**
 * Self-contained 2-Disc, 20-Track Test Music Album Generator for Plex & Music Players
 * - Zero npm dependencies (Node.js 18+ & ffmpeg on PATH)
 * - Generates flat multi-disc Plex folder layout, .plexignore, 1024x1024 cover.jpg,
 *   and 20 distinct multi-section synthesized tracks (2:00-3:00 each) with loudnorm (-14 LUFS)
 *   and metadata tags in your choice of MP3 V0 (--format mp3), FLAC (--format flac),
 *   or 192 kbps Opus (--format opus).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const SR = 44100;
const DEFAULT_JOBS = Math.max(1, Math.min(4, os.cpus().length || 2));

const FORMATS = {
  mp3: {
    id: 'mp3',
    label: 'MP3 V0',
    description: '44.1 kHz stereo MP3 V0 (libmp3lame -q:a 0, ID3v2.3, embedded cover)',
    ext: 'mp3',
    sampleRate: 44100,
    embedCover: true,
    tagStyle: 'id3',
    codecArgs: ['-c:a', 'libmp3lame', '-q:a', '0', '-id3v2_version', '3'],
  },
  flac: {
    id: 'flac',
    label: 'FLAC (~500 kbps)',
    description: '44.1 kHz 16-bit stereo FLAC (compression level 8, embedded cover)',
    ext: 'flac',
    sampleRate: 44100,
    embedCover: true,
    tagStyle: 'vorbis',
    codecArgs: ['-c:a', 'flac', '-compression_level', '8', '-sample_fmt', 's16'],
  },
  opus: {
    id: 'opus',
    label: 'Opus 192 kbps',
    description: '48 kHz stereo Opus at 192 kbps VBR (libopus, folder cover.jpg)',
    ext: 'opus',
    sampleRate: 48000,
    embedCover: false,
    tagStyle: 'vorbis',
    codecArgs: ['-c:a', 'libopus', '-b:a', '192k', '-vbr', 'on'],
  },
};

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

const ALBUM_META = {
  album: 'Album Name Here',
  artist: 'Artist Name Here',
  albumArtist: 'Artist Name Here',
  year: '2026',
  totalDiscs: 2,
  tracksPerDisc: 10,
};

// ============================================================================
// 20-TRACK SPECIFICATION (All durations naturally between 2:09 and 2:42)
// ============================================================================
const TRACKS = [
  // Disc 1
  { disc: 1, num: 1,  title: 'Test Track Hip-Hop',   genre: 'Hip-Hop / Rap',       style: 'hiphop',    bpm: 92,  bars: [4, 8, 8, 8, 8, 8, 6],   root: 48, scale: 'minor' },
  { disc: 1, num: 2,  title: 'Test Track Pop',       genre: 'Pop',                 style: 'pop',       bpm: 118, bars: [4, 16, 16, 8, 16, 8],   root: 57, scale: 'major' },
  { disc: 1, num: 3,  title: 'Test Track Rock',      genre: 'Rock',                style: 'rock',      bpm: 124, bars: [8, 16, 16, 8, 16, 8],   root: 52, scale: 'minor' },
  { disc: 1, num: 4,  title: 'Test Track R&B',       genre: 'R&B',                 style: 'rnb',       bpm: 84,  bars: [4, 8, 8, 8, 8, 8, 4],   root: 51, scale: 'major' },
  { disc: 1, num: 5,  title: 'Test Track Country',   genre: 'Country',             style: 'country',   bpm: 104, bars: [4, 16, 16, 8, 16, 4],   root: 55, scale: 'major' },
  { disc: 1, num: 6,  title: 'Test Track Latin',     genre: 'Latin Music',         style: 'latin',     bpm: 96,  bars: [4, 16, 16, 8, 16, 4],   root: 50, scale: 'minor' },
  { disc: 1, num: 7,  title: 'Test Track EDM',       genre: 'EDM',                 style: 'edm',       bpm: 128, bars: [8, 16, 16, 16, 16, 8],  root: 53, scale: 'minor' },
  { disc: 1, num: 8,  title: 'Test Track Afrobeats', genre: 'Afrobeats',           style: 'afrobeats', bpm: 108, bars: [4, 16, 16, 8, 16, 4],   root: 58, scale: 'minor' },
  { disc: 1, num: 9,  title: 'Test Track K-Pop',     genre: 'K-Pop',               style: 'kpop',      bpm: 122, bars: [4, 16, 16, 8, 16, 8],   root: 59, scale: 'minor' },
  { disc: 1, num: 10, title: 'Test Track Trap',      genre: 'Trap',                style: 'trap',      bpm: 140, bars: [8, 16, 16, 16, 16, 8],  root: 49, scale: 'minor' },
  // Disc 2
  { disc: 2, num: 1,  title: 'Test Track Phonk',     genre: 'Phonk',               style: 'phonk',     bpm: 134, bars: [8, 16, 16, 8, 16, 8],   root: 54, scale: 'minor' },
  { disc: 2, num: 2,  title: 'Test Track House',     genre: 'House',               style: 'house',     bpm: 124, bars: [8, 16, 16, 16, 16, 8],  root: 57, scale: 'minor' },
  { disc: 2, num: 3,  title: 'Test Track Techno',    genre: 'Techno',              style: 'techno',    bpm: 136, bars: [8, 16, 16, 16, 16, 8],  root: 55, scale: 'minor' },
  { disc: 2, num: 4,  title: 'Test Track Metal',     genre: 'Metal / Hard Rock',   style: 'metal',     bpm: 162, bars: [8, 16, 24, 16, 24, 8],  root: 50, scale: 'phrygian' },
  { disc: 2, num: 5,  title: 'Test Track Indie',     genre: 'Alternative / Indie', style: 'indie',     bpm: 116, bars: [8, 16, 16, 8, 16, 8],   root: 50, scale: 'major' },
  { disc: 2, num: 6,  title: 'Test Track Funk',      genre: 'Soul / Funk',         style: 'funk',      bpm: 110, bars: [4, 16, 16, 8, 16, 8],   root: 52, scale: 'dorian' },
  { disc: 2, num: 7,  title: 'Test Track Jazz',      genre: 'Jazz',                style: 'jazz',      bpm: 126, bars: [4, 16, 16, 16, 16, 4],  root: 58, scale: 'major' },
  { disc: 2, num: 8,  title: 'Test Track Reggae',    genre: 'Reggae / Dancehall',  style: 'reggae',    bpm: 82,  bars: [4, 8, 8, 8, 8, 8, 4],   root: 57, scale: 'minor' },
  { disc: 2, num: 9,  title: 'Test Track Classical', genre: 'Classical',           style: 'classical', bpm: 76,  bars: [4, 8, 8, 8, 8, 6],      root: 55, scale: 'minor' },
  { disc: 2, num: 10, title: 'Test Track Folk',      genre: 'Folk',                style: 'folk',      bpm: 98,  bars: [4, 12, 12, 8, 12, 6],   root: 48, scale: 'major' },
];

const SCALES = {
  major:    [0, 2, 4, 5, 7, 9, 11],
  minor:    [0, 2, 3, 5, 7, 8, 10],
  dorian:   [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
};

// ============================================================================
// UTILITY & MATH HELPERS
// ============================================================================
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function scaleNote(root, scaleName, deg, octOffset = 0) {
  const sc = SCALES[scaleName] || SCALES.minor;
  const len = sc.length;
  const norm = ((deg % len) + len) % len;
  const extraOct = Math.floor(deg / len);
  return root + sc[norm] + (extraOct + octOffset) * 12;
}

function buildChord(root, scaleName, deg, voicing = 'triad', octOffset = 0) {
  const offsets =
    voicing === '7th'   ? [0, 2, 4, 6] :
    voicing === '9th'   ? [0, 2, 4, 6, 8] :
    voicing === 'power' ? [0, 4, 7] :
    voicing === 'sus2'  ? [0, 1, 4] :
                          [0, 2, 4];
  return offsets.map((o) => scaleNote(root, scaleName, deg + o, octOffset));
}

function panGains(pan) {
  const p = clamp(pan, -1, 1);
  const angle = (p + 1) * 0.25 * Math.PI;
  return [Math.cos(angle), Math.sin(angle)];
}

// ============================================================================
// COVER ART GENERATOR (1024x1024 Modern Charcoal + Amber + SDF "Album Art")
// ============================================================================
function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax, pay = py - ay;
  const bax = bx - ax, bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function sdArc(px, py, cx, cy, R, aMid, aHalf) {
  const dx = px - cx, dy = py - cy;
  let ang = Math.atan2(dy, dx) - aMid;
  while (ang > Math.PI) ang -= 2 * Math.PI;
  while (ang < -Math.PI) ang += 2 * Math.PI;
  if (Math.abs(ang) <= aHalf) return Math.abs(Math.hypot(dx, dy) - R);
  const endAng = aMid + (ang > 0 ? aHalf : -aHalf);
  return Math.hypot(px - (cx + R * Math.cos(endAng)), py - (cy + R * Math.sin(endAng)));
}

function sdGlyph(ch, x, y) {
  let d = 1e9;
  const seg = (ax, ay, bx, by) => { const v = sdSegment(x, y, ax, ay, bx, by); if (v < d) d = v; };
  const arc = (cx, cy, r, am, ah) => { const v = sdArc(x, y, cx, cy, r, am, ah); if (v < d) d = v; };
  const circ = (cx, cy, r) => { const v = Math.abs(Math.hypot(x - cx, y - cy) - r); if (v < d) d = v; };

  switch (ch) {
    case 'A':
      seg(0.07, 0.94, 0.39, 0.06);
      seg(0.71, 0.94, 0.39, 0.06);
      seg(0.19, 0.65, 0.59, 0.65);
      break;
    case 'l':
      seg(0.12, 0.06, 0.12, 0.94);
      break;
    case 'b':
      seg(0.10, 0.06, 0.10, 0.94);
      circ(0.36, 0.66, 0.27);
      break;
    case 'u':
      seg(0.10, 0.39, 0.10, 0.71);
      seg(0.52, 0.39, 0.52, 0.94);
      arc(0.31, 0.71, 0.21, Math.PI * 0.5, Math.PI * 0.5);
      break;
    case 'm':
      seg(0.10, 0.39, 0.10, 0.94);
      seg(0.48, 0.58, 0.48, 0.94);
      seg(0.86, 0.58, 0.86, 0.94);
      arc(0.29, 0.58, 0.19, -Math.PI * 0.5, Math.PI * 0.5);
      arc(0.67, 0.58, 0.19, -Math.PI * 0.5, Math.PI * 0.5);
      break;
    case 'r':
      seg(0.10, 0.39, 0.10, 0.94);
      arc(0.30, 0.59, 0.20, -Math.PI * 0.70, Math.PI * 0.30);
      break;
    case 't':
      seg(0.18, 0.16, 0.18, 0.78);
      seg(0.04, 0.39, 0.36, 0.39);
      arc(0.33, 0.78, 0.15, Math.PI * 0.72, Math.PI * 0.28);
      break;
    default:
      break;
  }
  return d;
}

const GLYPH_ADV = { A: 0.78, l: 0.24, b: 0.72, u: 0.64, m: 0.98, ' ': 0.34, r: 0.44, t: 0.46 };

async function generateCoverArt(coverPath) {
  const W = 1024, H = 1024;
  const rgb = Buffer.alloc(W * H * 3);
  const rand = mulberry32(20260101);

  const text = 'Album Art';
  const kerning = 0.08;
  const scale = 116;
  const strokeRad = 0.064;
  const glyphs = [];
  let cursor = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const adv = GLYPH_ADV[ch] ?? 0.5;
    if (ch !== ' ') glyphs.push({ ch, x0: cursor, w: adv });
    cursor += adv + (i < text.length - 1 ? kerning : 0);
  }
  const textW = cursor * scale;
  const textOriginX = (W - textW) * 0.5;
  const textOriginY = 416;

  const numBars = 45;
  const barHeights = [];
  for (let i = 0; i < numBars; i++) {
    const u = (i - (numBars - 1) / 2) / ((numBars - 1) / 2);
    const env = Math.exp(-u * u * 2.6);
    const wave = 0.45 + 0.55 * Math.abs(Math.sin(i * 0.78 + 0.4) * Math.cos(i * 0.31));
    barHeights.push(8 + 56 * env * wave);
  }

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - 512, dy = y - 512;
      const dist = Math.hypot(dx, dy);

      const radial = clamp(1 - dist / 740, 0, 1);
      let r = 14 + 26 * radial;
      let g = 15 + 27 * radial;
      let b = 20 + 32 * radial;

      const glow = Math.exp(-Math.pow(dist / 360, 2));
      r += 24 * glow;
      g += 13 * glow;
      b += 3 * glow;

      if (dist > 175 && dist < 445) {
        const groove = 0.5 + 0.5 * Math.sin(dist * 0.85);
        const angleLight = Math.pow(Math.abs(Math.sin(Math.atan2(dy, dx) * 2 - 0.6)), 3);
        const ringFade = clamp((dist - 175) / 40, 0, 1) * clamp((445 - dist) / 40, 0, 1);
        const shimmer = (groove * 10 + groove * angleLight * 18) * ringFade;
        r += shimmer * 1.15;
        g += shimmer * 0.92;
        b += shimmer * 0.65;
      }

      const ring1 = Math.exp(-Math.pow((dist - 404) / 2.6, 2));
      const ring2 = Math.exp(-Math.pow((dist - 426) / 1.1, 2)) * 0.45;
      const ring3 = Math.exp(-Math.pow((dist - 404) / 18, 2)) * 0.22;
      const ringMix = clamp(ring1 + ring2 + ring3, 0, 1);
      r = r * (1 - ringMix) + 245 * ringMix;
      g = g * (1 - ringMix) + 166 * ringMix;
      b = b * (1 - ringMix) + 35 * ringMix;

      const bandDist = Math.abs(y - 476);
      if (bandDist < 120) {
        const bandMask = Math.exp(-Math.pow(bandDist / 78, 2)) * clamp(1 - Math.abs(x - 512) / 490, 0, 1);
        const dim = 1 - 0.45 * bandMask;
        r *= dim;
        g *= dim;
        b *= dim;
      }

      if (Math.abs(y - 588) <= 3 && Math.abs(x - 512) <= 210) {
        const a = clamp(1.5 - Math.abs(y - 588), 0, 1) * clamp((210 - Math.abs(x - 512)) / 24, 0, 1);
        r = r * (1 - a) + 245 * a;
        g = g * (1 - a) + 166 * a;
        b = b * (1 - a) + 35 * a;
      }

      const barSpan = 560;
      const barStart = 512 - barSpan * 0.5;
      if (y >= 605 && y <= 752 && x >= barStart - 8 && x <= barStart + barSpan + 8) {
        const spacing = barSpan / (numBars - 1);
        const idx = Math.round((x - barStart) / spacing);
        if (idx >= 0 && idx < numBars) {
          const bx = barStart + idx * spacing;
          const bh = barHeights[idx];
          const dBar = sdSegment(x, y, bx, 678 - bh, bx, 678 + bh) - 3.6;
          if (dBar < 1.5) {
            const a = clamp(0.5 - dBar / 1.5, 0, 1);
            const tGrad = clamp(Math.abs(y - 678) / 60, 0, 1);
            const wr = 251 * (1 - tGrad) + 234 * tGrad;
            const wg = 191 * (1 - tGrad) + 106 * tGrad;
            const wb = 66  * (1 - tGrad) + 32  * tGrad;
            r = r * (1 - a) + wr * a;
            g = g * (1 - a) + wg * a;
            b = b * (1 - a) + wb * a;
          }
        }
      }

      if (x >= textOriginX - 30 && x <= textOriginX + textW + 30 &&
          y >= textOriginY - 25 && y <= textOriginY + scale + 35) {
        const lx = (x - textOriginX) / scale;
        const ly = (y - textOriginY) / scale;
        const slx = lx;
        const sly = (y - (textOriginY + 7)) / scale;

        let minDist = 1e9;
        let minShad = 1e9;
        for (let i = 0; i < glyphs.length; i++) {
          const gl = glyphs[i];
          if (lx >= gl.x0 - 0.25 && lx <= gl.x0 + gl.w + 0.25) {
            const d1 = sdGlyph(gl.ch, lx - gl.x0, ly) - strokeRad;
            if (d1 < minDist) minDist = d1;
            const d2 = sdGlyph(gl.ch, slx - gl.x0, sly) - strokeRad;
            if (d2 < minShad) minShad = d2;
          }
        }

        const shadPx = minShad * scale;
        if (shadPx < 14) {
          const sa = clamp(1 - shadPx / 14, 0, 1) * 0.55;
          r *= 1 - sa;
          g *= 1 - sa;
          b *= 1 - sa;
        }

        const distPx = minDist * scale;
        if (distPx < 1.5) {
          const ta = clamp(0.5 - distPx / 1.4, 0, 1);
          r = r * (1 - ta) + 250 * ta;
          g = g * (1 - ta) + 248 * ta;
          b = b * (1 - ta) + 244 * ta;
        }
      }

      const grain = (rand() - 0.5) * 4.5;
      const idx3 = (y * W + x) * 3;
      rgb[idx3]     = clamp(Math.round(r + grain), 0, 255);
      rgb[idx3 + 1] = clamp(Math.round(g + grain), 0, 255);
      rgb[idx3 + 2] = clamp(Math.round(b + grain), 0, 255);
    }
  }

  await runFfmpegAtomic(
    (tmpPath) => [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-i', 'pipe:0',
      '-frames:v', '1', '-q:v', '2', tmpPath,
    ],
    coverPath,
    `${coverPath}.tmp.jpg`,
    rgb
  );
}

// ============================================================================
// DSP SYNTHESIS ENGINE (Event-Based Float32Array Instruments + Stereo FX)
// ============================================================================
function createTrackBuffers(totalSamples) {
  return {
    len: totalSamples,
    L: new Float32Array(totalSamples),
    R: new Float32Array(totalSamples),
    revL: new Float32Array(totalSamples),
    revR: new Float32Array(totalSamples),
    delL: new Float32Array(totalSamples),
    delR: new Float32Array(totalSamples),
  };
}

function addKick(bufs, start, amp, style = 'punch') {
  const s0 = Math.floor(start);
  const dur = style === 'trap808' ? 0.55 : style === 'techno' ? 0.44 : style === 'metal' ? 0.18 : 0.34;
  const n = Math.min(Math.floor(dur * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  const startFreq = style === 'metal' ? 195 : style === 'house909' ? 165 : style === 'techno' ? 150 : 145;
  const endFreq = style === 'trap808' ? 40 : style === 'reggae' ? 52 : style === 'metal' ? 58 : 46;
  const decay = style === 'trap808' ? 4.8 : style === 'metal' ? 14 : style === 'techno' ? 6.2 : 8.5;
  const clickAmt = style === 'metal' ? 0.65 : style === 'house909' ? 0.35 : style === 'reggae' ? 0.12 : 0.25;

  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const freq = endFreq + (startFreq - endFreq) * Math.exp(-t * 36);
    phase += (2 * Math.PI * freq) / SR;
    const body = Math.sin(phase) * Math.exp(-t * decay);
    const click = Math.sin(2 * Math.PI * 1650 * t) * Math.exp(-t * 210) * clickAmt;
    let s = (body + click) * amp;
    if (style === 'techno') {
      s += Math.sin(phase * 0.5 + 0.3) * Math.exp(-Math.pow((t - 0.17) / 0.11, 2)) * amp * 0.34;
      s = Math.tanh(s * 1.45) * 0.85;
    } else if (style === 'trap808' || style === 'boombap') {
      s = Math.tanh(s * 1.3);
    }
    bufs.L[s0 + i] += s;
    bufs.R[s0 + i] += s;
  }
}

function addSnare(bufs, start, amp, rand, style = 'punch', revSend = 0.16) {
  const s0 = Math.floor(start);
  const dur = style === 'rim' || style === 'reggaeRim' ? 0.10 : style === 'brush' ? 0.18 : style === 'clap' ? 0.24 : 0.23;
  const n = Math.min(Math.floor(dur * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  let lp = 0, hp = 0, prevX = 0;
  let phase = 0;
  const toneF = style === 'rim' || style === 'reggaeRim' ? 420 : style === 'metal' ? 215 : style === 'boombap' ? 185 : 195;

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const noise = rand() * 2 - 1;
    hp = 0.88 * (hp + noise - prevX);
    prevX = noise;
    lp += 0.32 * (hp - lp);

    let s = 0;
    if (style === 'clap') {
      const burst =
        Math.exp(-t * 110) +
        (t > 0.011 ? Math.exp(-(t - 0.011) * 110) : 0) +
        (t > 0.022 ? Math.exp(-(t - 0.022) * 20) : 0);
      s = lp * burst * 0.72 * amp;
    } else if (style === 'rim' || style === 'reggaeRim') {
      phase += (2 * Math.PI * (toneF + 180 * Math.exp(-t * 140))) / SR;
      s = (Math.sin(phase) * 0.65 + Math.sin(phase * 2.41) * 0.35 + lp * 0.35) * Math.exp(-t * 48) * amp;
    } else if (style === 'brush') {
      s = lp * Math.exp(-t * 18) * 0.55 * amp;
    } else {
      phase += (2 * Math.PI * (toneF + 85 * Math.exp(-t * 45))) / SR;
      const body = Math.sin(phase) * Math.exp(-t * 24) * (style === 'boombap' ? 0.68 : 0.52);
      const wires = lp * Math.exp(-t * (style === 'trap' ? 26 : 16)) * (style === 'metal' ? 0.92 : 0.75);
      s = Math.tanh((body + wires) * 1.25) * amp;
    }

    bufs.L[s0 + i] += s;
    bufs.R[s0 + i] += s;
    bufs.revL[s0 + i] += s * revSend;
    bufs.revR[s0 + i] += s * revSend;
  }
}

function addHat(bufs, start, amp, open, rand, pan = 0.15, style = 'hat') {
  const s0 = Math.floor(start);
  const dur = style === 'crash' ? 1.15 : style === 'jazzRide' ? 0.52 : open ? 0.28 : style === 'shaker' ? 0.065 : 0.055;
  const n = Math.min(Math.floor(dur * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  const [gL, gR] = panGains(pan);
  const decay = style === 'crash' ? 3.2 : style === 'jazzRide' ? 6.5 : open ? 9.5 : style === 'shaker' ? 34 : 52;
  let hp1 = 0, hp2 = 0, p1 = 0, p2 = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const nz = rand() * 2 - 1;
    let metallic = 0;
    if (style !== 'shaker') {
      const f0 = style === 'jazzRide' ? 390 : style === 'crash' ? 310 : 540;
      metallic =
        (Math.sin(2 * Math.PI * f0 * t) > 0 ? 1 : -1) * 0.25 +
        (Math.sin(2 * Math.PI * f0 * 1.447 * t) > 0 ? 1 : -1) * 0.25 +
        (Math.sin(2 * Math.PI * f0 * 1.883 * t) > 0 ? 1 : -1) * 0.25 +
        (Math.sin(2 * Math.PI * f0 * 2.59 * t) > 0 ? 1 : -1) * 0.25;
    }
    const raw = style === 'shaker' ? nz : nz * 0.65 + metallic * 0.45;
    hp1 = 0.72 * (hp1 + raw - p1); p1 = raw;
    hp2 = 0.72 * (hp2 + hp1 - p2); p2 = hp1;

    const env = style === 'shaker'
      ? Math.sin(Math.min(1, t / 0.012) * Math.PI * 0.5) * Math.exp(-t * decay)
      : Math.exp(-t * decay);
    const s = hp2 * env * amp;
    bufs.L[s0 + i] += s * gL;
    bufs.R[s0 + i] += s * gR;
    if (style === 'crash' || style === 'jazzRide') {
      bufs.revL[s0 + i] += s * gL * 0.22;
      bufs.revR[s0 + i] += s * gR * 0.22;
    }
  }
}

function addCowbell808(bufs, start, durSec, midi, amp, pan = 0) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(durSec * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  const [gL, gR] = panGains(pan);
  const f1 = midiToFreq(midi);
  const f2 = f1 * 1.495;
  const fc = clamp(f1 * 1.35, 250, 5200);
  const f = clamp(2 * Math.sin((Math.PI * fc) / SR), 0.01, 0.9);
  const q = 0.35;
  let lp = 0, bp = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const sq1 = Math.sin(2 * Math.PI * f1 * t) >= 0 ? 1 : -1;
    const sq2 = Math.sin(2 * Math.PI * f2 * t) >= 0 ? 1 : -1;
    const inp = (sq1 + sq2) * 0.5;
    const hp = inp - lp - q * bp;
    bp += f * hp;
    lp += f * bp;
    const env = (0.35 * Math.exp(-t * 36) + 0.65 * Math.exp(-t * 8.5)) * (1 - Math.exp(-t * 600));
    const s = Math.tanh(bp * 2.1) * env * amp;
    bufs.L[s0 + i] += s * gL;
    bufs.R[s0 + i] += s * gR;
    bufs.revL[s0 + i] += s * gL * 0.22;
    bufs.revR[s0 + i] += s * gR * 0.22;
  }
}

function addLogDrum(bufs, start, midi, amp, pan = 0) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(0.32 * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;
  const [gL, gR] = panGains(pan);
  const baseF = midiToFreq(midi);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = baseF * (1 + 1.35 * Math.exp(-t * 55));
    ph += (2 * Math.PI * f) / SR;
    const s = Math.tanh((Math.sin(ph) * 0.8 + Math.sin(ph * 2.02) * 0.28) * 1.35) * Math.exp(-t * 10.5) * amp;
    bufs.L[s0 + i] += s * gL;
    bufs.R[s0 + i] += s * gR;
  }
}

function addBass(bufs, start, durSec, freq, nextFreq, amp, style = 'synth', glide = false) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(durSec * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  let ph = 0;
  let lp = 0, bp = 0;
  const targetF = glide && nextFreq ? nextFreq : freq;

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const u = i / n;
    const fInst = glide && u > 0.65 ? freq + (targetF - freq) * ((u - 0.65) / 0.35) : freq;
    ph += (2 * Math.PI * fInst) / SR;
    const frac = (ph / (2 * Math.PI)) % 1;

    const atk = Math.min(1, t / 0.008);
    const rel = i > n - 600 ? (n - i) / 600 : 1;
    let s = 0;

    if (style === 'sub808' || style === 'phonk808') {
      const env = atk * rel * Math.exp(-t * 1.4);
      const raw = Math.sin(ph) * 0.92 + Math.sin(ph * 2) * 0.18;
      const drive = style === 'phonk808' ? 3.2 : 1.7;
      s = Math.tanh(raw * drive) * env * amp;
    } else if (style === 'acid303') {
      const saw = 2 * frac - 1;
      const sq = frac < 0.5 ? 1 : -1;
      const osc = saw * 0.7 + sq * 0.3;
      const fc = clamp(220 + 2800 * Math.exp(-t * 9.5), 90, 6500);
      const svfF = clamp(2 * Math.sin((Math.PI * fc) / SR), 0.01, 0.85);
      const q = 0.24;
      const hp = osc - lp - q * bp;
      bp += svfF * hp;
      lp += svfF * bp;
      s = Math.tanh(lp * 1.6) * atk * rel * amp;
    } else if (style === 'slap') {
      const saw = 2 * frac - 1;
      const pop = Math.sin(ph * 4) * Math.exp(-t * 48) * 0.75;
      const fc = clamp(300 + 2600 * Math.exp(-t * 18), 100, 5000);
      const svfF = clamp(2 * Math.sin((Math.PI * fc) / SR), 0.01, 0.85);
      const hp = (saw * 0.6 + Math.sin(ph) * 0.6 + pop) - lp - 0.55 * bp;
      bp += svfF * hp;
      lp += svfF * bp;
      s = Math.tanh(lp * 1.35) * atk * rel * Math.exp(-t * 3.8) * amp;
    } else if (style === 'upright') {
      const body = Math.sin(ph) * 0.78 + Math.sin(ph * 2) * 0.26 * Math.exp(-t * 6) + Math.sin(ph * 3) * 0.1 * Math.exp(-t * 14);
      s = body * atk * rel * Math.exp(-t * 3.2) * amp;
    } else if (style === 'dub') {
      const env = atk * rel * Math.exp(-t * 1.8);
      const raw = Math.sin(ph) * 0.9 + Math.sin(ph * 2) * 0.14;
      lp += 0.08 * (raw - lp);
      s = lp * env * amp;
    } else if (style === 'metal' || style === 'picked') {
      const saw = 2 * frac - 1;
      const fc = clamp(style === 'metal' ? 1400 : 950, 120, 4000);
      const svfF = clamp(2 * Math.sin((Math.PI * fc) / SR), 0.01, 0.8);
      const hp = (saw * 0.75 + Math.sin(ph) * 0.5) - lp - 0.75 * bp;
      bp += svfF * hp;
      lp += svfF * bp;
      s = Math.tanh(lp * (style === 'metal' ? 2.6 : 1.5)) * atk * rel * Math.exp(-t * 2.2) * amp;
    } else {
      const saw = 2 * frac - 1;
      const fc = clamp(260 + 1600 * Math.exp(-t * 11), 100, 4500);
      const svfF = clamp(2 * Math.sin((Math.PI * fc) / SR), 0.01, 0.8);
      const hp = (saw * 0.65 + Math.sin(ph) * 0.55) - lp - 0.6 * bp;
      bp += svfF * hp;
      lp += svfF * bp;
      s = Math.tanh(lp * 1.25) * atk * rel * Math.exp(-t * 2.4) * amp;
    }

    bufs.L[s0 + i] += s;
    bufs.R[s0 + i] += s;
  }
}

function addKarplusGuitar(bufs, start, durSec, freq, amp, rand, pan = 0, style = 'acoustic', revSend = 0.18, delSend = 0) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(durSec * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0 || freq < 55) return;

  const [gL, gR] = panGains(pan);
  const period = SR / freq;
  const N = Math.max(2, Math.floor(period));
  const frac = period - N;
  const apCoeff = (1 - frac) / (1 + frac);
  const ring = new Float32Array(N);

  let exLp = 0;
  const exCut = style === 'nylon' ? 0.28 : style === 'acoustic' ? 0.52 : style === 'palmMute' ? 0.45 : 0.75;
  for (let i = 0; i < N; i++) {
    const nz = rand() * 2 - 1;
    exLp += exCut * (nz - exLp);
    ring[i] = exLp;
  }

  const damp =
    style === 'palmMute'  ? 0.942 :
    style === 'nylon'     ? 0.986 :
    style === 'distorted' ? 0.994 :
    style === 'jangly'    ? 0.992 : 0.990;
  const blend = style === 'nylon' ? 0.35 : style === 'jangly' ? 0.58 : 0.48;

  let idx = 0, apPrevIn = 0, apPrevOut = 0, cabLp = 0;

  for (let i = 0; i < n; i++) {
    const cur = ring[idx];
    const next = ring[(idx + 1) % N];
    const filtered = damp * (blend * cur + (1 - blend) * next);
    const tuned = apCoeff * (filtered - apPrevOut) + apPrevIn;
    apPrevIn = filtered;
    apPrevOut = tuned;
    ring[idx] = tuned;
    idx = (idx + 1) % N;

    let s = cur;
    if (style === 'distorted' || style === 'palmMute') {
      const drive = style === 'palmMute' ? 6.5 : 8.5;
      s = Math.tanh(s * drive + 0.15 * Math.tanh(s * drive * 0.5));
      cabLp += 0.38 * (s - cabLp);
      s = cabLp * 0.72;
    }

    const rel = i > n - 900 ? (n - i) / 900 : 1;
    const out = s * rel * amp;
    bufs.L[s0 + i] += out * gL;
    bufs.R[s0 + i] += out * gR;
    if (revSend > 0) {
      bufs.revL[s0 + i] += out * gL * revSend;
      bufs.revR[s0 + i] += out * gR * revSend;
    }
    if (delSend > 0) {
      bufs.delL[s0 + i] += out * gL * delSend;
      bufs.delR[s0 + i] += out * gR * delSend;
    }
  }
}

function addEPiano(bufs, start, durSec, freq, amp, pan = 0, style = 'rhodes', revSend = 0.24, delSend = 0) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(durSec * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  const [gL, gR] = panGains(pan);
  const modRatio = style === 'clav' ? 3.0 : style === 'piano' ? 2.0 : 4.0;
  const modDepth = style === 'clav' ? 2.8 : style === 'piano' ? 1.5 : 1.15;
  const decay = style === 'clav' ? 8.5 : style === 'piano' ? 2.4 : 1.75;

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const atk = Math.min(1, t / 0.006);
    const rel = i > n - 1200 ? (n - i) / 1200 : 1;
    const modEnv = Math.exp(-t * (style === 'clav' ? 18 : 11));
    const mod = Math.sin(2 * Math.PI * freq * modRatio * t) * modDepth * modEnv;
    const trem = style === 'rhodes' ? 0.92 + 0.08 * Math.sin(2 * Math.PI * 4.5 * t) : 1.0;
    const body = Math.sin(2 * Math.PI * freq * t + mod) + 0.16 * Math.sin(2 * Math.PI * freq * 2 * t) * Math.exp(-t * 5);
    const s = body * Math.exp(-t * decay) * atk * rel * trem * amp;

    bufs.L[s0 + i] += s * gL;
    bufs.R[s0 + i] += s * gR;
    if (revSend > 0) {
      bufs.revL[s0 + i] += s * gL * revSend;
      bufs.revR[s0 + i] += s * gR * revSend;
    }
    if (delSend > 0) {
      bufs.delL[s0 + i] += s * gL * delSend;
      bufs.delR[s0 + i] += s * gR * delSend;
    }
  }
}

function addSupersaw(bufs, start, durSec, freq, amp, pan = 0, sidechainBpm = 0, revSend = 0.25, delSend = 0.12) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(durSec * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  const detunes = [-0.011, -0.0055, 0, 0.0055, 0.011];
  const phases = [0.1, 0.37, 0.0, 0.63, 0.89];
  const [gL, gR] = panGains(pan);
  const beatSamples = sidechainBpm > 0 ? (60 / sidechainBpm) * SR : 0;
  let lpL = 0, lpR = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const atk = Math.min(1, t / 0.025);
    const rel = i > n - 1800 ? (n - i) / 1800 : 1;
    let sumL = 0, sumR = 0;

    for (let v = 0; v < 5; v++) {
      phases[v] = (phases[v] + (freq * (1 + detunes[v])) / SR) % 1;
      const saw = 2 * phases[v] - 1;
      const wL = v < 2 ? 0.85 : v === 2 ? 0.5 : 0.25;
      const wR = 1.1 - wL;
      sumL += saw * wL;
      sumR += saw * wR;
    }

    const cut = clamp(0.14 + 0.36 * Math.exp(-t * 2.2), 0.08, 0.65);
    lpL += cut * (sumL * 0.24 - lpL);
    lpR += cut * (sumR * 0.24 - lpR);

    let sc = 1;
    if (beatSamples > 0) {
      const bPhase = ((s0 + i) % beatSamples) / beatSamples;
      sc = 1 - 0.78 * Math.exp(-bPhase * 7.5);
    }

    const env = atk * rel * sc * amp;
    const oL = lpL * env * gL;
    const oR = lpR * env * gR;
    bufs.L[s0 + i] += oL;
    bufs.R[s0 + i] += oR;
    bufs.revL[s0 + i] += oL * revSend;
    bufs.revR[s0 + i] += oR * revSend;
    bufs.delL[s0 + i] += oL * delSend;
    bufs.delR[s0 + i] += oR * delSend;
  }
}

function addStrings(bufs, start, durSec, freq, amp, pan = 0, revSend = 0.48) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(durSec * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  const [gL, gR] = panGains(pan);
  const detunes = [-0.0045, 0, 0.0045];
  const ph = [0.0, 0.31, 0.67];
  let lp = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const atk = Math.min(1, t / Math.min(0.32, durSec * 0.35));
    const rel = i > n - Math.floor(SR * 0.28) ? (n - i) / Math.floor(SR * 0.28) : 1;
    const vibDepth = Math.min(1, t / 0.45) * 0.0045;
    const vib = 1 + vibDepth * Math.sin(2 * Math.PI * 5.4 * t);

    let sum = 0;
    for (let v = 0; v < 3; v++) {
      ph[v] = (ph[v] + (freq * vib * (1 + detunes[v])) / SR) % 1;
      const saw = 2 * ph[v] - 1;
      const tri = 4 * Math.abs(ph[v] - 0.5) - 1;
      sum += saw * 0.55 + tri * 0.45;
    }

    const cut = clamp(0.08 + (freq / 2400) * 0.22, 0.06, 0.32);
    lp += cut * (sum * 0.34 - lp);
    const s = lp * atk * rel * amp;

    bufs.L[s0 + i] += s * gL;
    bufs.R[s0 + i] += s * gR;
    bufs.revL[s0 + i] += s * gL * revSend;
    bufs.revR[s0 + i] += s * gR * revSend;
  }
}

function addPluck(bufs, start, durSec, freq, amp, pan = 0, style = 'marimba', revSend = 0.25, delSend = 0.16) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(durSec * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  const [gL, gR] = panGains(pan);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const atk = Math.min(1, t / (style === 'flute' ? 0.045 : 0.004));
    const rel = i > n - 800 ? (n - i) / 800 : 1;
    let s = 0;

    if (style === 'bell') {
      const m = Math.sin(2 * Math.PI * freq * 2.756 * t) * 1.4 * Math.exp(-t * 5.5);
      s = Math.sin(2 * Math.PI * freq * t + m) * Math.exp(-t * 3.1);
    } else if (style === 'marimba') {
      s = (Math.sin(2 * Math.PI * freq * t) + 0.32 * Math.sin(2 * Math.PI * freq * 3.98 * t) * Math.exp(-t * 28)) * Math.exp(-t * 9.0);
    } else if (style === 'flute') {
      const vib = 1 + 0.005 * Math.sin(2 * Math.PI * 5.2 * t);
      s = (Math.sin(2 * Math.PI * freq * vib * t) * 0.8 + Math.sin(2 * Math.PI * freq * 2 * vib * t) * 0.2) * Math.exp(-t * 1.1);
    } else if (style === 'brass') {
      const raw = (2 * ((freq * t) % 1) - 1) * 0.7 + Math.sin(2 * Math.PI * freq * t) * 0.3;
      const cut = clamp(0.10 + 0.45 * Math.min(1, t / 0.05) * Math.exp(-t * 2.5), 0.08, 0.6);
      lp += cut * (raw - lp);
      s = Math.tanh(lp * 1.5) * Math.exp(-t * 2.6);
    } else {
      const saw = 2 * ((freq * t) % 1) - 1;
      const sq = ((freq * t) % 1) < 0.5 ? 1 : -1;
      const cut = clamp(0.12 + 0.5 * Math.exp(-t * 8), 0.1, 0.7);
      lp += cut * ((saw * 0.65 + sq * 0.35) - lp);
      s = lp * Math.exp(-t * 3.8);
    }

    const out = s * atk * rel * amp;
    bufs.L[s0 + i] += out * gL;
    bufs.R[s0 + i] += out * gR;
    bufs.revL[s0 + i] += out * gL * revSend;
    bufs.revR[s0 + i] += out * gR * revSend;
    bufs.delL[s0 + i] += out * gL * delSend;
    bufs.delR[s0 + i] += out * gR * delSend;
  }
}

function addVinylCrackle(bufs, rand, amp = 0.015) {
  for (let i = 0; i < bufs.len; i++) {
    let s = (rand() * 2 - 1) * amp * 0.22;
    if (rand() < 0.00055) s += (rand() * 2 - 1) * amp * 3.2;
    bufs.L[i] += s;
    bufs.R[i] += s * 0.9;
  }
}

// ============================================================================
// STEREO PING-PONG DELAY & SCHROEDER REVERB + MASTERING
// ============================================================================
function applyStereoDelay(bufs, delaySec, feedback = 0.36) {
  const dL = Math.max(100, Math.floor(delaySec * SR));
  const dR = Math.max(100, Math.floor(delaySec * 0.75 * SR));
  const lineL = new Float32Array(dL);
  const lineR = new Float32Array(dR);
  let iL = 0, iR = 0, lpL = 0, lpR = 0;

  for (let i = 0; i < bufs.len; i++) {
    const outL = lineL[iL];
    const outR = lineR[iR];
    lpL += 0.38 * (outL - lpL);
    lpR += 0.38 * (outR - lpR);
    lineL[iL] = bufs.delL[i] + lpR * feedback;
    lineR[iR] = bufs.delR[i] + lpL * feedback;
    bufs.L[i] += lpL;
    bufs.R[i] += lpR;
    if (++iL >= dL) iL = 0;
    if (++iR >= dR) iR = 0;
  }
}

function applyStereoReverb(bufs, decay = 0.78) {
  const combLensL = [1557, 1617, 1491, 1422];
  const combLensR = [1580, 1640, 1514, 1445];
  const apLensL = [225, 556];
  const apLensR = [248, 579];

  const runChannel = (inBuf, outBuf, combLens, apLens) => {
    const combs = combLens.map((len) => ({ buf: new Float32Array(len), idx: 0, lp: 0 }));
    const aps = apLens.map((len) => ({ buf: new Float32Array(len), idx: 0 }));
    const g = clamp(decay, 0.3, 0.88);

    for (let i = 0; i < inBuf.length; i++) {
      const x = inBuf[i];
      let sum = 0;
      for (let c = 0; c < 4; c++) {
        const cm = combs[c];
        const y = cm.buf[cm.idx];
        cm.lp += 0.32 * (y - cm.lp);
        cm.buf[cm.idx] = x + cm.lp * g;
        if (++cm.idx >= cm.buf.length) cm.idx = 0;
        sum += y;
      }
      let sig = sum * 0.25;
      for (let a = 0; a < 2; a++) {
        const ap = aps[a];
        const bufOut = ap.buf[ap.idx];
        ap.buf[ap.idx] = sig + bufOut * 0.5;
        sig = bufOut - sig * 0.5;
        if (++ap.idx >= ap.buf.length) ap.idx = 0;
      }
      outBuf[i] += sig;
    }
  };

  runChannel(bufs.revL, bufs.L, combLensL, apLensL);
  runChannel(bufs.revR, bufs.R, combLensR, apLensR);
}

function masterAndInterleave(bufs) {
  const n = bufs.len;
  if (n === 0) return new Float32Array(0);
  const fadeIn = Math.min(Math.floor(0.04 * SR), n);
  const fadeOut = Math.min(Math.floor(3.0 * SR), n);

  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    let l = Number.isFinite(bufs.L[i]) ? bufs.L[i] : 0;
    let r = Number.isFinite(bufs.R[i]) ? bufs.R[i] : 0;
    if (i < fadeIn) {
      const g = i / fadeIn;
      l *= g; r *= g;
    }
    if (i > n - fadeOut) {
      const u = (n - i) / fadeOut;
      const g = 0.5 - 0.5 * Math.cos(Math.PI * u);
      l *= g; r *= g;
    }
    bufs.L[i] = l;
    bufs.R[i] = r;
    sumSq += l * l + r * r;
  }

  const rms = Math.sqrt(sumSq / (2 * n)) || 1e-6;
  const gain = Math.min(3.5, 0.19 / rms);
  const interleaved = new Float32Array(n * 2);

  for (let i = 0; i < n; i++) {
    interleaved[i * 2]     = Math.tanh(bufs.L[i] * gain * 0.95) * 0.92;
    interleaved[i * 2 + 1] = Math.tanh(bufs.R[i] * gain * 0.95) * 0.92;
  }
  return interleaved;
}

// ============================================================================
// MULTI-SECTION COMPOSER FOR ALL 20 GENRES
// ============================================================================
function getSectionLayout(barsArr) {
  const labels =
    barsArr.length === 7
      ? ['intro', 'verse', 'chorus', 'verse', 'bridge', 'chorus', 'outro']
      : ['intro', 'verse', 'chorus', 'bridge', 'chorus', 'outro'];

  const map = [];
  let cursor = 0;
  for (let s = 0; s < barsArr.length; s++) {
    for (let b = 0; b < barsArr[s]; b++) {
      map.push({ section: labels[s], barInSec: b, secLen: barsArr[s], bar: cursor++ });
    }
  }
  return map;
}

function getProgression(style, section) {
  const isBridge = section === 'bridge';
  switch (style) {
    case 'pop':       return isBridge ? [3, 4, 5, 4] : [0, 4, 5, 3];
    case 'jazz':      return isBridge ? [2, 5, 1, 4] : [1, 4, 0, 5];
    case 'country':   return isBridge ? [3, 0, 4, 4] : [0, 3, 4, 0];
    case 'folk':      return isBridge ? [5, 3, 0, 4] : [0, 4, 5, 3];
    case 'indie':     return isBridge ? [5, 3, 4, 4] : [0, 3, 5, 4];
    case 'rnb':       return isBridge ? [3, 2, 1, 4] : [1, 4, 0, 3];
    case 'latin':     return isBridge ? [3, 5, 4, 4] : [0, 5, 2, 6];
    case 'edm':       return isBridge ? [5, 6, 0, 0] : [0, 5, 2, 6];
    case 'kpop':      return isBridge ? [3, 4, 5, 6] : [0, 2, 5, 6];
    case 'metal':     return isBridge ? [1, 0, 5, 6] : [0, 1, 0, 6];
    case 'classical': return isBridge ? [3, 6, 2, 4] : [0, 3, 4, 0];
    case 'funk':      return isBridge ? [3, 3, 4, 4] : [0, 0, 3, 4];
    case 'reggae':    return isBridge ? [3, 4, 0, 0] : [0, 6, 5, 6];
    case 'techno':    return isBridge ? [0, 0, 5, 6] : [0, 0, 0, 6];
    default:          return isBridge ? [3, 5, 6, 4] : [0, 5, 3, 4];
  }
}

function synthesizeTrack(track, trackIdx) {
  const rand = mulberry32(1337 + trackIdx * 7919);
  const secMap = getSectionLayout(track.bars);
  const totalBars = secMap.length;
  const beatSec = 60 / track.bpm;
  const stepSec = beatSec / 4;
  const tailSec = track.style === 'classical' ? 3.2 : 2.4;
  const totalSec = totalBars * 4 * beatSec + tailSec;
  const bufs = createTrackBuffers(Math.ceil(totalSec * SR));

  const st = track.style;
  const swing =
    st === 'jazz'   ? 0.34 :
    st === 'hiphop' ? 0.18 :
    st === 'rnb'    ? 0.16 :
    st === 'funk'   ? 0.08 :
    st === 'reggae' ? 0.12 : 0;

  const stepTime = (bar, step) => {
    let offset = 0;
    if (st === 'jazz') {
      if (step % 4 === 2) offset = stepSec * 2 * swing;
    } else if (swing > 0 && step % 2 === 1) {
      offset = stepSec * swing;
    }
    return ((bar * 16 + step) * stepSec + offset) * SR;
  };

  const motifA = Array.from({ length: 16 }, (_, i) => (i % 2 === 0 || rand() < 0.35 ? Math.floor(rand() * 7) : -1));
  const motifB = Array.from({ length: 16 }, () => (rand() < 0.55 ? Math.floor(rand() * 8) : -1));

  if (st === 'hiphop' || st === 'phonk') {
    addVinylCrackle(bufs, rand, st === 'phonk' ? 0.022 : 0.015);
  }

  for (let b = 0; b < totalBars; b++) {
    const { section, barInSec, secLen } = secMap[b];
    const prog = getProgression(st, section);
    const deg = prog[b % prog.length];
    const nextDeg = prog[(b + 1) % prog.length];

    const isIntro  = section === 'intro';
    const isVerse  = section === 'verse';
    const isChorus = section === 'chorus';
    const isBridge = section === 'bridge';
    const isOutro  = section === 'outro';
    const isFill   = barInSec === secLen - 1 && !isOutro;

    const energy = isChorus ? 1.0 : isVerse ? 0.80 : isBridge ? 0.72 : isIntro ? 0.52 : 0.45;
    const bassMidi = scaleNote(track.root, track.scale, deg, -1);
    const nextBassMidi = scaleNote(track.root, track.scale, nextDeg, -1);

    const drumsActive =
      st === 'classical' ? false :
      st === 'folk'      ? (isChorus || (isVerse && barInSec >= 4)) :
      isIntro            ? (barInSec >= Math.floor(secLen / 2) || st === 'techno' || st === 'house') :
      isOutro            ? (barInSec < Math.ceil(secLen / 2)) :
      true;

    if (drumsActive) {
      for (let s = 0; s < 16; s++) {
        const t = stepTime(b, s);

        if (st === 'hiphop') {
          if (s === 0 || s === 7 || s === 10 || (isChorus && s === 14 && b % 2 === 1)) addKick(bufs, t, 0.88 * energy, 'boombap');
          if (s === 4 || s === 12) addSnare(bufs, t, 0.78 * energy, rand, 'boombap', 0.18);
          if (s % 2 === 0) addHat(bufs, t, (s % 4 === 0 ? 0.24 : 0.15) * energy, s === 14 && isChorus, rand, 0.2);
        } else if (st === 'pop') {
          if (s % 4 === 0 || (isChorus && s === 14)) addKick(bufs, t, 0.84 * energy, 'house909');
          if (s === 4 || s === 12) addSnare(bufs, t, 0.72 * energy, rand, isChorus ? 'clap' : 'punch', 0.22);
          if (s % 2 === 0 || isChorus) addHat(bufs, t, (s % 2 === 0 ? 0.2 : 0.1) * energy, s === 6 && isChorus, rand, -0.2);
        } else if (st === 'rock' || st === 'indie') {
          if (s === 0 || s === 8 || s === 10 || (isChorus && s === 6)) addKick(bufs, t, 0.82 * energy, 'punch');
          if (s === 4 || s === 12 || (isFill && (s === 14 || s === 15))) addSnare(bufs, t, 0.78 * energy, rand, 'punch', 0.22);
          if (s % 2 === 0) addHat(bufs, t, 0.24 * energy, isChorus && s % 4 === 2, rand, 0.25, st === 'indie' && isChorus ? 'shaker' : 'hat');
          if (s === 0 && barInSec === 0 && isChorus) addHat(bufs, t, 0.45, true, rand, -0.35, 'crash');
        } else if (st === 'rnb') {
          if (s === 0 || s === 9 || (b % 2 === 1 && s === 14)) addKick(bufs, t, 0.8 * energy, 'trap808');
          if (s === 4 || s === 12) addSnare(bufs, t, 0.62 * energy, rand, isChorus ? 'clap' : 'rim', 0.28);
          if (s % 2 === 0) addHat(bufs, t, 0.16 * energy, false, rand, 0.25);
        } else if (st === 'country') {
          if (s === 0 || s === 8) addKick(bufs, t, 0.72 * energy, 'punch');
          if (s === 4 || s === 12) addSnare(bufs, t, 0.66 * energy, rand, 'punch', 0.16);
          if (s % 2 === 0) addSnare(bufs, t, 0.22 * energy, rand, 'brush', 0.08);
          if (s % 4 === 2) addHat(bufs, t, 0.18 * energy, false, rand, -0.2, 'shaker');
        } else if (st === 'latin') {
          if (s % 4 === 0) addKick(bufs, t, 0.88 * energy, 'house909');
          if (s === 3 || s === 6 || s === 11 || s === 14) addSnare(bufs, t, (s === 3 || s === 11 ? 0.72 : 0.62) * energy, rand, 'rim', 0.14);
          if (s % 2 === 0) addHat(bufs, t, 0.17 * energy, false, rand, 0.25, 'shaker');
        } else if (st === 'edm') {
          if (!isBridge) {
            if (s % 4 === 0) addKick(bufs, t, 0.94 * energy, 'house909');
            if (s === 4 || s === 12) addSnare(bufs, t, 0.76 * energy, rand, 'clap', 0.25);
            if (s % 4 === 2) addHat(bufs, t, 0.26 * energy, isChorus, rand, 0.2);
          } else if (barInSec >= secLen - 4) {
            const stepDiv = barInSec >= secLen - 2 ? 1 : 2;
            if (s % stepDiv === 0) addSnare(bufs, t, 0.3 + 0.5 * (barInSec - (secLen - 4)) / 4, rand, 'punch', 0.2);
          }
          if (s === 0 && barInSec === 0 && isChorus) addHat(bufs, t, 0.45, true, rand, 0.0, 'crash');
        } else if (st === 'afrobeats') {
          if (s === 0 || s === 6 || s === 10) addKick(bufs, t, 0.82 * energy, 'punch');
          if (s === 3 || s === 6 || s === 11 || s === 14) addSnare(bufs, t, 0.56 * energy, rand, 'rim', 0.16);
          addHat(bufs, t, (s % 2 === 0 ? 0.18 : 0.10) * energy, false, rand, 0.3, 'shaker');
          if (isChorus && (s === 0 || s === 7 || s === 10 || s === 14)) {
            addLogDrum(bufs, t, bassMidi + (s === 14 ? 7 : 0), 0.72, -0.1);
          }
        } else if (st === 'kpop') {
          if (isBridge) {
            if (s === 0 || s === 10) addKick(bufs, t, 0.84, 'trap808');
            if (s === 8) addSnare(bufs, t, 0.75, rand, 'clap', 0.26);
            if (s % 2 === 0) addHat(bufs, t, 0.2, false, rand, 0.2);
          } else {
            if (s % 4 === 0 || (isChorus && s === 14)) addKick(bufs, t, 0.88 * energy, 'house909');
            if (s === 4 || s === 12) addSnare(bufs, t, 0.78 * energy, rand, 'clap', 0.22);
            if (s % 2 === 0 || (isChorus && s > 11)) addHat(bufs, t, 0.22 * energy, s === 10, rand, -0.2);
          }
        } else if (st === 'trap' || st === 'phonk') {
          if (s === 0 || s === 10 || (b % 2 === 1 && s === 6)) addKick(bufs, t, 0.90 * energy, 'trap808');
          if (s === 8) addSnare(bufs, t, 0.82 * energy, rand, st === 'phonk' ? 'punch' : 'trap', 0.2);
          if (s % 2 === 0) addHat(bufs, t, 0.20 * energy, s === 14 && isChorus, rand, 0.22);
          if ((isChorus || isVerse) && (s === 6 || s === 14) && b % 2 === 1) {
            for (let r = 0; r < 4; r++) addHat(bufs, t + r * (stepSec * 0.5 * SR), 0.16 * energy, false, rand, -0.22);
          }
        } else if (st === 'house') {
          if (s % 4 === 0) addKick(bufs, t, 0.92 * energy, 'house909');
          if (s === 4 || s === 12) addSnare(bufs, t, 0.72 * energy, rand, 'clap', 0.20);
          if (s % 4 === 2) addHat(bufs, t, 0.28 * energy, true, rand, 0.18);
          else if (s % 2 === 1) addHat(bufs, t, 0.10 * energy, false, rand, -0.18);
        } else if (st === 'techno') {
          if (s % 4 === 0) addKick(bufs, t, 0.96 * energy, 'techno');
          if (!isBridge && s % 4 === 2) addHat(bufs, t, 0.26 * energy, true, rand, 0.2);
          if (isChorus) addHat(bufs, t, (s % 2 === 0 ? 0.16 : 0.10) * energy, false, rand, -0.25, 'jazzRide');
          if (s === 4 || s === 12) addSnare(bufs, t, 0.58 * energy, rand, 'clap', 0.30);
        } else if (st === 'metal') {
          if (isChorus || (isBridge && barInSec >= 8)) {
            if (s % 2 === 0 || (b % 2 === 1 && s >= 12)) addKick(bufs, t, 0.82 * energy, 'metal');
          } else if (s === 0 || s === 3 || s === 8 || s === 10) {
            addKick(bufs, t, 0.85 * energy, 'metal');
          }
          if (s === 4 || s === 12 || (isFill && s >= 12)) addSnare(bufs, t, 0.88 * energy, rand, 'metal', 0.20);
          if (s % 4 === 0) addHat(bufs, t, 0.34 * energy, true, rand, s === 0 ? -0.3 : 0.3, isChorus ? 'crash' : 'hat');
        } else if (st === 'funk') {
          if (s === 0 || s === 7 || s === 10) addKick(bufs, t, 0.85 * energy, 'punch');
          if (s === 4 || s === 12) addSnare(bufs, t, 0.80 * energy, rand, 'punch', 0.15);
          if (s === 9 || s === 15) addSnare(bufs, t, 0.26 * energy, rand, 'punch', 0.08);
          addHat(bufs, t, (s % 2 === 0 ? 0.22 : 0.12) * energy, s === 14, rand, 0.2);
        } else if (st === 'jazz') {
          if (s === 0 || s === 4 || s === 6 || s === 8 || s === 12 || s === 14) {
            addHat(bufs, t, (s % 4 === 0 ? 0.30 : 0.19) * energy, false, rand, 0.28, 'jazzRide');
          }
          if (s === 4 || s === 12) addHat(bufs, t, 0.22 * energy, false, rand, -0.25, 'hat');
          if (s === 0 && b % 2 === 0) addKick(bufs, t, 0.42 * energy, 'reggae');
          if ((s === 10 || s === 14) && rand() < 0.5) addSnare(bufs, t, 0.28 * energy, rand, 'brush', 0.18);
        } else if (st === 'reggae') {
          if (s === 8) {
            addKick(bufs, t, 0.90 * energy, 'reggae');
            addSnare(bufs, t, 0.72 * energy, rand, 'reggaeRim', 0.28);
          }
          if (s % 2 === 0) addHat(bufs, t, (s % 4 === 2 ? 0.20 : 0.12) * energy, false, rand, 0.22);
        } else if (st === 'folk') {
          if (s === 0 || s === 8) addKick(bufs, t, 0.48 * energy, 'reggae');
          if (s % 4 === 2) addHat(bufs, t, 0.16 * energy, false, rand, 0.25, 'shaker');
        }
      }
    }

    const bassActive = !isIntro || barInSec >= Math.floor(secLen / 2) || st === 'classical' || st === 'jazz';
    if (bassActive) {
      if (st === 'trap' || st === 'phonk') {
        const bStyle = st === 'phonk' ? 'phonk808' : 'sub808';
        addBass(bufs, stepTime(b, 0), stepSec * 6, midiToFreq(bassMidi), midiToFreq(bassMidi + 7), 0.72 * energy, bStyle, b % 2 === 1);
        addBass(bufs, stepTime(b, 10), stepSec * 5.5, midiToFreq(bassMidi + (b % 2 === 1 ? 5 : 0)), midiToFreq(nextBassMidi), 0.68 * energy, bStyle, true);
      } else if (st === 'techno') {
        const pattern = [0, 0, 12, 0, -1, 0, 7, 0, 0, 12, 0, 3, -1, 0, 7, 10];
        for (let s = 0; s < 16; s++) {
          if (pattern[s] >= 0) {
            addBass(bufs, stepTime(b, s), stepSec * 0.95, midiToFreq(bassMidi + pattern[s]), null, (s % 4 === 2 ? 0.56 : 0.42) * energy, 'acid303');
          }
        }
      } else if (st === 'jazz') {
        const walk = [
          bassMidi,
          scaleNote(track.root, track.scale, deg + 2, -1),
          scaleNote(track.root, track.scale, deg + 4, -1),
          nextBassMidi + (b % 2 === 0 ? -1 : 1),
        ];
        for (let q = 0; q < 4; q++) {
          addBass(bufs, stepTime(b, q * 4), beatSec * 0.92, midiToFreq(walk[q]), null, 0.62 * energy, 'upright');
        }
      } else if (st === 'funk') {
        const slapSteps = [0, 3, 6, 8, 11, 14];
        const slapOff = [0, 12, 10, 0, 7, 12];
        for (let i = 0; i < slapSteps.length; i++) {
          addBass(bufs, stepTime(b, slapSteps[i]), stepSec * 1.8, midiToFreq(bassMidi + slapOff[i]), null, 0.64 * energy, 'slap');
        }
      } else if (st === 'reggae') {
        addBass(bufs, stepTime(b, 2), stepSec * 4.5, midiToFreq(bassMidi), null, 0.72 * energy, 'dub');
        addBass(bufs, stepTime(b, 8), stepSec * 3.5, midiToFreq(bassMidi + 7), null, 0.66 * energy, 'dub');
        addBass(bufs, stepTime(b, 12), stepSec * 3.2, midiToFreq(bassMidi + 5), null, 0.64 * energy, 'dub');
      } else if (st === 'metal' || st === 'rock' || st === 'indie') {
        for (let s = 0; s < 16; s += 2) {
          addBass(bufs, stepTime(b, s), stepSec * 1.85, midiToFreq(bassMidi), null, 0.54 * energy, st === 'metal' ? 'metal' : 'picked');
        }
      } else if (st === 'country' || st === 'folk') {
        addBass(bufs, stepTime(b, 0), beatSec * 1.8, midiToFreq(bassMidi), null, 0.56 * energy, 'upright');
        addBass(bufs, stepTime(b, 8), beatSec * 1.8, midiToFreq(bassMidi + 7), null, 0.52 * energy, 'upright');
      } else if (st === 'classical') {
        addStrings(bufs, stepTime(b, 0), beatSec * 3.9, midiToFreq(bassMidi), 0.34 * energy, -0.25, 0.45);
      } else if (st === 'house' || st === 'edm' || st === 'pop' || st === 'kpop') {
        const bSteps = st === 'house' ? [0, 3, 6, 10, 14] : [0, 4, 8, 12];
        for (const s of bSteps) {
          const oct = st === 'pop' && s % 8 === 4 ? 12 : 0;
          addBass(bufs, stepTime(b, s), stepSec * (st === 'house' ? 2.4 : 3.6), midiToFreq(bassMidi + oct), null, 0.58 * energy, 'synth');
        }
      } else if (st === 'latin') {
        addBass(bufs, stepTime(b, 0), stepSec * 5.5, midiToFreq(bassMidi), null, 0.64 * energy, 'sub808');
        addBass(bufs, stepTime(b, 6), stepSec * 4.5, midiToFreq(bassMidi + 7), null, 0.60 * energy, 'sub808');
        addBass(bufs, stepTime(b, 12), stepSec * 3.5, midiToFreq(bassMidi + 7), null, 0.58 * energy, 'sub808');
      } else {
        addBass(bufs, stepTime(b, 0), stepSec * 7.5, midiToFreq(bassMidi), midiToFreq(bassMidi + 7), 0.64 * energy, 'sub808', st === 'rnb');
        addBass(bufs, stepTime(b, 10), stepSec * 5.5, midiToFreq(bassMidi + (b % 2 ? 5 : 0)), midiToFreq(nextBassMidi), 0.58 * energy, 'sub808', false);
      }
    }

    const chordVoicing =
      st === 'jazz' || st === 'rnb' || st === 'hiphop' ? '9th' :
      st === 'rock' || st === 'metal'                  ? 'power' :
      st === 'funk' || st === 'house'                  ? '7th' : 'triad';
    const chordNotes = buildChord(track.root, track.scale, deg, chordVoicing, 0);

    if (st === 'hiphop' || st === 'rnb' || st === 'jazz') {
      const hits = st === 'jazz' ? [0, 6, 12] : [0, 10];
      for (const h of hits) {
        chordNotes.forEach((m, idx) => {
          addEPiano(bufs, stepTime(b, h) + idx * 450, beatSec * (st === 'jazz' ? 1.5 : 2.8), midiToFreq(m), 0.16 * energy, -0.35 + idx * 0.22, 'rhodes', 0.28, 0.12);
        });
      }
    } else if (st === 'rock' || st === 'metal') {
      const chugSteps = st === 'metal'
        ? (isChorus ? [0, 4, 8, 12] : [0, 2, 4, 6, 8, 10, 12, 14])
        : (isChorus ? [0, 4, 8, 12] : [0, 6, 10]);
      const gStyle = st === 'metal' && !isChorus ? 'palmMute' : 'distorted';
      for (const h of chugSteps) {
        chordNotes.forEach((m) => {
          addKarplusGuitar(bufs, stepTime(b, h), stepSec * (gStyle === 'palmMute' ? 1.6 : 4.2), midiToFreq(m), 0.20 * energy, rand, -0.72, gStyle, 0.16);
          addKarplusGuitar(bufs, stepTime(b, h) + 280, stepSec * (gStyle === 'palmMute' ? 1.6 : 4.2), midiToFreq(m) * 1.003, 0.20 * energy, rand, 0.72, gStyle, 0.16);
        });
      }
    } else if (st === 'country' || st === 'folk') {
      if (st === 'folk') {
        const pick = [0, 2, 1, 2, 0, 2, 1, 2];
        for (let i = 0; i < 8; i++) {
          const note = chordNotes[pick[i] % chordNotes.length] + (i % 4 === 3 ? 12 : 0);
          addKarplusGuitar(bufs, stepTime(b, i * 2), beatSec * 1.3, midiToFreq(note), 0.26 * energy, rand, -0.25 + (i % 2) * 0.5, 'acoustic', 0.24);
        }
      } else {
        for (const h of [0, 4, 6, 10, 12, 14]) {
          chordNotes.forEach((m, idx) => {
            addKarplusGuitar(bufs, stepTime(b, h) + idx * 320, beatSec * 1.2, midiToFreq(m), 0.18 * energy, rand, -0.35 + idx * 0.25, 'acoustic', 0.18);
          });
        }
      }
    } else if (st === 'latin') {
      for (let i = 0; i < 8; i++) {
        const m = chordNotes[i % chordNotes.length] + (i >= 4 ? 12 : 0);
        addKarplusGuitar(bufs, stepTime(b, i * 2), beatSec * 1.1, midiToFreq(m), 0.24 * energy, rand, -0.3 + (i % 3) * 0.3, 'nylon', 0.24, 0.14);
      }
    } else if (st === 'edm' || st === 'pop' || st === 'kpop') {
      const scBpm = st === 'edm' && !isBridge ? track.bpm : st === 'kpop' && isChorus ? track.bpm : 0;
      const chordHits = st === 'kpop' ? [0, 6, 12] : [0];
      for (const h of chordHits) {
        chordNotes.forEach((m, idx) => {
          addSupersaw(bufs, stepTime(b, h), beatSec * (st === 'kpop' ? 1.4 : 3.9), midiToFreq(m), 0.15 * energy, -0.45 + idx * 0.45, scBpm, 0.25, 0.12);
        });
      }
    } else if (st === 'house') {
      for (const h of [0, 3, 6, 10, 14]) {
        chordNotes.forEach((m, idx) => {
          addEPiano(bufs, stepTime(b, h), stepSec * 2.2, midiToFreq(m), 0.16 * energy, -0.3 + idx * 0.2, 'piano', 0.26, 0.18);
        });
      }
    } else if (st === 'afrobeats') {
      chordNotes.forEach((m, idx) => {
        addEPiano(bufs, stepTime(b, 0), beatSec * 3.8, midiToFreq(m), 0.11 * energy, -0.3 + idx * 0.3, 'rhodes', 0.28);
      });
      for (const h of [0, 3, 6, 10, 14]) {
        const m = chordNotes[(h + b) % chordNotes.length] + 12;
        addPluck(bufs, stepTime(b, h), stepSec * 2.5, midiToFreq(m), 0.20 * energy, 0.3, 'marimba', 0.22, 0.20);
      }
    } else if (st === 'indie') {
      for (let i = 0; i < 8; i++) {
        const m = chordNotes[i % chordNotes.length] + (i % 4 === 2 ? 12 : 0);
        addKarplusGuitar(bufs, stepTime(b, i * 2), beatSec * 1.6, midiToFreq(m), 0.22 * energy, rand, -0.45 + (i % 2) * 0.9, 'jangly', 0.32, 0.20);
      }
    } else if (st === 'funk') {
      for (const h of [2, 6, 10, 14, 15]) {
        chordNotes.forEach((m, idx) => {
          addEPiano(bufs, stepTime(b, h), stepSec * 1.1, midiToFreq(m + 12), 0.14 * energy, -0.4 + idx * 0.25, 'clav', 0.16);
        });
      }
    } else if (st === 'reggae') {
      for (const h of [2, 6, 10, 14]) {
        chordNotes.forEach((m, idx) => {
          addKarplusGuitar(bufs, stepTime(b, h) + idx * 140, stepSec * 1.2, midiToFreq(m + 12), 0.18 * energy, rand, 0.4, 'jangly', 0.22, 0.36);
          addEPiano(bufs, stepTime(b, h), stepSec * 1.4, midiToFreq(m), 0.11 * energy, -0.4, 'rhodes', 0.22, 0.28);
        });
      }
    } else if (st === 'classical') {
      chordNotes.forEach((m, idx) => {
        addStrings(bufs, stepTime(b, 0), beatSec * 3.9, midiToFreq(m + (idx === 2 ? 12 : 0)), 0.18 * energy, -0.55 + idx * 0.55, 0.50);
      });
      for (let i = 0; i < 8; i++) {
        const m = chordNotes[i % chordNotes.length] + (i >= 4 ? 12 : 0);
        addEPiano(bufs, stepTime(b, i * 2), beatSec * 1.6, midiToFreq(m), 0.15 * energy, -0.15 + (i % 4) * 0.1, 'piano', 0.42);
      }
    } else if (st === 'trap' || st === 'phonk' || st === 'techno') {
      chordNotes.slice(0, 2).forEach((m, idx) => {
        addStrings(bufs, stepTime(b, 0), beatSec * 3.9, midiToFreq(m), 0.12 * energy, idx === 0 ? -0.5 : 0.5, 0.40);
      });
    }

    const leadActive = isChorus || isBridge || (isVerse && barInSec % 2 === 0);
    if (leadActive) {
      const motif = isChorus ? motifB : motifA;
      const leadOct = 1;

      for (let s = 0; s < 16; s++) {
        const dNote = motif[s];
        if (dNote < 0) continue;
        if (isVerse && s % 2 === 1) continue;

        const t = stepTime(b, s);
        const midi = scaleNote(track.root, track.scale, deg + dNote, leadOct);
        const freq = midiToFreq(midi);

        if (st === 'phonk') {
          if (s % 2 === 0) addCowbell808(bufs, t, stepSec * 2.2, midi - 12, 0.46 * energy, (s % 4 === 0 ? -0.15 : 0.15));
        } else if (st === 'trap') {
          addPluck(bufs, t, stepSec * 3.8, freq, 0.24 * energy, -0.25 + (s % 3) * 0.25, 'bell', 0.34, 0.28);
        } else if (st === 'classical') {
          if (s % 4 === 0) addStrings(bufs, t, beatSec * 1.9, freq, 0.28 * energy, 0.2, 0.55);
        } else if (st === 'folk') {
          if (s % 2 === 0) addPluck(bufs, t, beatSec * 1.1, freq, 0.22 * energy, 0.15, 'flute', 0.35, 0.12);
        } else if (st === 'jazz') {
          if (s % 2 === 0) addPluck(bufs, t, beatSec * 0.85, freq, 0.24 * energy, -0.15, 'brass', 0.30, 0.10);
        } else if (st === 'funk') {
          if (isChorus && (s === 0 || s === 6 || s === 12)) {
            addPluck(bufs, t, stepSec * 3.2, freq, 0.30 * energy, 0.2, 'brass', 0.22, 0.10);
          }
        } else if (st === 'rock' || st === 'metal' || st === 'country' || st === 'indie') {
          const gStyle = st === 'metal' || st === 'rock' ? 'distorted' : 'jangly';
          if (s % 2 === 0) addKarplusGuitar(bufs, t, stepSec * 3.0, freq, 0.26 * energy, rand, 0.15, gStyle, 0.28, 0.20);
        } else if (st === 'latin' || st === 'afrobeats') {
          if (s % 2 === 0) addPluck(bufs, t, stepSec * 2.6, freq, 0.25 * energy, -0.2, 'marimba', 0.26, 0.20);
        } else if (st === 'hiphop' || st === 'rnb' || st === 'reggae') {
          if (s % 4 === 0 || (isChorus && s % 2 === 0)) {
            addEPiano(bufs, t, beatSec * 1.2, freq, 0.22 * energy, 0.18, 'rhodes', 0.30, st === 'reggae' ? 0.34 : 0.16);
          }
        } else if (st === 'techno') {
          if (isChorus && (s === 0 || s === 6 || s === 12)) {
            addPluck(bufs, t, stepSec * 2.2, freq * 0.5, 0.24 * energy, -0.3 + (s % 2) * 0.6, 'synth', 0.35, 0.30);
          }
        } else {
          if (s % 2 === 0) addPluck(bufs, t, stepSec * 2.4, freq, 0.25 * energy, 0.1, 'synth', 0.28, 0.22);
        }
      }
    }
  }

  const delayTime = st === 'reggae' ? beatSec * 0.75 : beatSec * 0.5;
  const delayFb   = st === 'reggae' ? 0.52 : st === 'techno' || st === 'indie' ? 0.42 : 0.32;
  const revDecay  = st === 'classical' ? 0.86 : st === 'indie' || st === 'rnb' || st === 'reggae' ? 0.80 : 0.72;

  applyStereoDelay(bufs, delayTime, delayFb);
  applyStereoReverb(bufs, revDecay);

  return {
    samples: masterAndInterleave(bufs),
    durationSec: totalSec,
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

async function encodeTrack(track, pcmFloat32, coverPath, outPath, format) {
  const buildArgs = (targetPath) => {
    const args = [
      '-y',
      '-hide_banner',
      '-loglevel', 'error',
      '-f', 'f32le',
      '-ar', String(SR),
      '-ac', '2',
      '-i', 'pipe:0',
    ];

    if (format.embedCover) {
      args.push('-i', coverPath, '-map', '0:a:0', '-map', '1:v:0');
    } else {
      args.push('-map', '0:a:0');
    }

    args.push(
      '-af', `loudnorm=I=-14:TP=-1.0:LRA=11,aresample=${format.sampleRate}`,
      '-ar', String(format.sampleRate),
      '-ac', '2',
      ...format.codecArgs,
    );

    if (format.embedCover) {
      args.push(
        '-c:v', 'copy',
        '-disposition:v', 'attached_pic',
        '-metadata:s:v', 'title=Album cover',
        '-metadata:s:v', 'comment=Cover (front)',
      );
    }

    args.push(
      '-metadata', `title=${track.title}`,
      '-metadata', `artist=${ALBUM_META.artist}`,
      '-metadata', `album_artist=${ALBUM_META.albumArtist}`,
      '-metadata', `album=${ALBUM_META.album}`,
      '-metadata', `date=${ALBUM_META.year}`,
      '-metadata', `genre=${track.genre}`,
    );

    if (format.tagStyle === 'vorbis') {
      args.push(
        '-metadata', `track=${track.num}`,
        '-metadata', `tracktotal=${ALBUM_META.tracksPerDisc}`,
        '-metadata', `disc=${track.disc}`,
        '-metadata', `disctotal=${ALBUM_META.totalDiscs}`,
      );
    } else {
      args.push(
        '-metadata', `track=${track.num}/${ALBUM_META.tracksPerDisc}`,
        '-metadata', `disc=${track.disc}/${ALBUM_META.totalDiscs}`,
      );
    }

    args.push(targetPath);
    return args;
  };

  await runFfmpegAtomic(buildArgs, outPath, `${outPath}.tmp.${format.ext}`, pcmFloat32);
}

function formatDuration(durationSec) {
  const totalSec = Math.round(durationSec);
  const mins = Math.floor(totalSec / 60);
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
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
      '# Ignore generator scripts, docs, and temporary files',
      'generate_album.mjs',
      '*.mjs',
      '*.js',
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
