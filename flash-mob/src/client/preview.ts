import { requestExpandedMode } from '@devvit/web/client';
import { edition, gags, grade } from '../shared/roll.ts';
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
  el('date').textContent = 'ED. ' + String(desk.edition.number).padStart(2, '0') + ' · ' + desk.edition.day.slice(5).replace('-', '/');
  el('assignment').textContent = gags[desk.edition.shots[0].gag].target;
  if (desk.best) el('metrics').textContent = 'Streak ' + desk.streak + ' · Best ' + grade(desk.best) + ' / ' + desk.best;
  const front = desk.frontPage;
  if (front.status === 'winner') {
    const { loadArt, reprint } = await import('./scene.ts');
    const deck = edition(front.day);
    const art = await loadArt(deck, front.shot);
    const photo = reprint(deck, front.shot, front.exposure, art);
    photo.setAttribute('aria-label', 'Yesterday’s winning photograph');
    el('teaser').querySelector('img')?.replaceWith(photo);
    el('credit').textContent = front.title + ' · TOP SCOOP · u/' + front.username;
  } else if (front.status === 'empty') {
    el('credit').textContent = 'NO SCOOPS FILED · SAMPLE';
  } else if (front.status === 'closing') {
    el('credit').textContent = 'EDITION CLOSING · SAMPLE';
  }
}

void update().catch(() => { /* The sample remains usable while the desk is offline. */ });
