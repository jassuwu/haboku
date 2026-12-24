/** Characters with rooms in them: shelves, walls, roofs. */
import { Mat } from '../../types.ts';
import { Hz, type Motion } from '../types.ts';
import { dot, dry, part, pen, stage } from '../pen.ts';

const { OneWay, Bounce, Deadly, Crumble } = Mat;

/** 月. Low gravity. The shelves stop short of the far wall, so there is a slow way down. */
export const tsuki = stage('tsuki', {
  backdrop: 'moon',
  gravity: 0.38,
  strokes: [
    { path: pen([[[500, 190], [508, 480], [490, 760], [380, 1010]]], { R: 32, end: 'taper', min: 10 }) },
    { path: pen([[[506, 200], [960, 184], [1420, 178]]], { R: 32 }), mat: OneWay },
    { path: pen([[[1420, 178], [1430, 560], [1424, 990]], [[1424, 990], [1380, 978], [1330, 930]]], { R: 32, end: 'hook', min: 10 }) },
    { path: pen([[[512, 452], [800, 444], [1250, 434]]], { R: 28 }), mat: OneWay },
    { path: pen([[[508, 704], [800, 696], [1250, 686]]], { R: 28 }), mat: OneWay },
  ],
  spawns: [[600, 560], [1180, 560], [1180, 300], [600, 300], [760, 60], [1160, 60]],
  drops: [[560, 1360]],
});

/** 雨. It rains arrows. The roof holds, for a while. */
const gutter = dry(pen([[[962, 200], [956, 520], [960, 850]]], { R: 28 }), 0.2);
export const ame = stage('ame', {
  backdrop: 'storm',
  hazards: [{ type: Hz.Rain, params: { first: 220, every: 260, width: 460, count: 13 } }],
  strokes: [
    { path: pen([[[470, 214], [960, 196], [1450, 186]]], { R: 28 }), mat: OneWay },
    { path: pen([[[384, 372], [376, 640], [386, 900]]], { R: 30 }) },
    { path: pen([[[390, 378], [960, 360], [1530, 350]]], { R: 30 }), mat: OneWay },
    { path: pen([[[1530, 350], [1538, 640], [1530, 930]], [[1530, 930], [1490, 920], [1440, 870]]], { R: 30, end: 'hook', min: 10 }) },
    { path: gutter[0] },
    { path: gutter[1], mat: OneWay },
    { path: dot(500, 484, 760, 528, 28), mat: OneWay },
    { path: dot(520, 700, 830, 752, 28), mat: OneWay },
    { path: dot(1130, 472, 1390, 520, 28), mat: OneWay },
    { path: dot(1100, 684, 1420, 740, 28), mat: OneWay },
  ],
  spawns: [[560, 620], [1370, 620], [660, 420], [1220, 420], [640, 260], [1290, 260]],
  drops: [[520, 1400]],
});

/** 風. Gusts, and a gap on either side of the floor for them to push you into. The box is a windbreak. */
const mast = dry(pen([[[956, 356], [954, 600], [956, 830]]], { R: 24 }), 0.6);
export const kaze = stage('kaze', {
  backdrop: 'pines',
  hazards: [{ type: Hz.Wind, params: { first: 220, calm: 170, blow: 170, accel: 2300 } }],
  strokes: [
    { path: pen([[[430, 200], [436, 460], [410, 720], [270, 1000]]], { R: 30, end: 'taper', min: 10 }) },
    { path: pen([[[436, 206], [960, 186], [1470, 176]]], { R: 30 }), mat: OneWay },
    { path: pen([[[1470, 176], [1466, 480], [1510, 780], [1690, 990]], [[1690, 990], [1716, 930], [1722, 860]]], { R: 30, end: 'hook', min: 10 }) },
    { path: pen([[[1200, 300], [1060, 336], [720, 376]]], { R: 26, end: 'taper', min: 14 }), mat: OneWay },
    { path: pen([[[650, 496], [656, 590], [672, 680]]], { R: 24 }) },
    { path: pen([[[650, 506], [960, 492], [1262, 484]]], { R: 24 }), mat: OneWay },
    { path: pen([[[1262, 484], [1262, 570], [1244, 668]]], { R: 24 }) },
    { path: pen([[[672, 668], [960, 658], [1244, 652]]], { R: 24 }), mat: OneWay },
    { path: mast[0] },
    { path: mast[1], mat: OneWay },
    { path: pen([[[590, 856], [900, 838], [1300, 806]]], { R: 28 }) },
    { path: dot(1200, 742, 1370, 868, 26), mat: OneWay },
  ],
  spawns: [[770, 700], [1130, 720], [740, 540], [1180, 540], [760, 400], [1150, 400]],
  drops: [[620, 1300]],
});

