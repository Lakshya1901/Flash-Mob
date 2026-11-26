# Shopping Cart Stunt Club QA

The rebuilt game uses new illustration and a deterministic 60 Hz simulation. The main capture shows Edition 25 on November 25, 2026 UTC, at 375×667 in local Chromium. The player caught the cherry and finished with **3,072 points and three stars**.

[Live cake jump](evidence/cart-apex.png) · [Matching result](evidence/cart-result.png) · [390×844 jump](evidence/cart-apex-390.png) · [Creator](evidence/cart-creator.png)

| Check | Evidence |
|---|---|
| Rules and generation | A sweep of 366 UTC dates and all 125 creator combinations found an unboosted three-star trace for each. The suite reached all four star outcomes, compared distinct cargo results, and checked signed lean, boost timing, ranking, quota, UTC rollover and input validation. |
| Capture and scoring | Chromium followed the normal inline and expanded entries, ran the cake jump with touch and keyboard, and compared its submitted trace and score with Node replay. It finished all five archived cargos. |
| Persistence and community | A wipeout queued offline and saved on reconnect. A second local driver received the validated ghost and a single new heat bin. Chromium also checked the fourth run as practice, score comment confirmation, separate Join actions, and the same playable custom course reopened by another driver without using their daily quota. |
| Viewports | The browser checked 288 px inline, 375×667 and 390×844 portrait, 667×375 landscape and a 920×680 desktop proxy. |
| Inline performance | The local Lighthouse mobile simulation scored 95/100 with a modeled first contentful paint of 759 ms. [Performance summary](evidence/lighthouse-summary.json) |
| Release | A clean extraction installed and built independently. The manifest was checked against the installed Devvit schema, and the CommonJS server answered a local request carrying Devvit metadata. The Devvit SDK Redis fixture was checked separately from the local adapter. |
| Flash Mob regression | The committed Flash Mob sources also passed a clean install, typecheck, rules suite, SDK Redis fixture, build, manifest check and browser flows. |
| Hosted Reddit | The actual Reddit modal, hosted Redis, user-attributed comments and custom posts, and native Join still require a signed-in test installation. The checks above used local Chromium and a local Reddit adapter. |

Run `npm run e2e` for the browser evidence and see the [game README](README.md) for the remaining verification commands.


## Competition playtest

The browser followed a creator through a test drive, a settings change and a posted ghost challenge. A second driver reopened the original course, raced the verified ghost and explicitly replied on the creator’s post. Retrying the reply returned the same comment. After UTC rollover the archive offered the previous day’s leading run.

Across 366 upcoming daily editions, coasting after launch earned three stars on zero courses. A steered run earned three stars on all 366. Under the original scoring rules, coasting earned three stars on 363 of those same courses.

[Bank confirmation](evidence/cart-bank.png) · [Challenger’s receipt](evidence/cart-rival-result.png)
