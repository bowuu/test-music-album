# Test Music Album

A free, ready-to-use 2-disc, 10-track synthesized test album for trying out music players, media servers (like Plex or Jellyfin), library organizers, and UI mockups.

## Get the Album

### 1. Customize & Download in Your Browser
**[Open the Web App →](https://bowuu.github.io/test-music-album/)**

- Pick your preferred format: **MP3**, **FLAC**, **Opus**, or **WAV**.
- Customize **Album**, **Artist**, **Album Artist**, **Year**, or **Variation Seed** (use **Re-roll** for fresh melodies).
- Click **Generate & Download .zip** — everything runs locally in your browser via a Web Worker with nothing to install.
  - **MP3** (`lamejs`, CBR 256 kbps) and **WAV** (pure JS with RIFF INFO tags) encode immediately in the browser with no extra download.
  - **FLAC** and **Opus** (FFmpeg native `opus` encoder) download ~32 MB for vendored `ffmpeg.wasm` on first run.
  - Archives are packaged as fast, uncompressed `.zip` files (`fflate`) ready for immediate playback or server import.
- Want to run the web app locally? Serve the repo over HTTP (e.g. `python -m http.server`) rather than opening `index.html` over `file://`, since browsers block ES module Web Workers on `file://`.

### 2. Download Pre-Built Archives
Don't want to wait for browser generation? Grab ready-made `.zip` files for every format directly from **[GitHub Releases](https://github.com/bowuu/test-music-album/releases)**.

## What's Inside

- **2 Discs, 10 Tracks** (~1:25–1:43 each, organized as `Artist/Album (Year)/1-01`–`1-05` and `2-01`–`2-05`):
  - **Disc 1:** Pop, Rock, Country, Latin Music, EDM
  - **Disc 2:** House, Metal / Hard Rock, Jazz, Classical, Folk
- **Cover Art & Tags:** Includes a `1024×1024` `cover.jpg` (burnt-orange vinyl design) and full track, disc, artist, and genre metadata.
- **Format Choices:**
  - **MP3 (`~256 kbps` / V0)** — 44.1 kHz stereo with ID3v2.3 tags and embedded cover art; best all-around compatibility.
  - **FLAC (`16-bit`, `~800 kbps`)** — 44.1 kHz lossless stereo (compression level 5) with Vorbis tags and embedded cover art.
  - **Opus (`128 kbps`)** — 48 kHz modern, compact high-efficiency stereo with Vorbis tags and folder `cover.jpg`.
  - **WAV (`16-bit`, `1411 kbps`)** — 44.1 kHz uncompressed stereo PCM with folder `cover.jpg`.

## For Developers (Command-Line Usage)

If you'd like to generate the album from the terminal (requires **Node.js 18+**, zero npm dependencies; uses **`ffmpeg`** on `PATH` when available, or falls back to vendored `vendor/ffmpeg/` WASM):

```bash
# Default (MP3 V0):
node generate_album.mjs

# Other formats (or comma-separated, e.g. --format mp3,flac):
node generate_album.mjs --format flac
node generate_album.mjs --format opus
node generate_album.mjs --format wav
node generate_album.mjs --format all --jobs 4

# Custom output directory & force-regenerate cover.jpg:
node generate_album.mjs --format flac --regen-cover --out ./output

# See all options:
node generate_album.mjs --help
```

All formats are BS.1770-normalized to `-14 LUFS` in pure JS (`--loudnorm` optionally enables FFmpeg's single-pass `loudnorm` pass), and running inside the repository root creates `.plexignore` if missing. Run regression tests with `node --test`.

## License

- **Code:** [MIT License](LICENSE)
- **Generated Audio & Artwork:** Public domain under **CC0 1.0 Universal** — free to use anywhere with no attribution required.
