# Website performance audit

December 9, 2026 · Baseline commit `6965d02` · Next.js 16.4.5 production builds

## Browser results

Medians from five fresh Chromium contexts per scenario. The desktop viewport was 1440 × 900. The mobile run used Playwright’s Pixel 7 viewport (412 × 839 at DPR 2.625), 4× CPU throttling, 10 Mbps down and 80 ms added latency. Both builds used the same deterministic ownership fixture on the real map geometry. Static assets came from Next.js. The mobile run used software rendering. A separate desktop run used the Radeon RX 9060 XT with Chromium GPU compositing and rasterization enabled.

| Metric | Baseline | Updated |
| --- | ---: | ---: |
| Initial map imagery per cold visit | 5.32 MB | 285 KB |
| Map layer SVG roots at overview | 688 | 1 |
| Desktop map LCP, software | 1,100 ms | 256 ms |
| Desktop map LCP, Radeon | 1,076 ms | 472 ms |
| Mobile-emulated map LCP | 5,688 ms | 792 ms |
| Desktop home splash removal | 901 ms | 343 ms |
| Mobile-emulated home splash removal | 1,255 ms | 1,017 ms |
| Mobile-emulated map splash removal | 1,802 ms | 1,524 ms |
| Desktop map main-thread task time during input, Radeon | 1,448 ms | 547 ms |
| Desktop map JavaScript heap after input, Radeon | 28.9 MiB | 15.1 MiB |
| Desktop map largest frame interval during input, Radeon | 600 ms | 33.3 ms |
| Desktop map p95 frame interval, Radeon | 16.8 ms | 16.8 ms |
| Mobile-emulated pan and pinch p95 frame interval | 50.0 ms | 33.3 ms |
| Mobile-emulated pan and pinch frame intervals over 25 ms | 14 | 2 |
| Mobile-emulated map JavaScript heap after input | 29.4 MiB | 19.9 MiB |

On the mobile map, first contentful paint measured 344 ms before and 368 ms after. The sum of startup long-task time above 50 ms rose from 387 ms to 413 ms in the recorded window. The map’s 86% LCP reduction came mainly from removing the eager full-resolution image. The first territory frame still took about 1.2 s. Desktop home LCP went from 500 ms to 316 ms and mobile-emulated home LCP stayed at 752 ms. Map resource requests went from 45 to 42 on desktop and 32 to 29 on mobile.

The initial map measurement ends before interaction. At deep zoom the browser still loads the original 4262 × 6644 WebP. The 1066 × 1662 preview has about 6.8 MiB of RGBA pixels and the full image about 108 MiB. Those are decoded sizes calculated from dimensions, separate from the measured JavaScript heap and browser GPU allocations. Frame samples are animation callback intervals during scripted input. They exclude presentation timing and field INP.

## Changes supported by the measurements

- **Map renderer.** One SVG contains the territory groups. The camera writes its transform once per animation frame and React updates zoom-dependent labels and the padded viewport. Land view, trade routes, territory interaction, and history continue to use their existing renderers and data. A Detlas zoom comparison exercised the same source artwork, guild labels, outlines, and trade routes. The viewport scans roughly 700 bounds only when its padded area or data changes. An additional spatial index has no demonstrated benefit at this size.
- **Map assets and requests.** The overview uses the preview when it can cover the viewport’s pixel density. The original source crossfades in when zoom settles past that density and releases on return to overview. Live visits defer season and guild-list requests until their consumers open. Direct history visits skip the live ownership request. A prototype with 117 pixel-preserving 512-pixel tiles totalled 29.6 MB, compared with 5.04 MB for the original. Tiling needs additional evidence from deep-zoom network traces and an asset-size, seam, and cache policy that holds up across devices.
- **Splash and hydration.** The server still renders the emblem and ocean-blue splash. It now fades after the first frames following hydration, with a reduced-motion path. The 500 ms minimum and territory data hold are gone. The root document, font, and metadata moved to a Server Component. Navigation, session state, and the theme toggle remain interactive. The browser downloaded roughly 1 KB less compressed JavaScript on home and map. The largest gains came from changing when content is visible and when map imagery loads.
- **History processing.** Store merges now reuse the existing event pairs and binary-search the era boundary. A Node benchmark with 597,464 existing and 6,944 incoming events produced equal full stores. The median merge fell from 100.0 ms to 6.2 ms and heap growth during the operation from 61.3 MiB to 13.7 MiB. The fixture repeated a sampled seven-day exchange payload to reach the test size. Unit coverage includes out-of-order chunks, equal timestamps, ownership, and era parity.
- **Raid video export.** The WebCodecs path checks VP9 preset support and uses MediaRecorder when the preset is unavailable. The muxer loads on Save. Backpressure limits pending submissions to eight frames and drawing yields by elapsed time. Two 100-day fixture exports went from 8.07 s to 5.67 s median. Peak pending frames fell from 749 to 8. The baseline recorded 29–30 main-thread tasks over 50 ms during export and both updated runs recorded zero. Both builds produced byte-identical VP9 WebMs with 894 frames at 1050 × 750 and 14.883 s duration. This browser used software video encoding.

