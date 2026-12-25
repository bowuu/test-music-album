import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALBUM_META,
  FORMATS,
  SR,
  TRACKS,
  buildFfmpegTrackArgs,
  buildId3v23Tag,
  encodeWav,
  formatDuration,
  isValidIsoDate,
  measureLufsBS1770,
  parseSeedInput,
  renderCoverPixels,
  sanitizePathPart,
  synthesizeTrack,
} from '../album_core.mjs';
import path from 'node:path';
import { isInsideDir, parseArgs, parseFormats } from '../generate_album.mjs';

test('formatDuration rounds seconds cleanly', () => {
  assert.equal(formatDuration(89.67), '1:30');
  assert.equal(formatDuration(101.45), '1:41');
  assert.equal(formatDuration(59.9), '1:00');
});

test('sanitizePathPart handles traversal, illegal chars, dots, and Windows reserved names', () => {
  assert.equal(sanitizePathPart('AC/DC: Live?', 'fallback'), 'AC_DC_ Live_');
  assert.equal(sanitizePathPart('..', 'fallback'), 'fallback');
  assert.equal(sanitizePathPart('  .hidden.  ', 'fallback'), 'hidden');
  assert.equal(sanitizePathPart('CON', 'fallback'), '_CON');
  assert.equal(sanitizePathPart('nul.txt', 'fallback'), '_nul.txt');
  assert.equal(sanitizePathPart('', 'Artist Name'), 'Artist Name');
});

test('parseSeedInput validates strictly within uint32 range', () => {
  assert.equal(parseSeedInput('0'), 0);
  assert.equal(parseSeedInput('1337'), 1337);
  assert.equal(parseSeedInput('4294967295'), 4294967295);
  assert.equal(parseSeedInput('-1'), null);
  assert.equal(parseSeedInput('4294967296'), null);
  assert.equal(parseSeedInput('12.5'), null);
  assert.equal(parseSeedInput('abc'), null);
  assert.equal(parseSeedInput(''), null);
});

test('isValidIsoDate validates calendar dates strictly including leap years', () => {
  assert.equal(isValidIsoDate('2026-05-19'), true);
  assert.equal(isValidIsoDate('2024-02-29'), true);
  assert.equal(isValidIsoDate('2026-02-29'), false);
  assert.equal(isValidIsoDate('2026-13-45'), false);
  assert.equal(isValidIsoDate('2026-04-31'), false);
  assert.equal(isValidIsoDate('0050-01-01'), true);
  assert.equal(isValidIsoDate('2026'), false);
  assert.equal(isValidIsoDate(''), false);
});

test('CLI parseFormats and parseArgs handle flags, hyphens, and albumArtist defaults', () => {
  assert.deepEqual(parseFormats('mp3,flac,mp3').map((f) => f.id), ['mp3', 'flac']);
  assert.deepEqual(parseFormats('all').map((f) => f.id), Object.keys(FORMATS));
  assert.throws(() => parseFormats(''), /Empty format/);
  assert.throws(() => parseFormats('ogg'), /Unsupported format/);

  const parsed = parseArgs(['--artist', '-The Band', '--album', 'Live 2026', '--seed', '42', '-f', 'wav']);
  assert.equal(parsed.albumMeta.artist, '-The Band');
  assert.equal(parsed.albumMeta.albumArtist, '-The Band');
  assert.equal(parsed.albumMeta.album, 'Live 2026');
  assert.equal(parsed.seed, 42);
  assert.equal(parsed.formats[0].id, 'wav');

  assert.throws(() => parseArgs(['--seed', '-1']), /Invalid value for --seed/);
  assert.throws(() => parseArgs(['--jobs', '0']), /Invalid value for --jobs/);
  assert.throws(() => parseArgs(['--format=']), /Missing value for --format/);
  assert.throws(() => parseArgs(['--jobs=0']), /Invalid value for --jobs/);
  assert.throws(() => parseArgs(['--seed=4294967296']), /Invalid value for --seed/);

  const explicitAa = parseArgs(['--artist', 'Solo', '--album-artist', 'Various Artists', '--out', './out']);
  assert.equal(explicitAa.albumMeta.artist, 'Solo');
  assert.equal(explicitAa.albumMeta.albumArtist, 'Various Artists');
  assert.equal(explicitAa.outDir, './out');
});

