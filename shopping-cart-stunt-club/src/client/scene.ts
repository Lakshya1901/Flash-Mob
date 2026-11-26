import { cargoInfo, cargos, cherryPosition, clamp, geometry, lip, rampHeight, type Course, type Pose, type Stunt } from '../shared/physics.ts';
import type { Ghost, Heat } from '../shared/contracts.ts';

export const width = 760;
export const height = 690;
const ground = 540;
type Context = CanvasRenderingContext2D;
type Piece = typeof cargos[number] | 'cart' | 'wheel' | 'parking-lot';
type Art = Map<Piece, HTMLImageElement>;
const files = new Map<Piece, Promise<HTMLImageElement>>();

async function piece(key: Piece) {
  if (!files.has(key)) {
    files.set(key, new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => {
        files.delete(key);
        reject(new Error('Could not load ' + key));
      };
      image.src = './art/' + key + '.webp';
    }));
  }
  return files.get(key)!;
}

export async function loadArt(): Promise<Art> {
  const list: Piece[] = ['parking-lot', 'cart', 'wheel', ...cargos];
  return new Map(await Promise.all(list.map(async (key) => [key, await piece(key)] as const)));
}

function line(ctx: Context, color: string, size: number, points: number[][]) {
  ctx.strokeStyle = color;
  ctx.lineWidth = size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (const [x, y] of points.slice(1)) ctx.lineTo(x, y);
  ctx.stroke();
}

function fill(ctx: Context, color: string, points: number[][]) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (const [x, y] of points.slice(1)) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.fill();
}

function oval(ctx: Context, x: number, y: number, rx: number, ry: number, color: string, angle = 0) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
  ctx.fill();
}

function tire(ctx: Context, wheel: HTMLImageElement, x: number, rotation: number) {
  ctx.save();
  ctx.translate(x, 22);
  ctx.rotate(rotation);
  ctx.drawImage(wheel, -13, -13, 26, 29);
  ctx.strokeStyle = '#7c6954';
  ctx.lineWidth = 1;
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    ctx.strokeRect(7, -0.65, 2.2, 1.3);
  }
  oval(ctx, 0, 0, 3.2, 3.2, '#d0ac71');
  ctx.restore();
}

function cart(ctx: Context, art: Art, x: number, y: number, angle: number, wheel: number, scale: number, stamp: 'whole' | 'back' | 'wire') {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.rotate(-angle);
  if (stamp === 'whole' || stamp === 'back') {
    tire(ctx, art.get('wheel')!, -39, wheel);
    tire(ctx, art.get('wheel')!, 39, wheel);
  }
  const frame = art.get('cart')!;
  if (stamp === 'back') {
    ctx.globalAlpha *= 0.96;
    ctx.drawImage(frame, -62, -62, 132, 80);
  } else {
    if (stamp === 'wire') {
      ctx.beginPath();
      ctx.rect(-65, -33, 140, 57);
      ctx.clip();
    }
    ctx.drawImage(frame, -62, -62, 132, 80);
  }
  ctx.restore();
}

function cargo(ctx: Context, art: Art, course: Course, s: Stunt, x: number, y: number, z: number) {
  const sizes = { cake: [57, 52], bowl: [55, 51], eggs: [49, 48], balloons: [68, 82], melon: [52, 43] };
  const [w, h] = sizes[course.cargo];
  const sprite = art.get(course.cargo)!;
  ctx.save();
  ctx.translate(x, y - (course.cargo === 'balloons' ? 53 : course.cargo === 'cake' ? 18 : 11) * z);
  ctx.scale(z, z);
  const sway = course.cargo === 'balloons' ? Math.sin(s.tick / 10) * (.06 + Math.abs(course.wind) * .05) : 0;
  const angle = course.cargo === 'melon' ? -s.angle * 1.8 + (s.cargo.x - s.x) / 43 : -s.angle * 0.62;
  ctx.rotate(sway + angle);
  ctx.filter = course.cargo === 'bowl' && s.condition < .86 ? `saturate(${Math.max(.42, s.condition)})` : 'none';
  ctx.drawImage(sprite, -w / 2, -h / 2, w, h);
  ctx.filter = 'none';
  if (course.cargo === 'eggs' && s.condition < .92) {
    line(ctx, '#704536', 1.3, [[-17, -9], [-8, -6], [-9, 0], [3, 3], [7, 12], [15, 14]]);
  }
  if (course.cargo === 'melon' && s.condition < .94) line(ctx, '#e7c37d', 1.25, [[-13, 7], [-8, 3], [-4, 5], [3, 0]]);
  ctx.restore();
}

