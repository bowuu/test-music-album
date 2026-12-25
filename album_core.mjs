/**
 * Shared Pure-JS Album Core (DSP Synthesizer, Cover Art Renderer, Formats, Metadata)
 * - Zero Node.js or browser-specific dependencies
 * - Used by both generate_album.mjs (CLI) and the static browser web app
 */

export const SR = 44100;

export const FORMATS = {
  mp3: {
    id: 'mp3',
    label: 'MP3 V0 (~256 kbps)',
    description: '44.1 kHz stereo MP3 V0 (libmp3lame -q:a 0, ID3v2.3, embedded cover)',
    ext: 'mp3',
    sampleRate: 44100,
    embedCover: true,
    tagStyle: 'id3',
    codecArgs: ['-c:a', 'libmp3lame', '-q:a', '0', '-id3v2_version', '3'],
  },
  flac: {
    id: 'flac',
    label: 'FLAC 16-bit (~800 kbps)',
    description: '44.1 kHz 16-bit stereo FLAC (compression level 5, embedded cover)',
    ext: 'flac',
    sampleRate: 44100,
    embedCover: true,
    tagStyle: 'vorbis',
    codecArgs: ['-c:a', 'flac', '-compression_level', '5', '-sample_fmt', 's16'],
  },
  opus: {
    id: 'opus',
    label: 'Opus 128 kbps',
    description: '48 kHz stereo Opus at 128 kbps VBR (libopus, folder cover.jpg)',
    ext: 'opus',
    sampleRate: 48000,
    embedCover: false,
    tagStyle: 'vorbis',
    codecArgs: ['-c:a', 'libopus', '-b:a', '128k', '-vbr', 'on'],
  },
  wav: {
    id: 'wav',
    label: 'WAV 16-bit (1411 kbps)',
    description: '44.1 kHz 16-bit stereo PCM (uncompressed, folder cover.jpg)',
    ext: 'wav',
    sampleRate: 44100,
    bitDepth: 16,
    embedCover: false,
    tagStyle: 'riff',
    codecArgs: ['-c:a', 'pcm_s16le'],
  },
};

export const ALBUM_META = {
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
export const TRACKS = [
  // Disc 1
  { disc: 1, num: 1, title: 'Pop Track',       genre: 'Pop',               style: 'pop',       bpm: 120, bars: [4, 12, 12, 8, 8, 4],  root: 57, scale: 'major' },
  { disc: 1, num: 2, title: 'Rock Track',      genre: 'Rock',              style: 'rock',      bpm: 128, bars: [4, 12, 12, 8, 8, 4],  root: 52, scale: 'minor' },
  { disc: 1, num: 3, title: 'Country Track',   genre: 'Country',           style: 'country',   bpm: 112, bars: [4, 8, 12, 4, 12, 4],  root: 55, scale: 'major' },
  { disc: 1, num: 4, title: 'Latin Track',     genre: 'Latin Music',       style: 'latin',     bpm: 110, bars: [4, 8, 12, 4, 12, 4],  root: 50, scale: 'minor' },
  { disc: 1, num: 5, title: 'EDM Track',       genre: 'EDM',               style: 'edm',       bpm: 128, bars: [4, 12, 12, 8, 12, 4], root: 53, scale: 'minor' },
  // Disc 2
  { disc: 2, num: 1, title: 'House Track',     genre: 'House',             style: 'house',     bpm: 126, bars: [4, 12, 12, 8, 12, 4], root: 57, scale: 'minor' },
  { disc: 2, num: 2, title: 'Metal Track',     genre: 'Metal / Hard Rock', style: 'metal',     bpm: 166, bars: [4, 16, 16, 8, 16, 4], root: 50, scale: 'phrygian' },
  { disc: 2, num: 3, title: 'Jazz Track',      genre: 'Jazz',              style: 'jazz',      bpm: 132, bars: [4, 8, 12, 8, 12, 4],  root: 58, scale: 'major' },
  { disc: 2, num: 4, title: 'Classical Track', genre: 'Classical',         style: 'classical', bpm: 88,  bars: [4, 8, 8, 4, 8, 4],    root: 55, scale: 'minor' },
  { disc: 2, num: 5, title: 'Folk Track',      genre: 'Folk',              style: 'folk',      bpm: 108, bars: [4, 8, 12, 4, 8, 4],   root: 48, scale: 'major' },
];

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

function hashTrackSeed(baseSeed, trackIdx) {
  let h = ((baseSeed >>> 0) ^ Math.imul((trackIdx + 1) >>> 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export function sanitizePathPart(s, fallback = 'untitled') {
  let clean = String(s ?? '')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  if (clean.length > 180) {
    clean = clean.slice(0, 180).replace(/[.\s]+$/g, '');
  }
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(clean)) {
    clean = `_${clean}`;
  }
  return clean || fallback;
}

export function parseSeedInput(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < 0 || n > 4294967295) return null;
  return n >>> 0;
}

export function isValidIsoDate(raw) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw ?? '').trim());
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(0);
  dt.setUTCFullYear(y, mo - 1, d);
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function buildChord(root, scaleName, deg, voicing = 'triad', octOffset = 0) {
  const offsets =
    voicing === '7th'   ? [0, 2, 4, 6] :
    voicing === '9th'   ? [0, 2, 4, 6, 8] :
    voicing === 'power' ? [0, 4, 7] :
    voicing === 'sus2'  ? [0, 1, 4] :
                          [0, 2, 4];
  return offsets.map((o) => extScaleNote(root, scaleName, deg + o, octOffset));
}

function panGains(pan) {
  const p = clamp(pan, -1, 1);
  const angle = (p + 1) * 0.25 * Math.PI;
  return [Math.cos(angle), Math.sin(angle)];
}

export function formatDuration(durationSec) {
  const totalSec = Math.round(durationSec);
  const mins = Math.floor(totalSec / 60);
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export function buildFfmpegTrackArgs(track, format, { inputPath, coverInputPath, outputPath, albumMeta = ALBUM_META, loudnorm = false }) {
  const args = [
    '-y',
    '-hide_banner',
    '-loglevel', 'error',
    '-f', 'f32le',
    '-ar', String(SR),
    '-ac', '2',
    '-i', inputPath,
  ];

  if (format.embedCover) {
    args.push('-i', coverInputPath, '-map', '0:a:0', '-map', '1:v:0');
  } else {
    args.push('-map', '0:a:0');
  }

  const filters = [];
  if (loudnorm) filters.push('loudnorm=I=-14:TP=-1.0:LRA=11');
  if (format.sampleRate !== SR) filters.push(`aresample=${format.sampleRate}`);
  if (filters.length > 0) {
    args.push('-af', filters.join(','));
  }

  args.push(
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
    '-metadata', `artist=${albumMeta.artist}`,
    '-metadata', `album_artist=${albumMeta.albumArtist}`,
    '-metadata', `album=${albumMeta.album}`,
    '-metadata', `date=${albumMeta.year}`,
    '-metadata', `genre=${track.genre}`,
  );

  if (format.tagStyle === 'vorbis') {
    args.push(
      '-metadata', `track=${track.num}`,
      '-metadata', `tracktotal=${albumMeta.tracksPerDisc}`,
      '-metadata', `disc=${track.disc}`,
      '-metadata', `disctotal=${albumMeta.totalDiscs}`,
    );
  } else {
    args.push(
      '-metadata', `track=${track.num}/${albumMeta.tracksPerDisc}`,
      '-metadata', `disc=${track.disc}/${albumMeta.totalDiscs}`,
    );
  }

  args.push(outputPath);
  return args;
}

function buildRiffInfoChunk(metadata) {
  if (!metadata) return null;
  const enc = new TextEncoder();
  const entries = [
    ['INAM', metadata.title],
    ['IART', metadata.artist],
    ['IPRD', metadata.album],
    ['ICRD', metadata.year],
    ['IGNR', metadata.genre],
    ['ITRK', metadata.trackNum != null ? String(metadata.trackNum) : null],
  ];
  const subchunks = [];
  let payloadLen = 4; // 'INFO'
  for (const [id, val] of entries) {
    if (val === undefined || val === null || String(val) === '') continue;
    const raw = enc.encode(String(val));
    const strLen = raw.length + 1; // null-terminated
    const pad = strLen & 1;
    subchunks.push({ id, raw, strLen, pad });
    payloadLen += 8 + strLen + pad;
  }
  if (subchunks.length === 0) return null;
  const chunk = new Uint8Array(8 + payloadLen);
  const view = new DataView(chunk.buffer);
  const put4 = (off, s) => {
    for (let i = 0; i < 4; i++) chunk[off + i] = s.charCodeAt(i);
  };
  put4(0, 'LIST');
  view.setUint32(4, payloadLen, true);
  put4(8, 'INFO');
  let off = 12;
  for (const sc of subchunks) {
    put4(off, sc.id);
    view.setUint32(off + 4, sc.strLen, true);
    chunk.set(sc.raw, off + 8);
    off += 8 + sc.strLen + sc.pad;
  }
  return chunk;
}

/**
 * Pure-JS RIFF/WAVE encoder (16-bit or 24-bit signed little-endian PCM, optional RIFF INFO tags).
 */
export function encodeWav(interleavedFloat32, bitDepth = 16, sampleRate = SR, metadata = null) {
  if (bitDepth !== 16 && bitDepth !== 24) {
    throw new RangeError(`Unsupported WAV bit depth: ${bitDepth}. Expected 16 or 24.`);
  }
  const channels = 2;
  const bytesPerSample = bitDepth === 24 ? 3 : 2;
  const numSamples = interleavedFloat32.length;
  const dataSize = numSamples * bytesPerSample;
  const infoChunk = buildRiffInfoChunk(metadata);
  const extraSize = infoChunk ? infoChunk.length : 0;
  const out = new Uint8Array(44 + dataSize + extraSize);
  const view = new DataView(out.buffer);

  const writeStr = (off, str) => {
    for (let i = 0; i < str.length; i++) out[off + i] = str.charCodeAt(i);
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize + extraSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, bitDepth, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  if (bitDepth === 24) {
    let off = 44;
    for (let i = 0; i < numSamples; i++) {
      const s = clamp(interleavedFloat32[i], -1, 1);
      const v = Math.round(s < 0 ? s * 8388608 : s * 8388607);
      out[off++] = v & 0xff;
      out[off++] = (v >> 8) & 0xff;
      out[off++] = (v >> 16) & 0xff;
    }
  } else {
    let off = 44;
    for (let i = 0; i < numSamples; i++) {
      const s = clamp(interleavedFloat32[i], -1, 1);
      const v = Math.round(s < 0 ? s * 32768 : s * 32767);
      view.setInt16(off, v, true);
      off += 2;
    }
  }
  if (infoChunk) out.set(infoChunk, 44 + dataSize);
  return out;
}

/**
 * Pure-JS ID3v2.3 tag builder with UTF-16LE text frames and optional APIC cover.jpg.
 */
export function buildId3v23Tag(track, albumMeta = ALBUM_META, coverJpegBytes = null) {
  const frames = [];

  const encodeUtf16Le = (str) => {
    const buf = new Uint8Array(2 + str.length * 2);
    buf[0] = 0xff;
    buf[1] = 0xfe;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      buf[2 + i * 2] = c & 0xff;
      buf[2 + i * 2 + 1] = (c >> 8) & 0xff;
    }
    return buf;
  };

  const pushFrame = (id, payload) => {
    const f = new Uint8Array(10 + payload.length);
    for (let i = 0; i < 4; i++) f[i] = id.charCodeAt(i);
    const len = payload.length;
    f[4] = (len >>> 24) & 0xff;
    f[5] = (len >>> 16) & 0xff;
    f[6] = (len >>> 8) & 0xff;
    f[7] = len & 0xff;
    f.set(payload, 10);
    frames.push(f);
  };

  const pushText = (id, value) => {
    const textBytes = encodeUtf16Le(String(value));
    const payload = new Uint8Array(1 + textBytes.length);
    payload[0] = 0x01; // UTF-16 with BOM
    payload.set(textBytes, 1);
    pushFrame(id, payload);
  };

  pushText('TIT2', track.title);
  pushText('TPE1', albumMeta.artist);
  pushText('TPE2', albumMeta.albumArtist);
  pushText('TALB', albumMeta.album);
  const yearStr = String(albumMeta.year ?? '').trim();
  if (isValidIsoDate(yearStr)) {
    const [, yyyy, mm, dd] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(yearStr);
    pushText('TYER', yyyy);
    pushText('TDAT', `${dd}${mm}`);
  } else if (/^\d{4}$/.test(yearStr)) {
    pushText('TYER', yearStr);
  } else {
    const yearMatch = /\b(\d{4})\b/.exec(yearStr);
    if (yearMatch) pushText('TYER', yearMatch[1]);
  }
  pushText('TCON', track.genre);
  pushText('TRCK', `${track.num}/${albumMeta.tracksPerDisc}`);
  pushText('TPOS', `${track.disc}/${albumMeta.totalDiscs}`);

  if (coverJpegBytes && coverJpegBytes.length > 0) {
    const mime = 'image/jpeg';
    const payload = new Uint8Array(1 + mime.length + 1 + 1 + 1 + coverJpegBytes.length);
    let p = 0;
    payload[p++] = 0x00; // ISO-8859-1 description
    for (let i = 0; i < mime.length; i++) payload[p++] = mime.charCodeAt(i);
    payload[p++] = 0x00; // null-terminated MIME
    payload[p++] = 0x03; // Cover (front)
    payload[p++] = 0x00; // empty description
    payload.set(coverJpegBytes, p);
    pushFrame('APIC', payload);
  }

  let bodySize = 0;
  for (const f of frames) bodySize += f.length;

  const out = new Uint8Array(10 + bodySize);
  out[0] = 0x49; out[1] = 0x44; out[2] = 0x33; // "ID3"
  out[3] = 0x03; out[4] = 0x00; // v2.3.0
  out[5] = 0x00;
  // Syncsafe 28-bit size
  out[6] = (bodySize >>> 21) & 0x7f;
  out[7] = (bodySize >>> 14) & 0x7f;
  out[8] = (bodySize >>> 7) & 0x7f;
  out[9] = bodySize & 0x7f;

  let offset = 10;
  for (const f of frames) {
    out.set(f, offset);
    offset += f.length;
  }
  return out;
}

// ============================================================================
// COVER ART GENERATOR (1024x1024 Deep Orange Backdrop + Vinyl + Luminous Ring + "ALBUM ART")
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

/**
 * Renders 1024x1024 cover art into a flat Uint8Array (channels=3, RGB24)
 * or Uint8ClampedArray (channels=4, RGBA for HTML Canvas ImageData).
 */
export function renderCoverPixels(channels = 3) {
  const W = 1024, H = 1024;
  const out = channels === 4 ? new Uint8ClampedArray(W * H * 4) : new Uint8Array(W * H * 3);
  const rand = mulberry32(20260101);

  const text = 'ALBUM ART';
  const kerning = 0.11;
  const scale = 98;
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
  const textOriginY = 512 - scale * 0.5;

  const R_VINYL = 342;
  const R_LABEL = 132;
  const R_RING = 334;

  const inv500Sq = 1 / (500 * 500);
  const inv820Sq = 1 / (820 * 820);
  const inv1100 = 1 / 1100;
  const inv24Sq = 1 / (24 * 24);
  const inv2_5Sq = 1 / (2.5 * 2.5);
  const inv7_5Sq = 1 / (7.5 * 7.5);
  const inv22Sq = 1 / (22.0 * 22.0);
  const inv1_6Sq = 1 / (1.6 * 1.6);
  const inv1_4Sq = 1 / (1.4 * 1.4);

  for (let y = 0; y < H; y++) {
    const dy = y - 512;
    const dy2 = dy * dy;
    const ky = y - 200;
    const ky2 = ky * ky;
    const sdy = dy - 8;
    const sdy2 = sdy * sdy;
    const inTextY = y >= textOriginY - 26 && y <= textOriginY + scale + 40;
    for (let x = 0; x < W; x++) {
      const dx = x - 512;
      const distSq = dx * dx + dy2;
      const dist = Math.sqrt(distSq);

      // Deep burnt-orange backdrop with warm key light and corner vignette for crisp ring contrast
      const kx = x - 240;
      const keyLight = clamp(1 - Math.sqrt(kx * kx + ky2) * inv1100, 0, 1);
      const centerGlow = Math.exp(-distSq * inv500Sq);
      const vignette = clamp(1 - distSq * inv820Sq * 0.38, 0.54, 1);
      let r = (168 + 32 * keyLight + 24 * centerGlow) * vignette;
      let g = (54 + 28 * keyLight + 18 * centerGlow) * vignette;
      let b = (6 + 10 * keyLight + 6 * centerGlow) * vignette;

      // Grounding drop shadow behind vinyl record (offset slightly downward)
      const sDist = Math.sqrt(dx * dx + sdy2);
      if (sDist > R_VINYL - 10 && sDist < R_VINYL + 64) {
        const sd = sDist - R_VINYL;
        const sh = Math.exp(-sd * sd * inv24Sq) * 0.56;
        r *= 1 - sh * 0.85;
        g *= 1 - sh * 0.95;
        b *= 1 - sh;
      }

      // Vinyl record body
      if (dist <= R_VINYL + 2) {
        const edgeA = clamp((R_VINYL + 2 - dist) * 0.5, 0, 1);
        let vr = 16, vg = 12, vb = 11;

        // Moire-free broad track bands + anisotropic diagonal warm vinyl sheen
        if (dist > R_LABEL && dist < R_VINYL - 10) {
          const ang = Math.atan2(dy, dx);
          const trackBands = 0.5 + 0.5 * Math.sin(dist * 0.26 + 0.4 * Math.sin(dist * 0.07));
          const broadSheen =
            Math.pow(Math.abs(Math.sin(ang - 0.72)), 2.8) * 0.75 +
            Math.pow(Math.abs(Math.sin(ang - 0.34)), 7.0) * 0.42;
          const grooveFade = clamp((dist - R_LABEL) / 12, 0, 1) * clamp((R_VINYL - 10 - dist) / 12, 0, 1);
          const lum = (trackBands * 7 + (0.45 + 0.55 * trackBands) * broadSheen * 36) * grooveFade;
          vr += lum * 1.15;
          vg += lum * 0.88;
          vb += lum * 0.72;
        }

        // Inner label & spindle detail
        if (dist <= R_LABEL) {
          const labelA = clamp((R_LABEL - dist) * 0.5, 0, 1);
          let lr = 22 + 8 * keyLight;
          let lg = 16 + 6 * keyLight;
          let lb = 15 + 5 * keyLight;
          const ld = dist - (R_LABEL - 4);
          const labelRing = Math.exp(-ld * ld * inv1_6Sq) * 0.65;
          lr += 70 * labelRing;
          lg += 44 * labelRing;
          lb += 20 * labelRing;

          if (dist < 20) {
            const holeA = clamp((18 - dist) / 1.5, 0, 1);
            const hd = dist - 18;
            const holeRim = Math.exp(-hd * hd * inv1_4Sq) * 0.65;
            lr = lr * (1 - holeA) + 10 * holeA + 60 * holeRim;
            lg = lg * (1 - holeA) + 7 * holeA + 42 * holeRim;
            lb = lb * (1 - holeA) + 6 * holeA + 26 * holeRim;
          }

          vr = vr * (1 - labelA) + lr * labelA;
          vg = vg * (1 - labelA) + lg * labelA;
          vb = vb * (1 - labelA) + lb * labelA;
        }

        r = r * (1 - edgeA) + vr * edgeA;
        g = g * (1 - edgeA) + vg * edgeA;
        b = b * (1 - edgeA) + vb * edgeA;
      }

      // High-contrast warm champagne-gold neon ring on the outer edge of the vinyl
      const ringDelta = dist - R_RING;
      if (ringDelta > -80 && ringDelta < 80) {
        const rd2 = ringDelta * ringDelta;
        const ringCore = Math.exp(-rd2 * inv2_5Sq);
        const ringMid  = Math.exp(-rd2 * inv7_5Sq) * 0.50;
        const ringHalo = Math.exp(-rd2 * inv22Sq) * 0.22;
        const ringMix = clamp(ringCore + ringMid + ringHalo, 0, 1);
        r = r * (1 - ringMix) + 255 * ringMix;
        g = g * (1 - ringMix) + (210 + 38 * ringCore) * ringMix;
        b = b * (1 - ringMix) + (115 + 105 * ringCore) * ringMix;
      }

      // Bold "ALBUM ART" SDF text with soft drop shadow
      if (inTextY && x >= textOriginX - 36 && x <= textOriginX + textW + 36) {
        const lx = (x - textOriginX) / scale;
        const ly = (y - textOriginY) / scale;
        const slx = lx;
        const sly = (y - (textOriginY + 8)) / scale;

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
        if (shadPx < 16) {
          const sa = clamp(1 - shadPx / 16, 0, 1) * 0.72;
          r *= 1 - sa;
          g *= 1 - sa;
          b *= 1 - sa;
        }

        const distPx = minDist * scale;
        if (distPx < 1.5) {
          const ta = clamp(0.5 - distPx / 1.4, 0, 1);
          const sheen = clamp(1 - ly * 0.14, 0.90, 1.0);
          r = r * (1 - ta) + 252 * sheen * ta;
          g = g * (1 - ta) + 247 * sheen * ta;
          b = b * (1 - ta) + 239 * sheen * ta;
        }
      }

      const grain = (rand() - 0.5) * 4.0;
      const idx = (y * W + x) * channels;
      out[idx]     = clamp(Math.round(r + grain), 0, 255);
      out[idx + 1] = clamp(Math.round(g + grain), 0, 255);
      out[idx + 2] = clamp(Math.round(b + grain), 0, 255);
      if (channels === 4) out[idx + 3] = 255;
    }
  }

  return out;
}

// ============================================================================
// DSP SYNTHESIS ENGINE (Multi-Bus Acoustic/Analog Instruments + Stereo FX)
// ============================================================================
const EXT_SCALES = {
  major:         [0, 2, 4, 5, 7, 9, 11],
  minor:         [0, 2, 3, 5, 7, 8, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  phrygian:      [0, 1, 3, 5, 7, 8, 10],
  phrygianDom:   [0, 1, 4, 5, 7, 8, 10],
  dorian:        [0, 2, 3, 5, 7, 9, 10],
  mixolydian:    [0, 2, 4, 5, 7, 9, 10],
  pentMajor:     [0, 2, 4, 7, 9],
  pentMinor:     [0, 3, 5, 7, 10],
  blues:         [0, 3, 5, 6, 7, 10],
};

function extScaleNote(root, scaleName, deg, octOffset = 0) {
  const sc = EXT_SCALES[scaleName] || EXT_SCALES.minor;
  const len = sc.length;
  const norm = ((deg % len) + len) % len;
  const extraOct = Math.floor(deg / len);
  return root + sc[norm] + (extraOct + octOffset) * 12;
}

function voiceLeadChord(notes, centerMidi, minMidi = 45, maxMidi = 78) {
  const voiced = notes.map((m) => {
    let x = m;
    while (x < centerMidi - 7) x += 12;
    while (x > centerMidi + 7) x -= 12;
    while (x < minMidi) x += 12;
    while (x > maxMidi) x -= 12;
    return x;
  });
  const sorted = [...new Set(voiced)].sort((a, b) => a - b);
  // Avoid crunchy internal minor-2nd clusters when extensions fold next to chord tones
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] - sorted[i - 1] === 1) {
      if (sorted[i] + 12 <= maxMidi + 6) sorted[i] += 12;
      else if (sorted[i - 1] - 12 >= minMidi - 3) sorted[i - 1] -= 12;
    }
  }
  return [...new Set(sorted)].sort((a, b) => a - b);
}

function buildQualityChord(rootMidi, quality = 'triad') {
  const intervals =
    quality === 'maj7'  ? [0, 4, 7, 11] :
    quality === 'maj9'  ? [4, 7, 11, 14] : // rootless jazz voicing (3-5-7-9)
    quality === 'm7'    ? [0, 3, 7, 10] :
    quality === 'm9'    ? [3, 7, 10, 14] : // rootless minor 9th
    quality === '7'     ? [0, 4, 7, 10] :
    quality === '13'    ? [4, 10, 14, 21] : // open rootless dom 13th (3-b7-9-13)
    quality === '7b9'   ? [4, 7, 10, 13] : // altered dom (3-5-b7-b9)
    quality === 'm7b5'  ? [0, 3, 6, 10] :
    quality === 'dim7'  ? [0, 3, 6, 9] :
    quality === 'power' ? [0, 7, 12] :
    quality === 'dyad'  ? [0, 7] :
    quality === 'sus2'  ? [0, 2, 7] :
    quality === 'sus4'  ? [0, 5, 7] :
    quality === 'min'   ? [0, 3, 7] :
                          [0, 4, 7];
  return intervals.map((iv) => rootMidi + iv);
}

