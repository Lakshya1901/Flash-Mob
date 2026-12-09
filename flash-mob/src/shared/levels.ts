import { customEdition, fps, type Assignment, type CustomScoop, type Edition } from './roll.ts';

export type BonusLevel = {
  title: string;
  tip: string;
  scoop: CustomScoop;
  shot: Pick<Assignment, 'center' | 'centerAlt' | 'twist' | 'windows'>;
};

export const bonusLevels: readonly BonusLevel[] = [
  {
    title: 'The Bouquet Relay',
    tip: 'Follow the bouquet across the ballroom. You get a second opening on the other side.',
    scoop: { venue: 0, gag: 0, lens: 'any' },
    shot: { center: 155, centerAlt: -245, twist: 'clear', windows: [[120, 244], [402, 528]] },
  },
  {
    title: 'Cake in the Crowd',
    tip: 'Follow the cake low in the frame. Let the passing guest clear before you shoot.',
    scoop: { venue: 0, gag: 2, lens: 'any' },
    shot: { center: -245, centerAlt: 300, twist: 'crossing', windows: [[150, 254], [462, 554]] },
  },
  {
    title: 'Lights Out at the Gala',
    tip: 'Arm Flash, then frame the trophy as it comes off its stand.',
    scoop: { venue: 1, gag: 6, lens: 'any' },
    shot: { center: 285, centerAlt: -320, twist: 'dim', windows: [[156, 252], [456, 546]] },
  },
  {
    title: 'Silent Carriage',
    tip: 'Keep Flash off. Catch the camera-shy passenger passing a note.',
    scoop: { venue: 3, gag: 5, lens: 'stealth' },
    shot: { center: -205, centerAlt: 340, twist: 'shy', windows: [[152, 256], [469, 557]] },
  },
  {
    title: 'The Faraway Ring',
    tip: 'Switch to 2× Zoom early. Recenter when the suspect crosses the rooftop.',
    scoop: { venue: 2, gag: 1, lens: 'telephoto' },
    shot: { center: 385, centerAlt: -415, twist: 'clear', windows: [[166, 260], [486, 570]] },
  },
  {
    title: 'The Waiter’s Blind Spot',
    tip: 'Track the punch bowl through traffic. Wait for a clear line of sight.',
    scoop: { venue: 0, gag: 3, lens: 'any' },
    shot: { center: -345, centerAlt: 290, twist: 'waiter', windows: [[178, 258], [497, 573]] },
  },
  {
    title: 'Quick Draw at the Museum',
    tip: 'The first opening is brief. Catch the trophy before 3.5 seconds for Quick Snap.',
    scoop: { venue: 1, gag: 6, lens: 'quick-snap' },
    shot: { center: -290, centerAlt: 345, twist: 'crossing', windows: [[134, 206], [443, 509]] },
  },
  {
    title: 'Cat on the Night Train',
    tip: 'Use Flash in the dark carriage, then pan down to catch the escaping cat.',
    scoop: { venue: 3, gag: 7, lens: 'any' },
    shot: { center: 440, centerAlt: -400, twist: 'dim', windows: [[169, 243], [490, 561]] },
  },
  {
    title: 'The Rooftop Wire',
    tip: 'Use 2× Zoom and keep Flash off. Watch high in the frame for the ribbon.',
    scoop: { venue: 2, gag: 4, lens: 'telephoto' },
    shot: { center: -420, centerAlt: 415, twist: 'shy', windows: [[175, 242], [485, 549]] },
  },
  {
    title: 'Last Shot on the Express',
    tip: 'Use 2× Zoom. A passing passenger hides the ring swap until the shutter window opens.',
    scoop: { venue: 3, gag: 1, lens: 'telephoto' },
    shot: { center: 470, centerAlt: -470, twist: 'crossing', windows: [[174, 234], [506, 564]] },
  },
];

export function bonusEdition(level: BonusLevel): Edition {
  const deck = customEdition(level.scoop);
  return { ...deck, shots: [{ ...deck.shots[0], ...level.shot, duration: 11 * fps }] };
}