function drawCherry(ctx: Context, x: number, y: number, z: number, air: boolean) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(z, z);
  if (air) {
    line(ctx, '#ffe9a8', 2, [[-15, 5], [-24, 8]]);
    line(ctx, '#ffedd1', 1.7, [[-13, -4], [-20, -5]]);
  }
  oval(ctx, 0, 0, 7.1, 6.7, '#632333');
  oval(ctx, 0, -1, 5.8, 5.1, '#bc2937');
  oval(ctx, -2.3, -3, 2.2, 1.35, '#ffe19c', -.4);
  line(ctx, '#576334', 1.8, [[0, -6], [2, -11], [6, -13], [9, -12]]);
  ctx.restore();
}

function ramp(ctx: Context, x: (n: number) => number, y: (n: number) => number, lift: number) {
  const step = 11;
  const top: number[][] = [];
  for (let n = 157; n < lip; n += step) top.push([x(n), y(rampHeight(n, lift))]);
  top.push([x(lip), y(lift)]);
  for (const n of [208, 250, 289]) {
    fill(ctx, '#995a39', [[x(n - 3), y(0)], [x(n + 9), y(0)], [x(n + 9), y(rampHeight(n, lift) - 5)],
      [x(n), y(rampHeight(n, lift) - 5)]]);
    line(ctx, '#4c382c', 2, [[x(n), y(0)], [x(n), y(rampHeight(n, lift) - 4)], [x(n + 12), y(rampHeight(n, lift) - 4)]]);
    line(ctx, '#a96a41', 7, [[x(n - 20), y(1)], [x(n + 35), y(Math.max(10, rampHeight(n, lift) - 3))]]);
  }
  fill(ctx, '#8e492c', [...top, [x(lip + 1), y(lift - 16)], [x(157), y(-5)]]);
  line(ctx, '#34282c', 3, [...top, [x(lip), y(lift - 15)], [x(157), y(-4)]]);
  line(ctx, '#f3c88c', 4, top.map(([px, py]) => [px, py + 3]));
  for (const [px, py] of top.slice(2, -1)) {
    line(ctx, '#b1764d', 1.25, [[px, py + 6], [px + 1, py + 10]]);
  }
  for (const n of [lip - 16, lip - 11, lip - 6]) {
    const h = rampHeight(n, lift);
    line(ctx, '#f5db88', 2.6, [[x(n - 2), y(h + 1)], [x(n + 1), y(h + 3)]]);
  }
}

function stripePad(ctx: Context, x: (n: number) => number, y: (n: number) => number, center: number, half: number) {
  const left = center - half;
  const right = center + half;
  const edge = [[x(left + 14), y(8)], [x(right - 14), y(8)], [x(right), y(-26)], [x(left), y(-26)]];
  fill(ctx, '#302c2a', edge);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(edge[0][0], edge[0][1]);
  for (const [lx, ly] of edge.slice(1)) ctx.lineTo(lx, ly);
  ctx.closePath();
  ctx.clip();
  for (let n = left - 25; n < right + 19; n += 28) {
    fill(ctx, '#e9b74d', [[x(n), y(-30)], [x(n + 14), y(-30)], [x(n + 31), y(10)], [x(n + 17), y(10)]]);
  }
  ctx.restore();
  fill(ctx, '#40362c', [[x(left + 22), y(0)], [x(right - 22), y(0)], [x(right - 17), y(-15)], [x(left + 17), y(-15)]]);
  line(ctx, '#fcda80', 2, [[x(left + 23), y(-7)], [x(right - 23), y(-7)]]);
  line(ctx, '#ffefb2', 2.4, [[x(center), y(-20)], [x(center), y(5)]]);
}

