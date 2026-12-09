# Flash Mob (Devvit Web)

Daily timing photography game for Reddit, built with Devvit Web.

- **[Flash Mob](flash-mob/)** — Drag the viewfinder, lock focus, time the shutter, pick your best exposure, and file a spoiler-wrapped headline comment to compete for tomorrow's front page.

## Running Locally

Requires Node `>=24`:

```sh
cd flash-mob
npm ci
npm run build
npm run preview
```

See [flash-mob/README.md](flash-mob/README.md) for verification checks, Reddit playtesting, and release packaging (`npm test`, `npm run test:redis`, `npm run typecheck`, `npm run release`).