test('isInsideDir prevents traversal while allowing names prefixed with dots', () => {
  const root = path.resolve('repo-root');
  assert.equal(isInsideDir(root, root), true);
  assert.equal(isInsideDir(path.join(root, 'Artist', 'Album'), root), true);
  assert.equal(isInsideDir(path.join(root, '..demo'), root), true);
  assert.equal(isInsideDir(path.dirname(root), root), false);
  assert.equal(isInsideDir(path.resolve('repo-root-sibling'), root), false);
  assert.equal(isInsideDir(path.join(root, '..', 'escape'), root), false);
});

test('renderCoverPixels returns valid RGB and RGBA buffers', () => {
  const rgb = renderCoverPixels(3);
  const rgba = renderCoverPixels(4);
  assert.equal(rgb.length, 1024 * 1024 * 3);
  assert.equal(rgba.length, 1024 * 1024 * 4);
  assert.equal(rgba[3], 255);
  assert.ok(rgb.some((v) => v > 100));
});

test('encodeWav produces valid 16-bit and 24-bit headers with edge-case RIFF INFO tags', () => {
  const pcm = new Float32Array([0, 1.5, -1.5, 0.25]);
  const w16 = encodeWav(pcm, 16, SR, {
    title: 'Café',
    artist: 'Björk',
    album: 'A',
    year: '2026',
    genre: 'Pop',
    trackNum: 1,
  });
  const dec = new TextDecoder();
  const v16 = new DataView(w16.buffer);
  assert.equal(dec.decode(w16.subarray(0, 4)), 'RIFF');
  assert.equal(dec.decode(w16.subarray(8, 12)), 'WAVE');
  assert.equal(v16.getUint32(4, true), w16.length - 8);
  assert.equal(v16.getUint32(40, true), pcm.length * 2);
  assert.equal(v16.getInt16(44 + 2, true), 32767);
  assert.equal(v16.getInt16(44 + 4, true), -32768);
  const infoStart = 44 + pcm.length * 2;
  assert.equal(dec.decode(w16.subarray(infoStart, infoStart + 4)), 'LIST');
  assert.equal(dec.decode(w16.subarray(infoStart + 8, infoStart + 12)), 'INFO');
  const expectedInfo = {
    INAM: 'Café',
    IART: 'Björk',
    IPRD: 'A',
    ICRD: '2026',
    IGNR: 'Pop',
    ITRK: '1',
  };
  let off = infoStart + 12;
  const parsedInfo = {};
  while (off < w16.length) {
    const id = dec.decode(w16.subarray(off, off + 4));
    const sz = v16.getUint32(off + 4, true);
    assert.equal(w16[off + 8 + sz - 1], 0);
    parsedInfo[id] = dec.decode(w16.subarray(off + 8, off + 8 + sz - 1));
    off += 8 + sz + (sz & 1);
  }
  assert.equal(off, w16.length);
  assert.deepEqual(parsedInfo, expectedInfo);

  const w24 = encodeWav(pcm, 24, SR);
  assert.equal(w24.length, 44 + pcm.length * 3);

  const wEmpty = encodeWav(new Float32Array(0), 16, SR, null);
  assert.equal(wEmpty.length, 44);
  assert.equal(new DataView(wEmpty.buffer).getUint32(40, true), 0);

  assert.throws(() => encodeWav(pcm, 8, SR), RangeError);
  assert.throws(() => encodeWav(pcm, 32, SR), RangeError);
});

