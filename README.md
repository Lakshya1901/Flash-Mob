# Flash Mob

Daily timing photography game for Reddit, built with Devvit Web for the Reddit Devpost hackathon.

[![Play on Reddit](https://img.shields.io/badge/Play_on_Reddit-FF4500?style=for-the-badge&logo=reddit&logoColor=white)](https://www.reddit.com/r/LakshyaDevvitLab/comments/1yg4z4b/flash_mob_the_daily_photo_desk/)
[![Watch Demo on YouTube](https://img.shields.io/badge/Watch_Demo_on_YouTube-FF0000?style=for-the-badge&logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=437Xm0DaXWo)

- **[Play on Reddit](https://www.reddit.com/r/LakshyaDevvitLab/comments/1yg4z4b/flash_mob_the_daily_photo_desk/)** — Flash Mob: The Daily Photo Desk (`r/LakshyaDevvitLab`)
- **[Watch Demo Video](https://www.youtube.com/watch?v=437Xm0DaXWo)** — Gameplay walkthrough on YouTube
- **[App Source](flash-mob/)** — Drag the viewfinder, lock focus, time the shutter, pick your best exposure, and file a spoiler-wrapped headline comment to compete for tomorrow's front page.

## Running Locally

Requires Node `>=24`:

```sh
cd flash-mob
npm ci
npm run build
npm run preview
```

See [flash-mob/README.md](flash-mob/README.md) for verification checks, Reddit playtesting, and release packaging (`npm test`, `npm run test:redis`, `npm run typecheck`, `npm run release`).
