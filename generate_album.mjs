#!/usr/bin/env node
/**
 * Self-contained 2-Disc, 10-Track Test Music Album Generator for Plex & Music Players
 * - Zero npm dependencies (Node.js 18+ & ffmpeg on PATH)
 * - Generates flat multi-disc Plex folder layout, .plexignore, 1024x1024 cover.jpg,
 *   and 10 distinct multi-section synthesized tracks (1:00-2:00 each) with loudnorm (-14 LUFS)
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
  album: 'Album Name',
  artist: 'Artist Name',
  albumArtist: 'Artist Name',
  year: '2026',
  totalDiscs: 2,
  tracksPerDisc: 5,
};

// ============================================================================
// 10-TRACK SPECIFICATION (All durations naturally between 1:25 and 1:43)
// ============================================================================
const TRACKS = [
  // Disc 1
  { disc: 1, num: 1, title: 'Pop Track',       genre: 'Pop',               style: 'pop',       bpm: 118, bars: [4, 12, 12, 8, 8, 4],  root: 57, scale: 'major' },
  { disc: 1, num: 2, title: 'Rock Track',      genre: 'Rock',              style: 'rock',      bpm: 124, bars: [4, 12, 12, 8, 8, 4],  root: 52, scale: 'minor' },
  { disc: 1, num: 3, title: 'Country Track',   genre: 'Country',           style: 'country',   bpm: 104, bars: [4, 8, 8, 4, 8, 4],    root: 55, scale: 'major' },
  { disc: 1, num: 4, title: 'Latin Track',     genre: 'Latin Music',       style: 'latin',     bpm: 96,  bars: [4, 8, 8, 4, 8, 4],    root: 50, scale: 'minor' },
  { disc: 1, num: 5, title: 'EDM Track',       genre: 'EDM',               style: 'edm',       bpm: 128, bars: [4, 12, 12, 8, 12, 4], root: 53, scale: 'minor' },
  // Disc 2
  { disc: 2, num: 1, title: 'House Track',     genre: 'House',             style: 'house',     bpm: 124, bars: [4, 12, 12, 8, 12, 4], root: 57, scale: 'minor' },
  { disc: 2, num: 2, title: 'Metal Track',     genre: 'Metal / Hard Rock', style: 'metal',     bpm: 162, bars: [4, 16, 16, 8, 16, 4], root: 50, scale: 'phrygian' },
  { disc: 2, num: 3, title: 'Jazz Track',      genre: 'Jazz',              style: 'jazz',      bpm: 126, bars: [4, 8, 12, 8, 12, 4],  root: 58, scale: 'major' },
  { disc: 2, num: 4, title: 'Classical Track', genre: 'Classical',         style: 'classical', bpm: 76,  bars: [4, 6, 6, 4, 6, 4],    root: 55, scale: 'minor' },
  { disc: 2, num: 5, title: 'Folk Track',      genre: 'Folk',              style: 'folk',      bpm: 98,  bars: [4, 8, 8, 4, 8, 4],    root: 48, scale: 'major' },
];

const SCALES = {
  major:    [0, 2, 4, 5, 7, 9, 11],
  minor:    [0, 2, 3, 5, 7, 8, 10],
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
// COVER ART GENERATOR (1024x1024 Vinyl Record + Amber Ring + "ALBUM ART")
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

  switch (ch) {
    case 'A':
      seg(0.06, 0.94, 0.31, 0.06);
      seg(0.56, 0.94, 0.31, 0.06);
      seg(0.14, 0.64, 0.48, 0.64);
      break;
    case 'L':
      seg(0.08, 0.06, 0.08, 0.94);
      seg(0.08, 0.94, 0.44, 0.94);
      break;
    case 'B':
      seg(0.08, 0.06, 0.08, 0.94);
      seg(0.08, 0.06, 0.31, 0.06);
      seg(0.08, 0.48, 0.33, 0.48);
      seg(0.08, 0.94, 0.34, 0.94);
      arc(0.31, 0.27, 0.21, 0, Math.PI * 0.5);
      arc(0.34, 0.71, 0.23, 0, Math.PI * 0.5);
      break;
    case 'U':
      seg(0.08, 0.06, 0.08, 0.72);
      seg(0.50, 0.06, 0.50, 0.72);
      arc(0.29, 0.72, 0.21, Math.PI * 0.5, Math.PI * 0.5);
      break;
    case 'M':
      seg(0.08, 0.06, 0.08, 0.94);
      seg(0.08, 0.06, 0.37, 0.72);
      seg(0.66, 0.06, 0.37, 0.72);
      seg(0.66, 0.06, 0.66, 0.94);
      break;
    case 'R':
      seg(0.08, 0.06, 0.08, 0.94);
      seg(0.08, 0.06, 0.31, 0.06);
      seg(0.08, 0.50, 0.31, 0.50);
      arc(0.31, 0.28, 0.22, 0, Math.PI * 0.5);
      seg(0.31, 0.50, 0.52, 0.94);
      break;
    case 'T':
      seg(0.04, 0.06, 0.48, 0.06);
      seg(0.26, 0.06, 0.26, 0.94);
      break;
    default:
      break;
  }
  return d;
}

const GLYPH_ADV = { A: 0.62, L: 0.48, B: 0.56, U: 0.56, M: 0.74, ' ': 0.28, R: 0.56, T: 0.52 };

async function generateCoverArt(coverPath) {
  const W = 1024, H = 1024;
  const rgb = Buffer.alloc(W * H * 3);
  const rand = mulberry32(20260101);

  const text = 'ALBUM ART';
  const kerning = 0.11;
  const scale = 114;
  const strokeRad = 0.062;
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
  const textOriginY = 455;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - 512, dy = y - 512;
      const dist = Math.hypot(dx, dy);

      // Lighter slate backdrop with top-left key light and corner vignette for strong vinyl contrast
      const keyLight = clamp(1 - Math.hypot(x - 220, y - 180) / 1200, 0, 1);
      const vignette = clamp(1 - Math.pow(dist / 800, 2) * 0.36, 0.58, 1);
      let r = (34 + 38 * keyLight) * vignette;
      let g = (38 + 41 * keyLight) * vignette;
      let b = (45 + 46 * keyLight) * vignette;

      // Soft drop shadow behind vinyl record (R_outer = 446)
      if (dist > 432 && dist < 508) {
        const sh = Math.exp(-Math.pow((dist - 446) / 26, 2)) * 0.62;
        r *= 1 - sh;
        g *= 1 - sh;
        b *= 1 - sh;
      }

      // Vinyl record body (radius 446 — fills most of the 1024x1024 canvas)
      if (dist <= 448) {
        const edgeA = clamp((448 - dist) / 2.0, 0, 1);
        let vr = 10, vg = 11, vb = 14;

        // Moire-free broad track bands + anisotropic diagonal vinyl sheen
        if (dist > 176 && dist < 436) {
          const ang = Math.atan2(dy, dx);
          const trackBands = 0.5 + 0.5 * Math.sin(dist * 0.22 + 0.4 * Math.sin(dist * 0.06));
          const broadSheen =
            Math.pow(Math.abs(Math.sin(ang - 0.72)), 2.8) * 0.75 +
            Math.pow(Math.abs(Math.sin(ang - 0.34)), 7.0) * 0.42;
          const grooveFade = clamp((dist - 176) / 14, 0, 1) * clamp((436 - dist) / 14, 0, 1);
          const lum = (trackBands * 7 + (0.45 + 0.55 * trackBands) * broadSheen * 34) * grooveFade;
          vr += lum * 1.00;
          vg += lum * 1.03;
          vb += lum * 1.10;
        }

        // Inner label & spindle detail
        if (dist <= 176) {
          const labelA = clamp((176 - dist) / 2.0, 0, 1);
          let lr = 16 + 8 * keyLight;
          let lg = 17 + 8 * keyLight;
          let lb = 21 + 10 * keyLight;
          const labelRing = Math.exp(-Math.pow((dist - 172) / 1.6, 2)) * 0.55;
          lr += 42 * labelRing;
          lg += 36 * labelRing;
          lb += 28 * labelRing;

          if (dist < 22) {
            const holeA = clamp((20 - dist) / 1.5, 0, 1);
            const holeRim = Math.exp(-Math.pow((dist - 20) / 1.4, 2)) * 0.65;
            lr = lr * (1 - holeA) + 6 * holeA + 55 * holeRim;
            lg = lg * (1 - holeA) + 6 * holeA + 50 * holeRim;
            lb = lb * (1 - holeA) + 8 * holeA + 44 * holeRim;
          }

          vr = vr * (1 - labelA) + lr * labelA;
          vg = vg * (1 - labelA) + lg * labelA;
          vb = vb * (1 - labelA) + lb * labelA;
        }

        r = r * (1 - edgeA) + vr * edgeA;
        g = g * (1 - edgeA) + vg * edgeA;
        b = b * (1 - edgeA) + vb * edgeA;
      }

      // Glowing amber/orange neon ring on the outer edge of the vinyl (R = 442)
      const ringCore = Math.exp(-Math.pow((dist - 442) / 2.6, 2));
      const ringMid  = Math.exp(-Math.pow((dist - 442) / 8.5, 2)) * 0.48;
      const ringHalo = Math.exp(-Math.pow((dist - 442) / 30.0, 2)) * 0.20;
      const ringMix = clamp(ringCore + ringMid + ringHalo, 0, 1);
      r = r * (1 - ringMix) + (248 + 7 * ringCore) * ringMix;
      g = g * (1 - ringMix) + (170 + 52 * ringCore) * ringMix;
      b = b * (1 - ringMix) + (58 + 96 * ringCore) * ringMix;

      // Bold "ALBUM ART" SDF text with soft drop shadow
      if (x >= textOriginX - 36 && x <= textOriginX + textW + 36 &&
          y >= textOriginY - 26 && y <= textOriginY + scale + 40) {
        const lx = (x - textOriginX) / scale;
        const ly = (y - textOriginY) / scale;
        const slx = lx;
        const sly = (y - (textOriginY + 9)) / scale;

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
        if (shadPx < 18) {
          const sa = clamp(1 - shadPx / 18, 0, 1) * 0.72;
          r *= 1 - sa;
          g *= 1 - sa;
          b *= 1 - sa;
        }

        const distPx = minDist * scale;
        if (distPx < 1.5) {
          const ta = clamp(0.5 - distPx / 1.4, 0, 1);
          const sheen = clamp(1 - ly * 0.14, 0.88, 1.0);
          r = r * (1 - ta) + 248 * sheen * ta;
          g = g * (1 - ta) + 244 * sheen * ta;
          b = b * (1 - ta) + 236 * sheen * ta;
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

function addTom(bufs, start, amp, pitchHz = 115, pan = 0, revSend = 0.22) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(0.28 * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  const [gL, gR] = panGains(pan);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = pitchHz * (1 + 0.65 * Math.exp(-t * 28));
    phase += (2 * Math.PI * f) / SR;
    const s = Math.tanh((Math.sin(phase) * 0.88 + Math.sin(phase * 1.52) * 0.18) * 1.2) * Math.exp(-t * 10.5) * amp;
    bufs.L[s0 + i] += s * gL;
    bufs.R[s0 + i] += s * gR;
    if (revSend > 0) {
      bufs.revL[s0 + i] += s * gL * revSend;
      bufs.revR[s0 + i] += s * gR * revSend;
    }
  }
}

function addRiser(bufs, start, durSec, amp, rand, pan = 0, revSend = 0.35) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(durSec * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  const [gL, gR] = panGains(pan);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const nz = rand() * 2 - 1;
    const cut = clamp(0.02 + 0.68 * Math.pow(u, 2.2), 0.02, 0.75);
    lp += cut * (nz - lp);
    const env = Math.pow(u, 1.8) * (i > n - 600 ? (n - i) / 600 : 1);
    const s = lp * env * amp;
    bufs.L[s0 + i] += s * gL;
    bufs.R[s0 + i] += s * gR;
    bufs.revL[s0 + i] += s * gL * revSend;
    bufs.revR[s0 + i] += s * gR * revSend;
  }
}

function addBass(bufs, start, durSec, freq, amp, style = 'synth') {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(durSec * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  let ph = 0;
  let lp = 0, bp = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    ph += (2 * Math.PI * freq) / SR;
    const frac = (ph / (2 * Math.PI)) % 1;

    const atk = Math.min(1, t / 0.008);
    const rel = i > n - 600 ? (n - i) / 600 : 1;
    let s = 0;

    if (style === 'sub808') {
      const env = atk * rel * Math.exp(-t * 1.4);
      const raw = Math.sin(ph) * 0.92 + Math.sin(ph * 2) * 0.18;
      s = Math.tanh(raw * 1.7) * env * amp;
    } else if (style === 'upright') {
      const body = Math.sin(ph) * 0.78 + Math.sin(ph * 2) * 0.26 * Math.exp(-t * 6) + Math.sin(ph * 3) * 0.1 * Math.exp(-t * 14);
      s = body * atk * rel * Math.exp(-t * 3.2) * amp;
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
// MULTI-SECTION COMPOSER FOR ALL 10 GENRES
// ============================================================================
function getSectionLayout(barsArr) {
  const labels = ['intro', 'verse', 'chorus', 'bridge', 'chorus', 'outro'];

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
    case 'latin':     return isBridge ? [3, 5, 4, 4] : [0, 5, 2, 6];
    case 'edm':       return isBridge ? [5, 6, 0, 0] : [0, 5, 2, 6];
    case 'metal':     return isBridge ? [1, 0, 5, 6] : [0, 1, 0, 6];
    case 'classical': return isBridge ? [3, 6, 2, 4] : [0, 3, 4, 0];
    default:          return isBridge ? [3, 5, 6, 4] : [0, 5, 3, 4];
  }
}

function makePhrase(rand, bars = 2, density = 0.55, maxStep = 2) {
  const steps = bars * 16;
  const out = new Array(steps).fill(-1);
  const chordTones = [0, 2, 4, 7];
  let deg = chordTones[Math.floor(rand() * 3)];

  for (let s = 0; s < steps; s++) {
    const inBar = s % 16;
    const isStrong = inBar === 0 || inBar === 8;
    const prob = isStrong ? Math.min(0.92, density + 0.25) : inBar % 2 === 0 ? density : density * 0.45;
    if (rand() < prob) {
      if (isStrong) {
        deg = chordTones[Math.floor(rand() * chordTones.length)];
      } else {
        const delta = Math.floor(rand() * (maxStep * 2 + 1)) - maxStep;
        deg = clamp(deg + delta, -2, 9);
      }
      out[s] = deg;
    }
  }
  out[0] = 0;
  return out;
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
  const swing = st === 'jazz' ? 0.34 : st === 'country' || st === 'folk' ? 0.06 : 0;
  const isAcoustic = st === 'rock' || st === 'country' || st === 'latin' || st === 'jazz' || st === 'classical' || st === 'folk';

  const stepTime = (bar, step, jitterMs = 0) => {
    const offset = st === 'jazz' && step % 4 === 2
      ? stepSec * 2 * swing
      : (swing > 0 && step % 2 === 1 ? stepSec * swing : 0);
    const jitter = jitterMs > 0 ? ((rand() * 2 - 1) * jitterMs * 0.001) : 0;
    return ((bar * 16 + step) * stepSec + offset + jitter) * SR;
  };

  // 2-bar call-and-response melodic phrases (stepwise contour instead of random jumps)
  const phraseVerse  = makePhrase(rand, 2, st === 'classical' ? 0.45 : 0.50, 2);
  const phraseChorus = makePhrase(rand, 2, st === 'metal' || st === 'edm' ? 0.72 : 0.62, 2);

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

    // Pre-chorus noise riser for EDM and Pop
    if ((st === 'edm' || st === 'pop') && isBridge && barInSec === secLen - 2) {
      addRiser(bufs, stepTime(b, 0), beatSec * 8, st === 'edm' ? 0.36 : 0.24, rand, 0, 0.35);
    }

    const drumsActive =
      st === 'classical' ? false :
      st === 'folk'      ? (isChorus || (isVerse && barInSec >= 4)) :
      isIntro            ? (barInSec >= Math.floor(secLen / 2) || st === 'house') :
      isOutro            ? (barInSec < Math.ceil(secLen / 2)) :
      true;

    if (drumsActive) {
      const jit = isAcoustic ? 3.0 : 0;
      for (let s = 0; s < 16; s++) {
        const t = stepTime(b, s, jit);

        if (st === 'pop') {
          if (s % 4 === 0 || (isChorus && s === 14 && b % 2 === 1)) addKick(bufs, t, 0.84 * energy, 'house909');
          if (s === 4 || s === 12) {
            addSnare(bufs, t, 0.68 * energy, rand, isChorus ? 'clap' : 'punch', 0.22);
            if (isChorus) addSnare(bufs, t + 120, 0.36 * energy, rand, 'punch', 0.14);
          }
          if (s % 2 === 0 || isChorus) {
            addHat(bufs, t, (s % 4 === 2 ? 0.22 : 0.12) * energy, s === 6 && isChorus, rand, -0.2);
          }
          if (isFill && (s === 12 || s === 14 || s === 15)) addTom(bufs, t, 0.42 * energy, 150 - s * 3, -0.2 + (s - 12) * 0.2);
        } else if (st === 'rock') {
          if (s === 0 || s === 6 || s === 8 || s === 10) addKick(bufs, t, 0.84 * energy, 'punch');
          if (s === 4 || s === 12) addSnare(bufs, t, 0.80 * energy, rand, 'punch', 0.22);
          if (isFill && s >= 12) {
            addTom(bufs, t, 0.56 * energy, 175 - (s - 12) * 22, -0.35 + (s - 12) * 0.22);
          } else if (s % 2 === 0) {
            addHat(bufs, t, (s % 4 === 0 ? 0.28 : 0.18) * energy, isChorus && s % 4 === 2, rand, 0.25);
          }
          if (s === 0 && barInSec === 0 && isChorus) addHat(bufs, t, 0.48, true, rand, -0.35, 'crash');
        } else if (st === 'country') {
          // Classic train beat: boom-chick + 16th brush shuffle
          if (s === 0 || s === 8) addKick(bufs, t, 0.74 * energy, 'punch');
          if (s === 4 || s === 12) addSnare(bufs, t, 0.68 * energy, rand, 'punch', 0.16);
          addSnare(bufs, t, (s % 4 === 2 ? 0.28 : 0.12) * energy, rand, 'brush', 0.08);
          if (s % 4 === 2) addHat(bufs, t, 0.18 * energy, false, rand, -0.22, 'shaker');
          if (isFill && (s === 13 || s === 14 || s === 15)) addTom(bufs, t, 0.40 * energy, 145 - (s - 13) * 20, 0.15);
        } else if (st === 'latin') {
          // Dembow + Latin conga/bongo accents
          if (s % 4 === 0) addKick(bufs, t, 0.90 * energy, 'house909');
          if (s === 3 || s === 6 || s === 11 || s === 14) {
            addSnare(bufs, t, (s === 3 || s === 11 ? 0.74 : 0.60) * energy, rand, 'rim', 0.16);
          }
          addHat(bufs, t, (s % 2 === 0 ? 0.18 : 0.10) * energy, false, rand, 0.28, 'shaker');
          if (s === 2 || s === 7 || s === 10 || s === 15) {
            addTom(bufs, t, 0.42 * energy, s === 2 || s === 10 ? 235 : 175, s % 2 === 0 ? -0.3 : 0.3, 0.18);
          }
        } else if (st === 'edm') {
          if (!isBridge) {
            if (s % 4 === 0) addKick(bufs, t, 0.94 * energy, 'house909');
            if (s === 4 || s === 12) addSnare(bufs, t, 0.78 * energy, rand, 'clap', 0.26);
            if (s % 4 === 2) addHat(bufs, t, 0.28 * energy, isChorus, rand, 0.2);
          } else if (barInSec >= secLen - 4) {
            const stepDiv = barInSec >= secLen - 2 ? 1 : 2;
            if (s % stepDiv === 0) addSnare(bufs, t, 0.3 + 0.55 * (barInSec - (secLen - 4)) / 4, rand, 'punch', 0.22);
          }
          if (s === 0 && barInSec === 0 && isChorus) addHat(bufs, t, 0.48, true, rand, 0.0, 'crash');
        } else if (st === 'house') {
          if (s % 4 === 0) addKick(bufs, t, 0.92 * energy, 'house909');
          if (s === 4 || s === 12) addSnare(bufs, t, 0.74 * energy, rand, 'clap', 0.22);
          if (s % 4 === 2) addHat(bufs, t, 0.30 * energy, true, rand, 0.20);
          else addHat(bufs, t, (s % 2 === 0 ? 0.12 : 0.08) * energy, false, rand, -0.22, 'shaker');
          if (s === 0 && barInSec === 0 && isChorus) addHat(bufs, t, 0.38, true, rand, -0.3, 'crash');
        } else if (st === 'metal') {
          // Double-kick gallops in verse/bridge, full 16ths in chorus
          if (isChorus) {
            addKick(bufs, t, (s % 2 === 0 ? 0.82 : 0.64) * energy, 'metal');
          } else if (s === 0 || s === 2 || s === 3 || s === 6 || s === 8 || s === 10 || s === 11 || s === 14) {
            addKick(bufs, t, 0.84 * energy, 'metal');
          }
          if (s === 4 || s === 12) addSnare(bufs, t, 0.88 * energy, rand, 'metal', 0.20);
          if (isFill && s >= 12) addTom(bufs, t, 0.62 * energy, 165 - (s - 12) * 25, -0.3 + (s - 12) * 0.2);
          if (s % 4 === 0) addHat(bufs, t, 0.34 * energy, true, rand, s === 0 ? -0.3 : 0.3, isChorus ? 'crash' : 'hat');
        } else if (st === 'jazz') {
          if (s === 0 || s === 4 || s === 6 || s === 8 || s === 12 || s === 14) {
            addHat(bufs, t, (s % 4 === 0 ? 0.32 : 0.20) * energy, false, rand, 0.28, 'jazzRide');
          }
          if (s === 4 || s === 12) addHat(bufs, t, 0.24 * energy, false, rand, -0.25, 'hat');
          if (s === 0 && b % 2 === 0) addKick(bufs, t, 0.40 * energy, 'reggae');
          if ((s === 10 || s === 14 || (isFill && s >= 12)) && rand() < 0.65) {
            addSnare(bufs, t, 0.28 * energy, rand, 'brush', 0.20);
          }
        } else if (st === 'folk') {
          if (s === 0 || s === 8) addKick(bufs, t, 0.46 * energy, 'reggae');
          if (s === 4 || s === 12) addSnare(bufs, t, 0.22 * energy, rand, 'brush', 0.14);
          if (s % 2 === 0) addHat(bufs, t, (s % 4 === 2 ? 0.18 : 0.10) * energy, false, rand, 0.25, 'shaker');
        }
      }
    }

    const bassActive = !isIntro || barInSec >= Math.floor(secLen / 2) || st === 'classical' || st === 'jazz';
    if (bassActive) {
      if (st === 'jazz') {
        const walk = [
          bassMidi,
          scaleNote(track.root, track.scale, deg + 2, -1),
          scaleNote(track.root, track.scale, deg + 4, -1),
          nextBassMidi + (b % 2 === 0 ? -1 : 1),
        ];
        for (let q = 0; q < 4; q++) {
          addBass(bufs, stepTime(b, q * 4, 2.5), beatSec * 0.92, midiToFreq(walk[q]), 0.64 * energy, 'upright');
        }
      } else if (st === 'metal' || st === 'rock') {
        for (let s = 0; s < 16; s += 2) {
          addBass(bufs, stepTime(b, s), stepSec * 1.85, midiToFreq(bassMidi), 0.56 * energy, st === 'metal' ? 'metal' : 'picked');
        }
      } else if (st === 'country' || st === 'folk') {
        addBass(bufs, stepTime(b, 0, 2), beatSec * 1.8, midiToFreq(bassMidi), 0.58 * energy, 'upright');
        addBass(bufs, stepTime(b, 8, 2), beatSec * 1.8, midiToFreq(bassMidi + 7), 0.54 * energy, 'upright');
      } else if (st === 'classical') {
        addStrings(bufs, stepTime(b, 0), beatSec * 3.9, midiToFreq(bassMidi), 0.36 * energy, -0.35, 0.48);
      } else if (st === 'house' || st === 'edm' || st === 'pop') {
        const bSteps = st === 'house' ? [0, 3, 6, 10, 14] : st === 'pop' ? [0, 4, 6, 8, 12, 14] : [0, 4, 8, 12];
        for (const s of bSteps) {
          const oct = (st === 'pop' || st === 'house') && (s === 6 || s === 14) ? 12 : 0;
          addBass(bufs, stepTime(b, s), stepSec * (st === 'house' ? 2.4 : 2.8), midiToFreq(bassMidi + oct), 0.58 * energy, 'synth');
        }
      } else if (st === 'latin') {
        addBass(bufs, stepTime(b, 0), stepSec * 5.5, midiToFreq(bassMidi), 0.64 * energy, 'sub808');
        addBass(bufs, stepTime(b, 6), stepSec * 4.5, midiToFreq(bassMidi + 7), 0.60 * energy, 'sub808');
        addBass(bufs, stepTime(b, 12), stepSec * 3.5, midiToFreq(bassMidi + 7), 0.58 * energy, 'sub808');
      }
    }

    const chordVoicing =
      st === 'jazz'                    ? '9th' :
      st === 'rock' || st === 'metal'  ? 'power' :
      st === 'house'                   ? '7th' : 'triad';
    const chordNotes = buildChord(track.root, track.scale, deg, chordVoicing, 0);

    if (st === 'jazz') {
      const compHits = b % 2 === 0 ? [0, 6, 12] : [2, 8, 14];
      for (const h of compHits) {
        chordNotes.forEach((m, idx) => {
          addEPiano(bufs, stepTime(b, h, 3) + idx * 420, beatSec * 1.4, midiToFreq(m), 0.16 * energy, -0.35 + idx * 0.22, 'rhodes', 0.28, 0.12);
        });
      }
    } else if (st === 'rock' || st === 'metal') {
      const chugSteps = st === 'metal'
        ? (isChorus ? [0, 4, 8, 12] : [0, 2, 3, 6, 8, 10, 11, 14])
        : (isChorus ? [0, 4, 8, 12] : [0, 2, 4, 6, 8, 10, 12, 14]);
      const gStyle = !isChorus ? 'palmMute' : 'distorted';
      for (const h of chugSteps) {
        chordNotes.forEach((m) => {
          addKarplusGuitar(bufs, stepTime(b, h), stepSec * (gStyle === 'palmMute' ? 1.5 : 4.2), midiToFreq(m), 0.20 * energy, rand, -0.74, gStyle, 0.18);
          addKarplusGuitar(bufs, stepTime(b, h) + 260, stepSec * (gStyle === 'palmMute' ? 1.5 : 4.2), midiToFreq(m) * 1.003, 0.20 * energy, rand, 0.74, gStyle, 0.18);
        });
      }
    } else if (st === 'country') {
      for (const h of [0, 4, 6, 8, 10, 12, 14]) {
        chordNotes.forEach((m, idx) => {
          addKarplusGuitar(bufs, stepTime(b, h, 3) + idx * 280, beatSec * 1.1, midiToFreq(m), (h % 4 === 0 ? 0.19 : 0.13) * energy, rand, -0.35 + idx * 0.25, 'acoustic', 0.18);
        });
      }
    } else if (st === 'folk') {
      const pick = [0, 2, 1, 2, 0, 2, 1, 2];
      for (let i = 0; i < 8; i++) {
        const note = chordNotes[pick[i] % chordNotes.length] + (i % 4 === 3 ? 12 : 0);
        addKarplusGuitar(bufs, stepTime(b, i * 2, 3), beatSec * 1.4, midiToFreq(note), 0.26 * energy, rand, -0.25 + (i % 2) * 0.5, 'acoustic', 0.26);
      }
    } else if (st === 'latin') {
      for (let i = 0; i < 8; i++) {
        const m = chordNotes[i % chordNotes.length] + (i >= 4 ? 12 : 0);
        addKarplusGuitar(bufs, stepTime(b, i * 2, 2), beatSec * 1.1, midiToFreq(m), 0.24 * energy, rand, -0.3 + (i % 3) * 0.3, 'nylon', 0.24, 0.14);
      }
      if (isChorus) {
        chordNotes.forEach((m, idx) => {
          addPluck(bufs, stepTime(b, 6), stepSec * 2.4, midiToFreq(m + 12), 0.14 * energy, -0.25 + idx * 0.25, 'brass', 0.22, 0.12);
        });
      }
    } else if (st === 'edm') {
      const scBpm = !isBridge ? track.bpm : 0;
      chordNotes.forEach((m, idx) => {
        addSupersaw(bufs, stepTime(b, 0), beatSec * 3.9, midiToFreq(m), 0.16 * energy, -0.5 + idx * 0.5, scBpm, 0.28, 0.14);
      });
    } else if (st === 'pop') {
      if (isChorus) {
        chordNotes.forEach((m, idx) => {
          addSupersaw(bufs, stepTime(b, 0), beatSec * 3.9, midiToFreq(m), 0.15 * energy, -0.45 + idx * 0.45, track.bpm, 0.25, 0.12);
        });
      } else {
        for (const h of [0, 3, 6, 10, 14]) {
          chordNotes.forEach((m, idx) => {
            addPluck(bufs, stepTime(b, h), stepSec * 2.0, midiToFreq(m + 12), 0.12 * energy, -0.3 + idx * 0.3, 'synth', 0.24, 0.18);
          });
        }
      }
    } else if (st === 'house') {
      chordNotes.slice(0, 2).forEach((m, idx) => {
        addStrings(bufs, stepTime(b, 0), beatSec * 3.9, midiToFreq(m), 0.08 * energy, idx === 0 ? -0.4 : 0.4, 0.35);
      });
      for (const h of [0, 3, 6, 10, 14]) {
        chordNotes.forEach((m, idx) => {
          addEPiano(bufs, stepTime(b, h), stepSec * 2.2, midiToFreq(m), 0.16 * energy, -0.3 + idx * 0.2, 'piano', 0.26, 0.18);
        });
      }
    } else if (st === 'classical') {
      chordNotes.forEach((m, idx) => {
        addStrings(bufs, stepTime(b, 0), beatSec * 3.9, midiToFreq(m + (idx === 2 ? 12 : 0)), 0.19 * energy, -0.55 + idx * 0.55, 0.52);
      });
      const arpPattern = [0, 2, 1, 2, 0, 2, 1, 2];
      for (let i = 0; i < 8; i++) {
        const m = chordNotes[arpPattern[i] % chordNotes.length] + (i >= 4 ? 12 : 0);
        addEPiano(bufs, stepTime(b, i * 2, 2), beatSec * 1.5, midiToFreq(m), 0.14 * energy, -0.15 + (i % 4) * 0.1, 'piano', 0.42);
      }
    }

    const leadActive = isChorus || isBridge || (isVerse && barInSec % 2 === 0);
    if (leadActive) {
      const phrase = isChorus ? phraseChorus : phraseVerse;
      const barOffset = (b % 2) * 16;
      const leadOct = 1;

      for (let s = 0; s < 16; s++) {
        const dNote = phrase[barOffset + s];
        if (dNote < 0) continue;
        if (isVerse && s % 2 === 1) continue;

        const t = stepTime(b, s, isAcoustic ? 2.5 : 0);
        const midi = scaleNote(track.root, track.scale, deg + dNote, leadOct);
        const freq = midiToFreq(midi);

        if (st === 'classical') {
          if (s % 4 === 0) addStrings(bufs, t, beatSec * 1.9, freq, 0.28 * energy, 0.2, 0.55);
        } else if (st === 'folk') {
          if (s % 2 === 0) addPluck(bufs, t, beatSec * 1.15, freq, 0.24 * energy, 0.15, 'flute', 0.35, 0.12);
        } else if (st === 'jazz') {
          if (s % 2 === 0) addPluck(bufs, t, beatSec * 0.9, freq, 0.25 * energy, -0.15, 'brass', 0.30, 0.12);
        } else if (st === 'rock' || st === 'metal' || st === 'country') {
          const gStyle = st === 'metal' || st === 'rock' ? 'distorted' : 'jangly';
          if (s % 2 === 0 || (st === 'metal' && isChorus)) {
            addKarplusGuitar(bufs, t, stepSec * (st === 'metal' ? 2.2 : 3.2), freq, 0.26 * energy, rand, 0.15, gStyle, 0.28, 0.20);
          }
        } else if (st === 'latin') {
          if (s % 2 === 0) addPluck(bufs, t, stepSec * 2.6, freq, 0.25 * energy, -0.2, 'marimba', 0.26, 0.20);
        } else {
          if (s % 2 === 0) addPluck(bufs, t, stepSec * 2.4, freq, 0.25 * energy, 0.1, 'synth', 0.28, 0.22);
        }
      }
    }
  }

  applyStereoDelay(bufs, beatSec * 0.5, st === 'edm' || st === 'house' ? 0.36 : 0.30);
  applyStereoReverb(bufs, st === 'classical' ? 0.86 : 0.72);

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
