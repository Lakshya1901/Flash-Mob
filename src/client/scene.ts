import { gags, replay, type Assignment, type Camera, type Edition, type Exposure } from '../shared/roll.ts';

export const width = 720;
export const height = 570;
const focusY = 318;
const files = new Map<string, Promise<HTMLImageElement>>();

function asset(file: string) {
  let promise = files.get(file);
  if (!promise) {
    promise = new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => { files.delete(file); reject(new Error('Could not load ' + file)); };
      image.src = './art/' + file;
    });
    files.set(file, promise);
  }
  return promise;
}

export type Art = { room: HTMLImageElement; people: Map<number, HTMLImageElement>; grain: HTMLCanvasElement };
let paperGrain: HTMLCanvasElement | undefined;

function grainTexture() {
  if (paperGrain) return paperGrain;
  const texture = document.createElement('canvas');
  texture.width = texture.height = 128;
  const ctx = texture.getContext('2d')!;
  const image = ctx.createImageData(128, 128);
  let state = 913187;
  for (let i = 0; i < image.data.length; i += 4) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = (state >>> 31) ? 246 : 12;
    image.data[i + 3] = (state >>> 24) % 33;
  }
  ctx.putImageData(image, 0, 0);
  return paperGrain = texture;
}

export async function loadArt(deck: Edition, selected: number | readonly number[]): Promise<Art> {
  const shots = typeof selected === 'number' ? [deck.shots[selected]] : selected.map(index => deck.shots[index]);
  const identities = [...new Set([2, ...shots.flatMap((shot) => [shot.actor, ...shot.company])])];
  const [room, figures] = await Promise.all([asset('venue-' + deck.venue + '.webp'),
    Promise.all(identities.map(async (id) => [id, await asset('cast-' + id + '.webp')] as const))]);
  return { room, people: new Map(figures), grain: grainTexture() };
}

type Ctx = CanvasRenderingContext2D;
const finishes = new WeakMap<Ctx, { glaze: CanvasGradient; lens: CanvasGradient; grain: CanvasPattern }>();

function finishLayers(ctx: Ctx, texture: HTMLCanvasElement) {
  const previous = finishes.get(ctx);
  if (previous) return previous;
  const glaze = ctx.createLinearGradient(0, 0, 0, height);
  glaze.addColorStop(0, '#2e132648');
  glaze.addColorStop(0.44, '#271b244d');
  glaze.addColorStop(1, '#1b1322be');
  const lens = ctx.createRadialGradient(width / 2, 283, 120, width / 2, 290, 492);
  lens.addColorStop(0, '#200e2000');
  lens.addColorStop(0.70, '#210d260e');
  lens.addColorStop(1, '#1309199e');
  const layers = { glaze, lens, grain: ctx.createPattern(texture, 'repeat')! };
  finishes.set(ctx, layers);
  return layers;
}

function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, fill: string, angle = 0) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, angle, 0, 2 * Math.PI);
  ctx.fill();
}

function stroke(ctx: Ctx, color: string, size: number, lines: number[][]) {
  ctx.strokeStyle = color;
  ctx.lineWidth = size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(lines[0][0], lines[0][1]);
  for (const [x, y] of lines.slice(1)) ctx.lineTo(x, y);
  ctx.stroke();
}

function polygon(ctx: Ctx, color: string, lines: number[][]) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(lines[0][0], lines[0][1]);
  for (const [x, y] of lines.slice(1)) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.fill();
}