function flag(ctx: Context, x: number, y: number, wind: number, tick: number) {
  line(ctx, '#332d2b', 5, [[x, y + 4], [x, y - 100]]);
  line(ctx, '#e9c18a', 1.5, [[x - 1, y], [x - 1, y - 98]]);
  oval(ctx, x, y - 103, 5.4, 4.6, '#f9ca67');
  const d = wind < 0 ? -1 : 1;
  const stretch = d * (wind ? 33 + Math.abs(wind) * 10 : 31);
  const flick = Math.sin(tick / 9) * (wind ? 3 : 1);
  fill(ctx, '#623d36', [[x, y - 99], [x + stretch, y - 88 + flick], [x + stretch * .6, y - 75], [x, y - 72]]);
  fill(ctx, '#b0402a', [[x + d * 3, y - 96], [x + stretch - d * 5, y - 88 + flick], [x + stretch * .58, y - 78], [x + d * 3, y - 75]]);
  line(ctx, '#fbd596', 1.8, [[x + d * 7, y - 88], [x + stretch * .64, y - 86 + flick / 2]]);
}

function poseAt(poses: Pose[], tick: number): Pose | undefined {
  const index = Math.floor(tick / 6) - 1;
  const a = poses[Math.max(0, index)];
  if (!a) return;
  const b = poses[Math.max(0, index + 1)] ?? a;
  if (tick > b[0] + 2) return;
  const t = clamp((tick - a[0]) / Math.max(1, b[0] - a[0]), 0, 1);
  return [tick, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t, a[4] + (b[4] - a[4]) * t];
}

function tracks(ctx: Context, x: (n: number) => number, base: number, heat: Heat[]) {
  const largest = Math.max(1, ...heat.map((cell) => cell.count));
  for (const cell of heat) {
    const shade = cell.count / largest;
    const px = x(cell.bin * 45 + 22);
    oval(ctx, px, base + 19, 22 + shade * 12, 6, `rgba(251,193,127,${0.18 + shade * .38})`, -.17);
    line(ctx, `rgba(33,30,32,${0.16 + shade * .40})`, 2, [[px - 25, base + 16], [px + 7, base + 12], [px + 29, base + 11]]);
    line(ctx, '#f9d9a26b', 1.5, [[px + 15, base + 2], [px + 20, base - 3], [px + 19, base + 3]]);
  }
}

function effects(ctx: Context, s: Stunt, course: Course, x: (n: number) => number, y: (n: number) => number) {
  const hard = s.result?.reason === 'wreck';
  const delta = hard ? 8 : s.tick - s.landed;
  const bonus = s.result?.stars === 3;
  if (s.boost && s.tick >= 59 && s.tick <= 85) {
    const trail = (s.tick - 59) / 26;
    for (let i = 0; i < 8; i++) {
      oval(ctx, x(s.x - 24 - (i * 4 + 12) * trail), y(s.y - 13 - i * trail), 4 * (1 - trail) + 0.6, 1.25, i % 2 ? '#fff4ac' : '#c1472d');
    }
  }
  if ((s.landed && delta < 28) || hard || bonus) {
    for (let i = 0; i < 12; i++) {
      const move = bonus ? (i % 4 + 2) * 2 : delta * (i % 3 + 1) / 3;
      const origin = s.impact > 0 ? s.impact : s.x;
      const tint = course.cargo === 'bowl' ? '#98dfe0' : i % 2 ? '#f8da8a' : '#cd7854';
      oval(ctx, x(origin + (i - 5) * (8 + move) / 1.3), y(3 + Math.sin(i) ** 2 * move * (bonus ? 10 : 1.8)), i % 3 + 1, 1.1, tint, i);
    }
  }
}

