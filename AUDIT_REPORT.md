# Deep Audit Report — `test-music-album`

**Date:** 2026-12-24  
**Branch:** `audit/deep-pass-2026-12-24`  
**Stack:** Static browser web app (HTML/CSS/ESM + Web Workers + vendored `lamejs`, `fflate`, `ffmpeg.wasm`), Node.js CLI (`generate_album.mjs`), shared pure-JS DSP core (`album_core.mjs`), GitHub Actions CI/Release workflows.  
**Activated Modules:** Universal Core + Module 1 (Web App UI/UX, Accessibility & Live Browser QA).  
**Baseline:** `node --test` 9/9 passed (28.5s); live browser check on `http://127.0.0.1:8765/` had zero console/CSP errors and zero external CDN requests; JS `measureLufsBS1770` matched FFmpeg `ebur128` (`-14.00` vs `-14.0 LUFS`).

---

## Prioritized Findings

### CRITICAL

1. **[FIXED] CSS Grid `min-width: auto` blowout causes 81px column overlap on desktop & horizontal overflow on mobile** — `index.html:60-76`, `index.html:320-335`
   - **Root cause:** `.grid` uses `grid-template-columns: 280px 1fr` (and `1fr` at `<=780px`), while `.stack`, `.card`, and `.cli-box` lack `min-width: 0`. The `white-space: nowrap` `#cliCmd` forces the left `.stack` and `.card`s to `382px` wide, overlapping `81px` under the right card at `1280×900` (clipping `#cliCmd` and completely occluding `#copyCliBtn`), and causing `~23px` horizontal overflow at `390×844`.
   - **Fix:** Use `grid-template-columns: 280px minmax(0, 1fr)` (`minmax(0, 1fr)` on mobile), and add `min-width: 0` on `.stack`, `.card`, and `.cli-box`.

### HIGH

2. **[FIXED] Cancelling during `ffmpeg.wasm` load/exec reports `Error: called FFmpeg.terminate()` instead of `Cancelled.`** — `app.js:516-548`, `app.js:665-676`, `app.js:728-737`
   - **Root cause:** `FFmpeg.terminate()` rejects pending promises with `ERROR_TERMINATED` (a plain `Error`), not `AbortError`. `generateBtn`'s `catch` block only checks `err?.name === 'AbortError'`.
   - **Fix:** Treat `err?.name === 'AbortError' || signal.aborted` as cancellation in `generateBtn` (and avoid re-logging terminal errors after cancel).

3. **[FIXED] Cover encoding async race, silent failures, and double-click window before generation lock** — `app.js:353-377`, `app.js:394-398`, `app.js:569-585`
   - **Root cause:**
     - `encodeCurrentCover()` runs asynchronously on every `metaAlbum`/`metaArtist` keystroke with no sequence guard; a slower `toBlob()` can overwrite a newer `coverJpegBytes`.
     - `change`/`input` listeners swallow errors (`.catch(() => {})`), leaving stale cover bytes silently.
     - `await encodeCurrentCover()` in `generateBtn` runs *outside* `try/catch` and *before* `activeAbort = abort` / `generateBtn.disabled = true`, allowing double-click concurrent runs and unhandled rejections.
   - **Fix:** Add a `coverEncodeSeq` guard to discard stale `toBlob()` completions, surface errors cleanly in `#coverStatus`, lock `activeAbort` / disable buttons *before* awaiting `encodeCurrentCover()`, and move it inside `try/catch`.

4. **[FIXED] Track preview gets permanently stuck on `"Error"` and defers `AudioContext` creation past `await`** — `app.js:460-505`
   - **Root cause:**
     - Non-`AbortError` exceptions in `startPreview()` never clear `previewBtnActive`/`previewAbort`, so the 2-second timeout check `if (previewBtnActive !== btn)` stays false forever and clicking the button merely resets instead of retrying.
     - `new AudioContext()` and `previewCtx.resume()` run *after* awaiting the synthesis worker, which breaks autoplay/user-gesture activation in Safari/strict browsers.
   - **Fix:** Create/resume `AudioContext` synchronously inside the click handler (with fallback if `{ sampleRate: SR }` is rejected), clear `previewBtnActive`/`previewAbort` on failure, and disable preview buttons while full album generation is active.

