export const fps = 60;
export const approachTicks = 68;
export const maxTicks = 430;
export const cargos = ['cake', 'bowl', 'eggs', 'balloons', 'melon'] as const;
export type Cargo = typeof cargos[number];

export const cargoInfo = {
  cake: { name: 'Birthday cake', goal: 'Land with the cake', bonus: 'Catch the cherry', radius: 18, gravity: 486, bounce: 0.19 },
  bowl: { name: 'Goldfish bowl', goal: 'Land with the bowl', bonus: 'Keep the water in', radius: 22, gravity: 486, bounce: 0.10 },
  eggs: { name: 'Egg cartons', goal: 'Land with the eggs', bonus: 'Touch down softly', radius: 18, gravity: 486, bounce: 0.04 },
  balloons: { name: 'Balloons', goal: 'Land with the balloons', bonus: 'Stop at pad center', radius: 9, gravity: 448, bounce: 0.20 },
  melon: { name: 'Watermelon', goal: 'Land with the melon', bonus: 'Stop at pad center', radius: 20, gravity: 486, bounce: 0.37 },
} satisfies Record<Cargo, { name: string; goal: string; bonus: string; radius: number; gravity: number; bounce: number }>;

export type Course = { v: 1; cargo: Cargo; ramp: number; wind: number; seed: number; offset: number; bank?: -1 | 1 };
export type Lean = -1 | 0 | 1;
export type Event = [tick: number, lean: Lean];
export type Pose = [tick: number, x: number, y: number, angle: number, wheel: number];
type Body = { x: number; y: number; vx: number; vy: number };
export type Result = { score: number; stars: number; quality: number; reason: 'wreck' | 'outside' | 'cargo' | 'bonus' | 'perfect'; tick: number; impact: number };
export type Stunt = Body & {
  tick: number; angle: number; spin: number; wheel: number; lean: Lean; flight: number; landed: number;
  bankTurn: number; banked: boolean;
  cargo: Body; cherry?: Body; cherryState: 'attached' | 'air' | 'caught' | 'lost';
  escaped: boolean; leftRim: boolean; condition: number; boost: boolean; airSpeed: number; landingTilt: number;
  impact: number; impactSpeed: number; rollFrames: number; result?: Result;
};

const stepTime = 1 / fps;
const wheelHalfSpan = 39;
const rideHeight = 34;
export const lip = 318;
const quantize = (n: number) => Math.round(n * 4096) / 4096;
export const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

export function geometry(course: Course) {
  const lift = 61 + 9 * course.ramp;
  const speed = 337 + course.ramp * 13;
  const launch = 331 + 25 * course.ramp;
  const gravity = cargoInfo[course.cargo].gravity;
  const drift = course.wind * (course.cargo === 'balloons' ? 27 : 14);
  const time = (launch + Math.sqrt(launch * launch + 2 * gravity * lift)) / gravity;
  const endSpeed = speed + drift * time;
  const center = lip + speed * time + 0.5 * drift * time * time + endSpeed * 0.165 + course.offset;
  return { lift, speed, launch, gravity, drift, center: Math.round(center), half: 149 };
}

export function rampHeight(x: number, lift: number) {
  return x < 157 || x > lip ? 0 : lift * ((x - 157) / (lip - 157)) ** 1.45;
}

export function create(course: Course): Stunt {
  return {
    tick: 0, x: 64, y: rideHeight, vx: 0, vy: 0, angle: 0, spin: 0, wheel: 0, lean: 0, flight: 0, landed: 0,
    cargo: { x: 64, y: rideHeight + cargoInfo[course.cargo].radius + 2, vx: 0, vy: 0 },
    bankTurn: 0, banked: false, cherryState: 'attached', escaped: false, leftRim: false, condition: 1, boost: false, airSpeed: 0, landingTilt: 0,
    impact: -1, impactSpeed: 0, rollFrames: 0,
  };
}

function contact(stunt: Stunt, side: number) {
  return stunt.y + Math.sin(stunt.angle) * side * wheelHalfSpan - Math.cos(stunt.angle) * 23 - 11;
}

function setBody(body: Body, x: number, y: number, vx: number, vy: number) {
  body.x = x; body.y = y; body.vx = vx; body.vy = vy;
}

function moveBody(body: Body, gx: number, gy: number) {
  body.vx += gx * stepTime;
  body.vy += gy * stepTime;
  body.x += body.vx * stepTime;
  body.y += body.vy * stepTime;
}

function cakeTop(s: Stunt) {
  return { x: s.cargo.x - Math.sin(s.angle) * 25, y: s.cargo.y + Math.cos(s.angle) * 28 };
}
export function cherryPosition(s: Stunt) {
  if (s.cherry && s.cherryState !== 'caught') return s.cherry;
  const top = cakeTop(s);
  return { x: top.x, y: top.y + 8 };
}

