# Aethoria

A scroll-controlled cinematic journey across six chapters and nine scenes in one persistent Canvas stage. Run `npm run dev` and open the Vite URL. Scroll with a wheel, a trackpad, or the keyboard. Navigation links `I`–`VI` move to each chapter, the discovery cue moves to Chapter I, and the wordmark or final `Return to the Clouds` action returns to the opening.

## Chapters and scenes

Configured in `src/cinema/chapters.ts` (`CHAPTERS`, `CREATOR_CHAPTER`, `SCENES`) and driven dynamically by `public/assets/asset-manifest.json`:

| Chapter | Scenes | Clip | Boundary transition |
| --- | --- | --- | --- |
| I · Beyond the Clouds | 01 · Reveal, 02 · Approach | `01-reveal.mp4`, `02-approach.mp4` | Direct cut (`01 → 02`) |
| II · Within the Kingdom | 03 · Interior | `03-interior.mp4` | Atmospheric mist (`02 → 03`) |
| III · The Royal Palace | 04 · Palace Approach, 05 · Throne Hall | `01-palace-approach.mp4`, `02-throne-approach.mp4` | Mist (`03 → 04`), doorway shadow (`04 → 05`) |
| IV · The Forgotten Sands | 06 · Desert Journey, 07 · Desert Relic | `01-desert-journey.mp4`, `02-desert-relic-approach.mp4` | Desert dust (`05 → 06`), doorway shadow (`06 → 07`) |
| V · The Eternal Waters | 08 · Water Journey, 09 · Final Horizon | `01-water-journey.mp4`, `02-final-horizon.mp4` | Mist (`07 → 08`), horizon veil (`08 → 09`), panoramic hold |
| VI · The Creator | Epilogue (`MAH` / Mohseen Ali Hawaldar) | Procedural obsidian + gold motes | Exposure fade from final horizon |

Default scroll distance is `42` viewports (`4` viewports per scene for Scenes 01–08, `5` viewports with a 20% panoramic end hold on Scene 09, and `5` viewports for Chapter VI). Production default is `60` frames per scene (`540` total frames) with restrained middle-24% adjacent-frame blending and `0.28s` exponential smoothing.

## Asset preparation and replacement

- Chapters I–II and template originals live in `assets-source/`; Chapters III–V source files live in `public/assets/chapter3/`, `chapter4/`, and `chapter5/`.
- Run `npm run assets:prepare` (`scripts/prepare-assets.mjs`) to probe sources with FFprobe, convert stills to WebP (`quality=85`), extract timestamp-accurate WebP sequences (`60` production frames + optional `150`/`20` dev variants, max width `1280`, `quality=80`), verify pixel decoding, and update `public/assets/asset-manifest.json`.
- Unchanged assets are skipped via SHA-256 and per-scene config matching (`sceneConfigs` or `scripts/asset-scenes.json` / `ASSET_SCENE_CONFIG`). Replacing an individual source file and running `npm run assets:prepare` updates only that asset and prunes orphaned `public/assets/prepared/` directories.
- `vite.config.ts` (`prepareLeanDist`) prunes `dist/` during `npm run build` to only the 9 production `60`-frame WebP sequences, referenced poster WebPs, and filtered `dist/assets/asset-manifest.json` (`~50.5 MiB` total), excluding raw PNGs, single-keyframe MP4s, unused template artifacts, and experimental `20`/`150`-frame sequences while keeping `public/assets/` intact.

## Performance laboratory

Press **P** in development or append `?lab` to the URL. Press **P**, **Escape**, or the close button to dismiss the panel. The panel is excluded from production builds.

Canvas searches ordered timestamps across all nine scenes using three concurrent fetch/decode slots, directional prefetching (`+8` ahead, `-2` behind), a resident decoded cache capped at up to 16 frames (`56 MiB` RGBA budget), and a 3-megapixel backing-store cap. Chapter VI particles draw inside the same GSAP ticker only when Chapter VI is active and `prefers-reduced-motion` is off.

## Deployment readiness

- Static Vite hosting (`npm ci && npm run build`, publish `dist/`).
- `public/_headers` configures `Cache-Control: public, max-age=31536000, immutable` for `/assets/prepared/*` and hashed JS/CSS bundles, and `max-age=0, must-revalidate` for `/index.html` and `/assets/asset-manifest.json`.

## Verification

Run `npm run lint` and `npm run build`. For automated Chromium verification across all six chapters and nine scenes against Vite dev (`5173`) and preview (`4173`), run:

```
node scripts/check-cinema.mjs
```

Set `CHROME_PATH`, `CINEMA_DEV_URL`, `CINEMA_PROD_URL`, `CINEMA_SCREENSHOT`, or `CINEMA_SCREENSHOT_DIR` as needed.

## Known limitations

- Provisional AI-generation watermarks remain in source assets until replaced with clean masters.
- Scene boundaries with perspective/biome cuts (`02→03` through `08→09`) are softened with atmospheric/shadow transitions rather than morphing.
- Physical laptop trackpad feel and real-device GPU/decoding performance require manual evaluation beyond headless Chromium checks.
