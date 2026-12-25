# Test Music Album

A free, ready-to-use 2-disc, 10-track synthesized test album for trying out music players, media servers (like Plex or Jellyfin), library organizers, and UI mockups.

## Get the Album

### 1. Customize & Download in Your Browser
**[Open the Web App →](https://bowuu.github.io/test-music-album/)**

- Pick your preferred format: **MP3**, **FLAC**, **Opus**, or **WAV** (with estimated `.zip` sizes).
- Customize **Album**, **Artist**, **Album Artist**, **Year**, or **Variation Seed** (use **Re-roll** for fresh melodies; browser starts with a random seed while the CLI defaults to `1337`).
- Audition **10-second track previews**, optionally overlay Album/Artist text onto `cover.jpg`, or download `cover.jpg` directly.
- Click **Generate & Download .zip** — everything runs **100% locally and offline-ready** using vendored libraries (zero external CDN requests):
  - **MP3** (vendored `lamejs`, CBR 256 kbps with ID3v2.3 tags & embedded cover) and **WAV** (pure JS with RIFF INFO tags) encode immediately with no extra download.
  - **FLAC** and **Opus** (FFmpeg native `opus` encoder) load ~32 MB of vendored `ffmpeg.wasm` on first run (cached by your browser).
  - Archives are packaged as fast, uncompressed `.zip` files (vendored `fflate`) ready for immediate playback or server import.
- Want to run the web app locally? Serve the repo over HTTP (e.g. `python -m http.server`) rather than opening `index.html` over `file://`, since browsers block ES module Web Workers on `file://`.

### 2. Download Pre-Built Archives
Don't want to wait for browser generation? Grab ready-made `.zip` files for every format (with CLI **MP3 V0** and `libopus`) directly from **[GitHub Releases](https://github.com/bowuu/test-music-album/releases)**.

## What's Inside

- **2 Discs, 10 Tracks** (~1:30–1:41 each, organized as `Artist/Album (Year)/1-01`–`1-05` and `2-01`–`2-05`):
  - **Disc 1:** Pop, Rock, Country, Latin Music, EDM
  - **Disc 2:** House, Metal / Hard Rock, Jazz, Classical, Folk
- **Cover Art & Tags:** Includes a `1024×1024` `cover.jpg` (burnt-orange vinyl design) and full track, disc, artist, and genre metadata.
- **Format Choices:**
  - **MP3** — 44.1 kHz stereo with ID3v2.3 tags (`TYER`/`TDAT`) and embedded cover art (CLI/Releases: **V0 ~256 kbps** `libmp3lame`; Browser: **CBR 256 kbps** `lamejs`).
  - **FLAC (`16-bit`, `~800 kbps`)** — 44.1 kHz lossless stereo (compression level 5) with Vorbis tags and embedded cover art.
  - **Opus (`128 kbps`)** — 48 kHz modern, compact high-efficiency stereo with Vorbis tags and folder `cover.jpg` (CLI: `libopus`; Browser/WASM: FFmpeg native `opus`).
  - **WAV (`16-bit`, `1411 kbps`)** — 44.1 kHz uncompressed stereo PCM with `RIFF INFO` tags (title, artist, album, year, genre, track; RIFF INFO has no standard `album_artist`/`disc` 4CCs) and folder `cover.jpg`.

## For Developers (Command-Line Usage)

If you'd like to generate the album from the terminal (requires **Node.js 18+**, zero npm dependencies; pure-JS WAV runs directly with no external tools, while MP3/FLAC/Opus use **`ffmpeg`** on `PATH` or fall back to vendored `vendor/ffmpeg/` WASM):

```bash
# Default (MP3 V0):
node generate_album.mjs

# Other formats (or comma-separated, e.g. --format mp3,flac):
node generate_album.mjs --format flac
node generate_album.mjs --format opus
node generate_album.mjs --format wav
node generate_album.mjs --format all --jobs 4

# Custom output directory & force-regenerate cover.jpg (native ffmpeg required for --regen-cover):
node generate_album.mjs --format flac --regen-cover --out ./output

# See all options:
node generate_album.mjs --help
```

Track synthesis runs in parallel worker threads (`--jobs`, synthesis capped at 4 workers), freshly synthesized PCM is normalized with exact ITU-R BS.1770-4 K-weighting + two-pass trim to `-14.0 LUFS` (sample peak ceiling `-1.41 dBFS`; inter-sample true peaks on lossless PCM can reach around `-0.6 dBTP` on bright transients and lossy encoders like MP3/Opus can overshoot slightly, and `--loudnorm` optionally enables FFmpeg's single-pass `loudnorm` filter), and running inside the repository root creates `.plexignore` if missing. Run regression tests with `node --test`.

## License

- **Code:** [MIT License](LICENSE)
- **Generated Audio & Artwork:** Public domain under **CC0 1.0 Universal** — free to use anywhere with no attribution required.
- **Vendored Browser Libraries:** `vendor/ffmpeg/` (`@ffmpeg/ffmpeg` MIT wrapper; `@ffmpeg/core` 0.12.10 compiled with `--enable-gpl`, GPL-2.0+), `vendor/fflate/` (MIT), and `vendor/lamejs/` (`@breezystack/lamejs`, LGPL-3.0).