function buildAcousticGuitarVoicing(rootMidi, isMinor = false, minBass = 40) {
  let bass = rootMidi;
  while (bass > minBass + 11) bass -= 12;
  while (bass < minBass) bass += 12;
  const third = isMinor ? 3 : 4;
  return [
    bass,
    bass + 7,
    bass + 12,
    bass + 12 + third,
    bass + 19,
    bass + 24,
  ];
}

function polyBlep(t, dt) {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

const _biquadMaps = {
  lowpass: new Map(),
  highpass: new Map(),
  bandpass: new Map(),
  peaking: new Map(),
  highshelf: new Map(),
  lowshelf: new Map(),
};

function biquadCoeffs(type, fc, q = 0.707, gainDb = 0) {
  const f = clamp(fc, 20, SR * 0.44);
  const Q = clamp(q, 0.25, 16);
  const cache = _biquadMaps[type];
  const f10 = Math.round(f * 10);
  const q100 = Math.round(Q * 100);
  const g10 = Math.round((clamp(gainDb, -40, 40) + 40) * 10);
  const cacheKey = (f10 * 2048 + q100) * 1024 + g10;
  if (cache) {
    const cached = cache.get(cacheKey);
    if (cached) return cached;
  }
  const w0 = (2 * Math.PI * f) / SR;
  const cosw = Math.cos(w0);
  const sinw = Math.sin(w0);
  const alpha = sinw / (2 * Q);

  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
  if (type === 'lowpass') {
    b0 = (1 - cosw) * 0.5;
    b1 = 1 - cosw;
    b2 = b0;
    a0 = 1 + alpha;
    a1 = -2 * cosw;
    a2 = 1 - alpha;
  } else if (type === 'highpass') {
    b0 = (1 + cosw) * 0.5;
    b1 = -(1 + cosw);
    b2 = b0;
    a0 = 1 + alpha;
    a1 = -2 * cosw;
    a2 = 1 - alpha;
  } else if (type === 'bandpass') {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
    a0 = 1 + alpha;
    a1 = -2 * cosw;
    a2 = 1 - alpha;
  } else if (type === 'peaking') {
    const A = Math.pow(10, gainDb / 40);
    b0 = 1 + alpha * A;
    b1 = -2 * cosw;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosw;
    a2 = 1 - alpha / A;
  } else if (type === 'highshelf') {
    const A = Math.pow(10, gainDb / 40);
    const sqA2 = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) + (A - 1) * cosw + sqA2);
    b1 = -2 * A * ((A - 1) + (A + 1) * cosw);
    b2 = A * ((A + 1) + (A - 1) * cosw - sqA2);
    a0 = (A + 1) - (A - 1) * cosw + sqA2;
    a1 = 2 * ((A - 1) - (A + 1) * cosw);
    a2 = (A + 1) - (A - 1) * cosw - sqA2;
  } else if (type === 'lowshelf') {
    const A = Math.pow(10, gainDb / 40);
    const sqA2 = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) - (A - 1) * cosw + sqA2);
    b1 = 2 * A * ((A - 1) - (A + 1) * cosw);
    b2 = A * ((A + 1) - (A - 1) * cosw - sqA2);
    a0 = (A + 1) + (A - 1) * cosw + sqA2;
    a1 = -2 * ((A - 1) + (A + 1) * cosw);
    a2 = (A + 1) + (A - 1) * cosw - sqA2;
  }

  const invA0 = 1 / a0;
  const res = {
    b0: b0 * invA0,
    b1: b1 * invA0,
    b2: b2 * invA0,
    a1: a1 * invA0,
    a2: a2 * invA0,
  };
  if (cache && cache.size < 256) cache.set(cacheKey, res);
  return res;
}

function newBiquad(type, fc, q = 0.707, gainDb = 0) {
  const c = biquadCoeffs(type, fc, q, gainDb);
  return { b0: c.b0, b1: c.b1, b2: c.b2, a1: c.a1, a2: c.a2, z1: 0, z2: 0 };
}

function stepBiquad(s, x) {
  const y = s.b0 * x + s.z1;
  s.z1 = s.b1 * x - s.a1 * y + s.z2;
  s.z2 = s.b2 * x - s.a2 * y;
  return y;
}

function fastTanh(x) {
  if (x >= 4.0) return 1.0;
  if (x <= -4.0) return -1.0;
  const x2 = x * x;
  return (x * (135135 + x2 * (17325 + x2 * (378 + x2)))) /
    (135135 + x2 * (62370 + x2 * (3150 + x2 * 28)));
}

function createTrackBuffers(totalSamples, buses = {}) {
  const { gtr = false, ac = false, str = false, sc = false, del = true } = buses;
  return {
    len: totalSamples,
    L: new Float32Array(totalSamples),
    R: new Float32Array(totalSamples),
    gtrL: gtr ? new Float32Array(totalSamples) : null,
    gtrR: gtr ? new Float32Array(totalSamples) : null,
    gtrLeadL: gtr ? new Float32Array(totalSamples) : null,
    gtrLeadR: gtr ? new Float32Array(totalSamples) : null,
    acL: ac ? new Float32Array(totalSamples) : null,
    acR: ac ? new Float32Array(totalSamples) : null,
    strL: str ? new Float32Array(totalSamples) : null,
    strR: str ? new Float32Array(totalSamples) : null,
    scL: sc ? new Float32Array(totalSamples) : null,
    scR: sc ? new Float32Array(totalSamples) : null,
    revL: new Float32Array(totalSamples),
    revR: new Float32Array(totalSamples),
    delL: del ? new Float32Array(totalSamples) : null,
    delR: del ? new Float32Array(totalSamples) : null,
    kickSamples: [],
  };
}

// ============================================================================
// DRUMS & PERCUSSION (Modal Membranes, Filtered Bronze Wash & Noise Transients)
// ============================================================================
function addKick(bufs, start, amp, style = 'acoustic', triggerSidechain = false, rand = null) {
  const s0 = Math.floor(start);
  const dur =
    style === 'edm' ? 0.34 :
    style === 'house909' ? 0.36 :
    style === 'metal' ? 0.17 :
    style === 'jazz' ? 0.24 :
    style === 'bodhran' ? 0.28 : 0.26;
  const n = Math.min(Math.floor(dur * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  if (triggerSidechain) bufs.kickSamples.push(s0);

  const startFreq =
    style === 'metal' ? 168 :
    style === 'edm' ? 158 :
    style === 'house909' ? 152 :
    style === 'jazz' ? 102 :
    style === 'bodhran' ? 124 : 138;
  const endFreq =
    style === 'edm' ? 45 :
    style === 'house909' ? 47 :
    style === 'metal' ? 54 :
    style === 'jazz' ? 52 :
    style === 'bodhran' ? 58 : 49;
  const decay =
    style === 'metal' ? 14.5 :
    style === 'edm' ? 7.6 :
    style === 'house909' ? 8.2 :
    style === 'jazz' ? 11.5 :
    style === 'bodhran' ? 9.8 : 10.6;
  const sweepRate = style === 'edm' || style === 'house909' ? 46 : style === 'metal' ? 56 : 42;
  const beaterAmp =
    style === 'metal' ? 0.54 :
    style === 'edm' ? 0.34 :
    style === 'house909' ? 0.28 :
    style === 'jazz' ? 0.12 :
    style === 'bodhran' ? 0.14 : 0.30;
  const beaterFc = style === 'metal' ? 3600 : style === 'edm' ? 2400 : style === 'jazz' || style === 'bodhran' ? 950 : 2100;
  const beaterBp = newBiquad('bandpass', beaterFc, 1.35);
  const boxCut = (style === 'acoustic' || style === 'metal') ? newBiquad('peaking', 310, 1.4, -4.5) : null;

  const relSamples = Math.min(Math.floor(0.014 * SR), Math.floor(n * 0.25));
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const atk = Math.min(1, t / 0.0014);
    const rel = i > n - relSamples ? (n - i) / Math.max(1, relSamples) : 1;
    const freq = endFreq + (startFreq - endFreq) * Math.exp(-t * sweepRate);
    phase += (2 * Math.PI * freq) / SR;
    const body = Math.sin(phase) * Math.exp(-t * decay);
    let beater = 0;
    if (i < 600) {
      const nz = rand ? (rand() * 2 - 1) : ((i & 1) ? 0.6 : -0.6);
      const skinPulse = Math.exp(-t * 280);
      beater = stepBiquad(beaterBp, nz * skinPulse + Math.sin(2 * Math.PI * 195 * t) * skinPulse * 0.45) * beaterAmp;
    }
    let s = (body + beater) * atk * rel * amp;
    if (boxCut) s = stepBiquad(boxCut, s);
    if (style === 'house909' || style === 'edm' || style === 'metal') {
      s = Math.tanh(s * 1.18) * 0.90;
    }
    bufs.L[s0 + i] += s;
    bufs.R[s0 + i] += s;
    if (style === 'acoustic' || style === 'jazz' || style === 'bodhran') {
      bufs.revL[s0 + i] += s * 0.08;
      bufs.revR[s0 + i] += s * 0.08;
    }
  }
}

function addSnare(bufs, start, amp, rand, style = 'acoustic', revSend = 0.22, pan = 0) {
  const s0 = Math.floor(start);
  const dur =
    style === 'clave' ? 0.045 :
    style === 'rim' ? 0.072 :
    style === 'snap' ? 0.085 :
    style === 'congaSlap' ? 0.14 :
    style === 'congaOpen' || style === 'bongo' ? 0.23 :
    style === 'brush' ? 0.12 :
    style === 'clap' ? 0.26 : 0.24;
  const n = Math.min(Math.floor(dur * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  const [gL, gR] = panGains(pan);
  const relEdge = Math.min(Math.floor(0.010 * SR), Math.floor(n * 0.25));

  if (style === 'clave') {
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const atk = Math.min(1, t / 0.0006);
      const rel = i > n - relEdge ? (n - i) / Math.max(1, relEdge) : 1;
      const s = (Math.sin(2 * Math.PI * 2240 * t) * 0.60 + Math.sin(2 * Math.PI * 3390 * t) * 0.40) * Math.exp(-t * 98) * atk * rel * amp;
      bufs.L[s0 + i] += s * gL;
      bufs.R[s0 + i] += s * gR;
      bufs.revL[s0 + i] += s * gL * revSend;
      bufs.revR[s0 + i] += s * gR * revSend;
    }
    return;
  }

  if (style === 'congaOpen' || style === 'congaSlap' || style === 'bongo') {
    const fBase = style === 'bongo' ? 355 : style === 'congaSlap' ? 275 : 196;
    const fDrop = style === 'bongo' ? 145 : style === 'congaSlap' ? 210 : 98;
    const dec = style === 'congaSlap' ? 26 : style === 'bongo' ? 18 : 11.5;
    const bpSlap = newBiquad('bandpass', 1450, 1.4);
    let ph1 = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const atk = Math.min(1, t / 0.0018);
      const rel = i > n - relEdge ? (n - i) / Math.max(1, relEdge) : 1;
      const f = fBase + fDrop * Math.exp(-t * 54);
      ph1 += (2 * Math.PI * f) / SR;
      const nz = rand() * 2 - 1;
      const slapNz = stepBiquad(bpSlap, nz);
      const slap = style === 'congaSlap' ? slapNz * Math.exp(-t * 72) * 0.85 : slapNz * Math.exp(-t * 115) * 0.25;
      const skin = (Math.sin(ph1) * 0.82 + Math.sin(ph1 * 1.59) * 0.24 * Math.exp(-t * 25)) * Math.exp(-t * dec);
      const s = Math.tanh((skin + slap) * 1.2) * atk * rel * amp;
      bufs.L[s0 + i] += s * gL;
      bufs.R[s0 + i] += s * gR;
      bufs.revL[s0 + i] += s * gL * revSend;
      bufs.revR[s0 + i] += s * gR * revSend;
    }
    return;
  }

  if (style === 'clap') {
    const bpL = newBiquad('bandpass', 1380, 1.25);
    const bpR = newBiquad('bandpass', 1520, 1.25);
    const hpC = newBiquad('highpass', 580, 0.707);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const atk = Math.min(1, t / 0.0008);
      const rel = i > n - relEdge ? (n - i) / Math.max(1, relEdge) : 1;
      const nL = rand() * 2 - 1;
      const nR = rand() * 2 - 1;
      const b1 = Math.exp(-t * 145);
      const b2 = t > 0.010 ? Math.exp(-(t - 0.010) * 145) : 0;
      const b3 = t > 0.020 ? Math.exp(-(t - 0.020) * 145) : 0;
      const tail = t > 0.028 ? Math.exp(-(t - 0.028) * 21) * 0.68 : 0;
      const env = (b1 + b2 + b3 + tail) * 0.72 * atk * rel * amp;
      const sL = stepBiquad(hpC, stepBiquad(bpL, nL)) * env * (gL * 0.85 + gR * 0.15);
      const sR = stepBiquad(hpC, stepBiquad(bpR, nR)) * env * (gR * 0.85 + gL * 0.15);
      bufs.L[s0 + i] += sL;
      bufs.R[s0 + i] += sR;
      bufs.revL[s0 + i] += sL * revSend;
      bufs.revR[s0 + i] += sR * revSend;
    }
    return;
  }

  const toneF = style === 'rim' ? 430 : style === 'metal' ? 208 : style === 'country' ? 185 : 192;
  const wireBp = newBiquad('bandpass', style === 'brush' ? 3200 : style === 'metal' ? 3900 : 3400, 0.85);
  const wireAir = newBiquad('highpass', 5200, 0.707);
  let ph1 = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const atk = Math.min(1, t / 0.0008);
    const rel = i > n - relEdge ? (n - i) / Math.max(1, relEdge) : 1;
    const noise = rand() * 2 - 1;
    let s = 0;

    if (style === 'snap') {
      const nPop = stepBiquad(wireBp, noise) * Math.exp(-t * 170) * 0.65;
      const fSnap = 1750 + 550 * Math.exp(-t * 210);
      const wood = (Math.sin(2 * Math.PI * fSnap * t) * 0.45 + Math.sin(2 * Math.PI * 890 * t) * 0.25) * Math.exp(-t * 95);
      s = (wood + nPop) * atk * rel * amp;
    } else if (style === 'rim') {
      ph1 += (2 * Math.PI * (toneF + 140 * Math.exp(-t * 190))) / SR;
      const stick = (Math.sin(ph1) * 0.52 + Math.sin(ph1 * 2.12) * 0.34 + Math.sin(ph1 * 3.85) * 0.18 * Math.exp(-t * 90));
      s = (stick + stepBiquad(wireBp, noise) * 0.28) * Math.exp(-t * 62) * atk * rel * amp;
    } else if (style === 'brush') {
      const stir = Math.sin(Math.min(1, t / 0.022) * Math.PI * 0.5) * Math.exp(-t * 26);
      s = (stepBiquad(wireBp, noise) * 0.72 + stepBiquad(wireAir, noise) * 0.28) * stir * 0.58 * rel * amp;
    } else {
      ph1 += (2 * Math.PI * (toneF + 105 * Math.exp(-t * 58))) / SR;
      const m1 = Math.sin(ph1) * 0.54;
      const m2 = Math.sin(ph1 * 1.59) * 0.20 * Math.exp(-t * 14);
      const m3 = Math.sin(ph1 * 2.14) * 0.12 * Math.exp(-t * 28);
      const body = (m1 + m2 + m3) * Math.exp(-t * 24);
      const wireAttack = Math.min(1, t / 0.0018);
      const wireDecay = style === 'metal' ? 16 : style === 'country' ? 21 : 17;
      const crack = style === 'metal' ? Math.exp(-t * 115) * 0.35 : 0;
      const wires = (stepBiquad(wireBp, noise) * 0.78 + stepBiquad(wireAir, noise) * 0.32) * wireAttack * (Math.exp(-t * wireDecay) + crack) * (style === 'metal' ? 1.05 : 0.85);
      s = Math.tanh((body + wires) * 1.24) * atk * rel * amp;
    }

    bufs.L[s0 + i] += s * gL;
    bufs.R[s0 + i] += s * gR;
    bufs.revL[s0 + i] += s * gL * revSend;
    bufs.revR[s0 + i] += s * gR * revSend;
  }
}

const _cymRe = new Float64Array(8);
const _cymIm = new Float64Array(8);
const _cymWc = new Float64Array(8);
const _cymWs = new Float64Array(8);

function addCymbal(bufs, start, amp, style = 'hatClosed', rand, pan = 0.15, revSend = 0.16, maxDurSec = null) {
  const s0 = Math.floor(start);
  let dur =
    style === 'crash' ? 1.65 :
    style === 'jazzRide' ? 0.58 :
    style === 'hatOpen' ? 0.34 :
    style === 'tambourine' ? 0.12 :
    style === 'cowbell' ? 0.16 :
    style === 'shaker' ? 0.065 : 0.048;
  if (maxDurSec && maxDurSec > 0) dur = Math.min(dur, maxDurSec);
  const n = Math.min(Math.floor(dur * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  const [gL, gR] = panGains(pan);

  if (style === 'cowbell') {
    const bp = newBiquad('bandpass', 720, 0.9);
    const relCow = Math.min(Math.floor(0.012 * SR), Math.floor(n * 0.25));
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const atk = Math.min(1, t / 0.0008);
      const rel = i > n - relCow ? (n - i) / Math.max(1, relCow) : 1;
      const click = (rand() * 2 - 1) * Math.exp(-t * 220) * 0.25;
      const m1 = Math.sin(2 * Math.PI * 545 * t);
      const m2 = Math.sin(2 * Math.PI * 816 * t);
      const s = Math.tanh(stepBiquad(bp, m1 * 0.55 + m2 * 0.50 + click) * 1.55) * Math.exp(-t * 24) * atk * rel * amp;
      bufs.L[s0 + i] += s * gL;
      bufs.R[s0 + i] += s * gR;
      bufs.revL[s0 + i] += s * gL * revSend;
      bufs.revR[s0 + i] += s * gR * revSend;
    }
    return;
  }

  const decay =
    style === 'crash' ? 2.3 :
    style === 'jazzRide' ? 5.2 :
    style === 'hatOpen' ? 7.8 :
    style === 'hatFoot' ? 42 :
    style === 'tambourine' ? 24 :
    style === 'shaker' ? 36 : 58;

  // High-frequency inharmonic bronze shimmer cluster (band-limited sines avoid Nyquist square aliasing!)
  const freqs =
    style === 'crash'      ? [2380, 3140, 4190, 5820, 8480, 11680] :
    style === 'jazzRide'   ? [2840, 3760, 4890, 6820, 9640, 12100] :
    style === 'tambourine' ? [4200, 5850, 7900, 10400, 12800] :
                             [3650, 4920, 6480, 8890, 11420, 13450];

  const hp = newBiquad('highpass', style === 'crash' ? 1950 : style === 'jazzRide' ? 1750 : style === 'tambourine' ? 3800 : style === 'shaker' ? 3600 : 5000, 0.707);
  const lp = newBiquad('lowpass', style === 'jazzRide' ? 12500 : style === 'shaker' ? 11500 : 15200, 0.707);
  const fLen = freqs.length;
  for (let k = 0; k < fLen; k++) {
    const a0 = rand() * Math.PI * 2;
    const w = (2 * Math.PI * freqs[k]) / SR;
    _cymRe[k] = Math.cos(a0);
    _cymIm[k] = Math.sin(a0);
    _cymWc[k] = Math.cos(w);
    _cymWs[k] = Math.sin(w);
  }
  const relCut = Math.min(Math.floor(SR * 0.015), Math.floor(n * 0.25));
  const useMetal = style !== 'shaker' && style !== 'hatFoot';

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const atk = Math.min(1, t / 0.0008);
    const nz = rand() * 2 - 1;
    let metal = 0;
    if (useMetal) {
      for (let k = 0; k < fLen; k++) {
        const re = _cymRe[k], im = _cymIm[k];
        const nRe = re * _cymWc[k] - im * _cymWs[k];
        const nIm = re * _cymWs[k] + im * _cymWc[k];
        _cymRe[k] = nRe;
        _cymIm[k] = nIm;
        metal += nIm * 0.18;
      }
      if ((i & 255) === 255) {
        for (let k = 0; k < fLen; k++) {
          const g = (3 - (_cymRe[k] * _cymRe[k] + _cymIm[k] * _cymIm[k])) * 0.5;
          _cymRe[k] *= g;
          _cymIm[k] *= g;
        }
      }
    }

    const raw =
      style === 'shaker' ? nz :
      style === 'hatFoot' ? nz * 0.92 :
      style === 'jazzRide' ? nz * 0.56 + metal * 0.44 :
      nz * 0.72 + metal * 0.30;

    const filtered = stepBiquad(lp, stepBiquad(hp, raw));
    let env = Math.exp(-t * decay) * atk;
    if (style === 'shaker' || style === 'tambourine') {
      env *= Math.sin(Math.min(1, t / 0.010) * Math.PI * 0.5);
    }
    if (i > n - relCut) env *= (n - i) / Math.max(1, relCut);

    let ping = 0;
    if (style === 'jazzRide') {
      // Crisp wooden stick tip on bronze ride without pitched low-mid bell ringing
      ping = (
        Math.sin(2 * Math.PI * 2120 * t) * 0.34 * Math.exp(-t * 62) +
        Math.sin(2 * Math.PI * 3290 * t) * 0.42 * Math.exp(-t * 78) +
        Math.sin(2 * Math.PI * 4680 * t) * 0.30 * Math.exp(-t * 98)
      ) * 0.48 * atk;
    } else if (style === 'crash') {
      ping = (Math.sin(2 * Math.PI * 2550 * t) * 0.32 + nz * 0.38) * Math.exp(-t * 65) * 0.24 * atk;
    }

    const s = (filtered * env + ping) * amp;
    bufs.L[s0 + i] += s * gL;
    bufs.R[s0 + i] += s * gR;
    if (revSend > 0) {
      bufs.revL[s0 + i] += s * gL * revSend;
      bufs.revR[s0 + i] += s * gR * revSend;
    }
  }
}

function addTom(bufs, start, amp, pitchHz = 115, pan = 0, revSend = 0.24) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(0.32 * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  const [gL, gR] = panGains(pan);
  const relSamples = Math.min(Math.floor(0.012 * SR), Math.floor(n * 0.25));
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = pitchHz * (1 + 0.68 * Math.exp(-t * 34));
    phase += (2 * Math.PI * f) / SR;
    const atk = Math.min(1, t / 0.0016);
    const rel = i > n - relSamples ? (n - i) / Math.max(1, relSamples) : 1;
    const body = Math.sin(phase) * 0.84 + Math.sin(phase * 1.59) * 0.22 * Math.exp(-t * 24);
    const stick = Math.sin(2 * Math.PI * (pitchHz * 4.8) * t) * Math.exp(-t * 150) * 0.18;
    const s = Math.tanh((body + stick) * 1.15) * Math.exp(-t * 10.2) * atk * rel * amp;
    bufs.L[s0 + i] += s * gL;
    bufs.R[s0 + i] += s * gR;
    if (revSend > 0) {
      bufs.revL[s0 + i] += s * gL * revSend;
      bufs.revR[s0 + i] += s * gR * revSend;
    }
  }
}

function addRiser(bufs, start, durSec, amp, rand, revSend = 0.28) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(durSec * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  let lpL = 0, bpL = 0, lpR = 0, bpR = 0;
  let svfF = 0.05;
  const relSamples = Math.min(Math.floor(0.035 * SR), Math.floor(n * 0.25));
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const nzL = rand() * 2 - 1;
    const nzR = rand() * 2 - 1;
    if ((i & 15) === 0) {
      const fc = 300 + 4900 * Math.pow(u, 2.2);
      svfF = clamp(2 * Math.sin((Math.PI * fc) / SR), 0.01, 0.72);
    }
    bpL += svfF * (nzL - lpL - 0.68 * bpL); lpL += svfF * bpL;
    bpR += svfF * (nzR - lpR - 0.68 * bpR); lpR += svfF * bpR;
    const atk = Math.min(1, i / (0.04 * SR));
    const rel = i > n - relSamples ? (n - i) / Math.max(1, relSamples) : 1;
    const env = Math.pow(u, 1.8) * atk * rel;
    const sL = (lpL * 0.45 + bpL * 0.55) * env * amp;
    const sR = (lpR * 0.45 + bpR * 0.55) * env * amp;
    bufs.L[s0 + i] += sL;
    bufs.R[s0 + i] += sR;
    bufs.revL[s0 + i] += sL * revSend;
    bufs.revR[s0 + i] += sR * revSend;
  }
}

