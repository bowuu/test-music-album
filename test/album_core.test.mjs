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
  renderCoverPixels,
  synthesizeTrack,
} from '../album_core.mjs';

test('formatDuration rounds seconds cleanly', () => {
  assert.equal(formatDuration(89.67), '1:30');
  assert.equal(formatDuration(101.45), '1:41');
  assert.equal(formatDuration(59.9), '1:00');
});

test('renderCoverPixels returns valid RGB and RGBA buffers', () => {
  const rgb = renderCoverPixels(3);
  const rgba = renderCoverPixels(4);
  assert.equal(rgb.length, 1024 * 1024 * 3);
  assert.equal(rgba.length, 1024 * 1024 * 4);
  assert.equal(rgba[3], 255);
  assert.ok(rgb.some((v) => v > 100));
});

test('encodeWav produces valid 16-bit and 24-bit headers with optional RIFF INFO tags', () => {
  const pcm = new Float32Array([0, 1.5, -1.5, 0.25]);
  const w16 = encodeWav(pcm, 16, SR, {
    title: 'Test',
    artist: 'Art',
    album: 'Alb',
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
  assert.equal(dec.decode(w16.subarray(44 + pcm.length * 2, 44 + pcm.length * 2 + 4)), 'LIST');

  const w24 = encodeWav(pcm, 24, SR);
  assert.equal(w24.length, 44 + pcm.length * 3);
});

test('buildId3v23Tag writes valid header, syncsafe size, and APIC frame', () => {
  const fakeJpg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const tag = buildId3v23Tag(TRACKS[0], ALBUM_META, fakeJpg);
  assert.equal(String.fromCharCode(tag[0], tag[1], tag[2]), 'ID3');
  assert.equal(tag[3], 3);
  assert.equal(tag[4], 0);
  const bodySize = (tag[6] << 21) | (tag[7] << 14) | (tag[8] << 7) | tag[9];
  assert.equal(bodySize + 10, tag.length);
  const tagText = new TextDecoder('latin1').decode(tag);
  assert.ok(tagText.includes('TIT2'));
  assert.ok(tagText.includes('APIC'));
});

test('buildFfmpegTrackArgs handles tag styles, cover mapping, and optional loudnorm', () => {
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
    loudnorm: true,
  });
  assert.ok(!opusArgs.includes('1:v:0'));
  assert.ok(opusArgs.includes('tracktotal=5'));
  assert.ok(opusArgs.includes('loudnorm=I=-14:TP=-1.0:LRA=11,aresample=48000'));
});

test('synthesizeTrack invariants and determinism across all 10 tracks', () => {
  const first = synthesizeTrack(TRACKS[9], 9, 1337).samples;
  const repeat = synthesizeTrack(TRACKS[9], 9, 1337).samples;
  assert.equal(first.length, repeat.length);
  for (let i = 0; i < first.length; i += 257) {
    assert.equal(first[i], repeat[i]);
  }

  for (let i = 0; i < TRACKS.length; i++) {
    const tr = TRACKS[i];
    const { samples, durationSec } = synthesizeTrack(tr, i, 1337);
    assert.ok(durationSec >= 85 && durationSec <= 103, `${tr.title} duration ${durationSec}`);
    let peak = 0;
    let sumL = 0;
    let sumR = 0;
    for (let j = 0; j < samples.length; j += 2) {
      const l = samples[j];
      const r = samples[j + 1];
      assert.ok(Number.isFinite(l) && Number.isFinite(r), `${tr.title} non-finite sample`);
      const a = Math.max(Math.abs(l), Math.abs(r));
      if (a > peak) peak = a;
      sumL += l;
      sumR += r;
    }
    const frames = samples.length / 2;
    assert.ok(peak > 0.2 && peak <= 0.94, `${tr.title} peak ${peak}`);
    assert.ok(Math.abs(sumL / frames) < 0.001, `${tr.title} DC L`);
    assert.ok(Math.abs(sumR / frames) < 0.001, `${tr.title} DC R`);
  }
});
