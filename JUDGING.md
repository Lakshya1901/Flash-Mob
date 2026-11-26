# Best Daily Game judge’s review

Devpost lists four criteria scored up to five points each. Section 6 of the rules weights them equally. It screens entries for theme and platform fit first, then breaks ties in the listed criterion order, starting with Delightful UX. Both games use Devvit Web and rotate challenges by UTC date. Only the organizers can determine eligibility and placement. [Official criteria](https://redditgameofday2026.devpost.com/#judging-criteria) · [Rules, sections 4 and 6](https://redditgameofday2026.devpost.com/rules)

These are practice scores. The baseline is the version at commit `7abe220`. The reassessment uses local Chromium play, a two-player Reddit adapter, deterministic replay tests and the Devvit SDK Redis fixture.

| Official criterion | Flash Mob before → after | Shopping Cart Stunt Club before → after |
|---|---|---|
| Delightful UX | 4 → 4. The timing needle and editor’s comparison explain a near miss. A first-time player still has to learn three camera controls on one ranked roll. | 4 → 4. Banking makes the third star a deliberate stunt, and the game tells the driver when to release. The next test is whether a new player recovers from a wipeout unaided. |
| Polish | 3 → 4. The exact image and selected headline survive publishing, rollover and moderation in the local adapter. Native Reddit layout and posting still need verification. | 3 → 4. The author’s target and ghost come from the same server replay. Changing course settings omits the mismatched target. Native posting and reopening still need verification. |
| Reddit-y | 4 → 4. Readers select tomorrow’s lead photograph through scores on spoiler-tagged comments. A real edition with several contributors would show whether people care whose photo wins. | 3 → 4. A creator can challenge another driver to beat their actual run. The challenger can reply with a verified result on that post. A real exchange between drivers would demonstrate the draw. |
| Daily Content | 4 → 5. Each edition combines three new assignments, the community’s prior winning image and an archive with the next venue. | 4 → 4. Daily cargo, bank direction, wind and ramp vary. Yesterday’s record becomes a playable ghost. Several days of human play would show whether those changes feel distinct. |
| **Total** | **15 → 17 / 20** | **14 → 16 / 20** |

## Play the deciding moments

- **Flash Mob.** Follow the prop, lock focus and shoot as the needle crosses the center. Select a photograph on the contact sheet and choose **Compare**. Try both views, choose a headline and preview the scoop. The next edition shows the winning photo and byline. [Viewfinder](flash-mob/evidence/m3/flash-lock.png) · [Headline selection](flash-mob/evidence/m3/flash-headline.png)
- **Shopping Cart Stunt Club.** Launch, bank in the indicated direction, release and save the cargo. Finish one ranked jump to unlock the creator. Test drive a course before posting it, then open the post as a second driver to race the author and reply with a verified result. Across the same 366 upcoming dates, the number of courses that awarded three stars for coasting fell from 363 to zero. Every course still had a verified three-star run. [Bank in flight](shopping-cart-stunt-club/evidence/cart-bank.png) · [Rival receipt](shopping-cart-stunt-club/evidence/cart-rival-result.png)

## What would change the scores

I would lead with Flash Mob. A photograph taken today can become the first thing a different player sees tomorrow. Its strongest demo would open on a front page earned by a real player. Cart’s strongest demo would open directly on a real creator’s challenge post with a target to beat.

The largest remaining gap for both games is a playable Reddit example post. The organizers request an app listing, test subreddit and post running each game. They recommend uploading and playtesting while the app remains private. The submission deadline is **December 9, 2026 at 7:30 a.m. IST**. [Submission requirements](https://redditgameofday2026.devpost.com/) · [Official schedule](https://redditgameofday2026.devpost.com/details/dates)

In a hosted playtest, give five first-time players only the post link. For Flash Mob, record how many catch a first scoop, understand the timing comparison, and can explain how a photograph makes the next front page. For Cart, record how many bank successfully, improve after a wipeout, and race or reply to another player. Check both Reddit mobile clients and follow one genuine UTC rollover. These are proposed playtest measures. The four criteria above are the official scoring rubric.

## Competition build reassessment

These provisional scores use the official five-point scale and the local evidence below. The previous review was 17/20 and 16/20.

| Criterion | Flash Mob | Shopping Cart Stunt Club |
|---|---|---|
| Delightful UX | **5/5.** The browser missed a practice shot, followed its correction, caught the clue and started the ranked roll with no shots used. A first-time human playtest still needs to confirm the result. | **5/5.** The feed previews the bank and cargo bonus. The receipt gives the first failed star, a correction and a retry. The browser completed a bank, saw a wipeout correction and entered a rematch. Human playtesting still needs to confirm which cues players use. |
| Polish | **4/5.** The optimized replay reproduced all 45 comparison photos pixel for pixel. Native Reddit layout and posting still need verification. | **4/5.** The new build uses smaller sprites, defers demo ghost work and counts score boundaries on Redis. Native Reddit posting and reopening still need verification. |
| Reddit-y | **4/5.** The winning photo, headline and byline appear together in the feed. The two-player local flow carried the result across UTC rollover and reselected it after moderation. A real edition with player submissions remains pending. | **4/5.** Another player raced the author’s verified run, posted the result in the original thread and reopened a custom post without a ghost. A real exchange on Reddit remains pending. |
| Daily Content | **5/5.** The tested rollover links yesterday’s winning photo to a new set of assignments. | **4/5.** Yesterday’s leading run has a direct rematch and today’s cargo and bank direction appear before launch. The daily sweep checked 366 editions and all 125 creator combinations. Distinct days still need to be compared by real players. |
| **Total** | **18/20** | **17/20** |

[Practice viewfinder](flash-mob/evidence/m3/flash-practice.png) · [Cart rematch receipt](shopping-cart-stunt-club/evidence/cart-rival-result.png) · [Performance measurements](PERFORMANCE.md)

Hosted verification needs a signed-in Devvit session and an authorized test subreddit. Test both Reddit mobile clients, observe a live UTC rollover and review how five first-time players per game complete the core action from the post link.