// ============================================================================
// BASS INSTRUMENTS (Mono Sub Foundation + Stereo Upper Presence)
// ============================================================================
function addBass(bufs, start, durSec, freq, amp, style = 'synthBass', rand = null, glideFromFreq = 0, triggerDuck = false) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(durSec * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  let ph = 0, phDet = 0;
  let lp = 0, bp = 0, nzLp = 0;
  const fStart = glideFromFreq > 0 ? glideFromFreq : freq;
  const outL = triggerDuck ? bufs.scL : bufs.L;
  const outR = triggerDuck ? bufs.scR : bufs.R;

  const relSamples = Math.min(700, Math.floor(n * 0.35));
  let svfF = 0.1;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const glide = glideFromFreq > 0 ? Math.exp(-t * 36) : 0;
    const pitchPluck = style === 'upright' ? 1 + 0.036 * Math.exp(-t * 52) : 1;
    const instF = (freq + (fStart - freq) * glide) * pitchPluck;
    const dt = instF / SR;
    ph += dt; if (ph >= 1) ph -= 1;
    const w = 2 * Math.PI * ph;

    const atk = Math.min(1, t / (style === 'upright' ? 0.009 : 0.004));
    const rel = i > n - relSamples ? (n - i) / Math.max(1, relSamples) : 1;
    let sL = 0, sR = 0;

    if (style === 'sub') {
      const env = atk * rel * Math.exp(-t * 1.15);
      const s = (Math.sin(w) * 0.94 + Math.sin(w * 2) * 0.11) * env * amp;
      sL = s; sR = s;
    } else if (style === 'upright') {
      const fThump = rand ? (rand() * 2 - 1) : 0;
      nzLp += 0.18 * (fThump - nzLp);
      const finger = nzLp * Math.exp(-t * 90) * 0.22;
      const fretBuzz = (ph < 0.12 ? 0.10 : -0.03) * Math.exp(-t * 32) * 0.16;
      const body =
        Math.sin(w) * 0.80 +
        Math.sin(w * 2) * 0.32 * Math.exp(-t * 4.5) +
        Math.sin(w * 3) * 0.11 * Math.exp(-t * 9.0) +
        Math.sin(w * 4) * 0.04 * Math.exp(-t * 14);
      const s = Math.tanh((body + finger + fretBuzz) * 1.15) * atk * rel * Math.exp(-t * 2.05) * amp;
      sL = s; sR = s;
    } else if (style === 'houseOrgan') {
      phDet += (instF * 1.003) / SR; if (phDet >= 1) phDet -= 1;
      const perc = Math.sin(w * 4) * Math.exp(-t * 48) * 0.34 + Math.sin(w * 3) * Math.exp(-t * 32) * 0.28;
      const fund = Math.sin(w) * 0.84 + Math.sin(w * 2) * 0.38 * Math.exp(-t * 6.0);
      const upperSide = Math.sin(2 * Math.PI * phDet * 2) * Math.exp(-t * 6.5) * 0.16 * atk * rel;
      const core = Math.tanh((fund + perc) * 1.2) * atk * rel * Math.exp(-t * 3.8) * amp;
      sL = core + upperSide * amp;
      sR = core - upperSide * amp;
    } else if (style === 'metalBass' || style === 'picked' || style === 'fingerBass') {
      const saw = 2 * ph - 1 - polyBlep(ph, dt);
      const tri = 4 * Math.abs(ph - 0.5) - 1;
      const isPick = style === 'metalBass' || style === 'picked';
      const pickClick = isPick && rand ? (rand() * 2 - 1) * Math.exp(-t * 140) * 0.38 : 0;
      if ((i & 15) === 0) {
        const fc = clamp(
          style === 'metalBass' ? 420 + 2100 * Math.exp(-t * 14) :
          style === 'picked' ? 360 + 1650 * Math.exp(-t * 12) :
          220 + 1100 * Math.exp(-t * 10),
          85, 3800
        );
        svfF = clamp(2 * Math.sin((Math.PI * fc) / SR), 0.008, 0.78);
      }
      const raw = saw * (isPick ? 0.54 : 0.38) + Math.sin(w) * 0.45 + tri * 0.16 + pickClick;
      const hp = raw - lp - 0.72 * bp;
      bp += svfF * hp;
      lp += svfF * bp;
      const gritDrive = style === 'metalBass' ? 2.15 : style === 'picked' ? 1.55 : 1.18;
      const subClean = Math.sin(w) * (isPick ? 0.44 : 0.32);
      const s = (Math.tanh(lp * gritDrive) * 0.74 + subClean) * atk * rel * Math.exp(-t * 1.75) * amp;
      sL = s; sR = s;
    } else {
      const dtDet = (instF * 1.004) / SR;
      phDet += dtDet; if (phDet >= 1) phDet -= 1;
      const saw = 2 * ph - 1 - polyBlep(ph, dt);
      if ((i & 15) === 0) {
        const fc = clamp(185 + 1850 * Math.exp(-t * 11), 80, 4200);
        svfF = clamp(2 * Math.sin((Math.PI * fc) / SR), 0.008, 0.78);
      }
      const raw = saw * 0.62 + Math.sin(w) * 0.52;
      const hp = raw - lp - 0.58 * bp;
      bp += svfF * hp;
      lp += svfF * bp;
      const wide = (2 * phDet - 1 - polyBlep(phDet, dtDet)) * 0.12 * Math.exp(-t * 6) * atk * rel;
      const s = Math.tanh(lp * 1.2) * atk * rel * Math.exp(-t * 2.2) * amp;
      sL = s + wide * amp;
      sR = s - wide * amp;
    }

    outL[s0 + i] += sL;
    outR[s0 + i] += sR;
  }
}

// ============================================================================
// FREQUENCY-COMPENSATED KARPLUS-STRONG GUITAR (Acoustic, 6-String, Palm Mute, Lead)
// ============================================================================
let _ksWork = new Float32Array(SR * 4);

function addGuitarNote(bufs, start, durSec, freq, amp, rand, pan = 0, style = 'acoustic', opts = {}) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(durSec * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0 || freq < 50) return;

  const {
    pickPos = style === 'nylon' ? 0.36 : style === 'twang' ? 0.14 : style === 'acoustic' ? 0.24 : 0.18,
    revSend = 0.22,
    delSend = 0,
    targetBus = style === 'distorted' || style === 'palmMute' ? 'gtr' : 'ac',
    bendSemis = 0,
    bendDelaySec = 0.02,
    bendDurSec = 0.06,
    vibDepth = 0,
    vibRate = 5.2,
    stereoOffsetMs = 0,
  } = opts;

  const [gL, gR] = panGains(pan);

  // True time-calibrated RT60 so high notes sustain and low notes don't drone like organs
  const rt60Sec =
    style === 'palmMute'  ? 0.24 :
    style === 'nylon'     ? 1.70 :
    style === 'mandolin'  ? 1.25 :
    style === 'twang'     ? 2.10 :
    style === 'distorted' ? (targetBus === 'gtrLead' ? 1.75 : 3.1) : 2.25;
  const damp = Math.pow(0.001, 1 / (Math.max(45, freq) * rt60Sec));

  // Keep bright upper steel harmonics alive for distorted guitar (never melt into a dull organ wave!)
  const rawBlend =
    style === 'palmMute'  ? 0.16 :
    style === 'nylon'     ? 0.44 :
    style === 'mandolin'  ? 0.22 :
    style === 'distorted' ? 0.032 :
    style === 'twang'     ? 0.16 : 0.38;
  const blend = style === 'distorted'
    ? clamp(rawBlend * Math.pow(135 / Math.max(85, freq), 0.35), 0.015, 0.058)
    : clamp(rawBlend * Math.pow(135 / Math.max(85, freq), 0.72), 0.02, 0.52);
  const keep = 1 - blend;

  const hasBend = bendSemis !== 0 || vibDepth > 0;
  const useDisp = style === 'distorted' || style === 'palmMute';
  const dispCoeff = style === 'distorted' ? -0.22 : -0.14;
  // Compensate DC phase delay of dispersion allpass ((1 - c) / (1 + c)) so lead solos stay dead-on in tune!
  const dispDelay = useDisp ? (1 - dispCoeff) / (1 + dispCoeff) : 0;
  const initPeriod = SR / freq + blend - dispDelay;
  const N = Math.max(2, Math.floor(initPeriod - 0.25));
  const frac = initPeriod - N;
  const apCoeff = (1 - frac) / (1 + frac);

  const rawEx = new Float32Array(N);
  let exLp = 0;
  const exCut =
    style === 'nylon'     ? 0.26 :
    style === 'acoustic'  ? 0.48 :
    style === 'mandolin'  ? 0.68 :
    style === 'palmMute'  ? 0.72 :
    style === 'twang'     ? 0.66 :
    style === 'distorted' ? 0.94 : 0.72;

  for (let i = 0; i < N; i++) {
    const nz = rand() * 2 - 1;
    exLp += exCut * (nz - exLp);
    rawEx[i] = exLp;
  }

  const pickShift = clamp(Math.round(N * pickPos), 1, Math.max(1, N - 1));
  const pickupShift = clamp(Math.round(N * 0.17), 1, Math.max(1, N - 1));
  const isElec = style === 'distorted' || style === 'palmMute' || style === 'twang';

  const seedEx = (idxMod) => {
    const a = rawEx[idxMod] - 0.72 * rawEx[(idxMod - pickShift + N) % N];
    if (!isElec) return a * 0.80;
    const p = a - 0.36 * rawEx[(idxMod - pickupShift + N) % N];
    return style === 'distorted' ? p * 1.18 : style === 'palmMute' ? p * 1.12 : p * 0.92;
  };

  const outL = targetBus === 'gtr' ? bufs.gtrL : targetBus === 'gtrLead' ? bufs.gtrLeadL : bufs.acL;
  const outR = targetBus === 'gtr' ? bufs.gtrR : targetBus === 'gtrLead' ? bufs.gtrLeadR : bufs.acR;
  const rHaas = stereoOffsetMs > 0 ? Math.min(n - 1, Math.floor(stereoOffsetMs * 0.001 * SR)) : 0;

  const isPalm = style === 'palmMute';
  const palmCut = isPalm ? Math.exp(-1 / (0.068 * SR)) : 1;
  let twangLp1 = 0, twangLp2 = 0;

  const LN2_12 = 0.05776226504666211;
  const endBendMul = bendSemis !== 0 ? Math.exp(bendSemis * LN2_12) : 1;
  const maxRate = Math.max(1.0, endBendMul) * (1 + vibDepth);
  // Generate KS waveguide at static base pitch so upper steel harmonics NEVER collapse inside feedback loops!
  const ksLen = hasBend ? Math.ceil(n * maxRate) + 16 : n;
  if (hasBend && _ksWork.length < ksLen) {
    _ksWork = new Float32Array(ksLen + SR);
  }

  const ring = new Float32Array(N);
  let dcSum = 0;
  for (let i = 0; i < N; i++) {
    const v = seedEx(i);
    ring[i] = v;
    dcSum += v;
  }
  const dcMean = dcSum / N;
  for (let i = 0; i < N; i++) ring[i] -= dcMean;
  let idx = 0, nextIdx = N > 1 ? 1 : 0;
  let apPrevIn = 0, apPrevOut = 0, dispPrevIn = 0, dispPrevOut = 0, palmEnv = 1.0;

  const relSamples = Math.min(800, Math.floor(n * 0.35));
  const writeSample = (i, val) => {
    const atk = i < 48 ? i / 48 : 1;
    const rel = i > n - relSamples ? (n - i) / Math.max(1, relSamples) : 1;
    let rawS = val * atk * rel;
    if (isPalm) {
      palmEnv *= palmCut;
      const t = i / SR;
      if (t < 0.045) {
        const chugBody = Math.sin(2 * Math.PI * Math.min(freq, 110) * t) * Math.exp(-t * 48) * 0.16 * atk;
        const pickSnap = (rand() * 2 - 1) * Math.exp(-t * 175) * 0.24 * atk;
        rawS += chugBody + pickSnap;
      }
    } else if (style === 'distorted' && i < 700) {
      rawS += (rand() * 2 - 1) * Math.exp(-((i / SR) * 210)) * 0.26 * atk;
    } else if (style === 'twang') {
      // Smooth warm Fender Twin combo speaker rolloff (2-pole LP ~3.6kHz, zero harpsichord ice!)
      twangLp1 += 0.36 * (rawS - twangLp1);
      twangLp2 += 0.42 * (twangLp1 - twangLp2);
      rawS = twangLp2 * 0.90 + Math.tanh(twangLp2 * 1.35) * 0.16;
    }
    const s = rawS * amp;
    const oL = s * gL;
    const oR = s * gR;
    outL[s0 + i] += oL;
    const rIdx = s0 + i + rHaas;
    if (rIdx < bufs.len) outR[rIdx] += oR;

    if (targetBus === 'ac') {
      if (revSend > 0) {
        bufs.revL[s0 + i] += oL * revSend;
        if (rIdx < bufs.len) bufs.revR[rIdx] += oR * revSend;
      }
      if (delSend > 0 && bufs.delL) {
        bufs.delL[s0 + i] += oL * delSend;
        if (rIdx < bufs.len) bufs.delR[rIdx] += oR * delSend;
      }
    }
  };

  for (let i = 0; i < ksLen; i++) {
    const cur = ring[idx];
    const next = ring[nextIdx];
    const filtered = damp * (keep * cur + blend * next);
    let nextIn = filtered;
    if (useDisp) {
      const disp = dispCoeff * (nextIn - dispPrevOut) + dispPrevIn;
      dispPrevIn = nextIn;
      dispPrevOut = disp;
      nextIn = disp;
    }
    const tuned = apCoeff * (nextIn - apPrevOut) + apPrevIn;
    apPrevIn = nextIn;
    apPrevOut = tuned;
    ring[idx] = tuned;
    if (++idx >= N) idx = 0;
    if (++nextIdx >= N) nextIdx = 0;

    if (!hasBend) {
      writeSample(i, cur * palmEnv);
    } else {
      // Apply palmEnv only once in writeSample during bent playback
      _ksWork[i] = cur;
    }
  }

  if (hasBend) {
    // External time-warped playback preserves 100% genuine KS string grit during bends & vibrato!
    const bendEndT = bendDelaySec + bendDurSec;
    let rPos = 0;
    const limit = ksLen - 3;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      let bendMul = 1;
      if (bendSemis !== 0) {
        if (t >= bendEndT) bendMul = endBendMul;
        else if (t > bendDelaySec) {
          const u = (t - bendDelaySec) / bendDurSec;
          bendMul = Math.exp((bendSemis * (0.5 - 0.5 * Math.cos(Math.PI * u))) * LN2_12);
        }
      }
      const vibRamp = vibDepth > 0 && t > 0.19 ? Math.min(1, (t - 0.19) / 0.25) : 0;
      const vib = vibRamp > 0 ? 1 + vibDepth * vibRamp * Math.sin(2 * Math.PI * vibRate * t) : 1;
      const p1 = rPos | 0;
      const mu = rPos - p1;
      const y0 = _ksWork[p1 > 0 ? p1 - 1 : 0];
      const y1 = _ksWork[p1 < limit ? p1 : limit];
      const y2 = _ksWork[p1 + 1 < limit ? p1 + 1 : limit];
      const y3 = _ksWork[p1 + 2 < limit ? p1 + 2 : limit];
      // 4-point Hermite cubic interpolation preserves upper steel harmonics during bends
      const c0 = y1;
      const c1 = 0.5 * (y2 - y0);
      const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
      const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
      const sVal = ((c3 * mu + c2) * mu + c1) * mu + c0;
      writeSample(i, sVal * (isPalm ? palmEnv : 1));
      rPos += bendMul * vib;
      if (rPos >= limit) rPos = limit;
    }
  }
}

// ============================================================================
// PIANO & ELECTRIC PIANO (16-Partial Fast Modal Bank + Stereo Key Imaging)
// ============================================================================
const P_MAX = 16;
const _pW1c = new Float64Array(P_MAX);
const _pW1s = new Float64Array(P_MAX);
const _pRe1 = new Float64Array(P_MAX);
const _pIm1 = new Float64Array(P_MAX);
const _pW2c = new Float64Array(P_MAX);
const _pW2s = new Float64Array(P_MAX);
const _pRe2 = new Float64Array(P_MAX);
const _pIm2 = new Float64Array(P_MAX);
const _pAmp = new Float64Array(P_MAX);
const _pEnv = new Float64Array(P_MAX);
const _pDec = new Float64Array(P_MAX);

function addPianoNote(bufs, start, durSec, freq, amp, pan = 0, style = 'grand', revSend = 0.28, delSend = 0, rand = null) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(durSec * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  // Natural keyboard stereo field (bass left, treble right)
  const keyPan = clamp(pan + clamp((freq - 261.63) / 680, -0.34, 0.34), -0.88, 0.88);
  const [gL, gR] = panGains(keyPan);

  if (style === 'rhodes') {
    const tremPhase0 = rand ? rand() * Math.PI * 2 : 0;
    const relRh = Math.min(1200, Math.floor(n * 0.35));
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const atk = Math.min(1, t / 0.0045);
      const rel = i > n - relRh ? (n - i) / Math.max(1, relRh) : 1;
      const tine = Math.sin(2 * Math.PI * freq * 7.0 * t) * 0.09 * Math.exp(-t * 36);
      const mod = Math.sin(2 * Math.PI * freq * t) * 0.56 * Math.exp(-t * 8.0);
      const panSweep = 0.20 * Math.sin(2 * Math.PI * 3.8 * t + tremPhase0); // Classic Stereo Suitcase autopan
      const body = Math.sin(2 * Math.PI * freq * t + mod) + 0.16 * Math.sin(2 * Math.PI * freq * 2 * t) * Math.exp(-t * 4.5) + tine;
      const s = Math.tanh(body * 1.12) * Math.exp(-t * 1.6) * atk * rel * amp;
      const oL = s * (gL * (1 - panSweep));
      const oR = s * (gR * (1 + panSweep));
      bufs.L[s0 + i] += oL;
      bufs.R[s0 + i] += oR;
      if (revSend > 0) { bufs.revL[s0 + i] += oL * revSend; bufs.revR[s0 + i] += oR * revSend; }
      if (delSend > 0 && bufs.delL) { bufs.delL[s0 + i] += oL * delSend; bufs.delR[s0 + i] += oR * delSend; }
    }
    return;
  }

  const isHouse = style === 'housePiano';
  const B = 0.00016 * Math.sqrt(Math.max(0.25, freq / 261.63));
  const cap = isHouse ? 9 : 10;
  const baseDecay = isHouse ? 2.5 : 1.05;
  let pCount = 0;

  for (let k = 1; k <= cap; k++) {
    const fk = k * freq * Math.sqrt(1 + B * k * k);
    if (fk > 14800) break;
    const detune = (k % 2 === 0 ? 1.00065 : 0.99935);
    const w1 = (2 * Math.PI * fk) / SR;
    const w2 = (2 * Math.PI * fk * detune) / SR;
    const weight = (isHouse ? Math.pow(k, -0.92) : Math.pow(k, -1.16)) * (k === 1 ? 1.0 : 0.85);
    _pW1c[pCount] = Math.cos(w1); _pW1s[pCount] = Math.sin(w1);
    _pRe1[pCount] = 1; _pIm1[pCount] = 0;
    _pW2c[pCount] = Math.cos(w2); _pW2s[pCount] = Math.sin(w2);
    _pRe2[pCount] = 1; _pIm2[pCount] = 0;
    _pAmp[pCount] = weight * 0.42;
    _pEnv[pCount] = 1;
    _pDec[pCount] = Math.exp(-(baseDecay + k * (isHouse ? 1.95 : 1.35)) / SR);
    pCount++;
  }

  let hammerLp = 0;
  let active = pCount;
  const relSamples = Math.min(1200, Math.floor(n * 0.35));
  const w1c = _pW1c, w1s = _pW1s, re1Arr = _pRe1, im1Arr = _pIm1;
  const w2c = _pW2c, w2s = _pW2s, re2Arr = _pRe2, im2Arr = _pIm2;
  const pAmp = _pAmp, pEnv = _pEnv, pDec = _pDec;

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const atk = Math.min(1, t / 0.003);
    const rel = i > n - relSamples ? (n - i) / Math.max(1, relSamples) : 1;

    while (active > 1 && pEnv[active - 1] < 0.0008) active--;

    let sum = 0;
    for (let p = 0; p < active; p++) {
      const re1 = re1Arr[p], im1 = im1Arr[p];
      const cw1 = w1c[p], sw1 = w1s[p];
      re1Arr[p] = re1 * cw1 - im1 * sw1;
      const nIm1 = re1 * sw1 + im1 * cw1;
      im1Arr[p] = nIm1;

      const re2 = re2Arr[p], im2 = im2Arr[p];
      const cw2 = w2c[p], sw2 = w2s[p];
      re2Arr[p] = re2 * cw2 - im2 * sw2;
      const nIm2 = re2 * sw2 + im2 * cw2;
      im2Arr[p] = nIm2;

      const e = pEnv[p];
      sum += (nIm1 + nIm2 * 0.72) * pAmp[p] * e;
      pEnv[p] = e * pDec[p];
    }

    if ((i & 2047) === 2047) {
      for (let p = 0; p < active; p++) {
        const g1 = (3 - (re1Arr[p] * re1Arr[p] + im1Arr[p] * im1Arr[p])) * 0.5;
        re1Arr[p] *= g1; im1Arr[p] *= g1;
        const g2 = (3 - (re2Arr[p] * re2Arr[p] + im2Arr[p] * im2Arr[p])) * 0.5;
        re2Arr[p] *= g2; im2Arr[p] *= g2;
      }
    }

    let hammer = 0;
    if (i < 850) {
      const nz = rand ? rand() * 2 - 1 : 0;
      hammerLp += 0.16 * (nz - hammerLp);
      hammer = (hammerLp + Math.sin(2 * Math.PI * freq * 0.5 * t) * 0.35) * Math.exp(-t * 150) * (isHouse ? 0.30 : 0.18);
    }

    const s = (sum * 0.64 + hammer) * atk * rel * amp;
    bufs.L[s0 + i] += s * gL;
    bufs.R[s0 + i] += s * gR;
    if (revSend > 0) { bufs.revL[s0 + i] += s * gL * revSend; bufs.revR[s0 + i] += s * gR * revSend; }
    if (delSend > 0 && bufs.delL) { bufs.delL[s0 + i] += s * gL * delSend; bufs.delR[s0 + i] += s * gR * delSend; }
  }
}

// ============================================================================
// ORCHESTRAL STRINGS (Dynamic Bowing Brightness + Stereo Ensemble Spread)
// ============================================================================
const _strPh = new Float64Array(8);
const _strVibR = new Float64Array(8);
const _strVibP = new Float64Array(8);
const _strGL = new Float64Array(8);
const _strGR = new Float64Array(8);

