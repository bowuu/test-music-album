import { SR, TRACKS, buildId3v23Tag, renderCoverPixels, synthesizeTrack } from './album_core.mjs?v=3';

let lameEncoderPromise = null;
async function getMp3Encoder() {
  if (!lameEncoderPromise) {
    lameEncoderPromise = import('./vendor/lamejs/lamejs.js')
      .then((m) => m.Mp3Encoder)
      .catch((err) => {
        lameEncoderPromise = null;
        throw err;
      });
  }
  return lameEncoderPromise;
}

const MP3_BLOCK_SIZE = 1152;
const _mp3Left = new Int16Array(MP3_BLOCK_SIZE);
const _mp3Right = new Int16Array(MP3_BLOCK_SIZE);

function encodeMp3(interleavedFloat32, track, albumMeta, coverBytes, Mp3Encoder) {
  const n = interleavedFloat32.length / 2;
  const encoder = new Mp3Encoder(2, SR, 256);
  const chunks = [buildId3v23Tag(track, albumMeta, coverBytes)];

  for (let i = 0; i < n; i += MP3_BLOCK_SIZE) {
    const count = Math.min(MP3_BLOCK_SIZE, n - i);
    for (let j = 0; j < count; j++) {
      const idx = (i + j) * 2;
      let l = interleavedFloat32[idx];
      let r = interleavedFloat32[idx + 1];
      if (l > 1) l = 1; else if (l < -1) l = -1;
      if (r > 1) r = 1; else if (r < -1) r = -1;
      _mp3Left[j] = Math.round(l < 0 ? l * 32768 : l * 32767);
      _mp3Right[j] = Math.round(r < 0 ? r * 32768 : r * 32767);
    }
    const buf = encoder.encodeBuffer(
      count === MP3_BLOCK_SIZE ? _mp3Left : _mp3Left.subarray(0, count),
      count === MP3_BLOCK_SIZE ? _mp3Right : _mp3Right.subarray(0, count)
    );
    if (buf.length > 0) chunks.push(buf);
  }
  const tail = encoder.flush();
  if (tail.length > 0) chunks.push(tail);

  let totalLen = 0;
  for (const c of chunks) totalLen += c.length;
  const out = new Uint8Array(totalLen);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  const { id, type } = msg;
  try {
    if (type === 'cover') {
      const rgba = renderCoverPixels(4);
      self.postMessage({ id, type: 'cover', buffer: rgba.buffer }, [rgba.buffer]);
      return;
    }

    if (type === 'prefetchMp3') {
      await getMp3Encoder();
      self.postMessage({ id, type: 'prefetchMp3' });
      return;
    }

    if (type === 'track') {
      const { index, seed } = msg;
      if (!Number.isInteger(index) || index < 0 || index >= TRACKS.length) {
        throw new RangeError(`Invalid track index: ${index}`);
      }
      const track = TRACKS[index];
      const { samples, durationSec } = synthesizeTrack(track, index, seed);
      self.postMessage(
        { id, type: 'track', index, buffer: samples.buffer, durationSec },
        [samples.buffer]
      );
      return;
    }

    if (type === 'encodeMp3') {
      const { buffer, track, albumMeta, coverBuffer } = msg;
      const Mp3Encoder = await getMp3Encoder();
      const pcm = new Float32Array(buffer);
      const coverBytes = coverBuffer ? new Uint8Array(coverBuffer) : null;
      const out = encodeMp3(pcm, track, albumMeta, coverBytes, Mp3Encoder);
      self.postMessage({ id, type: 'encodeMp3', buffer: out.buffer }, [out.buffer]);
      return;
    }

    throw new Error(`Unknown worker message type: ${type}`);
  } catch (err) {
    self.postMessage({ id, type: 'error', message: err?.message || String(err) });
  }
};
