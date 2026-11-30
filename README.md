# Aethoria

A scroll-controlled cinematic journey across five chapters and nine scenes in one persistent Canvas stage. Run `npm run dev` and open the Vite URL. Scroll with a wheel, a trackpad, or the keyboard. Navigation links `I`–`V` move to each chapter introduction, the discovery cue moves to Chapter I, and the wordmark or final `Return to the Clouds` action returns to the opening.

## Chapters and scenes

Configured in `src/cinema/chapters.ts` (`CHAPTERS`, `SCENES`) and driven dynamically by `public/assets/asset-manifest.json`:

| Chapter | Scenes | Clip | Boundary transition |
| --- | --- | --- | --- |
| I · Beyond the Clouds | 01 · Reveal, 02 · Approach | `01-reveal.mp4`, `02-approach.mp4` | Direct cut (`01 → 02`) |
| II · Within the Kingdom | 03 · Interior | `03-interior.mp4` | Atmospheric mist (`02 → 03`) |
| III · The Royal Palace | 04 · Palace Approach, 05 · Throne Hall | `01-palace-approach.mp4`, `02-throne-approach.mp4` | Mist (`03 → 04`), doorway shadow (`04 → 05`) |
| IV · The Forgotten Sands | 06 · Desert Journey, 07 · Desert Relic | `01-desert-journey.mp4`, `02-desert-relic-approach.mp4` | Desert dust (`05 → 06`), doorway shadow (`06 → 07`) |
| V · The Eternal Waters | 08 · Water Journey, 09 · Final Horizon | `01-water-journey.mp4`, `02-final-horizon.mp4` | Mist (`07 → 08`), horizon veil (`08 → 09`), panoramic end hold |

Default scroll distance is 37 viewports (`4` viewports per scene for Scenes 01–08, `5` viewports with a 16% panoramic end hold on Scene 09).

## Asset preparation and replacement

- Chapters I–II and template originals live in `assets-source/`; Chapters III–V source files live in `public/assets/chapter3/`, `chapter4/`, and `chapter5/`.
- Run `npm run assets:prepare` (`scripts/prepare-assets.mjs`) to probe sources with FFprobe, convert stills to WebP (`quality=85`), extract timestamp-accurate WebP sequences (`150` frames, max width `1280`, `quality=80` by default; `20/60/150` variants on `01-reveal`), verify pixel decoding, and update `public/assets/asset-manifest.json`.
- Unchanged assets are skipped via SHA-256 and per-scene config matching (`sceneConfigs` or `scripts/asset-scenes.json` / `ASSET_SCENE_CONFIG`). To replace an individual image or video, replace the source file and re-run `npm run assets:prepare`; stale unreferenced directories under `public/assets/prepared/` are pruned automatically.
- `vite.config.ts` excludes raw `chapter*/images/*.png` source directories from `dist/` during `npm run build` while keeping `public/assets/` intact.

## Performance laboratory

Press **P** in development or append `?lab` to the URL. Press **P**, **Escape**, or the close button to dismiss the panel. The provisional default uses 150-frame WebP sequences with `0.25s` smoothing, `37` viewports of native scrolling, `1.5×` DPR cap, atmospheric overlays enabled, and adjacent-frame blending off.

Canvas searches the ordered timestamps in the shared manifest across all nine scenes. Three concurrent fetch/decode slots and a directional prefetch window (`+8` ahead, `-2` behind) share a resident decoded cache capped at up to 16 frames (`56 MiB` RGBA budget) and a 3-megapixel backing-store cap. Native MP4 mode (`?lab&renderer=video`) switches sources at scene boundaries; because the source MP4s contain only 1–2 keyframes across 240 frames, Canvas WebP sequences are the production default. Reduced motion presents the static opening poster while preserving chapter navigation.

## Verification

Run `npm run lint` and `npm run build`. Serve the build with `npm run preview`. The production build excludes the laboratory panel and ignores `?lab` / `?renderer` query parameters.

For the automated Chromium verification across all five chapters and nine scenes, run the Vite dev server on port `5173` and production preview on port `4173`, then run:

```
node scripts/check-cinema.mjs
```

Set `CHROME_PATH`, `CINEMA_DEV_URL`, `CINEMA_PROD_URL`, `CINEMA_SCREENSHOT`, or `CINEMA_SCREENSHOT_DIR` as needed.

## Project layout

- `src/App.tsx` loads the journey manifest once and renders the opening typography.
- `src/cinema/chapters.ts` defines the modular chapter, scene, transition, and overlay configuration.
- `src/cinema/media.ts` caches and parses `public/assets/asset-manifest.json`.
- `src/cinema/journey.ts` computes dynamic scene windows, scroll-to-time mapping, boundary veils, and multi-scene video switching.
- `src/cinema/CinematicStage.tsx` owns the pinned stage, GSAP scroll timeline, chapter navigation, and renderer lifecycle.
- `src/cinema/canvas.ts` and `src/cinema/video.ts` implement Canvas WebP scrubbing and native MP4 comparison mode.
- `src/cinema/metrics.ts`, `src/cinema/Lab.tsx`, and `src/cinema/Lab.css` provide development-only instrumentation.

## Known limitations

- Provisional AI-generation watermarks remain in source assets until replaced with clean masters.
- Several scene boundaries have inherent perspective/biome cuts (`02→03`, `03→04`, `04→05`, `05→06`, `06→07`, `07→08`, `08→09`), softened with lightweight atmospheric/shadow transitions rather than morphing.
- Physical laptop trackpad feel and real-device GPU/decoding performance require manual evaluation beyond headless Chromium checks.