function addStringNote(bufs, start, durSec, freq, amp, pan = 0, rand = null, style = 'ensemble', bendSemis = 0) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(durSec * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  const isSpicc = style === 'spiccato';
  const isCello = style === 'cello';
  const isSolo = style === 'soloViolin';

  const detunes = isCello ? [-0.0024, 0.0024] : isSolo ? [0] : [-0.0062, -0.0028, 0, 0.0031, 0.0064];
  const vCount = detunes.length;
  const ph = _strPh;
  const vibRates = _strVibR;
  const vibPhases = _strVibP;
  const vGainsL = _strGL;
  const vGainsR = _strGR;

  for (let v = 0; v < vCount; v++) {
    ph[v] = rand ? rand() : (v * 0.27) % 1;
    vibRates[v] = 4.9 + (rand ? rand() * 0.8 : v * 0.2);
    vibPhases[v] = rand ? rand() * 6.283 : v * 1.3;
    const vPan = vCount === 1 ? pan : clamp(pan + (v / (vCount - 1) - 0.5) * 0.72, -0.88, 0.88);
    const [gl, gr] = panGains(vPan);
    vGainsL[v] = gl;
    vGainsR[v] = gr;
  }

  let lp1L = 0, lp2L = 0, lp1R = 0, lp2R = 0, rosinHp = 0, rosinPrev = 0, rosinLp = 0;
  const atkTime = isSpicc ? 0.007 : isSolo ? Math.min(0.11, durSec * 0.22) : Math.min(0.24, durSec * 0.30);
  const relSamples = Math.min(Math.floor(SR * (isSpicc ? 0.08 : 0.22)), Math.floor(n * 0.35));

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const atkU = Math.min(1, t / Math.max(0.006, atkTime));
    const atk = atkU * atkU * (3 - 2 * atkU);
    const rel = i > n - relSamples ? (n - i) / Math.max(1, relSamples) : 1;
    const expr = isSpicc
      ? Math.exp(-t * 16.5)
      : isSolo
      ? 0.82 + 0.18 * Math.sin(Math.PI * clamp(t / durSec, 0, 1))
      : 0.86 + 0.14 * Math.sin(Math.PI * clamp(t / durSec, 0, 1));

    let pitchMul = 1;
    if (bendSemis !== 0) {
      const bu = clamp(t / Math.min(0.15, durSec * 0.35), 0, 1);
      // Negative bendSemis scoops UP from bendSemis below into exact target pitch; positive bends upward from target
      const semisOffset = bendSemis < 0
        ? bendSemis * (1 - (1 - Math.cos(Math.PI * bu)) * 0.5)
        : bendSemis * ((1 - Math.cos(Math.PI * bu)) * 0.5);
      pitchMul = Math.exp(semisOffset * 0.057762265);
    }

    const vibDepth = isSpicc ? 0 : clamp((t - 0.14) / 0.32, 0, 1) * (isCello ? 0.0034 : isSolo ? 0.0048 : 0.0036);
    let sumL = 0, sumR = 0;
    for (let v = 0; v < vCount; v++) {
      const vib = vibDepth > 0 ? (1 + vibDepth * Math.sin(2 * Math.PI * vibRates[v] * t + vibPhases[v])) : 1;
      const instF = freq * pitchMul * vib * (1 + detunes[v]);
      const dt = instF / SR;
      let p = ph[v] + dt;
      if (p >= 1) p -= 1;
      ph[v] = p;
      const saw = 2 * p - 1 - polyBlep(p, dt);
      const tri = 4 * Math.abs(p - 0.5) - 1;
      // Richer silky triangle content eliminates upper sawtooth organ buzz in Classical choruses!
      const bowOsc = saw * 0.42 + tri * 0.58;
      sumL += bowOsc * vGainsL[v];
      sumR += bowOsc * vGainsR[v];
    }

    let rosin = 0;
    if (rand && t < 0.09) {
      const nz = rand() * 2 - 1;
      rosinHp = 0.72 * (rosinHp + nz - rosinPrev); rosinPrev = nz;
      rosinLp += 0.34 * (rosinHp - rosinLp);
      rosin = rosinLp * Math.exp(-t * (isSpicc ? 58 : 42)) * (isSpicc ? 0.18 : 0.09);
    }

    const norm = 1 / vCount;
    // 2-pole gentle warm silk LP rolls off synthetic high harmonics while keeping bow attack articulate
    const bowCut = clamp(0.10 + (freq / 2400) * 0.18 + expr * atk * (isSolo ? 0.22 : 0.16), 0.08, 0.46);
    lp1L += bowCut * ((sumL * norm + rosin * vGainsL[0]) - lp1L);
    lp2L += bowCut * (lp1L - lp2L);
    lp1R += bowCut * ((sumR * norm + rosin * vGainsR[vCount - 1]) - lp1R);
    lp2R += bowCut * (lp1R - lp2R);
    const gain = atk * rel * expr * amp;
    bufs.strL[s0 + i] += lp2L * gain;
    bufs.strR[s0 + i] += lp2R * gain;
  }
}

// ============================================================================
// WINDS, SAXOPHONE, SALSA BRASS SECTION & VIBRAPHONE
// ============================================================================
function addWindOrBrass(bufs, start, durSec, freq, amp, pan = 0, style = 'whistle', rand = null, revSend = 0.30, delSend = 0.12, glideFromFreq = 0) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(durSec * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  const [gL, gR] = panGains(pan);

  if (style === 'vibe' || style === 'marimba') {
    const isMarimba = style === 'marimba';
    const dec = isMarimba ? 6.8 : 1.45;
    const overRatio = isMarimba ? 3.98 : 3.99;
    const overDec = isMarimba ? 26 : 18;
    const overAmp = isMarimba ? 0.28 : 0.22;
    const relVm = Math.min(1200, Math.floor(n * 0.35));
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const atk = Math.min(1, t / 0.004);
      const rel = i > n - relVm ? (n - i) / Math.max(1, relVm) : 1;
      const tremL = isMarimba ? 1.0 : 0.82 + 0.18 * Math.sin(2 * Math.PI * 5.4 * t);
      const tremR = isMarimba ? 1.0 : 0.82 - 0.18 * Math.sin(2 * Math.PI * 5.4 * t);
      const overtone = overAmp * Math.sin(2 * Math.PI * freq * overRatio * t) * Math.exp(-t * overDec);
      const s = (Math.sin(2 * Math.PI * freq * t) + overtone) * Math.exp(-t * dec) * atk * rel * amp;
      const oL = s * gL * tremL;
      const oR = s * gR * tremR;
      bufs.L[s0 + i] += oL;
      bufs.R[s0 + i] += oR;
      if (revSend > 0) { bufs.revL[s0 + i] += oL * revSend; bufs.revR[s0 + i] += oR * revSend; }
      if (delSend > 0 && bufs.delL) { bufs.delL[s0 + i] += oL * delSend; bufs.delR[s0 + i] += oR * delSend; }
    }
    return;
  }

  // Salsa/Latin multi-horn section (2 tight unison/octave trumpets + warm horn body in stereo)
  if (style === 'brass') {
    const [glA, grA] = panGains(clamp(pan - 0.24, -0.85, 0.85));
    const [glB, grB] = panGains(clamp(pan + 0.24, -0.85, 0.85));
    let p1 = 0, p2 = 0.27, p3 = 0.63;
    let svfLpL = 0, svfBpL = 0, svfLpR = 0, svfBpR = 0, brassSvfF = 0.1;
    const fStart = glideFromFreq > 0 ? glideFromFreq : freq * 0.978;
    const relSamples = Math.min(Math.floor(0.048 * SR), Math.floor(n * 0.25));
    const buzzBp = newBiquad('bandpass', 1550, 1.3);
    const bellFormL = newBiquad('peaking', 1150, 1.3, 2.2);
    const bellFormR = newBiquad('peaking', 1220, 1.3, 2.2);
    const hpL = newBiquad('highpass', 55, 0.707);
    const hpR = newBiquad('highpass', 55, 0.707);

    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const atk = Math.min(1, t / 0.020);
      const rel = i > n - relSamples ? (n - i) / Math.max(1, relSamples) : 1;
      const vib = 1 + 0.0020 * clamp((t - 0.18) / 0.22, 0, 1) * Math.sin(2 * Math.PI * 5.2 * t);
      const instFreq = (freq + (fStart - freq) * Math.exp(-t * 58)) * vib;

      const dt1 = instFreq / SR, dt2 = (instFreq * 1.0032) / SR, dt3 = (instFreq * 0.5) / SR;
      p1 += dt1; if (p1 >= 1) p1 -= 1;
      p2 += dt2; if (p2 >= 1) p2 -= 1;
      p3 += dt3; if (p3 >= 1) p3 -= 1;

      // Brass mouthpiece asymmetry: fat trumpet brassy blat + subtle trombone punch without accordion block buzz
      const w1 = 2 * Math.PI * p1, w2 = 2 * Math.PI * p2;
      const hornA = Math.tanh((Math.sin(w1) * 0.85 + Math.sin(2 * w1) * 0.50 + (2 * p1 - 1 - polyBlep(p1, dt1)) * 0.38) * 1.12);
      const hornB = Math.tanh((Math.sin(w2) * 0.85 + Math.sin(2 * w2) * 0.50 + (2 * p2 - 1 - polyBlep(p2, dt2)) * 0.38) * 1.12);
      const bone = Math.sin(2 * Math.PI * p3) * (0.12 * Math.exp(-t * 5.0));
      const lipNz = rand ? stepBiquad(buzzBp, rand() * 2 - 1) * Math.exp(-t * 105) * 0.14 : 0;

      // Brassy filter flare opens sharply right after tongue attack then settles warm
      let svfF = 0.1;
      if ((i & 15) === 0) {
        const flare = Math.sin(Math.min(1, t / 0.036) * Math.PI * 0.5) * (0.42 + 0.58 * Math.exp(-t * 2.8));
        const fc = clamp(380 + 3600 * flare, 320, 4200);
        svfF = clamp(2 * Math.sin((Math.PI * fc) / SR), 0.01, 0.78);
        brassSvfF = svfF;
      } else {
        svfF = brassSvfF;
      }

      const rawA = stepBiquad(bellFormL, hornA + bone + lipNz);
      const rawB = stepBiquad(bellFormR, hornB + bone - lipNz * 0.5);
      svfBpL += svfF * (rawA - svfLpL - 0.78 * svfBpL); svfLpL += svfF * svfBpL;
      svfBpR += svfF * (rawB - svfLpR - 0.78 * svfBpR); svfLpR += svfF * svfBpR;

      const env = atk * rel * Math.exp(-t * 0.85) * amp;
      const sA = stepBiquad(hpL, svfLpL) * env;
      const sB = stepBiquad(hpR, svfLpR) * env;
      const oL = sA * glA + sB * glB;
      const oR = sA * grA + sB * grB;
      bufs.L[s0 + i] += oL;
      bufs.R[s0 + i] += oR;
      if (revSend > 0) { bufs.revL[s0 + i] += oL * revSend; bufs.revR[s0 + i] += oR * revSend; }
      if (delSend > 0 && bufs.delL) { bufs.delL[s0 + i] += oL * delSend; bufs.delR[s0 + i] += oR * delSend; }
    }
    return;
  }

  let ph1 = 0;
  let breathHp = 0, breathPrev = 0, breathLp = 0;
  let svfLp = 0, svfBp = 0, saxSvfF = 0.1;
  const fStart = glideFromFreq > 0 ? glideFromFreq : freq * (style === 'sax' ? 0.982 : 1.012);
  const scoopRate = style === 'sax' ? 48 : 72;

  // Conical Tenor Sax resonance + warm bell LP (zero sawtooth kazoo nasality!)
  const form1 = style === 'sax' ? newBiquad('peaking', 440, 1.05, 4.0) : null;
  const form2 = style === 'sax' ? newBiquad('peaking', 1120, 1.35, -3.5) : null;
  const saxDcHp = style === 'sax' ? newBiquad('highpass', 55, 0.707) : null;
  const saxWarmLp = style === 'sax' ? newBiquad('lowpass', 2200, 0.707) : newBiquad('lowpass', 4200, 0.707);
  const whistleAirBp = style === 'whistle' ? newBiquad('bandpass', clamp(freq * 1.15, 780, 3100), 1.4) : null;

  const atkSec = style === 'whistle' ? 0.022 : 0.036;
  const relSamples = Math.min(Math.floor(0.085 * SR), Math.floor(n * 0.28));

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const atkU = Math.min(1, t / atkSec);
    const atk = atkU * atkU * (3 - 2 * atkU);
    const rel = i > n - relSamples ? (n - i) / Math.max(1, relSamples) : 1;

    const vibRamp = clamp((t - (style === 'sax' ? 0.22 : 0.16)) / 0.28, 0, 1);
    const vibDepth = style === 'whistle' ? 0.0036 : 0.0046;
    const vib = 1 + vibDepth * vibRamp * Math.sin(2 * Math.PI * (style === 'sax' ? 4.8 : 5.3) * t);
    const instFreq = (freq + (fStart - freq) * Math.exp(-t * scoopRate)) * vib;

    const dt1 = instFreq / SR;
    ph1 += dt1; if (ph1 >= 1) ph1 -= 1;

    let breath = 0;
    if (rand) {
      const nz = rand() * 2 - 1;
      if (style === 'whistle') {
        const chiff = Math.exp(-t * 62) * 0.16;
        breath = stepBiquad(whistleAirBp, nz) * (chiff + 0.042);
      } else {
        breathHp = 0.76 * (breathHp + nz - breathPrev); breathPrev = nz;
        breathLp += 0.22 * (breathHp - breathLp);
        breath = breathLp * (Math.exp(-t * 48) * 0.18 + 0.062); // Authentic jazz sub-tone breath air!
      }
    }

    let s = 0;
    if (style === 'whistle') {
      const w = 2 * Math.PI * ph1;
      const chiffHarm = Math.sin(w * 2) * (0.14 + 0.06 * Math.exp(-t * 36));
      const bore = Math.sin(w) * 0.80 + chiffHarm + Math.sin(w * 3) * 0.04;
      const express = 0.78 + 0.22 * Math.sin(Math.PI * clamp(t / durSec, 0, 1));
      s = stepBiquad(saxWarmLp, bore + breath) * express * Math.exp(-t * 0.30);
    } else {
      // Asymmetrical conical single-reed wave shaping + DC blocking highpass
      const w = 2 * Math.PI * ph1;
      const expr = Math.sin(Math.min(1, t / Math.max(0.06, durSec * 0.35)) * Math.PI * 0.5);
      const drive = 1.05 + 0.70 * expr;
      const rawReed = Math.sin(w) * 0.74 + Math.sin(2 * w) * 0.38 + Math.sin(3 * w) * 0.14;
      const reed = stepBiquad(saxDcHp, Math.tanh(rawReed * drive + 0.14) - 0.139);
      const shaped = stepBiquad(saxWarmLp, stepBiquad(form2, stepBiquad(form1, reed)));
      if ((i & 15) === 0) {
        const fc = clamp(520 + 1350 * expr, 340, 2200);
        saxSvfF = clamp(2 * Math.sin((Math.PI * fc) / SR), 0.01, 0.65);
      }
      svfBp += saxSvfF * ((shaped + breath) - svfLp - 0.88 * svfBp);
      svfLp += saxSvfF * svfBp;
      s = svfLp * Math.exp(-t * 0.38);
    }

    const out = s * atk * rel * amp;
    bufs.L[s0 + i] += out * gL;
    bufs.R[s0 + i] += out * gR;
    if (revSend > 0) { bufs.revL[s0 + i] += out * gL * revSend; bufs.revR[s0 + i] += out * gR * revSend; }
    if (delSend > 0 && bufs.delL) { bufs.delL[s0 + i] += out * gL * delSend; bufs.delR[s0 + i] += out * gR * delSend; }
  }
}

// ============================================================================
// WIDE STEREO ANALOG SYNTHS (Supersaw, Lead, Pluck, Warm Pad)
// ============================================================================
const _synPh = new Float64Array(8);
const _synGL = new Float64Array(8);
const _synGR = new Float64Array(8);

function addSynthVoice(bufs, start, durSec, freq, amp, pan = 0, style = 'supersaw', opts = {}) {
  const s0 = Math.floor(start);
  const n = Math.min(Math.floor(durSec * SR), bufs.len - s0);
  if (n <= 0 || s0 < 0) return;

  const {
    cutoffHz = 2800,
    revSend = 0.28,
    delSend = 0.16,
    sidechain = true,
    glideFromFreq = 0,
    rand = null,
    width = 0.78,
  } = opts;

  const [gL, gR] = panGains(pan);
  const outL = sidechain ? bufs.scL : bufs.L;
  const outR = sidechain ? bufs.scR : bufs.R;

  const detunes =
    style === 'supersaw'   ? [-0.018, -0.011, -0.005, 0, 0.005, 0.011, 0.018] :
    style === 'anthemLead' ? [-0.011, -0.0045, 0, 0.0045, 0.011] :
    style === 'popLead'    ? [-0.0065, 0, 0.0065] :
    style === 'warmPad'    ? [-0.0075, -0.0025, 0.0025, 0.0075] :
                             [-0.007, 0, 0.007];
  const vCount = detunes.length;
  const phases = _synPh;
  const vGainL = _synGL;
  const vGainR = _synGR;
  const norm = 1 / Math.max(1, vCount * 0.56);

  for (let v = 0; v < vCount; v++) {
    phases[v] = rand ? rand() : (v * 0.31) % 1;
    const stereoPos = vCount === 1 ? 0 : ((v / (vCount - 1)) * 2 - 1) * width;
    const [vl, vr] = panGains(clamp(pan * 0.45 + stereoPos, -0.95, 0.95));
    vGainL[v] = vl * norm;
    vGainR[v] = vr * norm;
  }

  let lpL = 0, bpL = 0, lpR = 0, bpR = 0;
  const fStart = glideFromFreq > 0 ? glideFromFreq : freq;
  const atkSec = style === 'warmPad' ? 0.13 : style === 'supersaw' ? 0.016 : 0.004;
  const relSamples = Math.min(Math.floor((style === 'warmPad' ? 0.20 : 0.05) * SR), Math.floor(n * 0.4));
  const dampQ = style === 'pluckSynth' || style === 'popLead' ? 0.65 : 0.78;
  const isPopLead = style === 'popLead';
  const isWarmPad = style === 'warmPad';
  const hasVib = style === 'anthemLead' || isPopLead;
  const decayRate =
    style === 'pluckSynth' ? 4.0 :
    isPopLead              ? 1.4 :
    style === 'anthemLead' ? 0.55 : 0;
  const decayMul = decayRate > 0 ? Math.exp(-decayRate / SR) : 1.0;
  let decayEnv = 1.0;
  let svfF = clamp(2 * Math.sin((Math.PI * clamp(cutoffHz, 240, 8000)) / SR), 0.008, 0.80);
  let instFreq = fStart;
  const sendOLScale = 0.55 + 0.45 * gL;
  const sendORScale = 0.55 + 0.45 * gR;
  const useDel = delSend > 0 && bufs.delL !== null;

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const atk = Math.min(1, t / atkSec);
    const rel = i > n - relSamples ? (n - i) / Math.max(1, relSamples) : 1;
    if ((i & 15) === 0) {
      const vib = hasVib ? 1 + 0.0036 * clamp((t - 0.14) / 0.24, 0, 1) * Math.sin(2 * Math.PI * 5.6 * t) : 1;
      instFreq = (glideFromFreq > 0 ? freq + (fStart - freq) * Math.exp(-t * 36) : freq) * vib;
      if (!isWarmPad) {
        const fc =
          style === 'pluckSynth' ? clamp(340 + cutoffHz * Math.exp(-t * 9.0), 180, 7400) :
          isPopLead              ? clamp(750 + cutoffHz * Math.exp(-t * 5.5), 320, 5600) :
          style === 'supersaw'   ? clamp(cutoffHz * (0.62 + 0.38 * Math.exp(-t * 2.5)), 240, 8000) :
                                   clamp(cutoffHz * (0.68 + 0.32 * Math.exp(-t * 4.5)), 380, 6200);
        svfF = clamp(2 * Math.sin((Math.PI * fc) / SR), 0.008, 0.80);
      }
    }

    let sumL = 0, sumR = 0;
    const fmAmt = isPopLead ? 0.85 * Math.exp(-t * 18) : 0;
    for (let v = 0; v < vCount; v++) {
      const f = instFreq * (1 + detunes[v]);
      const dt = f / SR;
      let p = phases[v] + dt;
      if (p >= 1) p -= 1;
      phases[v] = p;
      const saw = 2 * p - 1 - polyBlep(p, dt);
      let osc = saw;
      if (isWarmPad) {
        osc = saw * 0.52 + Math.sin(2 * Math.PI * p) * 0.48;
      } else if (isPopLead) {
        const tri = 4 * Math.abs(p - 0.5) - 1;
        const fmBell = Math.sin(2 * Math.PI * p + fmAmt * Math.sin(4 * Math.PI * p));
        osc = fmBell * 0.60 + tri * 0.24 + saw * 0.16;
      }
      sumL += osc * vGainL[v];
      sumR += osc * vGainR[v];
    }

    bpL += svfF * (sumL - lpL - dampQ * bpL); lpL += svfF * bpL;
    bpR += svfF * (sumR - lpR - dampQ * bpR); lpR += svfF * bpR;

    const env = atk * rel * decayEnv * amp;
    decayEnv *= decayMul;
    const oL = lpL * env * sendOLScale;
    const oR = lpR * env * sendORScale;
    outL[s0 + i] += oL;
    outR[s0 + i] += oR;
    if (revSend > 0) { bufs.revL[s0 + i] += oL * revSend; bufs.revR[s0 + i] += oR * revSend; }
    if (useDel) { bufs.delL[s0 + i] += oL * delSend; bufs.delR[s0 + i] += oR * delSend; }
  }
}

// ============================================================================
// SHARED BUS PROCESSORS (Tube Amp + 36dB/oct V30 Cab, Acoustic Stereo Body, Strings, Sidechain)
// ============================================================================
// Minimum-phase 48-tap 4x12 Celestion V30 + Shure SM57 Speaker Cabinet IR (built via Kolmogorov cepstral factorization!)
const CAB_IR_LEN = 48;
function buildMinPhaseCabIR(isMetal) {
  const NFFT = 128;
  const HALF = NFFT >> 1;
  const logMag = new Float64Array(NFFT);
  for (let k = 0; k <= HALF; k++) {
    const hz = (k / HALF) * (SR * 0.5);
    // Empirical 4x12 Vintage 30 + SM57 on-axis frequency magnitude shape
    const thump = 1 + (isMetal ? 0.55 : 0.40) * Math.exp(-Math.pow((hz - 125) / 55, 2));
    const scoop = 1 - (isMetal ? 0.36 : 0.16) * Math.exp(-Math.pow((hz - 440) / 170, 2));
    const v30Bark = 1 + 0.52 * Math.exp(-Math.pow((hz - 1880) / 520, 2)) + 0.30 * Math.exp(-Math.pow((hz - 2580) / 360, 2));
    const speakerNotch = 1 - 0.42 * Math.exp(-Math.pow((hz - 3220) / 280, 2)) - 0.22 * Math.exp(-Math.pow((hz - 1220) / 140, 2));
    const coneRoll = 1 / Math.sqrt(1 + Math.pow(hz / (isMetal ? 3850 : 4150), 6));
    const hpSub = hz / Math.sqrt(hz * hz + 72 * 72);
    const m = Math.max(1e-4, hpSub * thump * scoop * v30Bark * speakerNotch * coneRoll);
    const lm = Math.log(m);
    logMag[k] = lm;
    if (k > 0 && k < HALF) logMag[NFFT - k] = lm;
  }

  // Real IDFT -> cepstrum -> fold negative quefrencies to causal minimum phase
  const ceps = new Float64Array(NFFT);
  const wBase = (2 * Math.PI) / NFFT;
  for (let n = 0; n < NFFT; n++) {
    let sum = 0;
    for (let k = 0; k < NFFT; k++) sum += logMag[k] * Math.cos(wBase * k * n);
    ceps[n] = sum / NFFT;
  }
  const minCeps = new Float64Array(NFFT);
  minCeps[0] = ceps[0];
  minCeps[HALF] = ceps[HALF];
  for (let n = 1; n < HALF; n++) minCeps[n] = ceps[n] * 2;

  const specRe = new Float64Array(NFFT);
  const specIm = new Float64Array(NFFT);
  for (let k = 0; k < NFFT; k++) {
    let r = 0, im = 0;
    for (let n = 0; n < NFFT; n++) {
      const a = -wBase * k * n;
      r += minCeps[n] * Math.cos(a);
      im += minCeps[n] * Math.sin(a);
    }
    const mag = Math.exp(r);
    specRe[k] = mag * Math.cos(im);
    specIm[k] = mag * Math.sin(im);
  }

  const ir = new Float32Array(CAB_IR_LEN);
  let rmsSq = 0;
  for (let n = 0; n < CAB_IR_LEN; n++) {
    let sum = 0;
    for (let k = 0; k < NFFT; k++) {
      const a = wBase * k * n;
      sum += specRe[k] * Math.cos(a) - specIm[k] * Math.sin(a);
    }
    const win = n < CAB_IR_LEN - 8 ? 1 : 0.5 * (1 + Math.cos(Math.PI * (n - (CAB_IR_LEN - 8)) / 8));
    ir[n] = (sum / NFFT) * win;
    rmsSq += ir[n] * ir[n];
  }
  const norm = 1 / Math.max(1e-6, Math.sqrt(rmsSq));
  for (let n = 0; n < CAB_IR_LEN; n++) ir[n] *= norm;
  return ir;
}

let _cabIrRock = null;
let _cabIrMetal = null;
function getCabIR(isMetal) {
  if (isMetal) {
    if (!_cabIrMetal) _cabIrMetal = buildMinPhaseCabIR(true);
    return _cabIrMetal;
  }
  if (!_cabIrRock) _cabIrRock = buildMinPhaseCabIR(false);
  return _cabIrRock;
}