function cover(ctx: Ctx, image: HTMLImageElement, w: number, h: number, x: number, y: number) {
  const scale = Math.max(w / image.naturalWidth, h / image.naturalHeight);
  const iw = scale * image.naturalWidth;
  const ih = scale * image.naturalHeight;
  ctx.drawImage(image, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
}

function guest(ctx: Ctx, sprite: HTMLImageElement, x: number, y: number, h: number, angle: number, mirrored: boolean, glow: number | undefined) {
  const w = h * sprite.naturalWidth / sprite.naturalHeight;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  if (mirrored) ctx.scale(-1, 1);
  if (glow !== undefined) {
    ctx.shadowColor = 'rgba(25, 13, 19, .54)';
    ctx.shadowBlur = glow;
    ctx.shadowOffsetY = 9;
  }
  ctx.drawImage(sprite, -w / 2, 0, w, h);
  ctx.restore();
}

function bloom(ctx: Ctx, x: number, y: number, radius: number, color: string) {
  const haze = ctx.createRadialGradient(x, y, 0, x, y, radius);
  haze.addColorStop(0, color);
  haze.addColorStop(1, 'rgba(255,228,168,0)');
  ctx.fillStyle = haze;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function bouquet(ctx: Ctx) {
  for (let i = 0; i < 9; i++) {
    const top = (i % 5 - 2) * 13;
    const depth = Math.floor(i / 5) * 19 + ((i * 19) % 12) - 34;
    stroke(ctx, i % 2 ? '#868053' : '#39553e', 3.7, [[9 + i, 37], [0, 15], [top, depth]]);
    ellipse(ctx, (16 + top) / 2, 4 + depth / 2, 13, 5, i % 2 ? '#899052' : '#55714c', top > 0 ? -0.64 : 0.53);
  }
  for (let i = 0; i < 11; i++) {
    const x = (i % 5 - 2) * 14 + (i > 4 ? 6 : -1);
    const y = -30 + (~i % 4) * 4 + Math.floor(i / 5) * 13;
    const colors = ['#94414b', '#e1a18a', '#eee0bb', '#f2c7a0', '#a75056'];
    ellipse(ctx, x, y, 11, 9, '#492638', i);
    for (let petal = 0; petal < 5; petal++) {
      const direction = petal * 1.26 + i;
      ellipse(ctx, x + Math.cos(direction) * 5, y + Math.sin(direction) * 4, 6.2, 3.8, colors[(i + petal % 2) % colors.length], direction);
    }
    ellipse(ctx, x, y, 3.4, 2.8, '#75394d');
    ellipse(ctx, x - 1, y - 1, 1.5, 1.25, '#e2bc80');
  }
  stroke(ctx, '#592337', 9, [[6, 26], [18, 31], [9, 51]]);
  stroke(ctx, '#dd9a8c', 3, [[7, 27], [17, 30], [12, 42], [9, 48]]);
}

function prop(ctx: Ctx, kind: typeof gags[number]['object'], x: number, y: number, tick: number, progress: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.sin(tick * 0.14) * 0.035 * progress);
  ctx.shadowColor = 'rgba(26,10,19,.65)';
  ctx.shadowBlur = 6;
  switch (kind) {
    case 'bouquet':
      bouquet(ctx);
      break;
    case 'ring':
      polygon(ctx, '#53263a', [[-30, -26], [29, -26], [28, 23], [-29, 23]]);
      polygon(ctx, '#9e4a56', [[-31, -25], [25, -25], [34, -6], [-25, -6]]);
      ellipse(ctx, 1, 7, 13, 16, '#efc678', 0.3);
      ellipse(ctx, 1, 7, 8, 11, '#35222c', 0.3);
      polygon(ctx, '#fff2ce', [[1, -25], [12, -16], [0, -10], [-9, -16]]);
      break;
    case 'cake':
      polygon(ctx, '#944b44', [[-34, 24], [-32, -9], [23, -32], [31, 7], [12, 27]]);
      polygon(ctx, '#eccca0', [[-32, -9], [23, -32], [38, -17], [16, 2]]);
      stroke(ctx, '#f2d5ae', 5, [[-32, 11], [-8, 15], [12, 16], [29, 1]]);
      ellipse(ctx, 13, -25, 7.8, 6.8, '#9f3e55');
      break;
    case 'toast':
      ellipse(ctx, 0, 11, 40, 21, '#6b233f');
      ellipse(ctx, 0, 4, 38, 14, '#be6571');
      ellipse(ctx, 0, 3, 30, 8, '#9e415c');
      stroke(ctx, '#e9c6a1', 3, [[-38, 6], [-32, 17], [-10, 27], [15, 25], [36, 12]]);
      for (let i = 0; i < 6; i++) {
        ellipse(ctx, -24 + i * 9, -((tick * 1.12 + i * 9) % (26 + progress * 26)), 2 + (i % 2), 2 + (i % 2), '#f6daa0');
      }
      break;
    case 'ribbon':
      stroke(ctx, '#654834', 14, [[3, -48], [2, -23], [1, 10], [13, 36]]);
      stroke(ctx, '#d09b58', 9, [[3, -46], [3, -20], [-1, 10], [13, 34]]);
      for (let i = -2; i <= 2; i++) stroke(ctx, '#e7bd75', 3, [[11, 20], [13 + i * 6, 40 + i]]);
      break;
    case 'note':
      polygon(ctx, '#f0d9aa', [[-33, -17], [23, -28], [36, 14], [-21, 26]]);
      stroke(ctx, '#a3755c', 2, [[-31, -15], [4, 3], [22, -25]]);
      ellipse(ctx, 3, 5, 7, 6, '#8e344b');
      break;
    case 'trophy':
      ellipse(ctx, -24, -14, 10, 12, '#cf9c4f');
      ellipse(ctx, 24, -14, 10, 12, '#cf9c4f');
      ellipse(ctx, -24, -14, 6, 7, '#5a382f');
      ellipse(ctx, 24, -14, 6, 7, '#5a382f');
      polygon(ctx, '#dfad60', [[-24, -26], [24, -26], [18, -5], [4, 9], [5, 20], [19, 26], [-19, 26], [-18, 20], [-5, 19], [-4, 9], [-18, -5]]);
      ellipse(ctx, 0, -26, 22, 5, '#f3d48d');
      break;
    case 'pet':
      polygon(ctx, '#9d6947', [[-35, 20], [-31, -24], [29, -24], [36, 20]]);
      ellipse(ctx, 0, -1, 24, 18, '#3b2634');
      polygon(ctx, '#8e615c', [[-17, -9], [-17, -28], [-4, -15], [7, -15], [18, -28], [19, -8], [16, 7], [-13, 7]]);
      ellipse(ctx, -6, -7, 3.2, 2.4, '#e5c481');
      ellipse(ctx, 7, -7, 3.2, 2.4, '#e5c481');
      break;
  }
  ctx.restore();
}

function glove(ctx: Ctx, x: number, y: number, progress: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.32 + progress * 0.23);
  polygon(ctx, '#2b1e28', [[-79, 3], [-59, -17], [-22, -10], [-20, 18], [-66, 29]]);
  polygon(ctx, '#cbb4a2', [[-32, -11], [-15, -11], [-12, 14], [-33, 17]]);
  ellipse(ctx, -6, 0, 21, 12, '#e9c9af', -0.05);
  const bend = 13 * progress;
  for (let i = 0; i < 4; i++) {
    const h = i * 5.6 - 10;
    const r = i === 0 || i === 3 ? 2.5 : 3;
    stroke(ctx, '#77534f', r * 2 + 1.5, [[-3, h], [14, h - i * 2], [25 - bend * 0.36, h + bend]]);
    stroke(ctx, '#ead2b3', r * 2 - 0.5, [[-3, h], [14, h - i * 2], [25 - bend * 0.36, h + bend]]);
  }
  stroke(ctx, '#d4ac99', 5, [[-13, 7], [-3, 15], [10, 18 - progress * 5]]);
  ctx.restore();
}

