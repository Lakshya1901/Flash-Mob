import { requestExpandedMode } from '@devvit/web/client';
import { cargoInfo } from '../shared/physics.ts';
import { el, isLocal, loadDesk } from './api.ts';

el('expand').addEventListener('click', (event) => {
  if (isLocal()) {
    const game = new URL('./game.html', location.href);
    game.search = location.search;
    location.assign(game.href);
  } else requestExpandedMode(event, 'stunt', { title: 'Shopping Cart Stunt Club' });
});

void loadDesk().then((desk) => {
  const { edition } = desk;
  const course = desk.custom ?? edition.course;
  el('edition').textContent = desk.custom ? 'CUSTOM STUNT' : 'DAY ' + edition.number + ' · ' + edition.day.slice(5).replace('-', '/');
  el('hook').textContent = cargoInfo[course.cargo].goal;
  el<HTMLImageElement>('poster-cargo').src = './art/poster/' + course.cargo + '.webp';
  if (course.wind < 0) document.querySelector<HTMLElement>('.paper-flag')!.style.transform = 'scaleX(-1)';
  if (desk.challenge) el('stats').textContent = 'Beat u/' + desk.author + ' · ' + desk.challenge.score.toLocaleString() + ' pts';
  else if (desk.custom && desk.author) el('stats').textContent = 'Course by u/' + desk.author;
  else if (course.bank) el('stats').textContent = 'Bank ' + (course.bank < 0 ? 'left' : 'right') + ' · ' + cargoInfo[course.cargo].bonus;
  else if (desk.best) el('stats').textContent = 'Best ' + desk.best.toLocaleString() + ' · Streak ' + desk.streak;
}).catch(() => { /* The inline play button remains usable. */ });
