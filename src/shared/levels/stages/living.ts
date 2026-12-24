/** Characters that lean, branch, flow and beat. */
import { Mat } from '../../types.ts';
import { Hz, type Motion } from '../types.ts';
import { dot, dry, pen, stage, type Ink } from '../pen.ts';

const { OneWay, Ice } = Mat;

/** 水. The flood comes and goes, a little higher each time. */
export const mizu = stage('mizu', {
  backdrop: 'waves',
  hazards: [{ type: Hz.Flood, params: { low: 1180, high: 660, step: 70, first: 270, rise: 280, hold: 110, fall: 220, rest: 200 } }],
  strokes: [
    { path: pen([[[968, 236], [958, 480], [962, 980]], [[962, 980], [920, 966], [856, 904]]], { R: 34, end: 'hook', min: 12 }) },
    { path: pen([[[330, 436], [560, 416], [830, 396]], [[830, 396], [700, 590], [520, 770], [300, 880]]], { R: 32, end: 'taper', min: 12 }), mat: OneWay },
    { path: pen([[[1540, 300], [1400, 400], [1090, 506]]], { R: 32, end: 'taper', min: 14 }), mat: OneWay },
    { path: pen([[[1000, 420], [1160, 610], [1370, 790], [1540, 886], [1690, 900]]], { R: 36, start: 'thin', end: 'foot', min: 14 }) },
  ],
  spawns: [[440, 240], [1560, 700], [400, 760], [1440, 240], [680, 240], [1240, 560]],
  drops: [[380, 860], [1080, 1580]],
});

/** 氷. 水 with a chip of ice on its shoulder. Every slope is a slide. */
export const kori = stage('kori', {
  backdrop: 'snow',
  strokes: [
    { path: pen([[[980, 226], [970, 480], [974, 930]], [[974, 930], [930, 916], [872, 860]]], { R: 32, end: 'hook', min: 12 }) },
    { path: dot(520, 236, 720, 308, 32), mat: Ice },
    { path: pen([[[350, 502], [600, 486], [830, 474]]], { R: 32 }), mat: OneWay },
    { path: pen([[[830, 474], [710, 630], [520, 772], [270, 862]]], { R: 32, end: 'taper', min: 14 }), mat: Ice },
    { path: pen([[[1540, 306], [1420, 390], [1216, 456]]], { R: 32, end: 'taper', min: 14 }), mat: Ice },
    { path: pen([[[1010, 480], [1170, 640], [1360, 770], [1520, 836], [1700, 844]]], { R: 36, start: 'thin', end: 'foot', min: 16 }), mat: Ice },
  ],
  spawns: [[450, 320], [1580, 660], [620, 100], [1420, 200], [810, 320], [1240, 500]],
  drops: [[360, 840], [1100, 1580]],
});

/** 心. A slow heart. Each beat moves what you stand on. */
const beat = (dx: number, dy: number, phase: number): Motion => ({ type: 'slide', dx, dy, period: 76, phase });
export const kokoro = stage('kokoro', {
  backdrop: 'blossoms',
  strokes: [
    { path: pen([[[330, 520], [300, 610], [196, 716]]], { R: 38, start: 'thin', min: 18 }), mat: OneWay, motion: beat(-20, 22, 0) },
    { path: pen([[[470, 460], [560, 660], [760, 830], [1060, 890], [1400, 880]], [[1400, 880], [1424, 800], [1410, 690]]], { R: 34, end: 'hook', min: 14 }), hp: 90 },
    { path: dot(800, 380, 980, 470, 36), mat: OneWay, motion: beat(0, -34, 0.1) },
    { path: dot(1340, 440, 1540, 570, 36), mat: OneWay, motion: beat(26, -20, 0.2) },
  ],
  spawns: [[720, 640], [1330, 700], [890, 200], [1450, 300], [950, 700], [1150, 700]],
  drops: [[640, 1480]],
});

/** 森. Three trees leaning in the wind. The trunks stop arrows and people; hop over the crown. */
function tree(x: number, top: number, w: number, h: number, sway: Motion, r: number, foot = h): Ink[] {
  const y = top + h * 0.3;
  const k = (path: Ink['path']): Ink => ({ path, mat: OneWay, hp: 70, motion: sway });
  return [
    k(pen([[[x - w * 0.5, y + 8], [x, y], [x + w * 0.5, y - 8]]], { R: r })),
    { ...k(pen([[[x + 4, top + 26], [x - 2, top + h * 0.5], [x, top + foot]]], { R: r + 4 })), mat: Mat.Solid },
    k(pen([[[x - 8, y + 10], [x - w * 0.17, y + h * 0.24], [x - w * 0.42, y + h * 0.5]]], { R: r, end: 'taper', min: 10 })),
    k(pen([[[x + 8, y + 10], [x + w * 0.17, y + h * 0.23], [x + w * 0.4, y + h * 0.47]]], { R: r + 2, start: 'thin', end: 'foot', min: 12 })),
  ];
}
const sway = (cx: number, cy: number, amp: number, period: number, phase: number): Motion => ({ type: 'swing', cx, cy, amp, period, phase });
export const mori = stage('mori', {
  backdrop: 'pines',
  strokes: [
    ...tree(960, 110, 860, 480, sway(960, 620, 0.05, 460, 0), 26, 350),
    ...tree(530, 560, 660, 480, sway(530, 1060, 0.04, 390, 0), 25),
    ...tree(1390, 550, 660, 480, sway(1390, 1050, 0.04, 430, 0), 25),
  ],
  spawns: [[300, 560], [1620, 560], [660, 100], [1260, 100], [760, 560], [1160, 560]],
  drops: [[300, 760], [860, 1060], [1160, 1620]],
});

/** 舟. The whole ship rolls. */
const roll: Motion = { type: 'swing', cx: 960, cy: 900, amp: 0.13, period: 400, phase: 0 };
const port = dry(pen([[[600, 276], [604, 560], [580, 800], [480, 1010]]], { R: 30, end: 'taper', min: 8 }), 0.2);
const star = dry(pen([[[1330, 262], [1336, 600], [1330, 980]], [[1330, 980], [1290, 968], [1240, 920]]], { R: 30, end: 'hook', min: 8 }), 0.19);
export const fune = stage('fune', {
  backdrop: 'waves',
  hazards: [{ type: Hz.Sea, params: { y: 900 } }],
  strokes: [
    { path: pen([[[1010, 110], [980, 170], [880, 236]]], { R: 30, end: 'taper', min: 10 }), mat: OneWay, motion: roll },
    { path: port[0], motion: roll },
    { path: port[1], mat: OneWay, motion: roll },
    { path: pen([[[600, 284], [960, 270], [1330, 262]]], { R: 30 }), mat: OneWay, motion: roll },
    { path: star[0], motion: roll },
    { path: star[1], mat: OneWay, motion: roll },
    { path: dot(850, 410, 1040, 480, 30), mat: OneWay, motion: roll },
    { path: dot(870, 726, 1050, 806, 28), mat: OneWay, motion: roll },
    { path: pen([[[230, 666], [380, 642], [1540, 616], [1690, 630]]], { R: 34 }), mat: OneWay, hp: 110, motion: roll },
  ],
  spawns: [[360, 440], [1560, 440], [720, 60], [1220, 60], [720, 440], [1200, 440]],
  drops: [[320, 1600]],
});
