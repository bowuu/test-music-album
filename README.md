# Test Music Album

A free, ready-to-use 2-disc, 10-track test album for trying out music players, media servers (like Plex or Jellyfin), library organizers, and UI mockups.

## Get the Album

### 1. Customize & Download in Your Browser
**[Open the Web App →](https://bowuu.github.io/test-music-album/)**

- Pick your preferred format: **MP3**, **FLAC**, **Opus**, or **WAV**.
- Optionally customize the **Album**, **Artist**, **Album Artist**, **Year**, or **Variation Seed** (re-roll for fresh melodies!).
- Click **Generate & Download .zip** — everything runs locally in your browser with nothing to install.

### 2. Download Pre-Built Archives
Don't want to wait for browser generation? Grab ready-made `.zip` files for every format directly from **[GitHub Releases](https://github.com/bowuu/test-music-album/releases)**.

## What's Inside

- **2 Discs, 10 Tracks** (~1:25–1:43 each, organized as `1-01`–`1-05` and `2-01`–`2-05`):
  - **Disc 1:** Pop, Rock, Country, Latin, EDM
  - **Disc 2:** House, Metal, Jazz, Classical, Folk
- **Cover Art & Tags:** Includes a `1024×1024` `cover.jpg` and full track, disc, artist, and genre metadata.
- **Format Choices:**
  - **MP3** — Best all-around compatibility with every player and device.
  - **FLAC** — Lossless audio with embedded cover art.
  - **Opus** — Modern, compact high-efficiency audio.
  - **WAV** — Uncompressed 16-bit stereo audio.

---

## For Developers (Command-Line Usage)

If you'd like to generate the album from the terminal (requires **Node.js 18+** and **`ffmpeg`** on `PATH`, with zero npm dependencies):

```bash
# Default (MP3):
node generate_album.mjs

# Other formats:
node generate_album.mjs --format flac
node generate_album.mjs --format opus
node generate_album.mjs --format wav
node generate_album.mjs --format all --jobs 4

# See all options:
node generate_album.mjs --help
```

## License

- **Code:** [MIT License](LICENSE)
- **Generated Audio & Artwork:** Public domain under **CC0 1.0 Universal** — free to use anywhere with no attribution required.
