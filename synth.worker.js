import { SR, TRACKS, buildId3v23Tag, renderCoverPixels, synthesizeTrack } from './album_core.mjs';

let lameEncoderPromise = null;
async function getMp3Encoder() {
  if (!lameEncoderPromise) {
    lameEncoderPromise = import('https://esm.sh/@breezystack/lamejs@1.2.7').then((m) => m.Mp3Encoder);
  }
  return lameEncoderPromise;
}

function encodeMp3(interleavedFloat32, track, albumMeta, coverBytes, Mp3Encoder) {
  const n = interleavedFloat32.length / 2;
  const left = new Int16Array(n);
  const right = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const l = Math.max(-1, Math.min(1, interleavedFloat32[i * 2]));
    const r = Math.max(-1, Math.min(1, interleavedFloat32[i * 2 + 1]));
    left[i] = Math.round(l < 0 ? l * 32768 : l * 32767);
    right[i] = Math.round(r < 0 ? r * 32768 : r * 32767);
  }

  const encoder = new Mp3Encoder(2, SR, 256);
  const chunks = [buildId3v23Tag(track, albumMeta, coverBytes)];
  const blockSize = 1152;
  for (let i = 0; i < n; i += blockSize) {
    const buf = encoder.encodeBuffer(
      left.subarray(i, i + blockSize),
      right.subarray(i, i + blockSize)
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
