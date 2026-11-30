# Aethoria

Phases 03–05 implement Chapter I, *Beyond the Clouds*, and Chapter II, *Within the Kingdom*, across three clips in one persistent stage. Run `npm run dev` and open the Vite URL. Scroll with a wheel, a trackpad, or the keyboard. The I and II navigation links move to their chapter introductions. The discovery cue moves to the reveal. The wordmark returns to the opening.

## Performance laboratory

Press **P** in development or append `?lab` to the URL. Press **P**, **Escape**, or the close button to dismiss the panel. The provisional default is the 150-frame sequences with a 0.25-second smoothing setting, twelve viewports of native scrolling, a 1.5× DPR ceiling, atmosphere enabled, and blending off. Smoothing is the time to close about 95% of a stationary target gap. Zero follows scroll progress directly.

Canvas searches the ordered timestamps in the manifest. The optional blend mixes adjacent samples only in the middle 14% of their time interval. Three concurrent fetch/decode slots and a directional prefetch window serve a shared timeline across the three scenes. The resident decoded cache for these images is capped at 15 frames across the whole journey. Directional prefetching crosses scene boundaries, with at most three fetch/decode operations in flight. The lab renderer selector configures the active scene independently. The reveal has 20, 60, and 150-frame variants; approach and interior currently have 150 each. Resizing preserves the last canvas image until the next draw. The backing store also has a three-megapixel cap.

Native MP4 switches source at scene boundaries and coalesces input to the latest target while a seek is outstanding. Its frame counter uses the verified 24 fps source. Reduced motion presents a static poster while the chapter text changes. If the OS requests reduced motion, the development panel offers an explicit motion preview for the current session.

## Compare the four modes on a laptop

1. Use the same browser, window size, display refresh rate, power mode, and input device. Start each run at the top. Open one of `?lab&renderer=20`, `?lab&renderer=60`, `?lab&renderer=150`, or `?lab&renderer=video`. These development-only entry points avoid loading another renderer first.
2. Keep the default controls identical across modes. With DevTools open, disable the browser cache and reload for a cold pass. For a warm pass, enable caching, traverse the clip, then repeat. Keep cold and warm observations separate.
3. Take about five seconds to scroll to the kingdom and five seconds to reverse. Pause halfway, then make several rapid changes of direction. Repeat each mode three times. Look at the cloud edges and buildings for visible steps, stalls, ghosting, and how quickly motion follows a reversal.
4. During motion, record the source changes per second, target and shown source times, p95 clock interval, long intervals, transfer size, and cache estimate. For video also record seek latency. A steady animation clock can coexist with stale footage. A coarse sequence can show a time gap even when its selected frame arrives immediately.
5. Switch modes halfway to compare the same view. Change one control at a time, first smoothing, then DPR, then blending. Recheck portrait and wide windows. Select the production renderer after comparing these observations on the target laptop.

### Metric definitions

| Reading | Interpretation |
| --- | --- |
| Animation clock, average and p95 | Wall-clock intervals between GSAP ticks in the latest 180 visible ticks. The long-interval count uses a 33.3 ms threshold. |
| Source changes | Changes to the drawn source index or observed video index in the previous second. A held frame contributes zero. |
| Target / shown | Zero-based frame indices in the **original video** and times in seconds. Canvas reports the drawn primary sample. Video uses the media timestamp from a presentation callback when supported. Its fallback is explicitly marked as a seeked-time estimate. |
| Seek latency | Time between assignment to the video's current time and the corresponding seeked event. Display can follow later. |
| Unique loaded / decoded | Distinct frames successfully loaded during this renderer session and the current decoded cache count. Video buffering belongs to the browser. |
| Decoded RGBA | Estimated resident cache bytes from width × height × 4 per image. Temporary decodes, canvas buffers, compositor surfaces, and GPU memory are outside this estimate. |
| Observed transfer | Sum of same-origin Resource Timing transfer sizes reported for the active media URLs during the session. Cache hits can report zero. MP4 range requests can surface late or incompletely. The separate manifest size is the full encoded file or sequence. |

## Verification

Run `npm run lint` and `npm run build`. Serve the build with `npm run preview`. The production experience excludes the panel and ignores lab query parameters.

For the repeatable Chromium smoke test, keep the development server on port 5173 and the production preview on 4173, then run `node scripts/check-cinema.mjs`. It uses the installed Chrome or Edge executable, a temporary profile, and the built-in Node WebSocket client. Set `CHROME_PATH`, `CINEMA_DEV_URL`, or `CINEMA_PROD_URL` to override discovery. An optional `CINEMA_SCREENSHOT` path saves the opening capture. Headless delivery timings describe that test environment.

## Project layout

- `src/App.tsx` loads all three scene manifests and supplies the opening typography.
- `src/cinema/CinematicStage.tsx` owns the pinned stage, responsive surfaces, shared clock, and renderer lifecycle.
- `src/cinema/media.ts` reads the existing manifest and defines the renderer interface.
- `src/cinema/canvas.ts` and `video.ts` implement the two rendering paths.
- `src/cinema/metrics.ts`, `Lab.tsx`, and `Lab.css` implement development instrumentation and controls.
- `public/assets/asset-manifest.json` maps source media to prepared images, ordered timestamps, dimensions, and sizes. The Phase 01 script is available through `npm run assets:prepare`.

## Source continuity and remaining limits

The reveal ending and approach opening share the same aerial viewpoint, dominant palace and amphitheatre geometry, warm left-side illumination, and blue-green landscape. Small geometry and framing differences remain. Their direct cut carries the forward camera motion into the descent.

The approach ending and interior opening have a substantial perspective change. The interior starts lower, the bridge changes from a right-hand diagonal to a left foreground diagonal, and the gate towers, windows, railings, and palace proportions change. Both clips move toward the gate, but the apparent camera path jumps. The interior is also sharper with somewhat stronger contrast. A short ivory atmospheric veil covers 0.44 seconds of source timeline around that cut and peaks at 68% opacity. There is no image crossfade across clip boundaries. The veil softens the edit but cannot make those incompatible viewpoints geometrically continuous. A slow scroll can still reveal the mismatch. Source watermark graphics are visible.

The new approach sequence is 150 frames at native 1280×720. The interior sequence is 150 frames downsampled from 1920×1080 to 1280×720. Both use WebP quality 80, include source frames 0 and 239, and retain source PTS and timestamps in the manifest. The source videos remain available in public and in assets-source.

The shared timeline uses three ten-second scene slots, matching the probed source video durations. Each scene's final sample is 9.958333 seconds. Future clips of different durations will require adapting these slots. Canvas memory estimates omit browser and compositor allocations. Fast jumps on a slow connection retain the last valid picture until the target arrives. Native MP4 may pause visibly when changing its source; Canvas is the production default.

Verification covers cold and warm forward/reverse journeys, both boundaries, rapid jumps, renderer handoffs, resized DPR, scroll-distance changes, reduced motion, cleanup and production lab exclusion in installed Chromium. Physical trackpad feel and target-laptop visual performance still require manual evaluation.
#   A e t h o r i a  
 