### MEDIUM

5. **[FIXED] `stepTime()` can return negative sample indices on bar 1 beat 1, silently dropping opening downbeats** — `album_core.mjs:3151-3162`
   - **Root cause:** Acoustic tracks apply `±2–2.4ms` micro-timing jitter (`stepTime(0, 0, jit)`), yielding negative `start` values ~50% of the time. Every `add*` function returns early when `s0 < 0`, dropping opening kick/clave/shaker/bass/chord/ride notes.
   - **Fix:** Clamp `stepTime` return value with `Math.max(0, ...)`.

6. **[FIXED] `#cliCmd` omits `--album-artist "Artist Name"` when artist changes and Album Artist is explicitly reverted to default** — `app.js:195-197`
   - **Root cause:** Condition checks `meta.albumArtist !== meta.artist && meta.albumArtist !== ALBUM_META.albumArtist`, but `generate_album.mjs` defaults `albumArtist` to `--artist` whenever `--artist` is explicitly passed.
   - **Fix:** Change condition to `if (meta.albumArtist !== meta.artist)`.

7. **[FIXED] Invalid calendar dates (e.g. `2026-13-45`) produce invalid ID3v2.3 `TDAT` frames and no browser warning** — `album_core.mjs:337-341`, `app.js:158-165`
   - **Root cause:** Regex `/^(\d{4})-(\d{2})-(\d{2})$/` checks digits only, not calendar validity. Also `app.js` sets `aria-invalid="true"` on a soft non-blocking `#metaYear` warning.
   - **Fix:** Add shared `isValidIsoDate()` helper in `album_core.mjs` (UTC round-trip check), emit `TYER` without bogus `TDAT` when `MM-DD` is invalid, warn in `app.js` for invalid dates, and reserve `aria-invalid="true"` for blocking errors (`#metaSeed`).

8. **[FIXED] Web app accessibility gaps (landmark, table semantics, `aria-describedby`, explicit label `for`)** — `index.html:356-456`, `app.js:507-516`
   - **Root cause:** Missing `<main>` landmark, Disc 1/2 tables lack `<caption>` and `<th scope="col">`, `#metaSeed`/`#metaYear` lack `aria-describedby="validationMsg"`, and wrapping `<label>` tags without `for` reported empty accessible names in Chromium's accessibility snapshot.
   - **Fix:** Wrap the layout grid in `<main>`, add explicit `for`/`id` pairings on metadata fields, add `aria-describedby="validationMsg"` on `#metaSeed` and `#metaYear`, and add `<caption class="sr-only">` + `<th scope="col">` to track tables.

9. **[FIXED] `createSynthPool` lacks worker `'exit'` handling and leaves promises unsettled on `close()`** — `generate_album.mjs:289-326`
   - **Root cause:** If a worker exits unexpectedly without firing `'error'`, its pending promise hangs forever and dead workers stay in `activeWorkers`/`idle`. Calling `close()` terminates workers without rejecting pending promises.
   - **Fix:** Add `'exit'` handler to remove dead workers and reject remaining pending promises when `!closed`; reject pending promises cleanly inside `close()`.

10. **[FIXED] `runFfmpegWasmAtomic` leaks `input.raw` in MEMFS if reading `cover.jpg` fails; `getWasmCore` caches failed promise** — `generate_album.mjs:332-352`, `generate_album.mjs:440-460`
    - **Root cause:** `fs.readFileSync(coverHostPath)` runs after `core.FS.writeFile(memIn, bytes)` outside the inner `try/finally`. `wasmCorePromise` is never cleared on initialization failure.
    - **Fix:** Move cover read/write inside the inner `try/finally` and reset `wasmCorePromise = null` in `.catch()`.

11. **[FIXED] Unnecessary `cover.jpg` write into `ffmpeg.wasm` MEMFS during Opus generation** — `app.js:607-609`
    - **Root cause:** Checks `if (ffmpeg)` instead of `if (ffmpeg && format.embedCover)`. Opus uses folder `cover.jpg` only.
    - **Fix:** Gate on `if (ffmpeg && format.embedCover)`.