test('buildId3v23Tag writes valid header, syncsafe size, TYER/TDAT, Unicode, and APIC', () => {
  const fakeJpg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const tag = buildId3v23Tag(
    { ...TRACKS[0], title: 'Song 🎵' },
    { ...ALBUM_META, album: 'Café', year: '2026-05-19' },
    fakeJpg
  );
  assert.equal(String.fromCharCode(tag[0], tag[1], tag[2]), 'ID3');
  assert.equal(tag[3], 3);
  assert.equal(tag[4], 0);
  const bodySize = (tag[6] << 21) | (tag[7] << 14) | (tag[8] << 7) | tag[9];
  assert.equal(bodySize + 10, tag.length);
  const utf16 = new TextDecoder('utf-16le');
  const lat1 = new TextDecoder('latin1');
  const parsedFrames = {};
  let pos = 10;
  while (pos < tag.length) {
    const id = lat1.decode(tag.subarray(pos, pos + 4));
    const sz = ((tag[pos + 4] << 24) | (tag[pos + 5] << 16) | (tag[pos + 6] << 8) | tag[pos + 7]) >>> 0;
    if (id === 'APIC') {
      assert.equal(tag[pos + 10], 0x00);
      assert.equal(lat1.decode(tag.subarray(pos + 11, pos + 21)), 'image/jpeg');
      assert.equal(tag[pos + 21], 0x00);
      assert.equal(tag[pos + 22], 0x03);
      assert.equal(tag[pos + 23], 0x00);
      assert.deepEqual([...tag.subarray(pos + 24, pos + 10 + sz)], [...fakeJpg]);
      parsedFrames.APIC = true;
    } else {
      assert.equal(tag[pos + 10], 0x01);
      assert.equal(tag[pos + 11], 0xff);
      assert.equal(tag[pos + 12], 0xfe);
      parsedFrames[id] = utf16.decode(tag.subarray(pos + 13, pos + 10 + sz));
    }
    pos += 10 + sz;
  }
  assert.equal(pos, tag.length);
  assert.deepEqual(parsedFrames, {
    TIT2: 'Song 🎵',
    TPE1: ALBUM_META.artist,
    TPE2: ALBUM_META.albumArtist,
    TALB: 'Café',
    TYER: '2026',
    TDAT: '1905',
    TCON: TRACKS[0].genre,
    TRCK: '1/5',
    TPOS: '1/2',
    APIC: true,
  });

  const noYearTag = buildId3v23Tag(TRACKS[0], { ...ALBUM_META, year: 'unknown' }, null);
  const noYearText = new TextDecoder('latin1').decode(noYearTag);
  assert.ok(!noYearText.includes('TYER'));
  assert.ok(!noYearText.includes('APIC'));

  const badDateTag = buildId3v23Tag(TRACKS[0], { ...ALBUM_META, year: '2026-13-45' }, null);
  const badDateText = new TextDecoder('latin1').decode(badDateTag);
  assert.ok(badDateText.includes('TYER'));
  assert.ok(!badDateText.includes('TDAT'));

  const leapDateTag = buildId3v23Tag(TRACKS[0], { ...ALBUM_META, year: '2024-02-29' }, null);
  const leapDateText = new TextDecoder('latin1').decode(leapDateTag);
  assert.ok(leapDateText.includes('TYER'));
  assert.ok(leapDateText.includes('TDAT'));
});

