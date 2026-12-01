# Test Music Album

A 2-disc, 20-track test album designed for audio player testing, multi-disc libraries, UI layouts, and screenshot mockups. Supports **MP3 V0**, **FLAC (~500 kbps)**, and **192 kbps Opus**.

## What's Inside

- **Album:** `Album Name Here`
- **Artist / Album Artist:** `Artist Name Here`
- **Formats (selectable via `--format`):**
  - `mp3` (default): 44.1 kHz stereo MP3 V0 (`libmp3lame -q:a 0`), ID3v2.3 tags, embedded `1024×1024` `cover.jpg`
  - `flac`: 44.1 kHz 16-bit stereo FLAC (`-compression_level 8`), Vorbis tags, embedded `1024×1024` `cover.jpg`
  - `opus`: 48 kHz stereo Opus at 192 kbps VBR (`libopus -b:a 192k`), Vorbis tags, uses folder `cover.jpg`
- **Processing:** Loudness-normalized (`-14 LUFS`, `-1.0 dBTP`)
- **Layout:** Flat multi-disc folder structure (`1-01`..`1-10` and `2-01`..`2-10`)
- **20 Genre Tracks (~2:11–2:42 each):**
  - **Disc 1:** Hip-Hop, Pop, Rock, R&B, Country, Latin, EDM, Afrobeats, K-Pop, Trap
  - **Disc 2:** Phonk, House, Techno, Metal, Indie, Funk, Jazz, Reggae, Classical, Folk

## Regenerating

Requires **Node.js 18+** and **`ffmpeg`** on `PATH` (zero npm dependencies):

```powershell
# Default (MP3 V0):
node .\generate_album.mjs

# FLAC (~500 kbps):
node .\generate_album.mjs --format flac

# 192 kbps Opus:
node .\generate_album.mjs --format opus

# All formats at once (with 4 concurrent ffmpeg jobs):
node .\generate_album.mjs --format all --jobs 4

# Custom output directory & force-regenerate cover.jpg:
node .\generate_album.mjs --format flac --regen-cover --out .\output

# Show all options:
node .\generate_album.mjs --help
```

## License

- **Code (`generate_album.mjs`, scripts):** [MIT License](LICENSE)
- **Generated Audio & Artwork (`*.mp3`, `*.flac`, `*.opus`, `cover.jpg`):** Dedicated to the public domain under **CC0 1.0 Universal** (no attribution required).
