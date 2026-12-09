# Flash Mob

Flash Mob is a daily photography game for Reddit, built with Devvit Web for the Reddit Devpost hackathon. Drag the viewfinder to follow a suspect, then press the shutter when the focus locks. Three photos make a contact sheet. Sign in on Reddit to enter one ranked roll per UTC day and publish a selected photo as a spoiler-wrapped comment.

[![Play on Reddit](https://img.shields.io/badge/Play_on_Reddit-FF4500?style=for-the-badge&logo=reddit&logoColor=white)](https://www.reddit.com/r/LakshyaDevvitLab/comments/1yg4z4b/flash_mob_the_daily_photo_desk/)
[![Watch Demo on YouTube](https://img.shields.io/badge/Watch_Demo_on_YouTube-FF0000?style=for-the-badge&logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=437Xm0DaXWo)

## Run locally

With Node 24 or newer and npm, extract the package and run these commands from the enclosed `flash-mob` directory.

```sh
npm ci
npm run build
npm run preview
```

On your first visit, you can take an untimed practice shot before starting the daily roll.

Open http://127.0.0.1:3000/preview.html and choose **Open viewfinder**. The local demo defaults to November 25, 2026 UTC and supplies a mock subreddit, player and voting data. It resets when you stop the process. Open `/preview.html?as=SecondReporter` in a separate browser profile to simulate another player. Choose a port and edition date with `npm run preview -- 4173 2026-11-25`.

- Drag the clue into the focus box or use the arrow keys to pan. Press Space or the shutter button when the box turns green.
- Shoot as the timing needle crosses the center mark. Take up to three frames per assignment and select **Keep best** when you are ready to file the highest-scoring one. After the roll, choose **Compare** on any photo to see the editor’s frame and how early or late you fired.
- Pick one exposure and one of two headlines. Preview it before filing your spoiler-tagged comment. Reddit comment scores select the next front-page photograph. Open the archive to read yesterday’s winning photo and byline.
- Arm the flash with the Flash button or F. Follow the lens cue on the third assignment.
- Use Film Roll to inspect photos and pause. The Archive has the five previous editions. Practice and archive rolls are unranked.

## Verify and package

```sh
npm run typecheck
npm test
npm run test:redis
npm run build
npm run verify:manifest
npm run e2e
npm run release -- /path/to/flash-mob-m3-devvit.zip
```

The browser checks use installed Chromium at `/usr/bin/chromium` by default. Set `CHROMIUM_PATH` to the absolute executable path on another system. The checks run the release client against a local adapter, exercise touch, keyboard and mocked community activity, and write screenshots to `evidence/m3`. The rules tests sweep 366 distinct UTC days. The Redis check executes a full official roll under the Devvit SDK's Redis test fixture.

## Playtest on Reddit

The standalone app slug is `flash-mob-daily`. The release contains two Devvit Web entries, a pinned dependency lockfile and a self-contained CommonJS server bundle. Sign in to the pinned CLI with `npx devvit login` and use `npm run playtest -- your-test-subreddit` for an authorized test subreddit. From the subreddit moderation menu, choose **Create Flash Mob hub** to create the shared post and pin it in slot 2. Configure the Pulitzer Paparazzi flair template ID in the installation settings if the subreddit wants daily score flair. The app preserves unrelated flair unless the installation setting permits replacement.

After playtesting, `npm run upload` stages an authorized build in the Devvit portal. Review the portal's publishing controls separately.

## Artwork and fonts

The bundled scenes and illustrated guest layers were generated for this rebuild. The viewfinder, animated prop layers and layouts are implemented in the source. Playfair Display and DM Sans are bundled under their SIL Open Font Licenses in `src/client/public/art`.
