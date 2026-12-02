# Test Music Album

A 2-disc, 10-track test album designed for audio player testing, multi-disc libraries, UI layouts, and screenshot mockups. Supports **MP3 V0**, **FLAC (~500 kbps)**, and **192 kbps Opus**.

## What's Inside

- **Album:** `Album Name`
- **Artist / Album Artist:** `Artist Name`
- **Artwork:** `1024×1024` `cover.jpg` (vinyl record with outer amber glow and `"ALBUM ART"` typography)
- **Formats (selectable via `--format`):**
  - `mp3` (default): 44.1 kHz stereo MP3 V0 (`libmp3lame -q:a 0`), ID3v2.3 tags (`track=1/5`, `disc=1/2`), embedded `cover.jpg`
  - `flac`: 44.1 kHz 16-bit stereo FLAC (`-compression_level 8`), Vorbis tags (`TRACKNUMBER`/`TRACKTOTAL`, `DISCNUMBER`/`DISCTOTAL`), embedded `cover.jpg`
  - `opus`: 48 kHz stereo Opus at 192 kbps VBR (`libopus -b:a 192k`), Vorbis tags, uses folder `cover.jpg`
- **Processing:** Loudness-normalized (`-14 LUFS`, `-1.0 dBTP`)
- **Layout:** `Artist Name/Album Name (2026)/` with flat multi-disc naming (`1-01 - Pop Track`..`1-05 - EDM Track` and `2-01 - House Track`..`2-05 - Folk Track`, ~30 MB total for MP3 V0)
- **10 Genre Tracks (~1:25–1:43 each):**
  - **Disc 1:** Pop, Rock, Country, Latin, EDM
  - **Disc 2:** House, Metal, Jazz, Classical, Folk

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
