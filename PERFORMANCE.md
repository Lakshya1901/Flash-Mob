# Competition build performance

The baseline is commit `401b1a5`. Each result is the median of five fresh Chromium 156 runs in a 375 × 667 touch viewport on a Linux KVM host with an AMD EPYC 9V74 and 4× CPU throttling. Flash Mob uses November 25 UTC and completes a three-photo roll. Shopping Cart Stunt Club uses the November 26 UTC bank edition and completes one jump. Both pause for 10 seconds and return to a ready screen. Transfer sizes come from browser Resource Timing and include the feed-to-game cache behavior.

| Metric | Flash Mob before → after | Shopping Cart Stunt Club before → after |
|---|---:|---:|
| Feed transfer | 136.0 KiB → 136.5 KiB | 470.2 KiB → 165.5 KiB |
| Feed first contentful paint | 252.0 ms → 412.0 ms | 468.0 ms → 236.0 ms |
| Additional transfer to first playable frame | 506.4 KiB → 317.3 KiB | 239.4 KiB → 391.0 KiB |
| Combined transfer to first playable frame | 642.4 KiB → 453.8 KiB | 709.7 KiB → 556.5 KiB |
| Expanded navigation to first playable frame | 299.4 ms → 448.4 ms | 523.9 ms → 195.0 ms |
| p95 active frame interval | 166.6 ms → 149.9 ms | 83.3 ms → 33.4 ms |
| p95 active game callback time | 4.3 ms → 4.9 ms | 37.3 ms → 4.8 ms |
| Long tasks over 50 ms during the expanded flow | 150 → 155 | 38 → 3 |
| Game callbacks in 10 seconds of pause | 595 → 0 | 528 → 0 |

The active frame interval includes browser presentation. The calculation excludes gaps of 500 ms and longer so breaks between exposures and the pause do not dominate the active percentile. Callback time covers JavaScript and Canvas commands issued by the callback. Both games exceeded the 16.7 ms frame-interval target under this profile.

Flash Mob transferred about 37% less data in the expanded view before the first playable frame. Its startup target was missed in the full-flow comparison. A separate five-run startup check measured about 262 ms for the baseline and 301 ms for this build. Live-device performance and the cause of the remaining startup delay still need verification.

## Replay and storage checks

- Flash Mob stepped through 11,715 ticks across all five assignment twists, including each exposure window and the timeout. It matched the original state at every tick and reproduced all 45 reference and timeout images pixel for pixel. In the separate Canvas comparison, the sampled simulation fell from 190.1 ms to 5.0 ms and Canvas submission from 814.2 ms to 726.8 ms. The live viewfinder skips moving cast shadows. The shutter draws the same instant with full print lighting before saving it.
- Both Devvit Redis adapters passed empty, single-player and 10,001-entry leaderboard checks. Standing now uses a cardinality lookup and two one-row score boundaries, with ranks looked up only for returned rows. Idempotent finish behavior, tie ranks and percentile passed the existing game suites.
- Cart generates only the demo ghosts it needs and keeps the last course’s poses for retry. It uses smaller poster assets in the feed and sizes the gameplay sprites for their rendered dimensions. The browser verified a custom post with and without a ghost, an offline score recovery and a previous-day rematch. The baseline comparison matched every result, score and ghost pose in 984 replays covering the historic demo, 366 bank editions and all 125 creator configurations.
- The cleanup removed Cart’s unused local-storage deletion helper, unconsumed latest-roll payload, unused air-speed state and obsolete sorted-set adapter branches. It also removed unused exports and imports found in both rendering modules. The compiler passed unused-local and unused-parameter checks. Devvit moderation and scheduled routes and older saved traces were included in the audit.

## Repeat the measurements

Build both projects with their pinned dependencies. Run these commands from the repository root. The optional final flag `--cold-only` collects startup measurements without playing the round. Each command emits the five samples as JSON.

```sh
node scripts/measure-mobile.mjs flash-mob
node scripts/measure-mobile.mjs shopping-cart-stunt-club
node scripts/compare-camera.mjs /path/to/baseline/flash-mob
```

Repeat the first two commands with the respective baseline directory as the second argument. For the camera comparison, use the source from the baseline commit and the current Flash Mob preview build. The comparison issues Canvas commands in memory, so its drawing time is separate from live frame presentation.