function drawTellCue(ctx: Ctx, x: number, y: number, tick: number, active: boolean, shy: boolean) {
  ctx.save();
  ctx.translate(x, y);
  const bounce = Math.sin(tick * 0.32) * 4;
  ctx.translate(0, bounce);
  ctx.fillStyle = active ? '#ff694f' : '#ffd86b';
  ctx.strokeStyle = '#29151d';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(-14, -18, 28, 26, 7);
  ctx.fill();
  ctx.stroke();
  ctx.font = '900 18px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#26121a';
  ctx.fillText(active ? '!!' : '!', 0, -5);
  if (shy) {
    ctx.fillStyle = '#372430';
    ctx.strokeStyle = '#ffde98';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(17, -18, 40, 26, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffedc8';
    ctx.font = '700 15px "DM Sans", sans-serif';
    ctx.fillText('SHY', 37, -5);
  }
  ctx.restore();
}

function scenery(ctx: Ctx, art: Art, venue: number, frame: Camera) {
  const { pan, panY, tick } = frame;
  cover(ctx, art.room, width + 300, height + 180, -150 - pan * 0.14, -90 - panY * 0.14);
  if (venue === 0 || venue === 3) {
    for (let i = 0; i < 5; i++) {
      const x = ((i * 194 - pan * 0.11 + (venue === 3 ? tick * 3.8 : 0)) % 850 + 850) % 850;
      const intensity = 0.11 + 0.065 * Math.sin(tick * 0.08 + i * 1.7);
      bloom(ctx, x, 57 + (i % 3) * 38 - panY * 0.08, 78, 'rgba(251,194,111,' + intensity + ')');
    }
  } else {
    for (let i = 0; i < 8; i++) {
      const x = (i * 117 + tick * (venue === 2 ? 0.7 : 0.3) - pan * 0.14) % 790;
      ellipse(ctx, x, 73 + (i * 71) % 295 + Math.sin(tick / 32 + i) * 10 - panY * 0.08, 1.3, 1.8, '#e2ba77aa');
    }
  }
  ctx.fillStyle = finishLayers(ctx, art.grain).glaze;
  ctx.fillRect(0, 0, width, height);
}

export function targetX(frame: Camera) {
  const scale = frame.zoom ? 1.52 : 1;
  return width / 2 + (frame.target - frame.pan) * 0.57 * scale;
}

export function targetY(frame: Camera) {
  const scale = frame.zoom ? 1.52 : 1;
  return focusY + (frame.targetY - frame.panY) * 0.57 * scale;
}

export function paint(canvas: HTMLCanvasElement, art: Art, deck: Edition, shot: Assignment, frame: Camera, live = false) {
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const { tick, pan, panY, flash, zoom, blockerX, duck, progress, tell, act } = frame;
  const scale = zoom ? 1.52 : 1;

  ctx.save();
  if (zoom) {
    ctx.translate(width / 2, focusY);
    ctx.scale(scale, scale);
    ctx.translate(-width / 2, -focusY);
  }

  scenery(ctx, art, deck.venue, frame);

  const worldX = (wx: number) => width / 2 + (wx - pan) * 0.57;
  const worldY = (wy: number) => focusY + (wy - panY) * 0.57;
  const x = worldX(frame.target);
  const yCenter = worldY(frame.targetY);
  const swing = Math.sin(tick / 24);

  // Farther background partygoers milling across the venue
  for (let i = 1; i <= 3; i++) {
    const id = shot.company[i] ?? shot.company[1];
    const sprite = art.people.get(id)!;
    const baseSpot = (i === 1 ? -340 : i === 2 ? 330 : 20);
    const gx = worldX(baseSpot + Math.sin(tick / 55 + i * 1.9) * 85);
    const gy = worldY(-30) - 96 + i * 8;
    guest(ctx, sprite, gx, gy, 332, Math.sin(tick / 35 + i) * 0.035, i === 1, live ? undefined : 7);
  }

  // Foil / victim near the target action
  const foilX = x + 136 - swing * 6;
  const foilY = worldY(frame.targetY * 0.5) - 185 + Math.sin(tick / 29) * 4;
  guest(ctx, art.people.get(shot.company[0])!, foilX, foilY, 465, act ? -0.04 : -swing * 0.025, false, live ? undefined : 11);

  // Suspect moving through the scene!
  const lead = art.people.get(shot.actor)!;
  const leadX = x - 115 + progress * 22;
  const leadY = yCenter - 196 + swing * 4 + (duck ? 124 : 0) + (tell ? 8 : 0);
  if (!flash && (tell || act)) {
    ctx.globalAlpha = 0.20;
    guest(ctx, lead, leadX - 10, leadY, 495, 0.05, false, live ? undefined : 0);
    ctx.globalAlpha = 1;
  }
  guest(ctx, lead, leadX, leadY, 495, 0.036 * swing + progress * 0.055, false, live ? undefined : 13);

  // Visual tell cues on the suspect!
  if ((tell || act) && !duck && (shot.twist !== 'dim' || flash)) {
    const cueY = leadY + 18;
    const hudBottom = focusY + (84 - focusY) / scale;
    const beside = live && cueY < hudBottom;
    drawTellCue(ctx, leadX + (beside ? -58 : 4), beside ? hudBottom : cueY, tick, act, live && shot.twist === 'shy');
  }

  // The sneaky gag prop + reaching glove!
  if (!duck) {
    const move = progress * 26;
    prop(ctx, gags[shot.gag].object, x + (16 - move), yCenter - progress * 12, tick, progress);
    if (tell || act || progress > 0.05) {
      ctx.save();
      ctx.translate(x + (progress * 26 - 58), yCenter + 12);
      glove(ctx, 0, 0, progress);
      ctx.restore();
    }
  }

  // Visible striding photobomber / waiter!
  if (blockerX > -4000) {
    const bx = worldX(blockerX);
    const by = worldY(0) - 216 + Math.abs(Math.sin(tick * 0.25)) * 7;
    guest(ctx, art.people.get(2)!, bx, by, 565, Math.sin(tick * 0.2) * 0.04, blockerX > frame.target, live ? undefined : 12);
    if (shot.twist === 'waiter') {
      // Silver service platter held high!
      ellipse(ctx, bx + 42, by + 165, 34, 8, '#cfd6df');
      ellipse(ctx, bx + 42, by + 161, 20, 12, '#eef3f9');
    }
  }

  ctx.restore();

  // Dim blackout veil with subtle candlelight glint when Flash is off
  if (shot.twist === 'dim' && !flash) {
    ctx.fillStyle = 'rgba(20, 9, 28, 0.72)';
    ctx.fillRect(0, 0, width, height);
    // Subtle glowing glint at suspect's position so attentive players can track them in the dark!
    bloom(ctx, targetX(frame), targetY(frame), 58, 'rgba(255, 224, 145, 0.16)');
  }
  if (flash) bloom(ctx, width / 2, 300, 410, 'rgba(255,233,178,.28)');

  const layers = finishLayers(ctx, art.grain);
  ctx.fillStyle = layers.lens;
  ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = 0.31;
  ctx.fillStyle = layers.grain;
  ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = 1;

  if (live) {
    const tx = targetX(frame);
    const ty = targetY(frame);
    const margin = 58;
    const offLeft = tx < margin;
    const offRight = tx > width - margin;
    const offTop = ty < margin;
    const offBottom = ty > height - margin;
    if (offLeft || offRight || offTop || offBottom) {
      const gx = offLeft ? 54 : offRight ? width - 54 : Math.max(76, Math.min(width - 76, tx));
      const gy = offTop ? 76 : offBottom ? height - 62 : Math.max(92, Math.min(height - 76, ty));
      const dir = offLeft ? '◀ Suspect' : offRight ? 'Suspect ▶' : offTop ? '▲ Suspect' : '▼ Suspect';
      ctx.save();
      ctx.fillStyle = 'rgba(43, 21, 31, 0.88)';
      ctx.strokeStyle = '#ffd86b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(gx - 46, gy - 14, 92, 28, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffeac0';
      ctx.font = '700 12px "DM Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(dir, gx, gy);
      ctx.restore();
    } else if (act && !frame.lock) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 216, 107, 0.75)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(tx, ty, 32, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
}

export function reprint(deck: Edition, index: number, trace: Exposure, art: Art) {
  const paper = document.createElement('canvas');
  paper.width = width;
  paper.height = height;
  paper.className = 'photo';
  const shot = deck.shots[index];
  paint(paper, art, deck, shot, replay(shot, trace));
  return paper;
}
