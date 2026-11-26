# Two-game competition plan

Start from commit `401b1a5` on `main`. Flash Mob is at 17/20 and Shopping Cart Stunt Club is at 16/20 in the current practice review. Target 5/5 in each of the four equally weighted categories for each game. Delightful UX breaks ties first. Use the existing scorecard to record evidence as it changes. [Current scorecard](JUDGING.md) · [Official rules](https://redditgameofday2026.devpost.com/rules)

## 1. Record a baseline that can be repeated

Build each game independently with its pinned dependencies. Run the existing type checks, unit tests, Devvit Redis fixture, production build, manifest check and Chromium flows. Capture a cold feed open, first playable frame, full round, pause and retry on the same mobile viewport and CPU throttle. Record transferred bytes, p95 active frame time, long tasks over 50 ms and game-loop callbacks during 10 seconds of pause. Use five runs per scenario and record the median across runs. Separate simulation time from Canvas drawing time.

Use the same editions, input traces and environment for the final comparison. Include an older saved roll, a custom course without a ghost, a current bank challenge, offline recovery and the UTC boundary. As soon as the owner supplies a signed-in Devvit session and test subreddit, run an initial hosted smoke test so platform issues surface early.

## 2. Improve the first round and the reason to return

| Game | Change to try | Evidence to collect |
|---|---|---|
| Flash Mob | Use the existing viewfinder for an optional, untimed practice exposure before the first ranked roll. Teach pan and shutter first. Introduce flash or reverse lens only when the current assignment needs it. Use the player’s actual missed frame to explain the next correction. Keep a direct start for returning players. | A first-time player can catch a scoop, explain a miss and start the daily roll with their ranked allowance intact. Compare first-shot success and time to first photo against the baseline. |
| Flash Mob | Make the winning photo, headline and byline readable from the feed. Let a returning player see how yesterday’s edition ended and open today’s assignment from the same flow. Give an empty first edition a clear invitation to file its first scoop. | Run a real two-player edition through rollover. Verify the displayed photo matches the selected exposure and check removal or moderation of the winning comment. |
| Shopping Cart Stunt Club | Preview today’s cargo, bank direction and cargo bonus before launch. At touchdown show the first missed star and one correction grounded in the replay, such as releasing earlier or catching the cherry. Put retry next to that feedback. | A new driver can tell which input earned the bank and improve after a wipeout. Re-run the 366-day coasting and attainable-three-star checks and all 125 creator configurations. |
| Shopping Cart Stunt Club | Give the archive a visible rematch with yesterday’s leading driver. Surface the creator challenge on the receipt, with a direct route to test-drive and post a course. Use a real target and winning margin when a verified ghost is available. | A second driver understands the target from the post, races the same course and replies on the originating post. Play consecutive editions with distinct cargos and ask drivers what they changed between runs. |

## 3. Remove the measured performance bottlenecks

1. **Flash Mob camera.** The live renderer calls replay from tick zero on every paint. Extract a shared one-tick camera update. Advance it incrementally during live play and run it from the start for server verification and historical reprints. Compare every tick against baseline traces, including flash, ducking, occlusion, reverse lens, focus lock and timeouts. Require identical scores and captured pixels in the same browser.
2. **Cart setup and retries.** The client currently computes all three demo ghosts before slicing to the number needed. Generate only visible demos. Reuse immutable reference traces or ghost poses for the same complete course, including bank direction, when profiling shows a benefit. Keep caches bounded. Verify that a course edit invalidates the target and a second player sees current community data.
3. **Both game loops.** Stop requesting animation frames when idle, paused, hidden or on a receipt. Restart once on active play and reset elapsed time so a backgrounded tab never fast-forwards. Measure scene drawing before deciding whether to cache artwork or canvas layers.
4. **Daily standings.** Cart reads the full sorted leaderboard on finish. Flash Mob fetches two sets of members to count higher and lower scores. Use supported Redis count/rank operations or a bounded equivalent after checking the pinned SDK. Compare with the current implementation on empty, single-player and tied boards plus 10,000 simulated players. Preserve tie ranks, percentile and idempotent retries.

Proposed engineering targets are zero idle game-loop callbacks over 10 seconds, p95 active frame time within 16.7 ms on the chosen 60 Hz mobile profile, and no increase in median time to first playable frame. Report the actual baseline and final numbers, the test device or emulator, and any missed target.

## 4. Delete confirmed dead code

Audit each game from its actual roots, including both HTML entry points, Vite, Devvit manifests, moderation and scheduled routes, release scripts, tests and dynamic asset names. Use compiler unused-symbol checks and reference searches. Cart’s exported `clearLocal` is a concrete first candidate. Audit unused payload fields, impossible branches, obsolete styles, assets and dependencies next. Check saved-data compatibility and external callers before removing a field or endpoint. Keep a short removal list in the change description with the reason each item was safe to delete.

## 5. Judge the hosted builds and ship the evidence

Give five first-time players per game just its Reddit post link. Aim for at least four to complete the core action unaided and explain the daily or community hook. This is a proposed playtest threshold. Check Reddit on iOS and Android, observe a genuine rollover, and fix the highest-impact failure before retesting. The owner supplies the test subreddit and completes Devvit sign-in. Coordinate any public posts or participant outreach with the owner.

Re-run release verification, build both standalone ZIPs and check their contents against the tested source. Update the scorecard criterion by criterion with before/after measurements, screenshots, hosted links and remaining gaps. Use a provisional score wherever hosted or human evidence is missing. Push verified changes to the existing repository.
