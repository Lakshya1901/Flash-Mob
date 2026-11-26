# Shopping Cart Stunt Club

A daily shopping-cart jump for Reddit. Lean on the way up the ramp, level out for the striped landing pad, and keep the cargo in the basket. Each cargo has a separate third-star challenge.

## Run locally

Use Node 24 or newer. From this directory, run:

```sh
npm ci
npm run build
npm run preview
```

Open http://127.0.0.1:3001/preview.html and choose **Launch cart**. The local playtest starts on the cake edition, November 25, 2026 UTC. Preview another date with `npm run preview -- 3001 YYYY-MM-DD`. Append `?as=SecondDriver` to the preview URL in a new browser profile to test a second player. Local accounts, comments, custom posts and standings reset when the local server stops.

- Hold either half of the lean pad, the arrow keys, or **A** and **D** to tilt. Release to level out. A fresh press near the ramp edge gives a boost.
- Starting with the November 26 UTC edition, the third star also needs an airborne bank. Hold the indicated side until the cue changes, release to level the cart, then protect the cargo on touchdown. Preview this edition locally with `npm run preview -- 3001 2026-11-26`.
- There are three ranked attempts per UTC edition. Practice and the five archived courses are unranked.
- Finish a ranked run to unlock **Build a stunt**. Choose a cargo, ramp and wind, then test drive it to set a target. A playable post can carry your verified ghost. Other drivers can race it, compare the margin and choose to reply to your post with a verified score. Courses posted without a test drive still work.
- If someone ranked yesterday, select **Race yesterday’s leader** in the archive to challenge the highest-scoring driver’s recorded run. The receipt explains the first star you missed and gives a correction for your next attempt.

## Verify and package

```sh
npm run typecheck
npm test
npm run test:redis
npm run build
npm run verify:manifest
npm run e2e
npm run release -- /path/to/cart-stunt-club-devvit.zip
```

The Chromium runner uses `/usr/bin/chromium` by default. Set `CHROMIUM_PATH` to the browser executable if needed. It writes game captures to `evidence/`. The release includes its own package lock, source and Devvit Web build. It builds independently from Flash Mob.

## Reddit playtest

Sign in to the pinned Devvit CLI with `npx devvit login` and use `npm run playtest -- your-test-subreddit` with an authorized test installation. Choose **Create Stunt Club hub** from the subreddit moderation menu to create the daily post and pin it in slot two. The Devvit slug is `cart-stunt-club`. Score comments and playable posts use Reddit's user-attributed APIs. After hosted verification, `npm run upload` can stage the app for review.

## Artwork

This rebuild uses new, original generated diorama and cargo illustrations. The cart is rendered in layers, and the ramp, cherry, flags, road markings and effects are drawn in code. Barlow Condensed and DM Sans are bundled under their SIL Open Font Licenses in `src/client/public/art`.