function processElectricGuitarBus(inL, inR, outL, outR, revL, revR, delL, delR, opts) {
  const { drive = 22, isMetal = false, isLead = false, revSend = 0.24, delSend = 0 } = opts;

  // Creamy tube overdrive for lead solos (~18x); punchy Marshall/Mesa crunch for rhythm chords (~45-65x)
  const inGain = isLead ? 5.6 : isMetal ? 9.2 : 7.2;
  const stage1Drive = isLead ? 1.45 : isMetal ? 1.95 : 1.6;
  const stage2Drive = isLead ? (drive / 22) * 1.35 : (drive / 22) * (isMetal ? 1.95 : 1.5);
  const stage3Drive = isLead ? 1.18 : isMetal ? 1.40 : 1.25;
  const asym1Off = Math.tanh(0.18);
  const asym2Off = Math.tanh(-0.14);

  // Hoist DF2T scalar biquad coefficients for register-speed inner loop
  const hp = biquadCoeffs('highpass', isMetal ? 66 : 72, 0.707);
  const ts = biquadCoeffs('peaking', isLead ? 920 : 800, 0.90, isLead ? 4.2 : 4.4);
  const preLp = biquadCoeffs('lowpass', 5200, 0.707);
  const iHp = biquadCoeffs('highpass', isMetal ? 128 : 102, 0.707);
  const iLp = biquadCoeffs('lowpass', 4600, 0.707);
  const cLp = biquadCoeffs('lowpass', isLead ? 4100 : isMetal ? 3750 : 3950, 0.707);
  const cHp = biquadCoeffs('highpass', 72, 0.707);

  const hpB0 = hp.b0, hpB1 = hp.b1, hpB2 = hp.b2, hpA1 = hp.a1, hpA2 = hp.a2;
  const tsB0 = ts.b0, tsB1 = ts.b1, tsB2 = ts.b2, tsA1 = ts.a1, tsA2 = ts.a2;
  const plB0 = preLp.b0, plB1 = preLp.b1, plB2 = preLp.b2, plA1 = preLp.a1, plA2 = preLp.a2;
  const ihB0 = iHp.b0, ihB1 = iHp.b1, ihB2 = iHp.b2, ihA1 = iHp.a1, ihA2 = iHp.a2;
  const ilB0 = iLp.b0, ilB1 = iLp.b1, ilB2 = iLp.b2, ilA1 = iLp.a1, ilA2 = iLp.a2;
  const clB0 = cLp.b0, clB1 = cLp.b1, clB2 = cLp.b2, clA1 = cLp.a1, clA2 = cLp.a2;
  const chB0 = cHp.b0, chB1 = cHp.b1, chB2 = cHp.b2, chA1 = cHp.a1, chA2 = cHp.a2;

  let lhp1 = 0, lhp2 = 0, lts1 = 0, lts2 = 0, lpl1 = 0, lpl2 = 0, lih1 = 0, lih2 = 0, lil1 = 0, lil2 = 0, lcl1 = 0, lcl2 = 0, lch1 = 0, lch2 = 0;
  let rhp1 = 0, rhp2 = 0, rts1 = 0, rts2 = 0, rpl1 = 0, rpl2 = 0, rih1 = 0, rih2 = 0, ril1 = 0, ril2 = 0, rcl1 = 0, rcl2 = 0, rch1 = 0, rch2 = 0;

  const cabIR = getCabIR(isMetal);
  const histL = new Float32Array(CAB_IR_LEN);
  const histR = new Float32Array(CAB_IR_LEN);
  let hPos = 0;

  const outGain = isLead ? 0.13 : isMetal ? 0.24 : 0.25;
  let prevPreL = 0, prevPreR = 0;
  let prevInterL = 0, prevInterR = 0;
  let sustainEnv = 0;
  let gateEnv = 0;
  let tailLeft = 0;
  const useRev = revSend > 0;
  const useDel = delSend > 0 && delL !== null;

  const len = inL.length;
  for (let i = 0; i < len; ) {
    // Fast-skip fully silent 64-sample blocks once gate and FIR/filter tails settle
    if (tailLeft <= 0 && (i & 63) === 0) {
      const end = Math.min(len, i + 64);
      let any = false;
      for (let j = i; j < end; j++) {
        if (inL[j] !== 0 || inR[j] !== 0) { any = true; break; }
      }
      if (!any) { i = end; continue; }
    }

    const rawL = inL[i] * inGain;
    const rawR = inR[i] * inGain;

    // Stereo-linked detector preserves center image during gating & lead compression
    const aL = rawL < 0 ? -rawL : rawL;
    const aR = rawR < 0 ? -rawR : rawR;
    const absMax = aL > aR ? aL : aR;
    if (absMax > 0) tailLeft = 2048;
    else if (tailLeft > 0) tailLeft--;

    gateEnv += (absMax > gateEnv ? 0.08 : 0.0009) * (absMax - gateEnv);
    const gate = gateEnv > 0.012 ? 1 : gateEnv / 0.012;

    let comp = 1;
    if (isLead) {
      sustainEnv += (absMax > sustainEnv ? 0.018 : 0.0007) * (absMax - sustainEnv);
      comp = gate > 0.05 ? clamp(0.85 / (sustainEnv + 0.16), 0.70, 3.2) : 0.70;
    }

    const driveMul = comp * gate;

    let x = rawL * driveMul;
    let y = hpB0 * x + lhp1; lhp1 = hpB1 * x - hpA1 * y + lhp2; lhp2 = hpB2 * x - hpA2 * y; x = y;
    y = tsB0 * x + lts1; lts1 = tsB1 * x - tsA1 * y + lts2; lts2 = tsB2 * x - tsA2 * y; x = y;
    const preL = plB0 * x + lpl1; lpl1 = plB1 * x - plA1 * preL + lpl2; lpl2 = plB2 * x - plA2 * preL;
    const midL = 0.5 * (prevPreL + preL);
    prevPreL = preL;
    const st1L = 0.5 * ((fastTanh(midL * stage1Drive + 0.18) - asym1Off) + (fastTanh(preL * stage1Drive + 0.18) - asym1Off));
    x = ihB0 * st1L + lih1; lih1 = ihB1 * st1L - ihA1 * x + lih2; lih2 = ihB2 * st1L - ihA2 * x;
    const interL = ilB0 * x + lil1; lil1 = ilB1 * x - ilA1 * interL + lil2; lil2 = ilB2 * x - ilA2 * interL;
    const midInterL = 0.5 * (prevInterL + interL);
    prevInterL = interL;
    const satL = 0.5 * (
      fastTanh((fastTanh(midInterL * stage2Drive - 0.14) - asym2Off) * stage3Drive) +
      fastTanh((fastTanh(interL * stage2Drive - 0.14) - asym2Off) * stage3Drive)
    );

    x = rawR * driveMul;
    y = hpB0 * x + rhp1; rhp1 = hpB1 * x - hpA1 * y + rhp2; rhp2 = hpB2 * x - hpA2 * y; x = y;
    y = tsB0 * x + rts1; rts1 = tsB1 * x - tsA1 * y + rts2; rts2 = tsB2 * x - tsA2 * y; x = y;
    const preR = plB0 * x + rpl1; rpl1 = plB1 * x - plA1 * preR + rpl2; rpl2 = plB2 * x - plA2 * preR;
    const midR = 0.5 * (prevPreR + preR);
    prevPreR = preR;
    const st1R = 0.5 * ((fastTanh(midR * stage1Drive + 0.18) - asym1Off) + (fastTanh(preR * stage1Drive + 0.18) - asym1Off));
    x = ihB0 * st1R + rih1; rih1 = ihB1 * st1R - ihA1 * x + rih2; rih2 = ihB2 * st1R - ihA2 * x;
    const interR = ilB0 * x + ril1; ril1 = ilB1 * x - ilA1 * interR + ril2; ril2 = ilB2 * x - ilA2 * interR;
    const midInterR = 0.5 * (prevInterR + interR);
    prevInterR = interR;
    const satR = 0.5 * (
      fastTanh((fastTanh(midInterR * stage2Drive - 0.14) - asym2Off) * stage3Drive) +
      fastTanh((fastTanh(interR * stage2Drive - 0.14) - asym2Off) * stage3Drive)
    );

    // Branchless split 48-tap 4x12 Cabinet Impulse Response FIR convolution
    histL[hPos] = satL;
    histR[hPos] = satR;
    let convL = 0, convR = 0;
    let tap = 0;
    for (let k = hPos; k >= 0; k--, tap++) {
      const h = cabIR[tap];
      convL += histL[k] * h;
      convR += histR[k] * h;
    }
    for (let k = CAB_IR_LEN - 1; k > hPos; k--, tap++) {
      const h = cabIR[tap];
      convL += histL[k] * h;
      convR += histR[k] * h;
    }
    if (++hPos >= CAB_IR_LEN) hPos = 0;

    y = chB0 * convL + lch1; lch1 = chB1 * convL - chA1 * y + lch2; lch2 = chB2 * convL - chA2 * y;
    const rawCabL = clB0 * y + lcl1; lcl1 = clB1 * y - clA1 * rawCabL + lcl2; lcl2 = clB2 * y - clA2 * rawCabL;
    const cabL = rawCabL * outGain;
    y = chB0 * convR + rch1; rch1 = chB1 * convR - chA1 * y + rch2; rch2 = chB2 * convR - chA2 * y;
    const rawCabR = clB0 * y + rcl1; rcl1 = clB1 * y - clA1 * rawCabR + rcl2; rcl2 = clB2 * y - clA2 * rawCabR;
    const cabR = rawCabR * outGain;

    outL[i] += cabL;
    outR[i] += cabR;
    if (useRev) { revL[i] += cabL * revSend; revR[i] += cabR * revSend; }
    if (useDel) { delL[i] += cabL * delSend; delR[i] += cabR * delSend; }
    i++;
  }
}

function processAcousticBodyBus(bufs, revSend = 0.20, stereoWiden = true) {
  const hp = biquadCoeffs('highpass', 72, 0.707);
  const air = biquadCoeffs('bandpass', 106, 1.4);
  const top = biquadCoeffs('bandpass', 222, 1.4);
  const warm = biquadCoeffs('peaking', 410, 1.2, 1.6);
  const shine = biquadCoeffs('highshelf', 3800, 0.707, 2.4);
  const lp = biquadCoeffs('lowpass', 9800, 0.707);

  const hpB0 = hp.b0, hpB1 = hp.b1, hpB2 = hp.b2, hpA1 = hp.a1, hpA2 = hp.a2;
  const arB0 = air.b0, arB1 = air.b1, arB2 = air.b2, arA1 = air.a1, arA2 = air.a2;
  const tpB0 = top.b0, tpB1 = top.b1, tpB2 = top.b2, tpA1 = top.a1, tpA2 = top.a2;
  const wmB0 = warm.b0, wmB1 = warm.b1, wmB2 = warm.b2, wmA1 = warm.a1, wmA2 = warm.a2;
  const shB0 = shine.b0, shB1 = shine.b1, shB2 = shine.b2, shA1 = shine.a1, shA2 = shine.a2;
  const lpB0 = lp.b0, lpB1 = lp.b1, lpB2 = lp.b2, lpA1 = lp.a1, lpA2 = lp.a2;

  let lhp1 = 0, lhp2 = 0, lar1 = 0, lar2 = 0, ltp1 = 0, ltp2 = 0, lwm1 = 0, lwm2 = 0, lsh1 = 0, lsh2 = 0, llp1 = 0, llp2 = 0;
  let rhp1 = 0, rhp2 = 0, rar1 = 0, rar2 = 0, rtp1 = 0, rtp2 = 0, rwm1 = 0, rwm2 = 0, rsh1 = 0, rsh2 = 0, rlp1 = 0, rlp2 = 0;

  const acL = bufs.acL, acR = bufs.acR, outL = bufs.L, outR = bufs.R, revL = bufs.revL, revR = bufs.revR;
  const haasN = 420; // ~9.5ms neck/body stereo mic offset
  const haasRing = new Float32Array(haasN);
  let hIdx = 0;
  let tailLeft = 0;
  const w = stereoWiden ? 0.16 : 0.04;
  const useRev = revSend > 0;
  const len = bufs.len;

  for (let i = 0; i < len; ) {
    if (tailLeft <= 0 && (i & 63) === 0) {
      const end = Math.min(len, i + 64);
      let any = false;
      for (let j = i; j < end; j++) {
        if (acL[j] !== 0 || acR[j] !== 0) { any = true; break; }
      }
      if (!any) { i = end; continue; }
    }

    const inL = acL[i];
    const inR = acR[i];
    if (inL !== 0 || inR !== 0) tailLeft = 2048;
    else if (tailLeft > 0) tailLeft--;

    const xL = hpB0 * inL + lhp1; lhp1 = hpB1 * inL - hpA1 * xL + lhp2; lhp2 = hpB2 * inL - hpA2 * xL;
    const xR = hpB0 * inR + rhp1; rhp1 = hpB1 * inR - hpA1 * xR + rhp2; rhp2 = hpB2 * inR - hpA2 * xR;

    const aL = arB0 * xL + lar1; lar1 = arB1 * xL - arA1 * aL + lar2; lar2 = arB2 * xL - arA2 * aL;
    const tL = tpB0 * xL + ltp1; ltp1 = tpB1 * xL - tpA1 * tL + ltp2; ltp2 = tpB2 * xL - tpA2 * tL;
    const bL = xL * 0.80 + aL * 0.22 + tL * 0.16;
    const wL = wmB0 * bL + lwm1; lwm1 = wmB1 * bL - wmA1 * wL + lwm2; lwm2 = wmB2 * bL - wmA2 * wL;
    const sL = shB0 * wL + lsh1; lsh1 = shB1 * wL - shA1 * sL + lsh2; lsh2 = shB2 * wL - shA2 * sL;
    const yL = lpB0 * sL + llp1; llp1 = lpB1 * sL - lpA1 * yL + llp2; llp2 = lpB2 * sL - lpA2 * yL;

    const aR = arB0 * xR + rar1; rar1 = arB1 * xR - arA1 * aR + rar2; rar2 = arB2 * xR - arA2 * aR;
    const tR = tpB0 * xR + rtp1; rtp1 = tpB1 * xR - tpA1 * tR + rtp2; rtp2 = tpB2 * xR - tpA2 * tR;
    const bR = xR * 0.80 + aR * 0.22 + tR * 0.16;
    const wR = wmB0 * bR + rwm1; rwm1 = wmB1 * bR - wmA1 * wR + rwm2; rwm2 = wmB2 * bR - wmA2 * wR;
    const sR = shB0 * wR + rsh1; rsh1 = shB1 * wR - shA1 * sR + rsh2; rsh2 = shB2 * wR - shA2 * sR;
    const yR = lpB0 * sR + rlp1; rlp1 = lpB1 * sR - lpA1 * yR + rlp2; rlp2 = lpB2 * sR - lpA2 * yR;

    const delayed = haasRing[hIdx];
    haasRing[hIdx] = yL - yR;
    if (++hIdx >= haasN) hIdx = 0;

    const mL = yL * 0.92 + yR * 0.08 + delayed * w;
    const mR = yR * 0.92 + yL * 0.08 - delayed * w;
    outL[i] += mL;
    outR[i] += mR;
    if (useRev) {
      revL[i] += mL * revSend;
      revR[i] += mR * revSend;
    }
    i++;
  }
}

function processStringFormantBus(bufs, revSend = 0.48) {
  const hp = biquadCoeffs('highpass', 58, 0.707);
  const f1 = biquadCoeffs('peaking', 265, 1.9, 3.6);
  const f2 = biquadCoeffs('peaking', 520, 1.8, 2.2);
  const f3 = biquadCoeffs('peaking', 1080, 1.6, -2.6);
  const f4 = biquadCoeffs('peaking', 2600, 1.5, 4.2);
  const air = biquadCoeffs('highshelf', 4800, 0.707, 3.0);
  const lp = biquadCoeffs('lowpass', 9600, 0.707);

  const hpB0 = hp.b0, hpB1 = hp.b1, hpB2 = hp.b2, hpA1 = hp.a1, hpA2 = hp.a2;
  const f1B0 = f1.b0, f1B1 = f1.b1, f1B2 = f1.b2, f1A1 = f1.a1, f1A2 = f1.a2;
  const f2B0 = f2.b0, f2B1 = f2.b1, f2B2 = f2.b2, f2A1 = f2.a1, f2A2 = f2.a2;
  const f3B0 = f3.b0, f3B1 = f3.b1, f3B2 = f3.b2, f3A1 = f3.a1, f3A2 = f3.a2;
  const f4B0 = f4.b0, f4B1 = f4.b1, f4B2 = f4.b2, f4A1 = f4.a1, f4A2 = f4.a2;
  const arB0 = air.b0, arB1 = air.b1, arB2 = air.b2, arA1 = air.a1, arA2 = air.a2;
  const lpB0 = lp.b0, lpB1 = lp.b1, lpB2 = lp.b2, lpA1 = lp.a1, lpA2 = lp.a2;

  let lhp1 = 0, lhp2 = 0, lf11 = 0, lf12 = 0, lf21 = 0, lf22 = 0, lf31 = 0, lf32 = 0, lf41 = 0, lf42 = 0, lar1 = 0, lar2 = 0, llp1 = 0, llp2 = 0;
  let rhp1 = 0, rhp2 = 0, rf11 = 0, rf12 = 0, rf21 = 0, rf22 = 0, rf31 = 0, rf32 = 0, rf41 = 0, rf42 = 0, rar1 = 0, rar2 = 0, rlp1 = 0, rlp2 = 0;

  const strL = bufs.strL, strR = bufs.strR, outL = bufs.L, outR = bufs.R, revL = bufs.revL, revR = bufs.revR;
  const useRev = revSend > 0;
  const len = bufs.len;
  let tailLeft = 0;

  for (let i = 0; i < len; ) {
    if (tailLeft <= 0 && (i & 63) === 0) {
      const end = Math.min(len, i + 64);
      let any = false;
      for (let j = i; j < end; j++) {
        if (strL[j] !== 0 || strR[j] !== 0) { any = true; break; }
      }
      if (!any) { i = end; continue; }
    }

    const inL = strL[i];
    const inR = strR[i];
    if (inL !== 0 || inR !== 0) tailLeft = 2048;
    else if (tailLeft > 0) tailLeft--;

    let x = hpB0 * inL + lhp1; lhp1 = hpB1 * inL - hpA1 * x + lhp2; lhp2 = hpB2 * inL - hpA2 * x;
    let y = f1B0 * x + lf11; lf11 = f1B1 * x - f1A1 * y + lf12; lf12 = f1B2 * x - f1A2 * y; x = y;
    y = f2B0 * x + lf21; lf21 = f2B1 * x - f2A1 * y + lf22; lf22 = f2B2 * x - f2A2 * y; x = y;
    y = f3B0 * x + lf31; lf31 = f3B1 * x - f3A1 * y + lf32; lf32 = f3B2 * x - f3A2 * y; x = y;
    y = f4B0 * x + lf41; lf41 = f4B1 * x - f4A1 * y + lf42; lf42 = f4B2 * x - f4A2 * y; x = y;
    y = arB0 * x + lar1; lar1 = arB1 * x - arA1 * y + lar2; lar2 = arB2 * x - arA2 * y; x = y;
    const yL = lpB0 * x + llp1; llp1 = lpB1 * x - lpA1 * yL + llp2; llp2 = lpB2 * x - lpA2 * yL;

    x = hpB0 * inR + rhp1; rhp1 = hpB1 * inR - hpA1 * x + rhp2; rhp2 = hpB2 * inR - hpA2 * x;
    y = f1B0 * x + rf11; rf11 = f1B1 * x - f1A1 * y + rf12; rf12 = f1B2 * x - f1A2 * y; x = y;
    y = f2B0 * x + rf21; rf21 = f2B1 * x - f2A1 * y + rf22; rf22 = f2B2 * x - f2A2 * y; x = y;
    y = f3B0 * x + rf31; rf31 = f3B1 * x - f3A1 * y + rf32; rf32 = f3B2 * x - f3A2 * y; x = y;
    y = f4B0 * x + rf41; rf41 = f4B1 * x - f4A1 * y + rf42; rf42 = f4B2 * x - f4A2 * y; x = y;
    y = arB0 * x + rar1; rar1 = arB1 * x - arA1 * y + rar2; rar2 = arB2 * x - arA2 * y; x = y;
    const yR = lpB0 * x + rlp1; rlp1 = lpB1 * x - lpA1 * yR + rlp2; rlp2 = lpB2 * x - lpA2 * yR;

    outL[i] += yL;
    outR[i] += yR;
    if (useRev) {
      revL[i] += yL * revSend;
      revR[i] += yR * revSend;
    }
    i++;
  }
}

function applySidechainBus(bufs, duckDepth = 0.72, releaseSec = 0.22) {
  if (!bufs.scL) return;
  const n = bufs.len;
  const atkSamples = Math.max(1, Math.floor(0.004 * SR));
  const relSamples = Math.max(1, Math.floor(releaseSec * SR));
  const span = atkSamples + relSamples;
  const kicks = bufs.kickSamples;
  if (kicks.length > 1) kicks.sort((a, b) => a - b);

  // Precompute ducking curve once instead of calling Math.exp() per sample
  const envLut = new Float32Array(span);
  for (let d = 0; d < atkSamples; d++) {
    envLut[d] = 1 - duckDepth * (d / atkSamples);
  }
  const invRel = 1 / relSamples;
  for (let d = atkSamples; d < span; d++) {
    const u = (d - atkSamples) * invRel;
    envLut[d] = 1 - duckDepth * Math.exp(-u * 3.2) * (1 - u);
  }

  const scL = bufs.scL, scR = bufs.scR, outL = bufs.L, outR = bufs.R;
  let kHead = 0;
  for (let i = 0; i < n; i++) {
    const sL = scL[i];
    const sR = scR[i];
    if (sL === 0 && sR === 0) continue;
    while (kHead < kicks.length && i >= kicks[kHead] + span) kHead++;
    let g = 1.0;
    for (let k = kHead; k < kicks.length && kicks[k] <= i; k++) {
      const kg = envLut[i - kicks[k]];
      if (kg < g) g = kg;
    }
    outL[i] += sL * g;
    outR[i] += sR * g;
  }
}

// ============================================================================
// FILTERED PING-PONG DELAY, CROSS-FED STEREO HALL/ROOM REVERB & BS.1770 MASTERING
// ============================================================================
function applyStereoDelay(bufs, delaySec, feedback = 0.34) {
  if (!bufs.delL) return;
  const dL = Math.max(100, Math.floor(delaySec * SR));
  const dR = Math.max(100, Math.floor(delaySec * 0.75 * SR));
  const lineL = new Float32Array(dL);
  const lineR = new Float32Array(dR);
  let iL = 0, iR = 0;
  let lpL = 0, lpR = 0, hpL = 0, hpR = 0, pxL = 0, pxR = 0;

  for (let i = 0; i < bufs.len; i++) {
    const outL = lineL[iL];
    const outR = lineR[iR];
    hpL = 0.96 * (hpL + outL - pxL); pxL = outL;
    hpR = 0.96 * (hpR + outR - pxR); pxR = outR;
    lpL += 0.36 * (hpL - lpL);
    lpR += 0.36 * (hpR - lpR);
    lineL[iL] = bufs.delL[i] + lpR * feedback;
    lineR[iR] = bufs.delR[i] + lpL * feedback;
    bufs.L[i] += lpL;
    bufs.R[i] += lpR;
    if (++iL >= dL) iL = 0;
    if (++iR >= dR) iR = 0;
  }
}

