import { navigateTo, requestExpandedMode } from '@devvit/web/client';
import { customEdition, edition, gags, grade, lensRuleInfo, venues } from '../shared/roll.ts';
import { el, isLocal, loadDesk } from './api.ts';

el<HTMLButtonElement>('expand').addEventListener('click', (event) => {
  if (isLocal()) {
    const game = new URL('./game.html', location.href);
    game.search = location.search;
    location.assign(game.href);
  } else requestExpandedMode(event, 'viewfinder', { title: 'Flash Mob' });
});

async function update() {
  const desk = await loadDesk();
  if (desk.custom) {
    const cDeck = customEdition(desk.custom);
    const rule = lensRuleInfo[desk.custom.lens];
    el('date').textContent = 'CUSTOM SCOOP · u/' + (desk.author ?? 'Reporter');
    el('assignment').textContent = venues[cDeck.venue] + ' · ' + gags[desk.custom.gag].target;
    el('metrics').textContent = '1-shot challenge · Lens: ' + rule.label;
    el('credit').textContent = 'Staged by u/' + (desk.author ?? 'Reporter') + ' · Stage yours today';
    return;
  }
  el('date').textContent = 'ED. ' + String(desk.edition.number).padStart(2, '0') + ' · ' + desk.edition.day.slice(5).replace('-', '/');
  el('assignment').textContent = venues[desk.edition.venue] + ' · ' + gags[desk.edition.shots[0].gag].target;
  if (desk.best) el('metrics').textContent = 'Streak ' + desk.streak + ' · Best ' + grade(desk.best) + ' / ' + desk.best;
  const front = desk.frontPage;
  const link = el<HTMLAnchorElement>('read-winner');
  if (front.status === 'winner') {
    el('front-headline').textContent = front.title;
    el('front-headline').hidden = false;
    el('credit').textContent = 'TOP SCOOP · u/' + front.username + ' · File yours today!';
    el('teaser').classList.add('winning-scoop');
    if (front.url) {
      link.href = front.url;
      link.hidden = false;
      link.onclick = (event) => {
        if (isLocal()) return;
        event.preventDefault();
        const url = new URL(front.url!, 'https://www.reddit.com');
        if (url.origin === 'https://www.reddit.com') navigateTo(url.href);
      };
    }
    const { loadArt, reprint } = await import('./scene.ts');
    const deck = edition(front.day);
    const art = await loadArt(deck, front.shot);
    const photo = reprint(deck, front.shot, front.exposure, art);
    photo.setAttribute('aria-label', 'Yesterday’s winning photograph');
    el('teaser').querySelector('img')?.replaceWith(photo);
  } else if (front.status === 'closing') {
    el('credit').textContent = 'Voting closing · Editor’s sample';
    if (!desk.best) el('metrics').textContent = 'Vote in yesterday’s scoops · File your best frame today!';
  } else {
    el('credit').textContent = 'Editor’s sample · Your photo tomorrow';
    if (!desk.best) el('metrics').textContent = 'Shoot, pick a headline, and earn tomorrow’s front page!';
  }
}

void update().catch(() => { /* The sample remains usable while the desk is offline. */ });
