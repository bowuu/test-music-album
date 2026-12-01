# Test Music Album

A 2-disc, 20-track **MP3 V0** test album designed for testing music players, Plex (`app.plex.tv`) multi-disc libraries, UI layouts, and screenshot mockups.

## What's Inside

- **Album:** `Album Name Here`
- **Artist / Album Artist:** `Artist Name Here`
- **Format:** 44.1 kHz stereo MP3 V0 (`libmp3lame -q:a 0`), loudness-normalized (`-14 LUFS`, `-1.0 dBTP`), with ID3v2.3 tags and embedded `1024×1024` `cover.jpg`
- **Layout:** Flat Plex-compatible multi-disc structure (`1-01`..`1-10` and `2-01`..`2-10`)
- **20 Genre Tracks (~2:11–2:42 each):**
  - **Disc 1:** Hip-Hop, Pop, Rock, R&B, Country, Latin, EDM, Afrobeats, K-Pop, Trap
  - **Disc 2:** Phonk, House, Techno, Metal, Indie, Funk, Jazz, Reggae, Classical, Folk

## Regenerating

Requires **Node.js 18+** and **`ffmpeg`** on `PATH` (zero npm dependencies):

```powershell
node .\generate_album.mjs
# Force-regenerate cover.jpg as well:
node .\generate_album.mjs --regen-cover
```

[`.plexignore`](.plexignore) excludes the generator script and temporary files when Plex scans the folder.

## License

- **Code (`generate_album.mjs`, scripts):** [MIT License](LICENSE)
- **Generated Audio & Artwork (`*.mp3`, `cover.jpg`):** Dedicated to the public domain under **CC0 1.0 Universal** (no attribution required).