function applyStereoReverb(bufs, roomSize = 0.80, damp = 0.34, wetGain = 0.38) {
  const combBase = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
  const apBase = [556, 441, 341, 225];
  const combsL = combBase.map((len) => ({ buf: new Float32Array(len), idx: 0, lp: 0 }));
  const combsR = combBase.map((len) => ({ buf: new Float32Array(len + 29), idx: 0, lp: 0 }));
  const apsL = apBase.map((len) => ({ buf: new Float32Array(len), idx: 0 }));
  const apsR = apBase.map((len) => ({ buf: new Float32Array(len + 23), idx: 0 }));

  // Asymmetric early reflections buffer for convincing stereo room localization
  const erMax = Math.floor(0.045 * SR);
  const erRingL = new Float32Array(erMax);
  const erRingR = new Float32Array(erMax);
  const t1 = Math.floor(0.007 * SR), t2 = Math.floor(0.013 * SR), t3 = Math.floor(0.021 * SR), t4 = Math.floor(0.031 * SR);
  let erIdx = 0;

  const hp = biquadCoeffs('highpass', 175, 0.707);
  const hpB0 = hp.b0, hpB1 = hp.b1, hpB2 = hp.b2, hpA1 = hp.a1, hpA2 = hp.a2;
  let lhp1 = 0, lhp2 = 0, rhp1 = 0, rhp2 = 0;
  const fb = clamp(roomSize, 0.40, 0.90);
  const d1 = clamp(damp, 0.12, 0.75);
  const d2 = 1 - d1;
  const revInL = bufs.revL, revInR = bufs.revR, outBufL = bufs.L, outBufR = bufs.R;

  for (let i = 0; i < bufs.len; i++) {
    const rL = revInL[i], rR = revInR[i];
    const inL = hpB0 * rL + lhp1; lhp1 = hpB1 * rL - hpA1 * inL + lhp2; lhp2 = hpB2 * rL - hpA2 * inL;
    const inR = hpB0 * rR + rhp1; rhp1 = hpB1 * rR - hpA1 * inR + rhp2; rhp2 = hpB2 * rR - hpA2 * inR;

    erRingL[erIdx] = inL;
    erRingR[erIdx] = inR;
    const p1 = erIdx - t1 < 0 ? erIdx - t1 + erMax : erIdx - t1;
    const p2 = erIdx - t2 < 0 ? erIdx - t2 + erMax : erIdx - t2;
    const p3 = erIdx - t3 < 0 ? erIdx - t3 + erMax : erIdx - t3;
    const p4 = erIdx - t4 < 0 ? erIdx - t4 + erMax : erIdx - t4;
    const earlyL = (erRingL[p1] * 0.42 + erRingR[p2] * 0.34 - erRingL[p3] * 0.25 + erRingR[p4] * 0.18) * 0.34;
    const earlyR = (erRingR[p1] * 0.42 + erRingL[p2] * 0.34 + erRingR[p3] * 0.25 - erRingL[p4] * 0.18) * 0.34;
    if (++erIdx >= erMax) erIdx = 0;

    // Cross-feed slightly so hard-panned dry elements create rich opposite-side stereo room reflections
    const xL = (inL * 0.78 + inR * 0.22) * 0.24;
    const xR = (inR * 0.78 + inL * 0.22) * 0.24;

    let sumL = 0, sumR = 0;
    for (let c = 0; c < 8; c++) {
      const cL = combsL[c];
      const yL = cL.buf[cL.idx];
      cL.lp = yL * d2 + cL.lp * d1;
      cL.buf[cL.idx] = xL + cL.lp * fb;
      if (++cL.idx >= cL.buf.length) cL.idx = 0;
      sumL += yL;

      const cR = combsR[c];
      const yR = cR.buf[cR.idx];
      cR.lp = yR * d2 + cR.lp * d1;
      cR.buf[cR.idx] = xR + cR.lp * fb;
      if (++cR.idx >= cR.buf.length) cR.idx = 0;
      sumR += yR;
    }

    let sigL = sumL, sigR = sumR;
    for (let a = 0; a < 4; a++) {
      const aL = apsL[a];
      const bL = aL.buf[aL.idx];
      const vL = sigL + bL * 0.5;
      aL.buf[aL.idx] = vL;
      sigL = bL - vL * 0.5;
      if (++aL.idx >= aL.buf.length) aL.idx = 0;

      const aR = apsR[a];
      const bR = aR.buf[aR.idx];
      const vR = sigR + bR * 0.5;
      aR.buf[aR.idx] = vR;
      sigR = bR - vR * 0.5;
      if (++aR.idx >= aR.buf.length) aR.idx = 0;
    }

    outBufL[i] += (sigL * wetGain) + earlyL;
    outBufR[i] += (sigR * wetGain) + earlyR;
  }
}

// Exact ITU-R BS.1770-4 K-weighting bilinear coefficients at SR (44.1 kHz default)
let _bs1770CachedSr = 0;
let _bs1770Coeffs = null;
function getBs1770Coeffs() {
  if (_bs1770Coeffs && _bs1770CachedSr === SR) return _bs1770Coeffs;
  const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
  const K = Math.tan((Math.PI * f0) / SR);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const a0_1 = 1 + K / Q + K * K;

  const f02 = 38.13547087602444, Q2 = 0.5003270373238773;
  const K2 = Math.tan((Math.PI * f02) / SR);
  const a0_2 = 1 + K2 / Q2 + K2 * K2;

  _bs1770CachedSr = SR;
  _bs1770Coeffs = {
    s1b0: (Vh + (Vb * K) / Q + K * K) / a0_1,
    s1b1: (2 * (K * K - Vh)) / a0_1,
    s1b2: (Vh - (Vb * K) / Q + K * K) / a0_1,
    s1a1: (2 * (K * K - 1)) / a0_1,
    s1a2: (1 - K / Q + K * K) / a0_1,
    s2b0: 1 / a0_2,
    s2b1: -2 / a0_2,
    s2b2: 1 / a0_2,
    s2a1: (2 * (K2 * K2 - 1)) / a0_2,
    s2a2: (1 - K2 / Q2 + K2 * K2) / a0_2,
  };
  return _bs1770Coeffs;
}

export function measureLufsBS1770(bufL, bufR, n, interleaved = null) {
  const c = getBs1770Coeffs();
  const s1b0 = c.s1b0, s1b1 = c.s1b1, s1b2 = c.s1b2, s1a1 = c.s1a1, s1a2 = c.s1a2;
  const s2b0 = c.s2b0, s2b1 = c.s2b1, s2b2 = c.s2b2, s2a1 = c.s2a1, s2a2 = c.s2a2;

  let l11 = 0, l12 = 0, l21 = 0, l22 = 0;
  let r11 = 0, r12 = 0, r21 = 0, r22 = 0;

  const hop = Math.floor(0.1 * SR);
  const numSub = Math.floor(n / hop);
  if (numSub < 4) return -24;

  const subPowers = new Float64Array(numSub);
  for (let b = 0; b < numSub; b++) {
    const start = b * hop;
    let sum = 0;
    if (interleaved) {
      const base = start * 2;
      for (let j = 0; j < hop; j++) {
        const xl = interleaved[base + j * 2];
        const xr = interleaved[base + j * 2 + 1];
        const y1l = s1b0 * xl + l11; l11 = s1b1 * xl - s1a1 * y1l + l12; l12 = s1b2 * xl - s1a2 * y1l;
        const yl = s2b0 * y1l + l21; l21 = s2b1 * y1l - s2a1 * yl + l22; l22 = s2b2 * y1l - s2a2 * yl;
        const y1r = s1b0 * xr + r11; r11 = s1b1 * xr - s1a1 * y1r + r12; r12 = s1b2 * xr - s1a2 * y1r;
        const yr = s2b0 * y1r + r21; r21 = s2b1 * y1r - s2a1 * yr + r22; r22 = s2b2 * y1r - s2a2 * yr;
        sum += yl * yl + yr * yr;
      }
    } else {
      for (let j = 0; j < hop; j++) {
        const xl = bufL[start + j];
        const xr = bufR[start + j];
        const y1l = s1b0 * xl + l11; l11 = s1b1 * xl - s1a1 * y1l + l12; l12 = s1b2 * xl - s1a2 * y1l;
        const yl = s2b0 * y1l + l21; l21 = s2b1 * y1l - s2a1 * yl + l22; l22 = s2b2 * y1l - s2a2 * yl;
        const y1r = s1b0 * xr + r11; r11 = s1b1 * xr - s1a1 * y1r + r12; r12 = s1b2 * xr - s1a2 * y1r;
        const yr = s2b0 * y1r + r21; r21 = s2b1 * y1r - s2a1 * yr + r22; r22 = s2b2 * y1r - s2a2 * yr;
        sum += yl * yl + yr * yr;
      }
    }
    subPowers[b] = sum / hop;
  }

  const blockPowers = [];
  let absSum = 0;
  for (let b = 0; b <= numSub - 4; b++) {
    const meanP = 0.25 * (subPowers[b] + subPowers[b + 1] + subPowers[b + 2] + subPowers[b + 3]);
    const lufs = -0.691 + 10 * Math.log10(meanP + 1e-12);
    if (lufs > -70) {
      blockPowers.push(meanP);
      absSum += meanP;
    }
  }

  if (blockPowers.length === 0) return -24;
  const relGate = -0.691 + 10 * Math.log10(absSum / blockPowers.length + 1e-12) - 10;
  let relSum = 0, relCount = 0;
  for (let i = 0; i < blockPowers.length; i++) {
    if (-0.691 + 10 * Math.log10(blockPowers[i] + 1e-12) > relGate) {
      relSum += blockPowers[i];
      relCount++;
    }
  }
  if (relCount === 0) return -24;
  return -0.691 + 10 * Math.log10(relSum / relCount + 1e-12);
}

function applyGainAndLimit(bufL, bufR, n, gain, interleaved, dqIdx, dqVal, lookSamples, cap, relCoeff) {
  const ceiling = 0.85;
  let head = 0, tail = 0;
  let limEnv = 1.0;
  const totalIter = n + lookSamples;
  for (let t = 0; t < totalIter; t++) {
    if (t < n) {
      const aL = bufL[t] < 0 ? -bufL[t] : bufL[t];
      const aR = bufR[t] < 0 ? -bufR[t] : bufR[t];
      const pk = (aL > aR ? aL : aR) * gain;
      const req = pk > ceiling ? ceiling / pk : 1.0;
      while (head !== tail) {
        const back = tail === 0 ? cap - 1 : tail - 1;
        if (dqVal[back] >= req) tail = back;
        else break;
      }
      dqIdx[tail] = t;
      dqVal[tail] = req;
      tail = tail + 1 === cap ? 0 : tail + 1;
    }

    const i = t - lookSamples;
    if (i >= 0) {
      while (head !== tail && dqIdx[head] < i) {
        head = head + 1 === cap ? 0 : head + 1;
      }
      const targetG = dqVal[head];
      if (targetG < limEnv) {
        limEnv += 0.35 * (targetG - limEnv);
      } else {
        limEnv = targetG + relCoeff * (limEnv - targetG);
      }
      const gTot = gain * limEnv;
      const outL = bufL[i] * gTot;
      const outR = bufR[i] * gTot;
      interleaved[i * 2]     = Math.abs(outL) > 0.87 ? Math.sign(outL) * (0.87 + 0.06 * fastTanh((Math.abs(outL) - 0.87) * 12)) : outL;
      interleaved[i * 2 + 1] = Math.abs(outR) > 0.87 ? Math.sign(outR) * (0.87 + 0.06 * fastTanh((Math.abs(outR) - 0.87) * 12)) : outR;
    }
  }
}

function masterAndInterleave(bufs, targetLufs = -14.0, tailSec = 2.4) {
  const n = bufs.len;
  if (n === 0) return new Float32Array(0);
  const fadeIn = Math.min(Math.floor(0.03 * SR), n);
  // Keep fade-out strictly inside the trailing tail so the final bar never loses level early
  const fadeOut = Math.min(Math.floor(Math.max(0.5, tailSec - 0.1) * SR), n);

  const dc = biquadCoeffs('highpass', 24, 0.707);
  const dcB0 = dc.b0, dcB1 = dc.b1, dcB2 = dc.b2, dcA1 = dc.a1, dcA2 = dc.a2;
  let dl1 = 0, dl2 = 0, dr1 = 0, dr2 = 0;
  const bufL = bufs.L, bufR = bufs.R;

  for (let i = 0; i < n; i++) {
    const rawL = Number.isFinite(bufL[i]) ? bufL[i] : 0;
    const rawR = Number.isFinite(bufR[i]) ? bufR[i] : 0;
    let l = dcB0 * rawL + dl1; dl1 = dcB1 * rawL - dcA1 * l + dl2; dl2 = dcB2 * rawL - dcA2 * l;
    let r = dcB0 * rawR + dr1; dr1 = dcB1 * rawR - dcA1 * r + dr2; dr2 = dcB2 * rawR - dcA2 * r;
    if (i < fadeIn) {
      const g = i / fadeIn;
      l *= g; r *= g;
    }
    if (i > n - fadeOut) {
      const u = (n - i) / fadeOut;
      const g = 0.5 - 0.5 * Math.cos(Math.PI * u);
      l *= g; r *= g;
    }
    bufL[i] = l;
    bufR[i] = r;
  }

  const lufs = measureLufsBS1770(bufL, bufR, n);
  let gain = clamp(Math.pow(10, (targetLufs - lufs) / 20), 0.25, 4.5);

  const lookSamples = Math.floor(0.003 * SR);
  const relCoeff = Math.exp(-1 / (0.065 * SR));
  const cap = lookSamples + 4;
  const dqIdx = new Int32Array(cap);
  const dqVal = new Float32Array(cap);
  const interleaved = new Float32Array(n * 2);

  // Two-pass loudness trim compensates for limiter attenuation on dynamic tracks
  for (let pass = 0; pass < 3; pass++) {
    applyGainAndLimit(bufL, bufR, n, gain, interleaved, dqIdx, dqVal, lookSamples, cap, relCoeff);
    const actualLufs = measureLufsBS1770(null, null, n, interleaved);
    const errDb = targetLufs - actualLufs;
    if (Math.abs(errDb) <= 0.12) break;
    gain = clamp(gain * Math.pow(10, (errDb * 1.1) / 20), 0.25, 6.0);
  }
  return interleaved;
}

// ============================================================================
// GENRE-SPECIFIC COMPOSER (Signature Rhythms, Chords, Voicings & Motifs)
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

function getBarHarmony(style, section, rootMidi, scaleName, barInSec, secLen) {
  const isBridge = section === 'bridge';
  const isChorus = section === 'chorus';
  const isVerse = section === 'verse';

  if (style === 'jazz') {
    const seq = isBridge
      ? [{ deg: 2, q: 'm9' }, { deg: 5, q: '13' }, { deg: 1, q: 'm9' }, { deg: 4, q: '13' }]
      : [{ deg: 1, q: 'm9' }, { deg: 4, q: '13' }, { deg: 0, q: 'maj9' }, { deg: 5, q: '7b9' }];
    const item = seq[barInSec % seq.length];
    const next = seq[(barInSec + 1) % seq.length];
    const cRoot = extScaleNote(rootMidi, 'major', item.deg, 0);
    const nRoot = extScaleNote(rootMidi, 'major', next.deg, 0);
    const isAltDom = item.q === '7b9';
    const isSecDom = item.q === '13' && item.deg === 5;
    return {
      deg: item.deg,
      cRoot,
      bassMidi: cRoot - 24,
      nextBassMidi: nRoot - 24,
      chordNotes: voiceLeadChord(buildQualityChord(cRoot, item.q), rootMidi + 6, 54, 77),
      isMinor: item.q.startsWith('m'),
      melScale: isAltDom ? 'harmonicMinor' : isSecDom ? 'mixolydian' : 'major',
      scaleRoot: isAltDom ? extScaleNote(rootMidi, 'major', 1, 0) : isSecDom ? cRoot : rootMidi,
    };
  }

  if (style === 'classical') {
    const seq = isBridge
      ? [{ deg: 3, q: 'min' }, { deg: 6, q: 'dim7', hm: true }, { deg: 2, q: 'maj' }, { deg: 4, q: '7', hm: true }]
      : isChorus
      ? [{ deg: 0, q: 'min' }, { deg: 2, q: 'maj' }, { deg: 5, q: 'maj' }, { deg: 4, q: '7', hm: true }]
      : [{ deg: 0, q: 'min' }, { deg: 3, q: 'min' }, { deg: 4, q: '7', hm: true }, { deg: 0, q: 'min' }];
    const item = seq[barInSec % seq.length];
    const next = seq[(barInSec + 1) % seq.length];
    const cRoot = extScaleNote(rootMidi, item.hm ? 'harmonicMinor' : 'minor', item.deg, 0);
    const nRoot = extScaleNote(rootMidi, next.hm ? 'harmonicMinor' : 'minor', next.deg, 0);
    return {
      deg: item.deg,
      cRoot,
      bassMidi: cRoot - 12,
      nextBassMidi: nRoot - 12,
      chordNotes: voiceLeadChord(buildQualityChord(cRoot, item.q), rootMidi + 8, 55, 76),
      isMinor: item.q === 'min' || item.q === 'm7b5' || item.q === 'dim7',
      melScale: item.hm ? 'harmonicMinor' : 'minor',
      scaleRoot: rootMidi,
    };
  }

  if (style === 'latin') {
    const seq = isBridge
      ? [{ deg: 3, q: 'min' }, { deg: 6, q: 'maj' }, { deg: 2, q: 'maj' }, { deg: 4, q: '7', hm: true }]
      : [{ deg: 0, q: 'min' }, { deg: 5, q: 'maj' }, { deg: 6, q: 'maj' }, { deg: 4, q: '7', hm: true }];
    const item = seq[barInSec % seq.length];
    const next = seq[(barInSec + 1) % seq.length];
    const cRoot = extScaleNote(rootMidi, item.hm ? 'harmonicMinor' : 'minor', item.deg, 0);
    const nRoot = extScaleNote(rootMidi, next.hm ? 'harmonicMinor' : 'minor', next.deg, 0);
    return {
      deg: item.deg,
      cRoot,
      bassMidi: cRoot - 12,
      nextBassMidi: nRoot - 12,
      chordNotes: voiceLeadChord(buildQualityChord(cRoot, item.q), rootMidi + 12, 56, 76),
      isMinor: item.q === 'min',
      melScale: item.hm ? 'harmonicMinor' : 'minor',
      scaleRoot: rootMidi,
    };
  }

  if (style === 'house') {
    const seq = isBridge
      ? [{ deg: 3, q: 'm9' }, { deg: 4, q: 'm7' }, { deg: 5, q: 'maj7' }, { deg: 4, q: 'm7' }]
      : [{ deg: 0, q: 'm9' }, { deg: 5, q: 'maj7' }, { deg: 3, q: 'm9' }, { deg: 4, q: 'm7' }];
    const item = seq[barInSec % seq.length];
    const next = seq[(barInSec + 1) % seq.length];
    const cRoot = extScaleNote(rootMidi, 'minor', item.deg, 0);
    const nRoot = extScaleNote(rootMidi, 'minor', next.deg, 0);
    return {
      deg: item.deg,
      cRoot,
      bassMidi: cRoot - 24,
      nextBassMidi: nRoot - 24,
      chordNotes: voiceLeadChord(buildQualityChord(cRoot, item.q), rootMidi + 5, 53, 77),
      isMinor: true,
      melScale: 'pentMinor',
      scaleRoot: rootMidi,
    };
  }

  const prog =
    style === 'pop'     ? (isBridge ? [5, 3, 0, 4] : [0, 4, 5, 3]) :
    style === 'rock'    ? (isBridge ? [3, 0, 5, 4] : isChorus ? [0, 5, 2, 6] : [0, 0, 5, 6]) :
    style === 'country' ? (isBridge ? [3, 0, 1, 4] : isChorus ? [0, 4, 5, 3] : [0, 3, 0, 4]) :
    style === 'folk'    ? (isBridge ? [5, 3, 0, 4] : [0, 4, 5, 3]) :
    style === 'edm'     ? (isBridge ? [3, 5, 6, 4] : [0, 5, 2, 6]) :
    style === 'metal'   ? (isBridge ? [3, 5, 6, 4] : isChorus ? [0, 5, 6, 1] : [0, 1, 0, 6]) :
                          [0, 5, 3, 4];

  const deg = prog[barInSec % prog.length];
  const nextDeg = prog[(barInSec + 1) % prog.length];
  const isGuitarHeavy = style === 'rock' || style === 'metal';
  let chordRoot = extScaleNote(rootMidi, scaleName, deg, 0);
  if (isGuitarHeavy) {
    const guitarFloor = style === 'metal' ? 38 : 40; // D2..B2 fat riff register
    while (chordRoot > guitarFloor + 9) chordRoot -= 12;
    while (chordRoot < guitarFloor) chordRoot += 12;
  }
  const minorDegs =
    scaleName === 'major'    ? (deg === 1 || deg === 2 || deg === 5) :
    scaleName === 'phrygian' ? (deg === 0 || deg === 3 || deg === 4 || deg === 6) :
                               (deg === 0 || deg === 3 || deg === 4);

  const cNotes = isGuitarHeavy
    ? buildQualityChord(chordRoot, 'dyad')
    : voiceLeadChord(buildChord(rootMidi, scaleName, deg, 'triad', 0), rootMidi + 7, 52, 74);

  let nextChordRoot = extScaleNote(rootMidi, scaleName, nextDeg, 0);
  if (isGuitarHeavy) {
    const guitarFloor = style === 'metal' ? 38 : 40;
    while (nextChordRoot > guitarFloor + 9) nextChordRoot -= 12;
    while (nextChordRoot < guitarFloor) nextChordRoot += 12;
  }
  // Drop Rock/Metal bass ONE FULL OCTAVE below guitar root (D1..B1, 36-62 Hz fundamental weight!)
  let bassM = isGuitarHeavy ? chordRoot - 12 : extScaleNote(rootMidi, scaleName, deg, rootMidi >= 54 ? -2 : -1);
  let nextBassM = isGuitarHeavy ? nextChordRoot - 12 : extScaleNote(rootMidi, scaleName, nextDeg, rootMidi >= 54 ? -2 : -1);

  return {
    deg,
    nextDeg,
    cRoot: chordRoot,
    bassMidi: bassM,
    nextBassMidi: nextBassM,
    chordNotes: cNotes,
    isMinor: minorDegs,
    melScale:
      style === 'country' || style === 'folk' ? 'pentMajor' :
      style === 'rock' ? 'pentMinor' :
      style === 'metal' ? 'phrygian' :
      scaleName,
    scaleRoot: rootMidi,
  };
}

function buildSectionMelodyEvents(rand, style, track, section, melLow, melHigh) {
  const cycleBars = 4;
  const stepsTotal = cycleBars * 16;
  const events = [];
  const isChorus = section === 'chorus';

  const pickNearestChordTone = (chordNotes, prevMidi, preferUp = 0) => {
    const candidates = [];
    for (const cn of chordNotes) {
      for (let oct = -24; oct <= 24; oct += 12) {
        const m = cn + oct;
        if (m >= melLow && m <= melHigh) candidates.push(m);
      }
    }
    if (candidates.length === 0) return clamp(prevMidi, melLow, melHigh);
    candidates.sort((a, b) => Math.abs(a - (prevMidi + preferUp)) - Math.abs(b - (prevMidi + preferUp)));
    const pool = candidates.slice(0, Math.min(2, candidates.length));
    return pool[Math.floor(rand() * pool.length)];
  };

  const stepScaleMidi = (prevMidi, scaleName, deltaSteps, scaleRoot = track.root) => {
    const sc = EXT_SCALES[scaleName] || EXT_SCALES.minor;
    let bestOct = 0, bestIdx = 0, bestDiff = 999;
    for (let oct = -2; oct <= 4; oct++) {
      for (let idx = 0; idx < sc.length; idx++) {
        const m = scaleRoot + oct * 12 + sc[idx];
        const diff = Math.abs(m - prevMidi);
        if (diff < bestDiff) { bestDiff = diff; bestOct = oct; bestIdx = idx; }
      }
    }
    let target = extScaleNote(scaleRoot, scaleName, bestOct * sc.length + bestIdx + deltaSteps, 0);
    // Keep wrapped strictly inside range by octave so notes NEVER clamp out of scale!
    while (target < melLow) target += 12;
    while (target > melHigh) target -= 12;
    if (target < melLow || target > melHigh) {
      return clamp(prevMidi, melLow, melHigh);
    }
    return target;
  };

  const hasAvoidClash = (midi, chordNotes) => {
    const pc = ((midi % 12) + 12) % 12;
    const chordPCs = new Set(chordNotes.map((cn) => ((cn % 12) + 12) % 12));
    if (chordPCs.has(pc)) return false;
    for (const cpc of chordPCs) {
      const d = (pc - cpc + 12) % 12;
      if (d === 1 || d === 11) return true;
    }
    return false;
  };

  const resolveConsonantNote = (midi, harm, preferUp = 0) => {
    const sRoot = harm.scaleRoot || track.root;
    let candidate = stepScaleMidi(midi, harm.melScale, 0, sRoot);
    if (!hasAvoidClash(candidate, harm.chordNotes)) return candidate;
    const up = stepScaleMidi(candidate, harm.melScale, 1, sRoot);
    if (!hasAvoidClash(up, harm.chordNotes)) return up;
    const down = stepScaleMidi(candidate, harm.melScale, -1, sRoot);
    if (!hasAvoidClash(down, harm.chordNotes)) return down;
    return pickNearestChordTone(harm.chordNotes, candidate, preferUp);
  };

  // Idiomatic rhythmic templates per genre (2-bar or 1-bar motif cells repeated A-A-A-B!)
  const templates = {
    pop:       isChorus ? [0, 3, 6, 8, 10, 12, 14] : [0, 4, 6, 8, 12, 14],
    edm:       isChorus ? [0, 3, 6, 10, 12, 14] : [0, 4, 8, 12],
    house:     [0, 6, 10, 14],
    rock:      isChorus ? [0, 3, 6, 8, 10, 14] : [0, 4, 8, 12, 14],
    metal:     isChorus ? [0, 2, 4, 6, 8, 10, 12, 14] : [0, 4, 6, 8, 12],
    country:   isChorus ? [0, 2, 4, 6, 8, 12, 14] : [0, 4, 6, 8, 12],
    latin:     isChorus ? [0, 3, 6, 8, 10, 14] : [0, 3, 6, 10, 12],
    jazz:      isChorus ? [0, 4, 6, 10, 14] : [2, 6, 8, 12],
    classical: isChorus ? [0, 2, 4, 6, 8, 10, 12, 14] : [0, 4, 6, 8, 10, 12],
    folk:      isChorus ? [0, 2, 4, 6, 8, 10, 12, 14] : [0, 2, 4, 8, 10, 12],
  };

  // Build memorable 2-bar melodic contour motif and vary its cadence in bars 3-4
  let motifA = [];
  let curMidi = Math.round((melLow + melHigh) * (isChorus ? 0.56 : 0.44));
  const pat = templates[style] || [0, 6, 8, 12];

  for (let b = 0; b < 2; b++) {
    const harm = getBarHarmony(style, section, track.root, track.scale, b, 4);
    const sRoot = harm.scaleRoot || track.root;
    for (let pi = 0; pi < pat.length; pi++) {
      const s = pat[pi];
      if (style === 'latin' && isChorus && b === 1 && s > 10) continue; // Salsa brass call-and-response breath
      if (style === 'jazz' && b === 1 && s > 10) continue; // Horn breath between 2-bar phrases
      if (b === 1 && s > 12 && rand() < 0.45) continue;
      if (pi === 0 || s === 8) {
        const up = b === 0 && pi === 0 ? 0 : (rand() < 0.65 ? 2 : -1);
        curMidi = pickNearestChordTone(harm.chordNotes, curMidi, up);
      } else {
        const step = (rand() < 0.80 ? 1 : 2) * (rand() < 0.55 ? 1 : -1);
        curMidi = resolveConsonantNote(stepScaleMidi(curMidi, harm.melScale, step, sRoot), harm);
      }
      motifA.push({ barOffset: b, stepInBar: s, offsetMidi: curMidi });
    }
  }

  for (let b = 0; b < cycleBars; b++) {
    const harm = getBarHarmony(style, section, track.root, track.scale, b, 4);
    const sRoot = harm.scaleRoot || track.root;
    const isPhraseEndBar = b === cycleBars - 1;
    const srcBar = b % 2;

    for (const mItem of motifA) {
      if (mItem.barOffset !== srcBar) continue;
      const s = mItem.stepInBar;
      if (isPhraseEndBar && s > 8) continue;

      const globalStep = b * 16 + s;
      // Transpose/snap motif onto current bar's chord & scale while keeping memorable interval contour
      let noteMidi = mItem.offsetMidi;
      if (s === 0 || s === 8 || isPhraseEndBar) {
        noteMidi = pickNearestChordTone(harm.chordNotes, noteMidi, b >= 2 && isChorus ? 2 : 0);
      } else {
        noteMidi = resolveConsonantNote(noteMidi, harm);
      }
      if (isChorus && b >= 2 && b < cycleBars - 1 && style !== 'jazz' && style !== 'classical' && rand() < 0.30) {
        noteMidi = resolveConsonantNote(stepScaleMidi(noteMidi, harm.melScale, 1, sRoot), harm, 1);
      }

      const prevEvt = events[events.length - 1];
      const prevMidi = prevEvt ? prevEvt.midi : 0;
      const isDown = s === 0 || s === 8;
      const doBend =
        (style === 'country' && (s === 8 || (!isDown && rand() < 0.30)) && rand() < 0.45) ? 2 :
        ((style === 'rock' || style === 'metal') && (s === 0 || s === 8) && rand() < 0.42) ? 2 : 0;

      const isOrn = style === 'folk' && isDown && rand() < 0.35;
      events.push({
        step: globalStep,
        midi: noteMidi,
        bendSemis: doBend,
        glideFrom: (style === 'edm' || style === 'jazz') && prevEvt && (globalStep - prevEvt.step) <= 4 && Math.abs(noteMidi - prevMidi) <= 4 ? prevMidi : 0,
        vel: s === 0 ? 1.0 : s === 8 ? 0.92 : 0.80 + rand() * 0.14,
        ornament: isOrn,
        ornMidi: isOrn ? stepScaleMidi(noteMidi, harm.melScale, 1, sRoot) : 0,
      });
    }
  }

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const nextStep = i + 1 < events.length ? events[i + 1].step : stepsTotal;
    const gapSteps = Math.max(1, nextStep - ev.step);
    const maxHold =
      style === 'classical' ? 16 :
      style === 'metal' || style === 'rock' ? 7 :
      style === 'jazz' ? 10 : 12;
    const holdRatio =
      (style === 'classical' || style === 'folk') ? 0.94 :
      (style === 'metal' || style === 'rock') ? 0.65 : 0.84;
    ev.durSteps = clamp(gapSteps * holdRatio, 0.90, maxHold);
  }
  return { cycleBars, events };
}