## Backend findings

Railway’s read-only view of `TAq Postgres` showed approximately 3.74 million live exchange rows, valid time and territory/time indexes, 96.42% database cache hits, 9 of 100 connections in use, and about 0.40 GB memory against a 0.75 GB limit. The hour’s observed CPU peak was about 0.006 vCPU. Statement statistics were unavailable. The live results below are deployment observations from this audit session.

| Public request | Observed result |
| --- | --- |
| Seven days of history ending December 1, CDN miss | 2.41 s TTFB, 41 KB transferred, 6,216 exchanges. Server timing attributed 808 ms to prefixes, 1,053 ms to initial owners, and 261 ms to the range scan. |
| Same history range, CDN hit | 120 ms TTFB. The cached Server-Timing header still describes the original miss. |
| Live territories, CDN hit | 182 ms TTFB and 30 KB Brotli. The deployed CDN supplied a weak ETag. |
| Members, CDN miss | 1.25 s TTFB and 11.5 KB compressed for 148 members. |
| Public home stats, CDN miss | 956 ms TTFB and 118 bytes compressed. The handler already fans out to Wynncraft and the database in parallel and caches the external results. |

The history route now runs the three independent reads together. The live territory route gets the payload and ETag from one row version on a cold fetch. Revalidation can return a bodyless 304 from the timestamp alone and accepts the weak validator seen through the CDN. These route changes have local build and test coverage. Their deployed timings are pending deployment.

## Findings kept out of the implementation