function carryCargo(s: Stunt, course: Course, g: ReturnType<typeof geometry>) {
  const body = s.cargo;
  const radius = cargoInfo[course.cargo].radius;
  const sine = Math.sin(s.angle);
  const cosine = Math.cos(s.angle);
  if (s.tick <= approachTicks) {
    const sway = Math.sin(s.tick / 11) * (course.cargo === 'balloons' ? 6 : 2);
    setBody(body, s.x - sine * (radius + 2) + sway, s.y + cosine * (radius + 2), s.vx - sine * s.spin * radius, s.vy);
    return;
  }
  let downforce = 490;
  let crosswind = g.drift * (course.cargo === 'balloons' ? 1.08 : 0.82);
  if (course.cargo === 'balloons' && !s.escaped) {
    downforce = 105 + (body.y - s.y - 16) * 16 + (body.vy - s.vy) * 5;
    crosswind += (s.x - body.x) * 13 + (s.vx - body.vx) * 4;
  }
  moveBody(body, crosswind, -downforce);
  const relX = body.x - s.x;
  const relY = body.y - s.y;
  let localX = relX * cosine + relY * sine;
  let localY = -relX * sine + relY * cosine;
  const basketHalf = 53 - radius;
  if (localY > 63) { s.escaped = true; s.leftRim = true; }
  const aboveFloor = localY > -5 && localY <= 63;
  if (aboveFloor && Math.abs(localX) < basketHalf + radius * (s.escaped ? .27 : .66)) {
    const centerX = s.vx - localY * s.spin * cosine - localX * s.spin * sine;
    const centerY = s.vy - localY * s.spin * sine + localX * s.spin * cosine;
    const relVx = body.vx - centerX;
    const relVy = body.vy - centerY;
    let tangent = relVx * cosine + relVy * sine;
    let normal = -relVx * sine + relVy * cosine;
    if (Math.abs(localX) > basketHalf) {
      tangent = -tangent * cargoInfo[course.cargo].bounce;
      localX = clamp(localX, -basketHalf, basketHalf);
    }
    if (localY < radius + 1) {
      if (normal < -120 && course.cargo === 'bowl') s.condition -= Math.min(0.12, Math.abs(normal) / 4400);
      tangent *= course.cargo === 'melon' ? 0.90 : 0.83;
      normal = -Math.min(0, normal) * cargoInfo[course.cargo].bounce;
      localY = radius + 1;
    }
    setBody(body, s.x + localX * cosine - localY * sine, s.y + localX * sine + localY * cosine,
      centerX + tangent * cosine - normal * sine, centerY + tangent * sine + normal * cosine);
    if (localY + radius < 64) s.escaped = false;
  } else if (Math.abs(localX) > basketHalf + radius / 2 || localY < -5) s.escaped = true;
  if (body.y < radius) {
    body.y = radius;
    body.vy *= -cargoInfo[course.cargo].bounce;
    body.vx *= 0.96;
    s.escaped = true;
  }
  if (course.cargo === 'bowl' && !s.escaped) s.condition -= Math.max(0, Math.abs(s.angle) - 0.22) / 160;
}

function updateCherry(s: Stunt, course: Course, g: ReturnType<typeof geometry>) {
  const release = Math.round(g.launch / g.gravity * fps) - 15;
  const top = cherryPosition({ ...s, cherry: undefined });
  if (s.flight === release && s.cherryState === 'attached') {
    s.cherry = { ...top, vx: s.cargo.vx + course.wind * 5 + s.angle * 29, vy: s.cargo.vy + 132 };
    s.cherryState = 'air';
  }
  if (s.cherryState !== 'air' || !s.cherry) return;
  const oldHeight = s.cherry.y;
  moveBody(s.cherry, g.drift * .78, -783);
  if (oldHeight >= top.y - 3 && s.cherry.y <= top.y && s.cherry.vy < s.cargo.vy && Math.abs(s.cherry.x - top.x) < 24 && !s.escaped) {
    s.cherryState = 'caught';
    s.cherry = undefined;
  } else if (s.cherry.y < 6) {
    s.cherryState = 'lost';
    s.cherry.y = 6;
  }
}

function finish(s: Stunt, course: Course, g: ReturnType<typeof geometry>, wreck = false): Result {
  const padDistance = Math.abs(s.x - g.center);
  const planted = !wreck && s.landed > 0 && padDistance + 50 < g.half && Math.abs(s.angle) < 0.31;
  const cargo = planted && !s.escaped && s.condition > (course.cargo === 'eggs' ? 0.62 : 0.42);
  const precise = padDistance < g.half / 3;
  const bonus = course.cargo === 'cake' ? s.cherryState === 'caught' :
    course.cargo === 'bowl' ? s.condition >= 0.85 :
    course.cargo === 'eggs' ? s.landingTilt <= 0.075 && s.impactSpeed < 680 :
    course.cargo === 'melon' ? precise && !s.leftRim && s.condition >= 0.92 : precise && s.condition >= 0.9;
  const thirdStar = bonus && (!course.bank || s.banked);
  const stars = Number(planted) + Number(cargo) + Number(cargo && thirdStar);
  const softness = 1 - clamp((s.impactSpeed - 300) / 350 + s.landingTilt * .72, 0, 1);
  const centering = 1 - clamp(Math.abs(s.impact + 57 - g.center) / g.half, 0, 1);
  const quality = stars ? Math.round(99 * (softness + centering) / 2) : 0;
  const reason = wreck ? 'wreck' : !planted ? 'outside' : !cargo ? 'cargo' : !thirdStar ? 'bonus' : 'perfect';
  return { stars, score: 1000 * stars + quality, quality, reason, tick: s.tick, impact: s.impact };
}