/** 雷. Thunder on top, a rice field under it. Lightning opens the roof. */
export const kaminari = stage('kaminari', {
  backdrop: 'storm',
  hazards: [{ type: Hz.Storm, params: { first: 210, every: 190 } }],
  strokes: [
    { path: pen([[[590, 140], [960, 126], [1330, 118]]], { R: 24 }), mat: OneWay },
    { path: pen([[[352, 268], [344, 330], [322, 400]]], { R: 26 }), mat: OneWay },
    { path: pen([[[352, 274], [960, 256], [1580, 244]], [[1580, 244], [1570, 300], [1530, 352]]], { R: 26, end: 'taper', min: 10 }), mat: OneWay },
    { path: pen([[[962, 130], [958, 260], [960, 404]]], { R: 24 }) },
    { path: dot(560, 352, 720, 386, 20), mat: OneWay },
    { path: dot(540, 436, 710, 474, 20), mat: OneWay },
    { path: dot(1180, 340, 1340, 374, 20), mat: OneWay },
    { path: dot(1190, 426, 1360, 464, 20), mat: OneWay },
    { path: pen([[[500, 584], [506, 760], [524, 930]]], { R: 28 }) },
    { path: pen([[[506, 594], [960, 580], [1420, 570]]], { R: 28 }), mat: OneWay },
    { path: pen([[[1420, 570], [1416, 760], [1396, 930]]], { R: 28 }) },
    { path: pen([[[640, 758], [960, 748], [1290, 742]]], { R: 26 }), mat: OneWay },
    { path: pen([[[960, 584], [956, 740], [960, 900]]], { R: 24 }) },
    { path: pen([[[640, 918], [960, 910], [1290, 902]]], { R: 28 }), mat: OneWay },
  ],
  spawns: [[600, 480], [1330, 480], [720, 800], [1210, 800], [720, 640], [1210, 640]],
  drops: [[560, 1400]],
});

/** 門. Two doors that never agree on whether to be open. The gap in the middle becomes gaps at the sides. */
const door = (dx: number): Motion => ({ type: 'slide', dx, dy: 0, period: 620, phase: 0 });
const L = door(150), R = door(-150);
export const mon = stage('mon', {
  backdrop: 'village',
  strokes: [
    { path: pen([[[356, 180], [348, 600], [360, 1010]]], { R: 32 }) },
    { path: pen([[[392, 192], [600, 184], [800, 180]]], { R: 28 }), mat: OneWay, motion: L },
    { path: pen([[[800, 180], [806, 340], [800, 506]]], { R: 28 }), motion: L },
    { path: pen([[[392, 346], [600, 340], [784, 336]]], { R: 26 }), mat: OneWay, motion: L },
    { path: pen([[[392, 502], [600, 496], [800, 490]]], { R: 28 }), mat: OneWay, motion: L },
    { path: pen([[[1130, 186], [1124, 340], [1132, 500]]], { R: 28 }), motion: R },
    { path: pen([[[1130, 182], [1330, 176], [1530, 170]]], { R: 28 }), mat: OneWay, motion: R },
    { path: pen([[[1562, 166], [1570, 600], [1560, 1000]], [[1560, 1000], [1516, 990], [1462, 936]]], { R: 32, end: 'hook', min: 10 }) },
    { path: pen([[[1146, 340], [1330, 334], [1530, 330]]], { R: 26 }), mat: OneWay, motion: R },
    { path: pen([[[1132, 494], [1330, 488], [1530, 484]]], { R: 28 }), mat: OneWay, motion: R },
  ],
  spawns: [[500, 380], [1420, 380], [660, 230], [1260, 230], [520, 60], [1400, 60]],
  drops: [[430, 1490]],
});

/** 回. A box in a box. The inner one turns. */
const turn: Motion = { type: 'spin', cx: 960, cy: 540, period: 840, phase: 0 };
export const mawaru = stage('mawaru', {
  backdrop: 'waves',
  strokes: [
    { path: pen([[[430, 170], [424, 500], [440, 850]]], { R: 32 }) },
    { path: pen([[[436, 178], [960, 166], [1490, 156]]], { R: 32 }), mat: OneWay },
    { path: pen([[[1490, 156], [1496, 500], [1480, 850]]], { R: 32 }) },
    { path: pen([[[790, 428], [788, 540], [794, 656]]], { R: 28 }), motion: turn },
    { path: pen([[[790, 432], [960, 424], [1130, 420]], [[1130, 420], [1132, 540], [1126, 656]]], { R: 28 }), motion: turn },
    { path: pen([[[794, 652], [960, 648], [1126, 644]]], { R: 28 }), motion: turn },
    { path: pen([[[580, 936], [960, 928], [1340, 920]]], { R: 32 }) },
  ],
  spawns: [[650, 760], [1270, 760], [620, 40], [1300, 40], [960, 280], [960, 800]],
  drops: [[520, 1400]],
});

