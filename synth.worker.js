import { TRACKS, renderCoverPixels, synthesizeTrack } from './album_core.mjs';

self.onmessage = (event) => {
  const msg = event.data;
  try {
    if (msg.type === 'cover') {
      const rgba = renderCoverPixels(4);
      self.postMessage({ type: 'cover', buffer: rgba.buffer }, [rgba.buffer]);
      return;
    }

    if (msg.type === 'track') {
      const { index, seed } = msg;
      const track = TRACKS[index];
      const { samples, durationSec } = synthesizeTrack(track, index, seed);
      self.postMessage(
        { type: 'track', index, buffer: samples.buffer, durationSec },
        [samples.buffer]
      );
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: err?.message || String(err) });
  }
};