export function paint(canvas: HTMLCanvasElement, art: Art, course: Course, s: Stunt, ghosts: Ghost[], heat: Heat[], reduced: boolean) {
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const g = geometry(course);
  const air = clamp((s.y - 64) / 203, 0, 1);
  const scale = reduced ? .84 : .95 - .22 * air;
  const screenX = s.tick ? 300 + air * 76 : 230;
  const base = ground + (reduced ? 0 : air * 15);
  const x = (n: number) => screenX + (n - s.x) * scale;
  const y = (n: number) => base - n * scale;
  const background = art.get('parking-lot')!;
  const drift = clamp(s.x * .12, 0, 164);
  ctx.drawImage(background, -122 - drift, -5, 1060, 560);
  ctx.drawImage(background, 0, background.naturalHeight * .81, background.naturalWidth, background.naturalHeight * .19,
    0, 540, width, height - 530);
  const ink = ctx.createLinearGradient(0, 520, 0, height);
  ink.addColorStop(0, '#84614a16'); ink.addColorStop(1, '#2a243866');
  ctx.fillStyle = ink;
  ctx.fillRect(0, 522, width, height);
  line(ctx, '#f6ce8966', 2, [[0, base - 1], [width, base - 1]]);
  line(ctx, '#f6ce8996', 3, [[0, base + 42], [216, base + 38], [323, base + 38]]);
  line(ctx, '#ddba7c9e', 3, [[520, base + 35], [width, base + 31]]);
  for (let i = 0; i < 9; i++) {
    const route = x(i * 204 + 103);
    line(ctx, '#e1ba795c', 2, [[route, base + 76], [route + 53, base + 73]]);
  }
  tracks(ctx, x, base, heat);
  ramp(ctx, x, y, g.lift);
  stripePad(ctx, x, y, g.center, g.half);
  flag(ctx, x(g.center - 24), y(0), course.wind, s.tick);
  flag(ctx, x(244), y(rampHeight(244, g.lift) - 7), course.wind, s.tick);
  for (const [index, ghost] of ghosts.entries()) {
    const pose = poseAt(ghost.poses, ghost.demo ? s.tick + index * 3 - 4 : s.tick);
    if (!pose) continue;
    const haze = 0.37 - index * 0.045;
    const headX = x(pose[1] + (ghost.demo ? -81 - index * 65 : 0));
    const headY = y(pose[2]) + 43 + index * 9;
    ctx.save();
    ctx.globalAlpha = haze;
    line(ctx, '#f7e8bb', 2.4, [[headX - 74, headY + 12], [headX - 56, headY + 12], [headX - 45, headY + 8]]);
    cart(ctx, art, headX, headY, pose[3] / 1000, pose[4] / 100, scale * .83, 'whole');
    ctx.globalAlpha = ghost.demo ? .71 : .86;
    ctx.font = '700 15px system-ui';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fdf0c7';
    ctx.strokeStyle = '#3e3836';
    ctx.lineWidth = 3;
    if (!index || !ghost.demo) {
      const name = ghost.demo ? ghost.name + ' · Demo' : ghost.name;
      ctx.strokeText(name, headX, headY - 51);
      ctx.fillText(name, headX, headY - 51);
    }
    ctx.restore();
  }
  oval(ctx, x(s.x) + 16, y(0) + 7, 53 * scale, 7 * scale, `rgba(43,36,41,${0.34 - air * .20})`, -.025);
  // Bring the airborne foreground closer while widening the course view behind it.
  const foreground = 1 + (reduced ? 0.17 : 0.88) * air;
  const currentX = x(s.x);
  const currentY = y(s.y) - air * (reduced ? 12 : 48);
  const foregroundX = (world: number) => currentX + (world - s.x) * scale * foreground;
  const foregroundY = (world: number) => currentY - (world - s.y) * scale * foreground;
  const foregroundScale = scale * foreground;
  cart(ctx, art, currentX, currentY, s.angle, s.wheel, foregroundScale, 'back');
  cargo(ctx, art, course, s, foregroundX(s.cargo.x), foregroundY(s.cargo.y), foregroundScale);
  cart(ctx, art, currentX, currentY, s.angle, s.wheel, foregroundScale, 'wire');
  if (course.cargo === 'cake') {
    const fruit = cherryPosition(s);
    drawCherry(ctx, foregroundX(fruit.x), foregroundY(fruit.y) - (s.cherryState === 'lost' ? 0 : 8 * foregroundScale),
      foregroundScale, s.cherryState === 'air');
  }
  if (s.condition < .95 || s.boost || s.landed || s.result?.reason === 'wreck') effects(ctx, s, course, x, y);
  const vignette = ctx.createRadialGradient(width * .55, height * .46, 245, width * .52, height * .48, 535);
  vignette.addColorStop(0, '#28122b00'); vignette.addColorStop(1, '#28132850');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);
}

export function windLabel(course: Course) {
  if (!course.wind) return 'Wind calm';
  return 'Wind ' + (course.wind < 0 ? 'left' : 'right') + ' · ' + Math.abs(course.wind);
}