12. **[FIXED] Missing GPL-2.0+ attribution for `vendor/ffmpeg/ffmpeg-core.wasm` (built with `--enable-gpl`)** — `README.md:50`, `vendor/ffmpeg/LICENSE`, `vendor/lamejs/LICENSE`
    - **Root cause:** `ffmpeg-core.wasm -L` reports `--enable-gpl` (GPL-2.0+), and `vendor/ffmpeg/` has no `LICENSE` file; `README.md` omits `@ffmpeg/ffmpeg` (MIT) and `@ffmpeg/core` (GPL-2.0+) licenses. `vendor/lamejs/LICENSE` is also only a 12-line FAQ snippet rather than the full LGPL-3.0 text.
    - **Safe fix:** Update `README.md` attribution accurately now; bundling full upstream license files is listed under decisions below.

### LOW

13. **[FIXED] Cache-busting mismatch: `album_core.mjs` has no `?v=` query parameter** — `index.html:470`, `app.js:11`, `app.js:43`, `synth.worker.js:1`
    - **Root cause:** `app.js` and `synth.worker.js` carry `?v=2`, while `album_core.mjs` is unversioned, risking stale-core/new-app mismatch after deployment.
    - **Fix:** Align browser imports to `?v=3` consistently across `index.html`, `app.js`, and `synth.worker.js`.

14. **[FIXED] `encodeWav()` silently encodes unsupported `bitDepth` values as 16-bit while writing the bogus header value** — `album_core.mjs:244-275`
    - **Fix:** Throw `RangeError` unless `bitDepth === 16 || bitDepth === 24`.

15. **[FIXED] `previewCache` retains up to ~68 MB Float32 PCM during WAV generation** — `app.js:440`, `app.js:585`
    - **Fix:** Clear `previewCache` when full album generation starts (low cost to re-synthesize a 10s preview).

16. **[FIXED] Case-sensitive Windows path checks (`startsWith` / `===`) and `isMain` detection** — `generate_album.mjs:552`, `generate_album.mjs:565`, `generate_album.mjs:646`
    - **Fix:** Add `isInsideDir(child, parent)` helper using `path.relative`, and compare resolved paths case-insensitively on `win32`.

17. **[FIXED] Abort prefetched `pendingSynth` listener on non-cancel errors; guard `quoteShellArg` newlines** — `app.js:58-62`, `app.js:728-737`
    - **Fix:** Call `abort.abort()` in `catch` for non-cancel failures so `pendingSynth` cleanup fires cleanly, and strip `\r`/`\n` in `quoteShellArg`.

18. **[FIXED] CI & docs polish: `test.yml` least-privilege `permissions`, `release.yml` probe all 4 formats, `README.md` accuracy** — `.github/workflows/test.yml`, `.github/workflows/release.yml:60`, `README.md:45`, `generate_album.mjs:55`
    - **Fix:** Add `permissions: contents: read` to `test.yml`, extend `release.yml` `ffprobe` check to all 4 formats (`mp3`, `flac`, `opus`, `wav`), note `--jobs` caps synthesis workers at 4, and clarify PCM vs lossy true peak in `README.md`.

---

## Architectural / Asset Decisions (Resolved)

- **[FIXED] Regenerate committed MP3s in `Artist Name/Album Name (2026)/`:**
  - Regenerated all 10 tracks with `node generate_album.mjs --format mp3 --jobs 4` (native `ffmpeg`, `10.0s`). Verified with `ffmpeg -af ebur128=peak=true`: 9 tracks at `-14.0 LUFS` and Latin at `-14.1 LUFS` (up from `-12.8` to `-13.7 LUFS`). Lossy MP3 inter-sample true peaks range from `-0.3` to `-1.7 dBFS` (noted in `README.md`).
- **[FIXED] Add full upstream license files for vendored dependencies:**
  - Added `vendor/ffmpeg/LICENSE` (MIT for `@ffmpeg/ffmpeg` wrapper + verbatim GNU GPL v2.0 for `--enable-gpl` `@ffmpeg/core` 0.12.10, with upstream source links) and expanded `vendor/lamejs/LICENSE` with verbatim GNU LGPL v3.0 + GNU GPL v3.0 while preserving the original LAME notice.
- **[DECIDED — KEEP] Browser Opus encoder remains FFmpeg's built-in `opus` encoder:**
  - Avoids the documented `libopus` WASM memory errors.