/** 古. Old wood. It holds you exactly once, except where the post holds it. */
const beam = pen([[[300, 456], [440, 432], [1480, 408], [1620, 420]]], { R: 32 });
const lintel = pen([[[566, 606], [960, 592], [1370, 582]]], { R: 32 });
export const furui = stage('furui', {
  backdrop: 'pines',
  strokes: [
    { path: part(beam, 0, 0.41), mat: Crumble },
    { path: part(beam, 0.41, 0.59), mat: OneWay },
    { path: part(beam, 0.59, 1), mat: Crumble },
    { path: pen([[[966, 262], [958, 420], [962, 574]]], { R: 32 }) },
    { path: pen([[[560, 596], [566, 740], [588, 884]]], { R: 32 }) },
    { path: part(lintel, 0, 0.3), mat: OneWay },
    { path: part(lintel, 0.3, 0.7), mat: Crumble },
    { path: part(lintel, 0.7, 1), mat: OneWay },
    { path: pen([[[1370, 582], [1364, 740], [1344, 884]]], { R: 32 }) },
    { path: pen([[[700, 862], [960, 856], [1230, 850]]], { R: 32 }), hp: 150 },
  ],
  spawns: [[780, 740], [1150, 740], [965, 740], [885, 200], [1042, 200], [870, 740]],
  drops: [[460, 1460]],
});

/** 井. The lower beam is stretched tight. Every frog wants out. The posts are low enough on the roof to hop. */
export const ido = stage('ido', {
  backdrop: 'bamboo',
  strokes: [
    { path: pen([[[340, 396], [480, 372], [1440, 346], [1580, 358]]], { R: 30 }), mat: OneWay },
    { path: pen([[[220, 716], [380, 690], [1540, 660], [1700, 676]]], { R: 34 }), mat: Bounce },
    { path: pen([[[690, 228], [688, 480], [660, 780], [530, 1000]]], { R: 30, end: 'taper', min: 10 }) },
    { path: pen([[[1250, 214], [1242, 560], [1250, 1010]]], { R: 30 }) },
  ],
  spawns: [[470, 200], [1450, 200], [860, 200], [1080, 200], [590, 200], [1350, 200]],
  drops: [[420, 1500]],
});

/** 囚. Somebody keeps opening the floor of the cage. */
export const shu = stage('shu', {
  backdrop: 'snow',
  strokes: [
    { path: pen([[[470, 170], [462, 540], [478, 930]]], { R: 32 }) },
    { path: pen([[[476, 178], [960, 164], [1450, 154]]], { R: 32 }), mat: OneWay },
    { path: pen([[[1450, 154], [1458, 540], [1440, 930]]], { R: 32 }) },
    { path: pen([[[972, 300], [930, 430], [780, 600], [600, 728]]], { R: 32, end: 'taper', min: 12 }), mat: OneWay },
    { path: pen([[[968, 440], [1090, 580], [1220, 680], [1340, 716]]], { R: 34, start: 'thin', end: 'foot', min: 14 }), mat: OneWay },
    { path: pen([[[486, 912], [960, 902], [1432, 894]]], { R: 32 }), motion: { type: 'slide', dx: 640, dy: 0, period: 760, phase: 0 } },
  ],
  spawns: [[560, 780], [1360, 780], [820, 780], [1110, 780], [720, 40], [1200, 40]],
  drops: [[540, 1380]],
});

/** 中. Everything worth having lands in the middle, and the middle has a skewer going up and down through it. */
export const naka = stage('naka', {
  backdrop: 'void',
  strokes: [
    { path: pen([[[500, 372], [504, 540], [522, 750]]], { R: 32 }) },
    { path: pen([[[506, 380], [960, 366], [1420, 356]]], { R: 32 }), mat: OneWay },
    { path: pen([[[1420, 356], [1416, 540], [1398, 746]]], { R: 32 }) },
    { path: pen([[[640, 620], [960, 612], [1290, 604]]], { R: 32 }) },
    { path: pen([[[964, 80], [956, 240], [960, 500], [960, 960]]], { R: 26, end: 'taper', min: 9 }), mat: Deadly, motion: { type: 'slide', dx: 0, dy: 560, period: 420, phase: 0 } },
  ],
  spawns: [[600, 200], [1320, 200], [720, 480], [1200, 480], [740, 200], [1180, 200]],
  drops: [[760, 1160]],
});

/** 凶. The worst fortune in the box: a pit with a cross of deadly ink hanging in it. */
const omen: Motion = { type: 'swing', cx: 960, cy: 430, amp: 0.3, period: 520, phase: 0 };
export const kyo = stage('kyo', {
  backdrop: 'fire',
  strokes: [
    { path: pen([[[1186, 236], [1080, 330], [960, 440], [756, 632]]], { R: 28, end: 'taper', min: 10 }), mat: Deadly, motion: omen },
    { path: pen([[[752, 262], [900, 370], [1050, 500], [1180, 612]]], { R: 28, start: 'thin', min: 10 }), mat: Deadly, motion: omen },
    { path: pen([[[392, 470], [384, 660], [398, 896]], [[398, 896], [800, 886], [1330, 874]]], { R: 32 }) },
    { path: pen([[[1530, 440], [1538, 680], [1524, 950]]], { R: 32 }) },
  ],
  spawns: [[500, 700], [1290, 700], [800, 700], [1130, 700], [650, 700], [960, 700]],
  drops: [[440, 700], [1220, 1480]],
});