test('buildFfmpegTrackArgs handles tag styles, cover mapping, custom meta, and optional loudnorm', () => {
  const mp3Args = buildFfmpegTrackArgs(TRACKS[0], FORMATS.mp3, {
    inputPath: 'in.f32',
    coverInputPath: 'cover.jpg',
    outputPath: 'out.mp3',
  });
  assert.ok(mp3Args.includes('1:v:0'));
  assert.ok(mp3Args.includes('track=1/5'));
  assert.ok(!mp3Args.includes('-af'));

  const opusArgs = buildFfmpegTrackArgs(TRACKS[0], FORMATS.opus, {
    inputPath: 'in.f32',
    coverInputPath: 'cover.jpg',
    outputPath: 'out.opus',
    albumMeta: { ...ALBUM_META, artist: 'Custom' },
    loudnorm: true,
  });
  assert.ok(!opusArgs.includes('1:v:0'));
  assert.ok(opusArgs.includes('tracktotal=5'));
  assert.ok(opusArgs.includes('artist=Custom'));
  assert.ok(opusArgs.includes('loudnorm=I=-14:TP=-1.0:LRA=11,aresample=48000'));

  const flacArgs = buildFfmpegTrackArgs(TRACKS[0], FORMATS.flac, {
    inputPath: 'in.f32',
    coverInputPath: 'cover.jpg',
    outputPath: 'out.flac',
  });
  assert.ok(flacArgs.includes('1:v:0'));
  assert.ok(flacArgs.includes('disctotal=2'));
});

test('synthesizeTrack invariants, BS.1770 LUFS accuracy, seed variation, and determinism', () => {
  const first = synthesizeTrack(TRACKS[9], 9, 1337).samples;
  const repeat = synthesizeTrack(TRACKS[9], 9, 1337).samples;
  const alt = synthesizeTrack(TRACKS[9], 9, 2026).samples;
  assert.equal(first.length, repeat.length);
  let altDiffs = 0;
  for (let i = 0; i < first.length; i += 257) {
    assert.equal(first[i], repeat[i]);
    if (first[i] !== alt[i]) altDiffs++;
  }
  assert.ok(altDiffs > 100, 'different seeds should produce different audio');

  for (let i = 0; i < TRACKS.length; i++) {
    const tr = TRACKS[i];
    const { samples, durationSec } = synthesizeTrack(tr, i, 1337);
    assert.ok(durationSec >= 85 && durationSec <= 103, `${tr.title} duration ${durationSec}`);
    const frames = samples.length / 2;
    let peak = 0;
    let sumL = 0;
    let sumR = 0;
    let sqL = 0;
    let sqR = 0;
    for (let j = 0; j < frames; j++) {
      const l = samples[j * 2];
      const r = samples[j * 2 + 1];
      assert.ok(Number.isFinite(l) && Number.isFinite(r), `${tr.title} non-finite sample`);
      const a = Math.max(Math.abs(l), Math.abs(r));
      if (a > peak) peak = a;
      sumL += l;
      sumR += r;
      sqL += l * l;
      sqR += r * r;
    }
    const lufs = measureLufsBS1770(null, null, frames, samples);
    const lrDb = Math.abs(20 * Math.log10((Math.sqrt(sqL / frames) + 1e-12) / (Math.sqrt(sqR / frames) + 1e-12)));
    assert.ok(Math.abs(lufs + 14.0) <= 0.25, `${tr.title} LUFS ${lufs.toFixed(2)} out of range`);
    assert.ok(peak > 0.2 && peak <= 0.86, `${tr.title} peak ${peak}`);
    assert.ok(lrDb < 0.5, `${tr.title} L/R imbalance ${lrDb.toFixed(2)} dB`);
    assert.ok(Math.abs(sumL / frames) < 0.001, `${tr.title} DC L`);
    assert.ok(Math.abs(sumR / frames) < 0.001, `${tr.title} DC R`);
    assert.ok(Math.abs(samples[samples.length - 1]) < 1e-4, `${tr.title} non-silent tail`);
    let openPeak = 0;
    for (let j = 0; j < Math.floor(SR * 0.02) * 2; j++) {
      const a = Math.abs(samples[j]);
      if (a > openPeak) openPeak = a;
    }
    assert.ok(openPeak > 1e-4, `${tr.title} dropped bar-1 opening downbeat (peak ${openPeak})`);
  }
});
