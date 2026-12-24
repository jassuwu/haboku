/** Only when somebody is one win away. */
import { Mat } from '../../types.ts';
import { Hz } from '../types.ts';
import { dot, pen, stage, trace, type Warp } from '../pen.ts';

const { OneWay, Deadly } = Mat;

/** 死. The red strokes are exactly what they look like. */
export const shi = stage('shi', {
  pool: 'final',
  backdrop: 'void',
  strokes: [
    { path: pen([[[290, 236], [440, 212], [1480, 186], [1630, 198]]], { R: 32 }), mat: OneWay },
    { path: pen([[[740, 240], [650, 380], [400, 560]]], { R: 28, end: 'taper', min: 10 }), mat: Deadly },
    { path: pen([[[640, 518], [800, 504], [960, 494]]], { R: 32 }), mat: OneWay },
    { path: pen([[[960, 494], [840, 672], [620, 834], [290, 960]]], { R: 32, end: 'taper', min: 14 }) },
    { path: dot(470, 640, 610, 716, 30), mat: OneWay },
    { path: pen([[[1590, 400], [1460, 510], [1230, 590]]], { R: 28, end: 'taper', min: 10 }), mat: Deadly },
    { path: pen([[[1130, 352], [1122, 600], [1136, 860]], [[1136, 860], [1360, 886], [1610, 872]], [[1610, 872], [1650, 820], [1654, 740]]], { R: 34, end: 'hook', min: 14 }) },
  ],
  spawns: [[440, 800], [1520, 700], [560, 40], [1400, 40], [840, 300], [1260, 700]],
  drops: [[380, 560], [760, 1100], [1200, 1540]],
});

/** 王. Three floors and a throne. Lightning looks for the highest head. */
export const o = stage('o', {
  pool: 'final',
  backdrop: 'mountains',
  hazards: [{ type: Hz.Storm, params: { first: 220, every: 180, crown: 1 } }],
  strokes: [
    { path: pen([[[520, 292], [660, 272], [1260, 258], [1400, 268]]], { R: 32 }), mat: OneWay },
    { path: pen([[[966, 280], [956, 560], [960, 880]]], { R: 32 }), hp: 180 },
    { path: pen([[[570, 596], [700, 580], [1220, 568], [1350, 576]]], { R: 30 }), mat: OneWay },
    { path: pen([[[270, 916], [420, 892], [1500, 868], [1650, 882]]], { R: 34 }), hp: 150 },
  ],
  spawns: [[400, 700], [1520, 700], [720, 400], [1200, 400], [720, 60], [1200, 60]],
  drops: [[420, 860], [1060, 1500]],
});

/** 終. The ink rises and does not stop. */
const mx: Warp = [[0.05, 260], [0.42, 880], [0.97, 1690]];
const my: Warp = [[0.05, 90], [1, 1010]];
export const owari = stage('owari', {
  pool: 'final',
  backdrop: 'river',
  hazards: [{ type: Hz.Flood, params: { low: 1200, high: 150, step: 0, first: 240, rise: 1900, hold: 99999, fall: 1, rest: 1 } }],
  strokes: Array.from({ length: 11 }, (_, i) => ({ path: trace('終', i, mx, my, { R: 26, min: 10 }), mat: i === 3 ? Mat.Solid : OneWay })),
  spawns: [[420, 300], [1560, 500], [1300, 100], [700, 500], [1230, 640], [1010, 200]],
  drops: [[360, 800], [1050, 1600]],
});