- **Renderer migration.** The Radeon run had GPU compositing and rasterization enabled with the updated SVG path. A PixiJS WebGL or WebGPU migration would replace hit-testing, label rendering, and historical overlays. The results do not establish enough benefit to justify that work ahead of mobile startup. [PixiJS renderer documentation](https://pixijs.com/8.x/guides/components/renderers)
- **Workers.** Land View already uses a worker. Conflict Finder does use a main-thread timeout, and its UI entry point is disabled in this revision. History’s active bottleneck was rebuilding event pairs on each merge. The export’s demonstrated bottleneck was the submission queue. A worker remains a candidate for either path if traces show the remaining JSON, IndexedDB, or Canvas work blocks interaction. A WebCodecs hardware preference is a hint and does not guarantee hardware encoding. [WebCodecs hardware acceleration](https://www.w3.org/TR/webcodecs/#hardware-acceleration)
- **General frontend.** The uniform preview imports Three.js through `skinview3d` on demand and disposes its WebGL viewer on close. The map already uses opaque chrome to limit backdrop blending. Home’s fixed background was roughly 60 KB and the initial trace did not justify reducing its quality or removing the site’s glass treatments. Two Roboto Latin preloads consumed about 81 KB on first load, including the italic face. Map bundle analysis also found a 20 KB compressed pre-2018 reconstruction dataset in the live route. Those are concrete targets for another pass on initial mobile work.
- **Lists, prefetch, and authenticated APIs.** The members grid and leaderboard render complete result sets. The public members sample had 148 rows, and its measured delay was the cache-miss response. There is no measured scrolling bottleneck to justify replacing table semantics or browser find behavior with virtualization. Navigation keeps Next.js prefetch and the existing delayed hover preloads. Authenticated leaderboard and executive API timings remain outside the live sample.

## Verification and reproduction

Run the browser checks against a production server.

```sh
npm run build
npm run start -- --hostname 127.0.0.1 -p 4316
PLAYWRIGHT_BASE_URL=http://localhost:4316 npx playwright test e2e/map-perf.spec.ts e2e/graid-race-perf.spec.ts
```

The performance specs supply map, history, and raid data locally. The older data-backed Playwright specs still require a configured test database. Five focused tests passed on Chromium and four on Firefox. A forced MediaRecorder export also produced a playable WebM. The production build and TypeScript check passed, with 673 Vitest tests passed and 37 skipped in the isolated setup. The WebKit binary requires Linux shared libraries unavailable on this machine. Browser traces, bundled module graphs, fixture benchmark scripts, and raw measurements are under `/tmp/taq-perf`. Load the JSON traces in the [Chrome Performance panel](https://developer.chrome.com/docs/devtools/performance).

## PixiJS and high-refresh follow-up

PixiJS 8.23 WebGL2 and SVG were measured with matching captured map scenes on the Radeon RX 9060 XT. The overview contained 688 territories, 704 labels and 692 trade routes. The desktop detail view contained 164 territories and 330 labels, with the original 4262 × 6644 base image. Each scene received the same continuous camera movement for about 1.55 seconds. Figures are medians of three trials per renderer.

| Desktop p95 callback interval | Current SVG | SVG with a compositing hint | PixiJS WebGL2 |
| --- | ---: | ---: | ---: |
| Overview | 55.6 ms | 7.0 ms | 7.0 ms |
| Detail | 34.8 ms | 7.0 ms | 7.0 ms |

The isolated scene held label sizes, timers and territory membership fixed for all three variants. It isolates camera drawing cost from React and interaction. The PixiJS prototype uses native Graphics and Text objects for the captured scene. It covers the common live overlay and leaves out feature parity for historical and resource layers, hit testing, and accessibility. The mobile-sized GPU-backed emulation at 4× CPU throttling was capped at a roughly 60 Hz headless cadence. Its overview p95 interval was 50.1 ms for current SVG and 16.8 ms for both approaches to compositing.

The prototype bundle was 146 KB gzip. Its median overview initialization took 472 ms versus 51 ms for composited SVG on desktop and 1,396 ms versus 93 ms in mobile emulation. Initialization included loading and decoding the local base image and preparing the scene through the first draw call. PixiJS also used roughly 8 MiB more JavaScript heap in each overview. GPU memory was outside this measurement.

The interactive production build was also tested in a foreground window on a physical 165 Hz display. The current map’s median frame interval during wheel zoom and drag was 6.1 ms, and its p95 was 24.2 ms across five runs. This confirms above-60-Hz updates and shows the remaining frame misses.

A second A/B ran the whole-camera hint on that display. It improved the median run’s p95 from 24.2 ms to 18.1 ms, but full-resolution upgrades caused stalls above 500 ms in two trials. A trace recorded 475 ms of GPU image decode, 62 ms of upload, and 542 ms on the main thread waiting for the compositor commit. The overlay-only variant still produced a 556 ms stall in the interactive test at 144 Hz. Both hints stayed experimental. The isolated renderer test held the raster asset constant, which explains why it did not reproduce the upgrade stall.

The renderer comparison favored testing viewport-sized detail before replacing SVG. Revisit PixiJS if terrain and label drawing still dominate the frame budget after the raster work. [PixiJS renderer guidance](https://pixijs.com/8.x/guides/components/renderers)

Stable 60 FPS on physical mobile devices and sustained presentation across 120–240 Hz desktop displays remain unverified. The mobile startup trace also still spends substantial time evaluating JavaScript, mounting SVG content, and laying out the first territory frame. Prototype code, raw browser measurements, and traces are under `/tmp/taq-pixi` on the audit machine.


## Viewport-tiled map detail experiment

The experiment used the original preview at overview, half-resolution tiles at moderate pixel density, and lossless 384-pixel tiles at native density. It requested the tiles that covered the current viewport. A one-source-pixel gutter preserved sampling at tile edges, and the preview stayed behind unloaded tiles. The original bitmap was the fallback if the tile catalog or a tile was unavailable, or if an initial native window would cost more than 125% of the original compressed file. After native tiling started, panning stayed on tiles.

The build generated the versioned static pack from the source image with Sharp. The pack occupied about 32 MB and contained 54 half-resolution and 216 native tiles.

| Production-build raster test | Original | Viewport tiles |
| --- | ---: | ---: |
| Settled Detlas crop at 0.44×, encoded response bodies | 5.04 MB | 1.09 MB |
| Settled Detlas crop at 1×, encoded response bodies | 5.04 MB | 3.62 MB |
| Desktop zoom and drag to 0.67×, encoded response bodies | 5.04 MB | 4.74 MB |
| Emulated mobile pinch, encoded response bodies | 5.04 MB | 4.87 MB |
| Largest detail-image GPU decode in the matched desktop traces | 509 ms | 6.0 ms |
| Desktop gesture p95 frame interval | 55.7 ms | 55.6 ms |
| Emulated mobile gesture p95 frame interval | 16.75 ms | 16.7 ms |

The desktop gesture used a foreground Chromium window on the Radeon RX 9060 XT at roughly 144 Hz. Mobile used a Pixel 7 viewport with GPU rendering and 4× CPU throttling in headless Chromium. Gesture and transfer figures are medians of four runs per build. The fixed 0.44× and 1× crops are individual matched viewport checks and transferred the same number of bytes in Chromium and Firefox. Detail response completion was roughly 66 ms later on desktop and 80 ms later in mobile emulation on this local setup. The reduction is in the size and peak decoding time of each detail image. The largest native tile has about 0.57 MiB of RGBA pixels, compared with about 108 MiB for the original bitmap. That comparison excludes the browser’s internal surface and texture allocation.

All 216 native tiles matched the visible source pixels when decoded. The 1× Detlas raster screenshot was pixel-identical before and after in Chromium and Firefox. Fractional zoom uses browser resampling and the half-resolution tier is a downsample. The map performance tests passed in both browsers, covering the overview, both detail tiers, panning to new tiles, reset, history, and fallback. The build, TypeScript check, and Vitest suite also passed. Raw traces, screenshots, and measurements are under `/tmp/taq-tiles` on the audit machine.

## Full-resolution map and wheel zoom

The preview feedback led to removing the resolution tiers and tile build step. The 4262 × 6644 source WebP now loads at first view. Its encoded size is 5.04 MB compared with 285 KB for the former overview. Zooming and panning reuse that image, and territory SVGs still cull out-of-view geometry.

| Headless Chromium production build, 1440 × 900 | Tiled build | Full-resolution build |
| --- | ---: | ---: |
| 2-pixel wheel input, scale change | 10% | 0.20% |
| 100-pixel wheel input, distinct scales sampled over 250 ms | 1 | 9 |
| Repeated wheel input, p95 animation frame interval | 33.2 ms | 33.4 ms |

The wheel camera now uses the input magnitude, holds the map point under the pointer, and interpolates by elapsed time. The reduced-motion setting applies proportional zoom directly. In the scripted Chromium trace, the anchor drift was at most 0.001 CSS pixels. Promoting the image independently kept SVG updates out of the image layer. A 460 × 430 raster crop after zooming from 0.5× to 1× was pixel-identical with and without the layer hint. Frame intervals come from one matched pair of local traces and do not measure display presentation. Raw traces are under `/tmp/taq-preview.DsTzGN` on the audit machine.

## Live-map PixiJS pilot

The pilot used the original 4262 × 6644 terrain texture and introduced retained territory geometry, routes, and shared bitmap glyphs between camera updates. It used the website's game font and shared territory label metrics and time formatting with SVG. Wheel input updated the camera at the next available frame. Drag, pinch, zoom presets, hover, and territory selection used the existing map controls and panels.

The pilot was opt-in and covered the regular live map. It loaded about 131 KiB more encoded JavaScript than SVG in comparable runs. Both paths requested one 5.04 MB base map asset.

| Production build, median of three runs | SVG | PixiJS |
| --- | ---: | ---: |
| Desktop wheel p95 animation callback interval | 85.0 ms | 16.7 ms |
| Desktop layout duration during the sampled interval | 109 ms | 1 ms |
| Emulated Pixel 7 pinch p95 animation callback interval | 16.8 ms | 16.7 ms |
| Emulated Pixel 7 median worst callback interval per pinch | 33.4 ms | 16.7 ms |

The desktop runs used foreground Chromium on a Radeon RX 9060 XT and replayed the same 28 wheel events in each renderer. Idle callback cadence varied between about 60 Hz and 165 Hz. One PixiJS run recorded a 6.2 ms p95. In a separate first-zoom trace, the longest compositor commit wait fell from 70 ms to under 1 ms. Mobile emulation used the same desktop GPU with 4× CPU throttling, a Pixel 7 viewport, and 16 pinch movements. These are local callback timings. Physical phone performance and sustained high-refresh presentation remain unverified. Raw samples, Chrome traces, and screenshot comparisons are under `/tmp/taq-preview.DsTzGN` on the audit machine.

## PixiJS across map modes

PixiJS is the default for Live, History, Land View, and Resources. History uses the same snapshot data, timeline, faction and alliance colours, dated trade-route graphs, and archived Realm of Light artwork. Land View consumes the existing worker's merged guild boundaries with cutouts for other guilds' territories. Resources shares its section geometry and production thresholds with SVG. The map retains its current canvas and camera through mode changes.

The full-resolution terrain remains the source at every zoom level. The map uses SVG while WebGL2 initializes and falls back to it if context creation fails, the source exceeds the texture limit, or the context is lost. `/map?renderer=svg` forces the SVG path for comparison.

| Desktop zoom, median of three runs | SVG | PixiJS |
| --- | ---: | ---: |
| History p95 callback interval | 33.3 ms | 16.8 ms |
| Resources p95 callback interval | 66.7 ms | 16.7 ms |
| Land View p95 callback interval | 16.8 ms | 16.7 ms |
| Land View worst callback interval | 66.6 ms | 16.8 ms |

The production-build runs replayed 28 wheel events per renderer in foreground Chromium on the Radeon RX 9060 XT at roughly 60 Hz. History used a fixed ownership fixture with the shipped territory geometry. Resources and Land View used live public ownership. Raw samples and screenshots are under `/tmp/taq-preview.DsTzGN` on the audit machine.
