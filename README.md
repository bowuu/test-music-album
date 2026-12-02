# Test Music Album

A 2-disc, 10-track test album designed for audio player testing, multi-disc libraries, UI layouts, and screenshot mockups. Supports **MP3**, **FLAC**, **Opus**, and **WAV**.

> **[Open the Browser Generator → https://bowuu.github.io/test-music-album/](https://bowuu.github.io/test-music-album/)**
> Generate and download the album as a `.zip` directly in your browser (no Node.js or `ffmpeg` install required), or grab pre-built `.zip` files from **[GitHub Releases](https://github.com/bowuu/test-music-album/releases)**.

## What's Inside

- **Album:** `Album Name`
- **Artist / Album Artist:** `Artist Name`
- **Formats (selectable via `--format` or in the web app):**
  - `mp3` (default): 44.1 kHz stereo MP3 V0 (`libmp3lame -q:a 0` in CLI; 256 kbps `lamejs` in browser), ID3v2.3 tags, embedded `1024×1024` `cover.jpg`
  - `flac`: 44.1 kHz 16-bit stereo FLAC (`-compression_level 8`), Vorbis tags, embedded `1024×1024` `cover.jpg`
  - `opus`: 48 kHz stereo Opus at 192 kbps VBR (`libopus -b:a 192k`), Vorbis tags, uses folder `cover.jpg`
  - `wav`: 44.1 kHz 16-bit stereo PCM WAV (uncompressed, uses folder `cover.jpg`)
- **Processing:** Loudness-normalized (`-14 LUFS`, `-1.0 dBTP`)
- **Layout:** Flat multi-disc folder structure (`1-01`..`1-05` and `2-01`..`2-05`)
- **10 Genre Tracks (~1:25–1:43 each):**
  - **Disc 1:** Pop, Rock, Country, Latin, EDM
  - **Disc 2:** House, Metal, Jazz, Classical, Folk

## Option 1: Download Pre-built `.zip` Archives (No Install)

Pre-generated `.zip` archives for **MP3**, **FLAC**, **Opus**, and **WAV** are built automatically by [`.github/workflows/release.yml`](.github/workflows/release.yml) and available on **[GitHub Releases](https://github.com/bowuu/test-music-album/releases)**.

## Option 2: Browser Web App (No Node.js or `ffmpeg` Install)

Use the hosted web app at **[https://bowuu.github.io/test-music-album/](https://bowuu.github.io/test-music-album/)** (or serve [`index.html`](index.html) locally with `python -m http.server`).

- Runs the exact same pure-JS DSP synthesizer ([`album_core.mjs`](album_core.mjs)) inside a Web Worker ([`synth.worker.js`](synth.worker.js)).
- **MP3** (`lamejs`, ~150 KB) and **WAV** (16-bit, pure JS) encode directly without `ffmpeg.wasm`.
- **FLAC** and **Opus** load `ffmpeg.wasm` (~25 MB on first run) for in-browser encoding.
- Lets you customize Album, Artist, Album Artist, and Year before generating.

## Option 3: Regenerating Locally via CLI

Requires **Node.js 18+** and **`ffmpeg`** on `PATH` (zero npm dependencies):

```powershell
# Default (MP3 V0):
node .\generate_album.mjs

# FLAC (~500 kbps):
node .\generate_album.mjs --format flac

# 192 kbps Opus:
node .\generate_album.mjs --format opus

# 16-bit WAV:
node .\generate_album.mjs --format wav

# All formats at once (with 4 concurrent ffmpeg jobs):
node .\generate_album.mjs --format all --jobs 4

# Custom output directory & force-regenerate cover.jpg:
node .\generate_album.mjs --format flac --regen-cover --out .\output

# Show all options:
node .\generate_album.mjs --help
```

## License

- **Code (`generate_album.mjs`, `album_core.mjs`, `synth.worker.js`, `index.html`):** [MIT License](LICENSE)
- **Generated Audio & Artwork (`*.mp3`, `*.flac`, `*.opus`, `*.wav`, `cover.jpg`):** Dedicated to the public domain under **CC0 1.0 Universal** (no attribution required).
- **Third-Party Runtime Dependencies (loaded at runtime, not bundled in this repo):**
  - `ffmpeg` / `ffmpeg.wasm` (LGPL v2.1+ / GPL depending on build)
  - `lamejs` (LGPL-3.0)
  - `JSZip` (MIT / GPLv3)