export function synthesizeTrack(track, trackIdx, seed = 1337) {
  const baseSeed = Number.isFinite(seed) ? (seed >>> 0) : 1337;
  const trackSeed = hashTrackSeed(baseSeed, trackIdx);
  const rand = mulberry32(trackSeed);
  const randGtrR = mulberry32(hashTrackSeed(baseSeed, trackIdx + 997));
  const secMap = getSectionLayout(track.bars);
  const totalBars = secMap.length;
  const beatSec = 60 / track.bpm;
  const stepSec = beatSec / 4;
  const tailSec = track.style === 'classical' ? 3.2 : 2.4;
  const totalSec = totalBars * 4 * beatSec + tailSec;
  const st = track.style;
  const bufs = createTrackBuffers(Math.ceil(totalSec * SR), {
    gtr: st === 'rock' || st === 'metal',
    ac: st === 'country' || st === 'folk' || st === 'latin' || st === 'pop' || st === 'rock',
    str: st === 'classical' || st === 'country',
    sc: st === 'edm' || st === 'house' || st === 'pop',
    del: st !== 'classical',
  });
  const isAcoustic = st === 'rock' || st === 'country' || st === 'latin' || st === 'jazz' || st === 'classical' || st === 'folk' || st === 'metal';

  const stepTime = (bar, step, jitterMs = 0) => {
    let offset = 0;
    if (st === 'jazz' && step % 4 === 2) {
      offset = stepSec * 2 * 0.33; // Classic triplet swing (2/3 beat)
    } else if (st === 'house' && step % 2 === 1) {
      offset = stepSec * 0.14;
    } else if ((st === 'country' || st === 'folk') && step % 2 === 1) {
      offset = stepSec * 0.06;
    }
    const jitter = jitterMs > 0 ? ((rand() * 2 - 1) * jitterMs * 0.001) : 0;
    return Math.max(0, ((bar * 16 + step) * stepSec + offset + jitter) * SR);
  };

  const melRange =
    st === 'classical' ? [67, 84] :
    st === 'folk'      ? [64, 79] :
    st === 'jazz'      ? [58, 75] :
    st === 'metal'     ? [55, 74] :
    st === 'rock'      ? [55, 74] :
    st === 'country'   ? [55, 72] :
    st === 'latin'     ? [62, 79] :
    st === 'edm'       ? [63, 80] :
                         [64, 81];

  const melodyVerse  = buildSectionMelodyEvents(rand, st, track, 'verse', melRange[0], melRange[1]);
  const melodyChorus = buildSectionMelodyEvents(rand, st, track, 'chorus', melRange[0], melRange[1]);
  const melodyBridge = buildSectionMelodyEvents(rand, st, track, 'bridge', melRange[0], melRange[1]);

  const diatonicNear = (targetMidi, scaleName, degOffset) => {
    const sc = EXT_SCALES[scaleName] || EXT_SCALES.minor;
    let best = targetMidi, bestDiff = 999;
    for (let oct = -3; oct <= 2; oct++) {
      for (let i = 0; i < sc.length; i++) {
        const m = track.root + oct * 12 + sc[i];
        const d = Math.abs(m - targetMidi);
        if (d < bestDiff) { bestDiff = d; best = extScaleNote(track.root, scaleName, oct * sc.length + i + degOffset, 0); }
      }
    }
    return best;
  };

  for (let b = 0; b < totalBars; b++) {
    const { section, barInSec, secLen } = secMap[b];
    const harm = getBarHarmony(st, section, track.root, track.scale, barInSec, secLen);
    const { deg, nextDeg = deg, bassMidi, nextBassMidi, chordNotes, isMinor, cRoot } = harm;

    const isIntro  = section === 'intro';
    const isVerse  = section === 'verse';
    const isChorus = section === 'chorus';
    const isBridge = section === 'bridge';
    const isOutro  = section === 'outro';
    const isFill   = barInSec === secLen - 1 && !isOutro;

    const energy = isChorus ? 1.0 : isVerse ? 0.80 : isBridge ? 0.76 : isIntro ? 0.58 : 0.48;

    // EDM / Pop transition riser before drop (EDM ends cleanly at beat 4 silence s=12!)
    if ((st === 'edm' || st === 'pop') && isBridge && barInSec === secLen - 2) {
      addRiser(bufs, stepTime(b, 0), beatSec * (st === 'edm' ? 7.0 : 7.8), st === 'edm' ? 0.28 : 0.14, rand, 0.24);
    }

    // 1. DRUMS & PERCUSSION
    const drumsActive =
      st === 'classical' ? false :
      st === 'folk'      ? (isChorus || isBridge || (isVerse && barInSec >= 1) || (isIntro && barInSec >= 2)) :
      isIntro            ? (barInSec >= 1 || st === 'house' || st === 'latin') :
      isOutro            ? (barInSec < Math.ceil(secLen / 2)) :
      true;

    if (drumsActive) {
      const jit = isAcoustic ? 2.4 : 0;
      for (let s = 0; s < 16; s++) {
        const t = stepTime(b, s, jit);

        if (st === 'pop') {
          if (isChorus) {
            if (s % 4 === 0 || (s === 14 && b % 2 === 1)) addKick(bufs, t, 0.82 * energy, 'edm', true, rand);
            if (s === 4 || s === 12) {
              addSnare(bufs, t, 0.54 * energy, rand, 'acoustic', 0.24, -0.06);
              addSnare(bufs, t, 0.42 * energy, rand, 'clap', 0.28, 0.08);
              addCymbal(bufs, t, 0.20 * energy, 'tambourine', rand, 0.36, 0.18);
            }
            if (s === 6) {
              addCymbal(bufs, t, 0.18 * energy, 'hatOpen', rand, -0.34, 0.12, stepSec * 0.92);
            } else if (s !== 7) {
              addCymbal(bufs, t, (s % 4 === 2 ? 0.16 : s % 2 === 0 ? 0.13 : 0.08) * energy, 'hatClosed', rand, -0.34, 0.10);
            }
            if (s === 0 && barInSec === 0) addCymbal(bufs, t, 0.38, 'crash', rand, -0.45, 0.28);
          } else {
            const driveVerse = (isVerse && barInSec >= 4) || (isBridge && barInSec >= secLen - 2);
            const kHit = driveVerse ? (s % 4 === 0 || (s === 10 && b % 2 === 1)) : (s === 0 || s === 6 || s === 8 || (s === 10 && b % 2 === 1));
            if (kHit) addKick(bufs, t, 0.76 * energy, 'acoustic', true, rand);
            if (s === 4 || s === 12) {
              addSnare(bufs, t, 0.36 * energy, rand, 'snap', 0.24, 0.16);
              if (driveVerse || isBridge) addSnare(bufs, t, 0.44 * energy, rand, 'acoustic', 0.22, -0.06);
            }
            if (s % 2 === 0 || (driveVerse && s % 4 === 3)) {
              addCymbal(bufs, t, (s % 4 === 2 ? 0.15 : s % 2 === 0 ? 0.10 : 0.06) * energy, s % 2 === 1 ? 'shaker' : 'hatClosed', rand, -0.34, 0.10);
            }
          }
          if (isFill && (s === 12 || s === 14 || s === 15)) addTom(bufs, t, 0.38 * energy, 150 - (s - 12) * 14, -0.3 + (s - 12) * 0.25);

        } else if (st === 'rock') {
          if (isBridge && barInSec < secLen - 2) {
            if (s === 0 || s === 6 || s === 8 || s === 10) addKick(bufs, t, 0.80 * energy, 'acoustic', false, rand);
            if (s === 4 || s === 12) addSnare(bufs, t, 0.82 * energy, rand, 'acoustic', 0.26);
            if (s % 2 === 0) addCymbal(bufs, t, (s % 4 === 0 ? 0.22 : 0.14) * energy, 'jazzRide', rand, 0.36, 0.16);
          } else {
            if (s === 0 || s === 6 || s === 8 || s === 10) addKick(bufs, t, 0.92 * energy, 'acoustic', false, rand);
            if (s === 4 || s === 12) addSnare(bufs, t, 0.94 * energy, rand, 'acoustic', 0.28);
            if ((s === 11 || s === 15) && !isFill && rand() < 0.45) addSnare(bufs, t, 0.28 * energy, rand, 'acoustic', 0.16);
            if (isFill && s >= 12) {
              addTom(bufs, t, 0.62 * energy, 175 - (s - 12) * 22, -0.45 + (s - 12) * 0.3);
            } else if (s % 2 === 0) {
              const cSt = isChorus ? (s % 4 === 2 ? 'hatOpen' : 'hatClosed') : (s === 14 ? 'hatOpen' : 'hatClosed');
              const cAmp = isChorus ? (s % 4 === 0 ? 0.20 : 0.16) : (s % 4 === 0 ? 0.20 : 0.14);
              addCymbal(bufs, t, cAmp * energy, cSt, rand, 0.34, 0.14, cSt === 'hatOpen' ? stepSec * 1.45 : null);
            }
            if (s === 0 && (barInSec === 0 || (isChorus && barInSec % 4 === 0))) {
              addCymbal(bufs, t, 0.46, 'crash', rand, -0.48, 0.28);
            }
          }

        } else if (st === 'country') {
          if (s === 0 || s === 8 || (s === 14 && b % 2 === 1)) addKick(bufs, t, (s === 14 ? 0.38 : 0.62) * energy, 'acoustic', false, rand);
          if (s === 4 || s === 12) {
            addSnare(bufs, t, (isChorus ? 0.64 : 0.48) * energy, rand, isChorus ? 'country' : 'rim', 0.18, 0.08);
            if (!isChorus) addSnare(bufs, t, 0.26 * energy, rand, 'country', 0.14, -0.08);
            if (isChorus) addCymbal(bufs, t, 0.18 * energy, 'tambourine', rand, 0.36, 0.16);
          }
          // Classic 16th-note Country train-beat brush shuffle!
          const brushAmp = (s % 4 === 2 ? 0.30 : s % 2 === 0 ? 0.19 : 0.11) * energy;
          addSnare(bufs, t, brushAmp, rand, 'brush', 0.10, -0.24);
          if (s % 4 === 2) addCymbal(bufs, t, 0.18 * energy, 'shaker', rand, 0.30, 0.12);
          if (isFill && (s === 13 || s === 14 || s === 15)) addTom(bufs, t, 0.38 * energy, 145 - (s - 13) * 18, 0.25);

        } else if (st === 'latin') {
          // 1-bar 3-2 Son Clave so it swings briskly at 110 BPM (never half-speed!)
          const isClaveHit = s === 0 || s === 3 || s === 6 || s === 10 || s === 12;
          if (isClaveHit) addSnare(bufs, t, 0.50 * energy, rand, 'clave', 0.18, -0.36);

          if (s === 0 || s === 6 || s === 8 || (s === 14 && !isIntro)) addKick(bufs, t, (s % 4 === 0 ? 0.70 : 0.48) * energy, 'bodhran', false, rand);
          if (s === 4 || s === 12) addSnare(bufs, t, (s === 4 ? 0.60 : 0.46) * energy, rand, 'congaSlap', 0.20, -0.44);
          if (s === 6 || s === 14) addSnare(bufs, t, 0.52 * energy, rand, 'congaOpen', 0.20, -0.34);
          if (s === 2 || s === 7 || s === 10 || s === 15) addSnare(bufs, t, (s % 2 === 0 ? 0.38 : 0.28) * energy, rand, 'bongo', 0.18, 0.44);

          addCymbal(bufs, t, (s % 2 === 0 ? 0.16 : 0.09) * energy, 'shaker', rand, 0.52, 0.10);
          if (isChorus && s % 2 === 0) {
            addCymbal(bufs, t, (s % 4 === 0 ? 0.22 : 0.13) * energy, 'cowbell', rand, 0.36, 0.14);
          }

        } else if (st === 'edm') {
          const isDropSilence = isBridge && barInSec === secLen - 1 && s >= 12;
          if (!isDropSilence) {
            if (!isBridge) {
              if (s % 4 === 0) addKick(bufs, t, 0.88 * energy, 'edm', true, rand);
              if (s === 4 || s === 12) {
                addSnare(bufs, t, 0.66 * energy, rand, 'clap', 0.30, 0.05);
                addSnare(bufs, t, 0.42 * energy, rand, 'acoustic', 0.20);
              }
              if (s % 4 === 2) addCymbal(bufs, t, 0.22 * energy, 'hatOpen', rand, 0.36, 0.14, stepSec * 1.7);
              else if (isChorus || s % 2 === 0) addCymbal(bufs, t, (s % 2 === 0 ? 0.12 : 0.07) * energy, 'shaker', rand, -0.36, 0.08);
            } else {
              // Keep Bridge moving: pulse hats + rising claps/snares into drop!
              if (barInSec < secLen - 4) {
                if (s === 4 || s === 12) addSnare(bufs, t, 0.42 * energy, rand, 'clap', 0.28, 0.08);
                if (s % 2 === 0) addCymbal(bufs, t, (s % 4 === 2 ? 0.14 : 0.09) * energy, 'shaker', rand, -0.32, 0.10);
              } else {
                const stepDiv = barInSec >= secLen - 2 ? 1 : 2;
                if (s % stepDiv === 0) {
                  const buildProg = (barInSec - (secLen - 4)) / 4 + s / 64;
                  addSnare(bufs, t, 0.28 + 0.50 * buildProg, rand, 'acoustic', 0.22);
                }
              }
            }
            if (s === 0 && barInSec === 0 && isChorus) {
              addCymbal(bufs, t, 0.44, 'crash', rand, -0.42, 0.28);
              addCymbal(bufs, t, 0.44, 'crash', rand, 0.42, 0.28);
            }
          }

        } else if (st === 'house') {
          if (s % 4 === 0) addKick(bufs, t, 0.84 * energy, 'house909', true, rand);
          if (s === 4 || s === 12 || (s === 15 && b % 4 === 3)) {
            addSnare(bufs, t, (s === 15 ? 0.34 : 0.64) * energy, rand, 'clap', 0.28, 0.08);
          }
          if (s % 4 === 2) {
            addCymbal(bufs, t, 0.24 * energy, 'hatOpen', rand, 0.38, 0.14, stepSec * 1.75);
          } else {
            addCymbal(bufs, t, (s % 2 === 0 ? 0.10 : 0.08) * energy, s % 2 === 1 ? 'shaker' : 'hatClosed', rand, -0.38, 0.10);
          }
          if (isChorus && (s === 6 || s === 10)) addSnare(bufs, t, 0.22 * energy, rand, 'congaOpen', 0.22, -0.45);
          if (s === 0 && barInSec === 0 && isChorus) addCymbal(bufs, t, 0.36, 'crash', rand, -0.38, 0.28);

        } else if (st === 'metal') {
          if (isChorus) {
            // Blistering 16th-note double-kick in Metal Chorus!
            addKick(bufs, t, (s % 2 === 0 ? 0.86 : 0.60) * energy, 'metal', false, rand);
            if (s === 4 || s === 12) addSnare(bufs, t, 0.92 * energy, rand, 'metal', 0.26);
            if (isFill && s >= 12) {
              addTom(bufs, t, 0.64 * energy, 165 - (s - 12) * 24, -0.45 + (s - 12) * 0.3);
            } else if (s % 2 === 0) {
              const cym = (s === 0 || s === 8) ? 'crash' : 'hatOpen';
              addCymbal(bufs, t, (cym === 'crash' ? 0.34 : 0.20) * energy, cym, rand, s === 0 ? -0.44 : 0.44, 0.20, cym === 'crash' ? null : stepSec * 1.6);
            }
          } else {
            // Relentless thrash gallop across Verse and Bridge (no half-time slowdowns!)
            const kickHit = s === 0 || s === 2 || s === 3 || s === 6 || s === 8 || s === 10 || s === 11 || s === 14;
            if (kickHit) addKick(bufs, t, (s % 4 === 0 ? 0.88 : 0.68) * energy, 'metal', false, rand);
            if (s === 4 || s === 12) addSnare(bufs, t, 0.90 * energy, rand, 'metal', 0.26);
            if (isFill && s >= 12) {
              addTom(bufs, t, 0.64 * energy, 165 - (s - 12) * 24, -0.45 + (s - 12) * 0.3);
            } else if (s % 2 === 0) {
              const cym = (s === 0 && barInSec % 2 === 0) ? 'crash' : (s % 4 === 0 ? 'hatOpen' : 'hatClosed');
              addCymbal(bufs, t, (cym === 'crash' ? 0.34 : s % 4 === 0 ? 0.22 : 0.14) * energy, cym, rand, s === 0 ? -0.44 : 0.44, 0.20, cym === 'hatOpen' ? stepSec * 1.6 : null);
            }
          }

        } else if (st === 'jazz') {
          if (s === 0 || s === 4 || s === 6 || s === 8 || s === 12 || s === 14) {
            addCymbal(bufs, t, (s % 4 === 0 ? 0.42 : 0.29) * energy, 'jazzRide', rand, 0.42, 0.22);
          }
          if (s === 4 || s === 12) addCymbal(bufs, t, 0.25 * energy, 'hatFoot', rand, -0.38, 0.12);
          if (s === 0 || (s === 8 && b % 2 === 1)) addKick(bufs, t, 0.38 * energy, 'jazz', false, rand);
          if (s === 4 || s === 12 || ((s === 6 || s === 10 || s === 14 || (isFill && s >= 12)) && rand() < 0.62)) {
            addSnare(bufs, t, (s === 4 || s === 12 ? 0.24 : 0.28) * energy, rand, 'brush', 0.22, -0.26);
          }

        } else if (st === 'folk') {
          if (s === 0 || s === 6 || s === 8) addKick(bufs, t, (s === 6 ? 0.34 : 0.46) * energy, 'bodhran', false, rand);
          if (s === 4 || s === 12) {
            addSnare(bufs, t, 0.36 * energy, rand, 'brush', 0.16, -0.18);
            if (isChorus) addCymbal(bufs, t, 0.18 * energy, 'tambourine', rand, 0.34, 0.16);
          }
          addCymbal(bufs, t, (s % 4 === 2 ? 0.18 : s % 2 === 0 ? 0.13 : 0.07) * energy, 'shaker', rand, 0.32, 0.12);
        }
      }
    }

    // 2. BASSLINES
    const bassActive = !isIntro || barInSec >= 1 || st === 'classical' || st === 'jazz' || st === 'latin';
    if (bassActive) {
      if (st === 'jazz') {
        const isAltDom = harm.scaleRoot && harm.scaleRoot !== track.root;
        const walk = isAltDom
          ? [bassMidi, bassMidi + 4, bassMidi + 7, bassMidi + 10]
          : b % 2 === 0
          ? [bassMidi, extScaleNote(track.root, 'major', deg + 2, -2), extScaleNote(track.root, 'major', deg + 4, -2), nextBassMidi - 1]
          : [bassMidi, extScaleNote(track.root, 'major', deg + 4, -2), extScaleNote(track.root, 'major', deg + 1, -2), nextBassMidi + 1];
        for (let q = 0; q < 4; q++) {
          const prevF = q > 0 ? midiToFreq(walk[q - 1]) : 0;
          addBass(bufs, stepTime(b, q * 4, 2.2), beatSec * 0.94, midiToFreq(walk[q]), 0.46 * energy, 'upright', rand, q === 3 ? prevF : 0);
        }
      } else if (st === 'metal' || st === 'rock') {
        const bSteps = st === 'metal'
          ? (isChorus ? [0, 2, 4, 6, 8, 10, 12, 14] : [0, 2, 3, 6, 8, 10, 11, 14])
          : [0, 2, 4, 6, 8, 10, 12, 14];
        for (let bi = 0; bi < bSteps.length; bi++) {
          const s = bSteps[bi];
          const nextS = bi + 1 < bSteps.length ? bSteps[bi + 1] : 16;
          // Diatonic fill tones stay strictly inside the track's scale
          const fillNote = (isFill && s >= 12)
            ? diatonicNear(nextBassMidi, track.scale, s === 12 ? 2 : -1)
            : bassMidi;
          addBass(bufs, stepTime(b, s), stepSec * Math.max(0.85, (nextS - s) * 0.92), midiToFreq(fillNote), 0.46 * energy, st === 'metal' ? 'metalBass' : 'picked', rand);
        }
      } else if (st === 'country' || st === 'folk') {
        const bAmp = st === 'country' ? 0.36 : 0.34;
        addBass(bufs, stepTime(b, 0, 2), beatSec * 1.85, midiToFreq(bassMidi), bAmp * energy, 'upright', rand);
        addBass(bufs, stepTime(b, 8, 2), beatSec * 1.45, midiToFreq(bassMidi + 7), (bAmp - 0.04) * energy, 'upright', rand);
        if (b % 2 === 1) {
          let walkUp = diatonicNear(nextBassMidi, track.scale, nextBassMidi >= bassMidi ? -1 : 1);
          if (walkUp === bassMidi || walkUp === nextBassMidi) {
            walkUp = diatonicNear(nextBassMidi, track.scale, nextBassMidi >= bassMidi ? 1 : -1);
          }
          addBass(bufs, stepTime(b, 14, 2), stepSec * 1.85, midiToFreq(walkUp), (bAmp - 0.08) * energy, 'upright', rand);
        }
      } else if (st === 'classical') {
        addStringNote(bufs, stepTime(b, 0), beatSec * 2.9, midiToFreq(bassMidi), 0.28 * energy, -0.45, rand, 'cello');
        const passNote = b % 2 === 1 ? (nextBassMidi > bassMidi ? nextBassMidi - 1 : nextBassMidi + 2) : bassMidi + 7;
        addStringNote(bufs, stepTime(b, 12), beatSec * 0.95, midiToFreq(passNote), 0.24 * energy, -0.45, rand, 'cello');
      } else if (st === 'latin') {
        addBass(bufs, stepTime(b, 0, 2), stepSec * 2.8, midiToFreq(bassMidi), 0.44 * energy, 'fingerBass', rand);
        addBass(bufs, stepTime(b, 6, 2), stepSec * 5.2, midiToFreq(bassMidi + 7), 0.50 * energy, 'fingerBass', rand);
        addBass(bufs, stepTime(b, 14, 2), stepSec * 1.85, midiToFreq(nextBassMidi), 0.50 * energy, 'fingerBass', rand);
      } else if (st === 'edm') {
        if (!isBridge) {
          const bSteps = [0, 3, 6, 8, 10, 14];
          for (const s of bSteps) {
            addBass(bufs, stepTime(b, s), stepSec * 1.9, midiToFreq(bassMidi), 0.36 * energy, 'sub', rand, 0, true);
            addBass(bufs, stepTime(b, s), stepSec * 1.8, midiToFreq(bassMidi + 12), 0.30 * energy, 'synthBass', rand, 0, true);
          }
        } else if (barInSec < secLen - 2) {
          // Warm sustained breakdown sub bass (cuts cleanly before final 2-bar riser build)
          addBass(bufs, stepTime(b, 0), beatSec * 3.85, midiToFreq(bassMidi), 0.32 * energy, 'sub', rand, 0, false);
        }
      } else if (st === 'house') {
        const bSteps = [0, 3, 6, 10, 14];
        for (const s of bSteps) {
          const oct = (s === 6 || s === 14) ? 12 : 0;
          addBass(bufs, stepTime(b, s), stepSec * 1.95, midiToFreq(bassMidi + oct), 0.42 * energy, 'houseOrgan', rand, 0, true);
        }
      } else if (st === 'pop') {
        const bSteps = isChorus ? [0, 2, 4, 6, 8, 10, 12, 14] : [0, 4, 6, 8, 12, 14];
        for (let bi = 0; bi < bSteps.length; bi++) {
          const s = bSteps[bi];
          const nextS = bi + 1 < bSteps.length ? bSteps[bi + 1] : 16;
          const oct = s === 14 ? 12 : 0;
          addBass(bufs, stepTime(b, s), stepSec * Math.max(0.95, (nextS - s) * 0.92), midiToFreq(bassMidi + oct), 0.42 * energy, isChorus ? 'synthBass' : 'fingerBass', rand, 0, isChorus);
        }
      }
    }

    // 3. HARMONIC ACCOMPANIMENT
    if (st === 'jazz') {
      const compHits = b % 2 === 0 ? [0, 6, 12] : [2, 8, 14];
      for (let hi = 0; hi < compHits.length; hi++) {
        const h = compHits[hi];
        const isShort = (b + hi) % 2 === 1;
        chordNotes.forEach((m, idx) => {
          addPianoNote(bufs, stepTime(b, h, 3) + idx * 100, beatSec * (isShort ? 0.36 : 1.15), midiToFreq(m), (isShort ? 0.14 : 0.16) * energy, -0.36 + idx * 0.22, 'rhodes', 0.30, 0.10, rand);
        });
      }

    } else if (st === 'rock' || st === 'metal') {
      const chugSteps = st === 'metal'
        ? (isChorus ? [0, 2, 4, 6, 8, 10, 12, 14] : [0, 2, 3, 6, 8, 10, 11, 14])
        : (isChorus ? [0, 3, 6, 8, 10, 14] : [0, 2, 4, 6, 8, 10, 12, 14]);
      const baseGStyle = !isChorus && !(isBridge && barInSec < secLen - 2 && st === 'rock') ? 'palmMute' : 'distorted';

      if (st === 'rock' && isBridge && barInSec < secLen - 2) {
        const gCh = buildAcousticGuitarVoicing(cRoot, isMinor, 40);
        for (let i = 0; i < 8; i++) {
          const m = gCh[1 + (i % 4)];
          addGuitarNote(bufs, stepTime(b, i * 2, 2), stepSec * 1.9, midiToFreq(m), 0.22 * energy, rand, -0.45 + (i % 2) * 0.9, 'twang', { targetBus: 'ac', revSend: 0.30, delSend: 0.18, stereoOffsetMs: 9 });
        }
      } else {
        for (let hi = 0; hi < chugSteps.length; hi++) {
          const h = chugSteps[hi];
          const nextH = hi + 1 < chugSteps.length ? chugSteps[hi + 1] : 16;
          const gapSteps = Math.max(1, nextH - h);
          const isAccent = st === 'metal'
            ? (isChorus ? (h === 0 || h === 6 || h === 8 || h === 12) : (h === 0 || h === 6 || h === 12))
            : (h === 0 || h === 6 || h === 8 || h === 14);
          const noteStyle = (isChorus && !isAccent) ? 'palmMute' : (baseGStyle === 'palmMute' && isAccent && !isChorus) ? 'distorted' : baseGStyle;
          // Strictly cap duration below next hit gap so adjacent chords NEVER intermodulate inside amp distortion!
          const maxSafeDur = Math.max(stepSec * 0.85, (gapSteps * stepSec) - 0.015);
          const dur = noteStyle === 'palmMute' ? Math.min(maxSafeDur, stepSec * 1.35) : Math.min(maxSafeDur, beatSec * 0.65);
          const riffNotes = noteStyle === 'palmMute' && st === 'metal' ? chordNotes.slice(0, 2) : chordNotes;
          riffNotes.forEach((m, idx) => {
            const strumL = idx * (noteStyle === 'palmMute' ? 110 : 190);
            const strumR = idx * (noteStyle === 'palmMute' ? 120 : 205);
            const rDoubleDelay = 360 + Math.floor(randGtrR() * 220);
            const gAmp = (noteStyle === 'palmMute' ? 0.34 : 0.27) * energy;
            addGuitarNote(bufs, stepTime(b, h, 2) + strumL, dur, midiToFreq(m), gAmp, rand, -0.88, noteStyle, { targetBus: 'gtr' });
            addGuitarNote(bufs, stepTime(b, h, 2) + strumR + rDoubleDelay, dur, midiToFreq(m) * (1 + (randGtrR() - 0.5) * 0.0020), gAmp, randGtrR, 0.88, noteStyle, { targetBus: 'gtr' });
          });
        }
      }

    } else if (st === 'country') {
      const fullChord = buildAcousticGuitarVoicing(cRoot, isMinor, 40);
      const strumPattern = [
        { s: 0, type: 'bass', vel: 0.30 },
        { s: 4, type: 'down', vel: 0.23 },
        { s: 6, type: 'up', vel: 0.18 },
        { s: 8, type: 'bass', vel: 0.28 },
        { s: 10, type: 'up', vel: 0.16 },
        { s: 12, type: 'down', vel: 0.23 },
        { s: 14, type: 'up', vel: 0.19 },
      ];
      for (const hit of strumPattern) {
        const baseT = stepTime(b, hit.s, 2.5);
        if (hit.type === 'bass') {
          const bNote = hit.s === 0 ? fullChord[0] : fullChord[1];
          addGuitarNote(bufs, baseT, beatSec * 1.15, midiToFreq(bNote), hit.vel * energy, rand, -0.26, 'acoustic', { targetBus: 'ac', stereoOffsetMs: 8 });
        } else {
          const sub = fullChord.slice(1);
          const notes = hit.type === 'up' ? [...sub].reverse().slice(0, 4) : sub;
          notes.forEach((m, idx) => {
            addGuitarNote(bufs, baseT + idx * (hit.type === 'down' ? 420 : 280), beatSec * 0.85, midiToFreq(m), hit.vel * energy * 0.78, rand, -0.40 + idx * 0.22, 'acoustic', { targetBus: 'ac', stereoOffsetMs: 10 });
          });
        }
      }
      if (isChorus && barInSec % 2 === 0) {
        addStringNote(bufs, stepTime(b, 0), beatSec * 3.8, midiToFreq(fullChord[3] + 12), 0.19 * energy, 0.38, rand, 'soloViolin', -2);
      }

    } else if (st === 'folk') {
      const fullChord = buildAcousticGuitarVoicing(cRoot, isMinor, 43);
      const bassThumb = [0, 4, 8, 12];
      const fingerSteps = [2, 6, 10, 14];
      for (let i = 0; i < 4; i++) {
        const bn = i % 2 === 0 ? fullChord[0] : fullChord[1];
        addGuitarNote(bufs, stepTime(b, bassThumb[i], 2.5), beatSec * 1.15, midiToFreq(bn), 0.24 * energy, rand, -0.22, 'acoustic', { targetBus: 'ac', stereoOffsetMs: 9 });
        const fn = fullChord[2 + (i % 4)];
        addGuitarNote(bufs, stepTime(b, fingerSteps[i], 2.5), beatSec * 1.35, midiToFreq(fn), 0.26 * energy, rand, 0.24, 'acoustic', { targetBus: 'ac', stereoOffsetMs: 11 });
      }
      if (isChorus) {
        // Off-beat bluegrass/Celtic mandolin chop on beats 2 & 4 ("&" / steps 2, 6, 10, 14)
        for (const h of [2, 6, 10, 14]) {
          fullChord.slice(3).forEach((m, idx) => {
            addGuitarNote(bufs, stepTime(b, h, 3) + idx * 240, stepSec * 1.65, midiToFreq(m), 0.16 * energy, rand, 0.36 - idx * 0.18, 'mandolin', { targetBus: 'ac' });
          });
        }
      }

    } else if (st === 'latin') {
      const montunoSteps = [0, 2, 3, 6, 8, 10, 11, 14];
      for (let mi = 0; mi < montunoSteps.length; mi++) {
        const s = montunoSteps[mi];
        const t = stepTime(b, s, 2);
        if (mi % 2 === 0) {
          addPianoNote(bufs, t, stepSec * 1.8, midiToFreq(chordNotes[0] + 12), 0.18 * energy, -0.32, 'grand', 0.26, 0, rand);
        } else {
          chordNotes.slice(1).forEach((m, idx) => {
            addPianoNote(bufs, t, stepSec * 1.8, midiToFreq(m + 12), 0.15 * energy, 0.12 + idx * 0.22, 'grand', 0.26, 0, rand);
          });
        }
      }
      const nChord = buildAcousticGuitarVoicing(cRoot, isMinor, 45);
      const latinGtrSteps = [0, 2, 4, 6, 8, 10, 12, 14];
      for (let i = 0; i < latinGtrSteps.length; i++) {
        addGuitarNote(bufs, stepTime(b, latinGtrSteps[i], 2), beatSec * 0.9, midiToFreq(nChord[1 + (i % 4)]), 0.19 * energy, rand, -0.45 + (i % 2) * 0.35, 'nylon', { targetBus: 'ac', stereoOffsetMs: 8 });
      }

    } else if (st === 'edm') {
      const filterOpen = isChorus ? 6800 : isBridge ? 1500 + (barInSec / secLen) * 3600 : 1400 + (barInSec / secLen) * 2600;
      if (isChorus) {
        const stabSteps = [0, 3, 6, 10, 12, 14];
        for (const s of stabSteps) {
          chordNotes.forEach((m, idx) => {
            addSynthVoice(bufs, stepTime(b, s), stepSec * 2.1, midiToFreq(m), 0.19 * energy, -0.65 + idx * 0.65, 'supersaw', { cutoffHz: filterOpen, sidechain: true, revSend: 0.32, delSend: 0.18, rand, width: 0.90 });
          });
        }
      } else {
        const isLastBridgeBar = isBridge && barInSec === secLen - 1;
        const arpSteps = [0, 2, 3, 6, 8, 10, 12, 14];
        for (let ai = 0; ai < arpSteps.length; ai++) {
          if (isLastBridgeBar && arpSteps[ai] >= 12) continue;
          const m = chordNotes[ai % chordNotes.length] + (ai >= 4 ? 12 : 0);
          addSynthVoice(bufs, stepTime(b, arpSteps[ai]), stepSec * 1.65, midiToFreq(m), 0.23 * energy, -0.52 + (ai % 3) * 0.52, 'pluckSynth', { cutoffHz: filterOpen, sidechain: !isBridge, revSend: 0.30, delSend: 0.24, rand, width: 0.85 });
        }
        const padNotes = isBridge ? chordNotes : chordNotes.slice(0, 2);
        padNotes.forEach((m, idx) => {
          addSynthVoice(bufs, stepTime(b, 0), beatSec * (isLastBridgeBar ? 2.95 : 3.9), midiToFreq(m), (isBridge ? 0.18 : 0.14) * energy, -0.60 + (padNotes.length > 1 ? (idx / (padNotes.length - 1)) * 1.2 : 0.60), 'warmPad', { cutoffHz: filterOpen * 0.82, sidechain: !isBridge, revSend: 0.32, delSend: 0, rand, width: 0.88 });
        });
      }

    } else if (st === 'house') {
      const padCutoff = isChorus ? 2600 : isBridge ? 1350 : 700 + (barInSec / secLen) * 1300;
      chordNotes.slice(0, 3).forEach((m, idx) => {
        addSynthVoice(bufs, stepTime(b, 0), beatSec * 3.9, midiToFreq(m), 0.11 * energy, -0.58 + idx * 0.58, 'warmPad', { cutoffHz: padCutoff, sidechain: true, revSend: 0.34, delSend: 0, rand, width: 0.88 });
      });
      const pianoSteps = isChorus ? [0, 3, 6, 10, 14] : isIntro ? [0, 6] : [0, 6, 10];
      for (const s of pianoSteps) {
        chordNotes.forEach((m, idx) => {
          addPianoNote(bufs, stepTime(b, s), stepSec * 2.1, midiToFreq(m), 0.18 * energy, -0.42 + idx * 0.28, 'housePiano', 0.28, 0.18, rand);
        });
      }

    } else if (st === 'pop') {
      const pSteps = isChorus ? [0, 4, 8, 12] : [0, 3, 6, 8, 12];
      for (const s of pSteps) {
        chordNotes.forEach((m, idx) => {
          addPianoNote(bufs, stepTime(b, s, 2) + idx * 80, beatSec * 1.15, midiToFreq(m), 0.17 * energy, -0.40 + idx * 0.40, 'grand', 0.26, 0.08, rand);
        });
      }
      if (isVerse || isBridge) {
        const gSteps = [0, 3, 6, 10, 14];
        for (let gi = 0; gi < gSteps.length; gi++) {
          const m = chordNotes[gi % chordNotes.length] + 12;
          addGuitarNote(bufs, stepTime(b, gSteps[gi], 2), stepSec * 1.65, midiToFreq(m), 0.19 * energy, rand, 0.48, 'twang', { targetBus: 'ac', delSend: 0.20, stereoOffsetMs: 10 });
        }
      }
      if (isChorus) {
        chordNotes.forEach((m, idx) => {
          addSynthVoice(bufs, stepTime(b, 0), beatSec * 3.9, midiToFreq(m), 0.15 * energy, -0.62 + idx * 0.62, 'supersaw', { cutoffHz: 4200, sidechain: true, revSend: 0.30, delSend: 0.14, rand, width: 0.88 });
        });
      }

    } else if (st === 'classical') {
      const strMode = isVerse ? 'spiccato' : 'ensemble';
      if (strMode === 'spiccato') {
        for (let i = 0; i < 8; i++) {
          const m = chordNotes[i % chordNotes.length];
          addStringNote(bufs, stepTime(b, i * 2, 2), beatSec * 0.42, midiToFreq(m), 0.16 * energy, -0.52 + (i % 4) * 0.34, rand, 'spiccato');
        }
      } else {
        chordNotes.forEach((m, idx) => {
          addStringNote(bufs, stepTime(b, 0), beatSec * 4.05, midiToFreq(m), 0.11 * energy, -0.56 + idx * 0.56, rand, 'ensemble');
        });
      }
      const arpPattern = [0, 1, 2, 1, 0, 2, 1, 2];
      for (let i = 0; i < 8; i++) {
        const m = chordNotes[arpPattern[i] % chordNotes.length] + (i === 2 || i === 6 ? 12 : 0);
        const swell = 0.85 + 0.15 * Math.sin((i / 7) * Math.PI);
        addPianoNote(bufs, stepTime(b, i * 2, 3), beatSec * 1.45, midiToFreq(m), 0.17 * energy * swell, -0.28 + (i % 4) * 0.18, 'grand', 0.34, 0, rand);
      }
    }

    // 4. IDIOMATIC LEAD / MELODY
    const leadActive =
      st === 'classical' ? (!isIntro && !isOutro) :
      (st === 'rock' || st === 'metal') ? (isChorus || (isBridge && barInSec >= 2)) :
      isChorus || isBridge || (isVerse && barInSec >= 2);

    if (leadActive) {
      const mData = isChorus ? melodyChorus : isBridge ? melodyBridge : melodyVerse;
      const cycleIdx = Math.floor(barInSec / mData.cycleBars);
      const cycleBar = barInSec % mData.cycleBars;
      const startStep = cycleBar * 16;
      const endStep = startStep + 16;
      // Add subtle dynamic/octave variation across repeated 4-bar chorus cycles
      const liftOct = isChorus && cycleIdx === 2 && (st === 'edm' || st === 'pop' || st === 'classical' || st === 'folk') ? 12 : 0;

      for (const ev of mData.events) {
        if (ev.step < startStep || ev.step >= endStep) continue;
        const s = ev.step - startStep;
        if (st === 'edm' && isBridge && barInSec === secLen - 1 && s >= 12) continue;
        if ((isVerse && !isChorus && st !== 'jazz' && st !== 'classical') && (barInSec % 4 === 3 && s > 8)) continue;

        const t = stepTime(b, s, isAcoustic ? 2.2 : 0);
        const dur = ev.durSteps * stepSec;
        const noteMidi = liftOct && ev.midi + liftOct <= 88 ? ev.midi + liftOct : ev.midi;
        const freq = midiToFreq(noteMidi);
        const gFreq = ev.glideFrom ? midiToFreq(ev.glideFrom + (liftOct && ev.midi + liftOct <= 88 ? liftOct : 0)) : 0;
        const velAmp = ev.vel * energy * (cycleIdx === 1 && isChorus ? 1.05 : 1.0);

        if (st === 'classical') {
          addStringNote(bufs, t, dur, freq, 0.30 * velAmp, 0.24, rand, 'soloViolin');
        } else if (st === 'folk') {
          if (ev.ornament && ev.ornMidi > 0) {
            addWindOrBrass(bufs, t - 0.028 * SR, 0.030, midiToFreq(ev.ornMidi + (liftOct && ev.ornMidi + liftOct <= 88 ? liftOct : 0)), 0.13 * velAmp, 0.10, 'whistle', rand, 0.24, 0.06);
          }
          addWindOrBrass(bufs, t, dur, freq, 0.28 * velAmp, 0.10, 'whistle', rand, 0.30, 0.10, gFreq);
        } else if (st === 'jazz') {
          const jInst = isBridge ? 'vibe' : 'sax';
          addWindOrBrass(bufs, t, dur, freq, (jInst === 'vibe' ? 0.30 : 0.30) * velAmp, -0.14, jInst, rand, 0.28, 0.10, gFreq);
        } else if (st === 'country') {
          const startFreq = ev.bendSemis ? midiToFreq(noteMidi - ev.bendSemis) : freq;
          addGuitarNote(bufs, t, Math.max(beatSec * 0.75, dur), startFreq, (isBridge ? 0.28 : 0.32) * velAmp, rand, 0.18, 'twang', {
            targetBus: 'ac',
            revSend: 0.26,
            delSend: 0.14,
            bendSemis: ev.bendSemis,
            bendDelaySec: 0.016,
            bendDurSec: 0.052,
            vibDepth: dur > beatSec * 0.85 ? 0.0024 : 0,
            stereoOffsetMs: 7,
          });
        } else if (st === 'rock' || st === 'metal') {
          const startFreq = ev.bendSemis ? midiToFreq(noteMidi - ev.bendSemis) : freq;
          addGuitarNote(bufs, t, Math.max(beatSec * 0.72, dur), startFreq, 0.22 * velAmp, rand, 0.10, 'distorted', {
            targetBus: 'gtrLead',
            bendSemis: ev.bendSemis,
            bendDelaySec: 0.016,
            bendDurSec: 0.058,
            vibDepth: dur > beatSec * 0.90 ? 0.0036 : 0,
          });
        } else if (st === 'latin') {
          const lInst = isChorus ? 'brass' : 'marimba';
          addWindOrBrass(bufs, t, dur, freq, (lInst === 'marimba' ? 0.28 : 0.24) * velAmp, 0.08, lInst, rand, 0.28, 0.12, gFreq);
        } else if (st === 'house') {
          addPianoNote(bufs, t, Math.max(beatSec * 0.8, dur), freq, 0.26 * velAmp, 0.20, 'rhodes', 0.30, 0.18, rand);
        } else if (st === 'edm') {
          const lStyle = isChorus ? 'anthemLead' : 'pluckSynth';
          addSynthVoice(bufs, t, Math.max(stepSec * 1.8, dur), freq, (isChorus ? 0.26 : 0.23) * velAmp, 0.08, lStyle, {
            cutoffHz: isChorus ? 4800 : 3400,
            sidechain: isChorus,
            revSend: 0.36,
            delSend: 0.28,
            glideFromFreq: gFreq,
            rand,
            width: 0.80,
          });
        } else {
          addSynthVoice(bufs, t, Math.max(stepSec * 1.8, dur), freq, 0.27 * velAmp, 0.08, isChorus ? 'popLead' : 'pluckSynth', {
            cutoffHz: isChorus ? 4500 : 2800,
            sidechain: isChorus,
            revSend: 0.34,
            delSend: 0.22,
            glideFromFreq: gFreq,
            rand,
            width: 0.72,
          });
        }
      }
    }
  }

  // 5. BUS MIXING, DELAY, STEREO REVERB & BS.1770 MASTERING
  if (st === 'rock' || st === 'metal') {
    processElectricGuitarBus(bufs.gtrL, bufs.gtrR, bufs.L, bufs.R, bufs.revL, bufs.revR, bufs.delL, bufs.delR, {
      drive: st === 'metal' ? 28 : 16,
      isMetal: st === 'metal',
      isLead: false,
      revSend: 0.22,
      delSend: 0,
    });
    processElectricGuitarBus(bufs.gtrLeadL, bufs.gtrLeadR, bufs.L, bufs.R, bufs.revL, bufs.revR, bufs.delL, bufs.delR, {
      drive: st === 'metal' ? 24 : 18,
      isMetal: st === 'metal',
      isLead: true,
      revSend: 0.32,
      delSend: 0.26,
    });
  }

  if (st === 'country' || st === 'folk' || st === 'latin' || st === 'pop' || st === 'rock') {
    processAcousticBodyBus(bufs, st === 'folk' ? 0.26 : 0.18, true);
  }

  if (st === 'classical' || st === 'country') {
    processStringFormantBus(bufs, st === 'classical' ? 0.54 : 0.34);
  }

  if (st === 'edm' || st === 'house' || st === 'pop') {
    applySidechainBus(bufs, st === 'edm' ? 0.76 : st === 'house' ? 0.70 : 0.45, st === 'edm' ? 0.24 : 0.20);
  }

  applyStereoDelay(bufs, beatSec * (st === 'edm' ? 0.75 : 0.5), st === 'edm' || st === 'house' ? 0.36 : 0.28);

  const revRoom =
    st === 'classical' ? 0.88 :
    st === 'edm' || st === 'house' ? 0.82 :
    st === 'folk' || st === 'jazz' ? 0.78 : 0.75;
  const revDamp = st === 'classical' ? 0.24 : st === 'jazz' || st === 'folk' ? 0.40 : 0.32;
  const revWet  = st === 'classical' ? 0.46 : st === 'metal' ? 0.26 : 0.36;
  applyStereoReverb(bufs, revRoom, revDamp, revWet);

  return {
    samples: masterAndInterleave(bufs, -14.0, tailSec),
    durationSec: totalSec,
  };
}