export function step(state: Stunt, course: Course, input: Lean, g = geometry(course)): Stunt {
  if (state.result) return state;
  const s = { ...state, tick: state.tick + 1, lean: input, cargo: { ...state.cargo }, cherry: state.cherry && { ...state.cherry } };
  if (s.tick <= approachTicks) {
    const portion = s.tick / approachTicks;
    s.x = 64 + (lip - 64) * portion ** 1.46;
    s.y = rideHeight + rampHeight(s.x, g.lift);
    s.vx = (s.x - state.x) * fps;
    s.vy = (s.y - state.y) * fps;
    const slope = clamp((s.x - 157) / (lip - 157), 0, 1) * 0.36;
    s.angle = slope - input * 0.16 * portion;
    s.spin = (s.angle - state.angle) * fps;
    if (s.tick >= approachTicks - 9 && input && input !== state.lean) s.boost = true;
    if (s.tick === approachTicks) {
      s.vx = g.speed + (s.boost ? 17 : 0);
      s.vy = g.launch + (s.boost ? 25 : 0);
      s.airSpeed = s.vy;
      s.spin = -input * 0.22;
    }
  } else if (!s.landed) {
    s.flight++;
    s.spin += (-6.6 * input - 5.85 * (s.angle - course.wind * .012) - 2.55 * s.spin) * stepTime;
    s.angle += s.spin * stepTime;
    if (course.bank && !s.banked) {
      s.bankTurn = input === course.bank ? s.bankTurn + Math.max(0, (state.angle - s.angle) * input) : 0;
      s.banked = s.bankTurn >= .075;
    }
    moveBody(s, g.drift, -g.gravity);
    if (Math.min(contact(s, -1), contact(s, 1)) < 0) {
      s.impact = s.x;
      s.impactSpeed = -s.vy;
      s.landingTilt = Math.abs(s.angle);
      if (s.landingTilt > 0.58) {
        s.result = finish(s, course, g, true);
        return s;
      }
      const damage = Math.max(0, s.landingTilt - 0.04);
      if (course.cargo === 'eggs') s.condition -= damage * 2.7 + Math.max(0, s.impactSpeed - 565) / 780;
      if (course.cargo === 'bowl') s.condition -= damage * 0.61;
      if (course.cargo === 'balloons' && damage > .30) s.condition -= 0.34;
      if (course.cargo === 'melon' && s.escaped) s.condition -= 0.12;
      if (course.cargo === 'cake' && damage > .32) s.condition -= .72;
      s.y -= Math.min(contact(s, -1), contact(s, 1));
      s.landed = s.tick;
      s.vy = 0;
      s.spin *= .27;
    }
  } else {
    s.vx *= .90;
    s.x += s.vx * stepTime;
    s.spin += (-s.angle * 16 - s.spin * 10 - input * 1.9) * stepTime;
    s.angle += s.spin * stepTime;
    s.y -= Math.min(contact(s, -1), contact(s, 1));
    s.vy = (s.y - state.y) * fps * .25;
    if (Math.abs(s.vx) < 15 && Math.abs(s.angle) < 0.32) s.rollFrames++;
  }
  carryCargo(s, course, g);
  if (course.cargo === 'cake') updateCherry(s, course, g);
  if (s.rollFrames >= 21 || s.tick >= maxTicks) s.result = finish(s, course, g);
  s.wheel = quantize(state.wheel + (s.x - state.x) / 11);
  for (const body of [s, s.cargo, s.cherry]) {
    if (!body) continue;
    body.x = quantize(body.x); body.y = quantize(body.y); body.vx = quantize(body.vx); body.vy = quantize(body.vy);
  }
  s.angle = quantize(s.angle); s.spin = quantize(s.spin);
  return s;
}

export function replay(course: Course, events: Event[], collect = false) {
  let s = create(course);
  let next = 0;
  let input: Lean = 0;
  const poses: Pose[] = [];
  const g = geometry(course);
  while (!s.result) {
    if (events[next]?.[0] === s.tick + 1) input = events[next++][1];
    s = step(s, course, input, g);
    if (collect && (s.tick % 6 === 0 || s.result)) poses.push([s.tick, Math.round(s.x), Math.round(s.y), Math.round(s.angle * 1000), Math.round(s.wheel * 100)]);
  }
  return { state: s, result: s.result, poses, consumed: next };
}

export function validTrace(input: unknown): Event[] | undefined {
  if (!Array.isArray(input) || input.length > 220) return;
  let last = 0;
  for (const event of input) {
    if (!Array.isArray(event) || event.length !== 2 || !Number.isInteger(event[0]) ||
        event[0] <= last || event[0] > maxTicks || ![-1, 0, 1].includes(event[1])) return;
    last = event[0];
  }
  return input as Event[];
}
