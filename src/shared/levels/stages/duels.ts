/** Few strokes, nowhere to hide. */
import { Mat } from '../../types.ts';
import { Hz, type Motion } from '../types.ts';
import { dot, pen, stage } from '../pen.ts';

/** 一. One stroke, two ends. Nothing else to learn. */
export const ichi = stage('ichi', {
  backdrop: 'void',
  strokes: [{ path: pen([[[250, 644], [380, 608], [960, 590], [1540, 564], [1670, 590]]], { R: 34 }), hp: 150 }],
  spawns: [[430, 400], [1490, 400], [960, 400], [690, 400], [1230, 400], [560, 400]],
  drops: [[460, 1460]],
});

/** 三. The middle stroke is an elevator between the other two, in slow waltz time. */
export const san = stage('san', {
  backdrop: 'blossoms',
  strokes: [
    { path: pen([[[500, 372], [640, 350], [1280, 334], [1420, 344]]]), mat: Mat.OneWay },
    { path: pen([[[610, 640], [740, 622], [1190, 606], [1310, 616]]]), mat: Mat.OneWay, motion: { type: 'slide', dx: 0, dy: -260, period: 420, phase: 0.25 } },
    { path: pen([[[250, 916], [400, 892], [1520, 868], [1670, 886]]], { R: 32 }) },
  ],
  spawns: [[400, 700], [1520, 700], [720, 200], [1200, 200], [820, 700], [1100, 700]],
  drops: [[540, 1380]],
});

/** 山. 不動如山: the peaks cannot be broken, only the valley between them. It drains at the east end. */
export const yama = stage('yama', {
  backdrop: 'mountains',
  strokes: [
    { path: pen([[[968, 268], [956, 420], [962, 716]]], { R: 34 }), hp: 255 },
    { path: pen([[[446, 640], [432, 740], [444, 872]], [[444, 872], [700, 862], [1100, 852], [1340, 846]]], { R: 32 }), hp: 90 },
    { path: pen([[[1486, 600], [1494, 740], [1480, 930]]], { R: 32 }), hp: 255 },
  ],
  spawns: [[560, 700], [1290, 700], [790, 700], [1090, 700], [675, 700], [1190, 700]],
  drops: [[500, 860], [1060, 1330]],
});

/** 川. Three stakes riding a river of ink. Miss one and you are in it. */
const stake = (x: number, y: number, sweep: number, period: number, phase: number) => ({
  // The brush lands from the left and turns straight down: a flat head to stand on, barely wider than the stroke.
  path: pen([[[x - 34, y + 6], [x + 20, y - 2]], [[x + 20, y - 2], [x + 14, y + 90], [x + 6 - sweep * 0.12, y + 270], [x - sweep * 0.45, y + 440], [x - sweep, y + 600], [x - sweep * 1.5, 1190]]], { R: 50, end: sweep ? 'taper' : 'stop', min: 14 }),
  motion: { type: 'slide', dx: 0, dy: 150, period, phase } as Motion,
});
export const kawa = stage('kawa', {
  backdrop: 'river',
  hazards: [{ type: Hz.Sea, params: { y: 1000 } }],
  strokes: [stake(530, 420, 150, 430, 0.2), stake(960, 470, 0, 370, 0.55), stake(1400, 360, 0, 480, 0.9)],
  spawns: [[489, 200], [1423, 200], [919, 200], [983, 200], [553, 200], [1359, 200]],
  drops: [[470, 590], [900, 1020], [1340, 1460]],
});

/** 十. A pinwheel. The arms are one-way, so you can hop through the one coming up as yours goes down. */
const wheel: Motion = { type: 'spin', cx: 960, cy: 560, period: 2300, phase: 0 };
export const ju = stage('ju', {
  backdrop: 'blossoms',
  strokes: [
    { path: pen([[[330, 578], [460, 566], [960, 560], [1460, 546], [1590, 556]]], { R: 30, min: 18 }), mat: Mat.OneWay, hp: 100, motion: wheel },
    { path: pen([[[966, 90], [962, 220], [960, 560], [958, 1030]]], { R: 22, min: 14 }), mat: Mat.OneWay, hp: 100, motion: wheel },
  ],
  spawns: [[430, 400], [1490, 400], [700, 400], [1220, 400], [560, 400], [1350, 400]],
  drops: [[420, 1500]],
});

/** 火. A bonfire: climb the flame or stand on a spark. */
export const hi = stage('hi', {
  backdrop: 'fire',
  hazards: [{ type: Hz.Embers, params: { first: 200, every: 38, flare: 380, burst: 6 } }],
  strokes: [
    { path: dot(476, 470, 612, 556, 32), mat: Mat.OneWay },
    { path: pen([[[1452, 420], [1400, 500], [1270, 566]]], { R: 32, end: 'taper', min: 14 }), mat: Mat.OneWay },
    { path: pen([[[966, 150], [962, 330], [930, 510], [760, 720], [500, 880], [280, 920]]], { R: 34, end: 'taper', min: 12 }), hp: 130 },
    { path: pen([[[972, 470], [1120, 640], [1350, 810], [1520, 900], [1680, 912]]], { R: 36, start: 'thin', end: 'foot', min: 14 }), hp: 130 },
  ],
  spawns: [[420, 700], [1560, 700], [550, 300], [1390, 300], [740, 560], [1190, 560]],
  drops: [[420, 760], [1120, 1560]],
});

/** 凸. The nail that sticks out gets hammered down, and comes back. */
const nail: Motion = { type: 'slide', dx: 0, dy: 300, period: 440, phase: 0 };
export const totsu = stage('totsu', {
  backdrop: 'village',
  strokes: [
    { path: pen([[[346, 584], [500, 572], [734, 566]]], { R: 30 }) },
    { path: pen([[[736, 270], [730, 420], [734, 574]]], { R: 30 }), motion: nail },
    { path: pen([[[736, 276], [960, 266], [1190, 262]], [[1190, 262], [1186, 420], [1190, 570]]], { R: 30 }), motion: nail },
    { path: pen([[[1186, 562], [1380, 554], [1572, 550]]], { R: 30 }) },
    { path: pen([[[352, 590], [346, 760], [360, 946]], [[360, 946], [960, 930], [1562, 922]]], { R: 30 }), hp: 80 },
    { path: pen([[[1572, 544], [1578, 760], [1562, 960]]], { R: 32 }) },
  ],
  spawns: [[430, 400], [1490, 400], [860, 100], [1070, 100], [600, 400], [1320, 400]],
  drops: [[420, 1500]],
});

/** 凹. A pit with a drumskin at the bottom. */
export const boko = stage('boko', {
  backdrop: 'village',
  strokes: [
    { path: pen([[[352, 340], [520, 328], [700, 326]], [[700, 326], [696, 500], [704, 690]]], { R: 30 }) },
    { path: pen([[[704, 702], [960, 712], [1220, 694]]], { R: 30 }), mat: Mat.Bounce },
    { path: pen([[[1220, 310], [1224, 500], [1218, 690]]], { R: 30 }) },
    { path: pen([[[1216, 316], [1400, 310], [1566, 306]]], { R: 30 }) },
    { path: pen([[[352, 336], [342, 640], [358, 948]], [[358, 948], [960, 932], [1560, 924]]], { R: 30 }), hp: 80 },
    { path: pen([[[1568, 300], [1578, 640], [1560, 962]]], { R: 32 }) },
  ],
  spawns: [[440, 100], [1480, 100], [620, 100], [1300, 100], [530, 100], [1390, 100]],
  drops: [[400, 1520]],
});
