/** 破墨 renderer. See api.ts for the contract. */
import { PAPER } from '../../shared/constants.ts';
import { VERMILION } from '../../shared/identity.ts';
import type { BrushStroke, Camera, Impact, InkRenderer, Quality } from './api.ts';
import { createBrush, type Affine, type Brush } from './brush.ts';
import { PAPER_RGB, pack } from './color.ts';
import { createDrops } from './drops.ts';
import { FULL_VS } from './glsl/common.ts';
import { COMPOSITE_FS, FLATTEN_FS } from './glsl/composite.ts';
import { bindTex, freeTarget, into, program, target, type GL, type Prog, type Target } from './gl.ts';
import { writeGlyph } from './glyph.ts';
import { Kind, mesh, resetMesh, strip, vert, type Mesh } from './mesh.ts';
import { makeNoise, makePaper } from './paper.ts';
import { blot, param, ribbon, seedf } from './ribbon.ts';
import { createSheet, type Op, type Sheet, type SheetSize } from './sheet.ts';

export type { InkRenderer } from './api.ts';

const SIZES: Record<Quality, SheetSize & { paper: number; maxPx: number; maxDpr: number }> = {
  high: { fixed: 3600, wet: 1280, steps: 2, paper: 4096, maxPx: 9e6, maxDpr: 2 },
  low: { fixed: 2048, wet: 600, steps: 1, paper: 2048, maxPx: 1.5e6, maxDpr: 1.5 },
};
const LAYERS = { back: 0, mid: 1, front: 2, top: 3 } as const;
const DEFAULT_BOIL = 0.35;
/** Seconds. */
const PULL = 0.95;

interface Res {
  noise: Target;
  paper: Target;
  brush: Brush;
  sheet: Sheet;
  comp: Prog;
  compPull: Prog;
  flat: Prog;
  cel: Target | null;
  old: Target | null;
}

/**
 * Pixels of the bound framebuffer, without making this frame wait for the GPU to finish it.
 * What they show is settled when this is called.
 */
async function readLater(gl: GL, w: number, h: number): Promise<Uint8Array> {
  const px = new Uint8Array(w * h * 4), buf = gl.createBuffer();
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
  gl.bufferData(gl.PIXEL_PACK_BUFFER, px.length, gl.STREAM_READ);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  // a browser that never signals still gets its painting, just less smoothly
  for (let i = 0; done && i < 200 && !gl.isContextLost(); i++) {
    await new Promise((r) => setTimeout(r, 8));
    const s = gl.clientWaitSync(done, 0, 0);
    if (s === gl.CONDITION_SATISFIED || s === gl.ALREADY_SIGNALED) break;
  }
  if (gl.isContextLost()) throw new Error('The painting was lost with the graphics context');
  gl.deleteSync(done);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
  gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  gl.deleteBuffer(buf);
  return px;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function createInk(canvas: HTMLCanvasElement): InkRenderer {
  const gl = canvas.getContext('webgl2', {
    alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false,
  }) as GL | null;
  if (!gl) throw new Error('HABOKU needs WebGL2');

  let quality: Quality = 'high', width = 1, height = 1, dpr = 0, sizeDirty = true, dead = false, lost = false;
  let float = true, scale = 1;
  let r!: Res;

  const cam: Camera = { x: 960, y: 540, zoom: 1, rot: 0 };
  let time = 0, frameDt = 0;
  const layers: Mesh[] = [mesh(8192), mesh(16384), mesh(8192), mesh(4096)];
  const drops = createDrops();
  const tone = { dark: 0, warm: 0 };
  let shakeAmt = 0, shakeT = 0;
  let imp: { kind: number; dur: number; t: number; x: number; y: number; lines: number; hasFocus: boolean } | null = null;
  let pull = -1;

  const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;

  const build = () => {
    float = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    scale = float ? 1 : 0.25;
    const q = SIZES[quality], cap = (n: number) => Math.min(n, maxTex);
    // the slowest ones first, so they compile while the paper is being made
    const comp = program(gl, FULL_VS, COMPOSITE_FS), compPull = program(gl, FULL_VS, '#define PULL\n' + COMPOSITE_FS), flat = program(gl, FULL_VS, FLATTEN_FS);
    const noise = makeNoise(gl);
    const paper = makePaper(gl, noise, cap(q.paper));
    const res = { noise, paper, comp, compPull, flat } as Res;
    res.brush = createBrush(gl, noise, () => res.paper);
    res.sheet = createSheet(gl, res.brush, noise, () => res.paper, float, scale, { fixed: cap(q.fixed), wet: q.wet, steps: q.steps });
    res.cel = null;
    res.old = null;
    hasSeen = false;
    r = res;
    rehearse();
  };

  /**
   * Drivers finish a pipeline at its first draw, for each kind of target. Turning the first page
   * and saving the first painting would stutter, so draw a pixel of each now.
   */
  const rehearse = () => {
    const spot = target(gl, 1, 1);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, r.noise.tex);
    for (const [p, dst] of [[r.flat, spot], [r.comp, spot], [r.compPull, null]] as [Prog, Target | null][]) {
      into(gl, dst, 1, 1);
      gl.useProgram(p.p);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    freeTarget(gl, spot);
  };

  const resize = () => {
    sizeDirty = false;
    const q = SIZES[quality];
    width = canvas.clientWidth || window.innerWidth || 1;
    height = canvas.clientHeight || window.innerHeight || 1;
    dpr = window.devicePixelRatio || 1;
    let s = Math.min(dpr, q.maxDpr);
    const px = width * height * s * s;
    if (px > q.maxPx) s *= Math.sqrt(q.maxPx / px);
    const w = Math.max(1, Math.min(maxTex, Math.round(width * s))), h = Math.max(1, Math.min(maxTex, Math.round(height * s)));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    if (!lost && (!r.cel || r.cel.w !== w || r.cel.h !== h)) {
      freeTarget(gl, r.cel);
      r.cel = target(gl, w, h, { float });
      hasSeen = false;
    }
  };

  // ---- matrices, reused every frame
  const wc: Affine = new Float32Array(6), uvw: Affine = new Float32Array(6), cuv: Affine = new Float32Array(6);
  /** World to cel of the last frame on screen; an export in between moves `cuv` elsewhere. */
  const seen: Affine = new Float32Array(6);
  let hasSeen = false;
  const matrices = (c: Camera, W: number, H: number) => {
    const co = Math.cos(c.rot), si = Math.sin(c.rot), z = c.zoom, ax = (2 * z) / W, ay = (-2 * z) / H;
    wc[0] = co * ax; wc[1] = -si * ax; wc[2] = -(c.x * co - c.y * si) * ax;
    wc[3] = si * ay; wc[4] = co * ay; wc[5] = -(c.x * si + c.y * co) * ay;
    for (let i = 0; i < 6; i++) cuv[i] = wc[i] * 0.5;
    cuv[2] += 0.5; cuv[5] += 0.5;
    const w = W / z, h = H / z;
    uvw[0] = co * w; uvw[1] = -si * h; uvw[2] = c.x - (co * w) / 2 + (si * h) / 2;
    uvw[3] = -si * w; uvw[4] = -co * h; uvw[5] = c.y + (si * w) / 2 + (co * h) / 2;
  };
  const rows = (p: Prog, a: string, b: string, m: ArrayLike<number>) => {
    gl.uniform3f(p.u[a], m[0], m[1], m[2]);
    gl.uniform3f(p.u[b], m[3], m[4], m[5]);
  };
  /** Inverse of "rotate by a about the sheet centre, then move by (dx,dy)". */
  const inv: Affine = new Float32Array(6);
  const sheetInv = (dx: number, dy: number, a: number): Affine => {
    const cx = PAPER.x + PAPER.w / 2, cy = PAPER.y + PAPER.h / 2, c = Math.cos(a), s = Math.sin(a), px = cx + dx, py = cy + dy;
    inv[0] = c; inv[1] = s; inv[2] = cx - c * px - s * py;
    inv[3] = -s; inv[4] = c; inv[5] = cy + s * px - c * py;
    return inv;
  };

  const composite = (cel: Target, dst: Target | null, W: number, H: number, zoom: number, exporting: boolean) => {
    const pulling = pull >= 0 && !!r.old && !exporting;
    const p = pulling ? r.compPull : r.comp;
    into(gl, dst, W, H);
    gl.disable(gl.BLEND);
    gl.useProgram(p.p);
    bindTex(gl, 0, r.paper, p.u.uPaper);
    bindTex(gl, 1, r.noise, p.u.uNoise);
    bindTex(gl, 2, r.sheet.fixed, p.u.uFixed);
    bindTex(gl, 3, r.sheet.wet, p.u.uWet);
    bindTex(gl, 4, cel, p.u.uCel);
    rows(p, 'uWx', 'uWy', uvw);
    gl.uniform1f(p.u.uInv, 1 / scale);
    gl.uniform4f(p.u.uSheet, PAPER.x, PAPER.y, PAPER.w, PAPER.h);
    gl.uniform2f(p.u.uRes, W, H);
    gl.uniform1f(p.u.uPx, 1 / zoom);
    gl.uniform3f(p.u.uPaperRgb, PAPER_RGB[0], PAPER_RGB[1], PAPER_RGB[2]);
    gl.uniform2f(p.u.uTone, tone.dark, tone.warm);
    gl.uniform1f(p.u.uExport, exporting ? 1 : 0);
    gl.uniform1f(p.u.uWetOn, r.sheet.isWet ? 1 : 0);
    if (imp && !exporting) {
      gl.uniform4f(p.u.uImpact, imp.kind, clamp01(imp.t / imp.dur), imp.lines, Math.floor(imp.t * 18));
      const fx = imp.hasFocus ? imp.x : cam.x, fy = imp.hasFocus ? imp.y : cam.y;
      gl.uniform2f(p.u.uFocus, (cuv[0] * fx + cuv[1] * fy + cuv[2]) * W, (cuv[3] * fx + cuv[4] * fy + cuv[5]) * H);
    } else gl.uniform4f(p.u.uImpact, 0, 0, 0, 0);
    if (pulling) {
      const t = pull / PULL;
      bindTex(gl, 5, r.old!, p.u.uOld);
      const e = clamp01(t / 0.62), out = e * e * (1.6 - 0.6 * e), lo = Math.sin(Math.min(1, e * 1.4) * Math.PI * 0.5) * 60;
      rows(p, 'uOx', 'uOy', sheetInv(-out * 3100, -out * 340, -out * 0.16));
      const n = clamp01((t - 0.22) / 0.62), q = 1 - n, inn = q * q * q;
      rows(p, 'uNx', 'uNy', sheetInv(inn * 420, -inn * 1900, inn * 0.11));
      rows(p, 'uCx', 'uCy', cuv);
      gl.uniform2f(p.u.uLift, 6 + inn * 130, lo);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const drawCel = (dst: Target, zoom: number) => {
    into(gl, dst);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    r.brush.draw(layers, wc, time, 1 / zoom, scale, 'cel');
  };
  const clearLayers = () => { for (const m of layers) resetMesh(m); };

  const land = (x: number, y: number, rad: number, vx: number, vy: number, color: number, seed: number) =>
    r.sheet.add({ t: 'drop', x, y, r: rad, vx, vy, color, seed });

  const layerOf = (l: BrushStroke['layer']): Mesh => layers[LAYERS[l ?? 'mid']];

  const onLost = (e: Event) => { e.preventDefault(); lost = true; };
  const onRestored = () => {
    const ops: Op[] = r.sheet.journal.slice();
    build();
    lost = false;
    pull = -1;
    sizeDirty = true;
    for (const op of ops) r.sheet.add(op);
    r.sheet.update(0);
  };
  const onSize = () => { sizeDirty = true; };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onSize);
  ro?.observe(canvas);
  window.addEventListener('resize', onSize);

  build();
  resize();

  const viewCam: Camera = { x: 0, y: 0, zoom: 1, rot: 0 };

  const self: InkRenderer = {
    canvas,
    get width() { return width; },
    get height() { return height; },
    get quality() { return quality; },
    set quality(q: Quality) {
      if (q === quality) return;
      quality = q;
      sizeDirty = true;
      if (lost) return;
      const s = SIZES[q];
      freeTarget(gl, r.paper);
      r.paper = makePaper(gl, r.noise, Math.min(s.paper, maxTex));
      r.sheet.resize({ fixed: Math.min(s.fixed, maxTex), wet: s.wet, steps: s.steps });
    },
    resize() { sizeDirty = true; },

    begin(c, t, dt) {
      cam.x = c.x; cam.y = c.y; cam.zoom = c.zoom || 1; cam.rot = c.rot;
      time = t; frameDt = Math.min(Math.max(dt, 0), 0.1);
      if (sizeDirty || dpr !== window.devicePixelRatio) resize();
      clearLayers();
      if (imp) { imp.t += frameDt; if (imp.t >= imp.dur) imp = null; }
      if (pull >= 0) {
        pull += frameDt;
        if (pull >= PULL) { pull = -1; freeTarget(gl, r.old); r.old = null; }
      }
      shakeT += frameDt;
      shakeAmt *= Math.exp(-frameDt * 9);
      if (shakeAmt < 0.05) shakeAmt = 0;
    },

    end() {
      if (lost || dead || !r.cel) { clearLayers(); return; }
      drops.step(frameDt, land);
      drops.draw(layers[LAYERS.front]);
      r.brush.calls = r.brush.verts = 0;
      r.sheet.update(frameDt);
      const W = canvas.width, H = canvas.height, k = W / width;
      viewCam.x = cam.x + shakeAmt * Math.sin(shakeT * 71) + shakeAmt * 0.4 * Math.sin(shakeT * 113 + 1);
      viewCam.y = cam.y + shakeAmt * Math.sin(shakeT * 83 + 2) + shakeAmt * 0.4 * Math.sin(shakeT * 127);
      viewCam.rot = cam.rot + shakeAmt * 0.0006 * Math.sin(shakeT * 61 + 4);
      viewCam.zoom = cam.zoom * k;
      matrices(viewCam, W, H);
      drawCel(r.cel, viewCam.zoom);
      seen.set(cuv);
      hasSeen = true;
      composite(r.cel, null, W, H, viewCam.zoom, false);
    },

    draw(s) {
      ribbon(layerOf(s.layer), s.pts, s.n ?? s.pts.length >> 2, s.color, s.alpha ?? 1, s.seed, s.boil ?? DEFAULT_BOIL, s.fray ?? 0.3, s.opaque ?? false, s.frayTail ?? -1, s.s0 ?? 0);
    },
    dot(x, y, rad, color, o) {
      blot(layerOf(o?.layer), x, y, rad, 0, 1, color, o?.alpha ?? 1, o?.load ?? 1, o?.seed ?? 1, 0.22, DEFAULT_BOIL, o?.opaque ?? false);
    },
    glyph(ch, o) { writeGlyph(layerOf(o.layer), ch, o, DEFAULT_BOIL); },
    sea(surface, color, alpha) {
      const m = layers[LAYERS.front], y1 = PAPER.y + PAPER.h + 40, x0 = PAPER.x - 20, x1 = PAPER.x + PAPER.w + 20;
      const col = pack(color, alpha), par = param(0, DEFAULT_BOIL, Kind.Sea, 0, 0), sf = seedf(77);
      // additive run: the sea darkens whoever is in it
      strip(m, true);
      for (let i = 0; i <= 200; i++) {
        const x = x0 + ((x1 - x0) * i) / 200, y = surface(x), h = Math.max(1, y1 - y);
        vert(m, x, y - 16, -16, h, x, 0, 1, sf, col, par);
        vert(m, x, y + h, h, h, x, 0, 1, sf, col, par);
      }
    },

    bake(s, wet = 0.3) { r.sheet.add({ t: 'stroke', s: { ...s, pts: Float32Array.from(s.pts).slice(0, (s.n ?? s.pts.length >> 2) * 4), n: undefined }, wet }); },
    bakeGlyph(ch, o, wet = 0.3) { r.sheet.add({ t: 'glyph', ch, o: { ...o }, wet }); },
    bakeImage(source, x, y, w, h, color) {
      // copy it now: the caller may draw over its canvas as soon as this returns
      const any = source as { width?: number | object; height?: number | object; videoWidth?: number; videoHeight?: number };
      const sw = any.videoWidth ?? (typeof any.width === 'number' ? any.width : 0), sh = any.videoHeight ?? (typeof any.height === 'number' ? any.height : 0);
      if (!sw || !sh) return;
      const cv = document.createElement('canvas');
      cv.width = sw; cv.height = sh;
      cv.getContext('2d')!.drawImage(source, 0, 0);
      r.sheet.add({ t: 'image', px: cv, x, y, w, h, color });
    },
    splat(s) { r.sheet.add({ t: 'splat', s: { ...s } }); },
    wash(w) { r.sheet.add({ t: 'wash', w: { ...w, pts: Float32Array.from(w.pts) } }); },
    seal(k, x, y, size, o) { r.sheet.add({ t: 'seal', k, x, y, size, rot: o?.rot ?? 0, color: o?.color ?? VERMILION }); },
    burst(b) { drops.burst(b); },

    impact(i: Impact) {
      imp = {
        kind: i.kind === 'invert' ? 1 : i.kind === 'red' ? 2 : 3, dur: Math.max(0.001, i.dur), t: 0,
        x: i.x ?? 0, y: i.y ?? 0, lines: i.lines ?? 0, hasFocus: i.x !== undefined && i.y !== undefined,
      };
    },
    shake(a) { shakeAmt = Math.min(60, Math.hypot(shakeAmt, a)); },
    newPaper(transition) {
      drops.clear();
      if (lost) { r.sheet.journal.length = 0; return; }
      if (transition === 'pull') {
        // stamp what is still queued so the old page leaves complete
        r.sheet.update(0);
        if (!r.old) r.old = target(gl, Math.min(2400, r.sheet.fixed.w), Math.round((Math.min(2400, r.sheet.fixed.w) * PAPER.h) / PAPER.w));
        into(gl, r.old);
        gl.useProgram(r.flat.p);
        bindTex(gl, 0, r.paper, r.flat.u.uPaper);
        bindTex(gl, 1, r.sheet.fixed, r.flat.u.uFixed);
        bindTex(gl, 2, r.sheet.wet, r.flat.u.uWet);
        gl.uniform1f(r.flat.u.uInv, 1 / scale);
        gl.uniform3f(r.flat.u.uPaperRgb, PAPER_RGB[0], PAPER_RGB[1], PAPER_RGB[2]);
        gl.uniform2f(r.flat.u.uTone, tone.dark, tone.warm);
        const live = hasSeen && r.cel;
        gl.uniform1f(r.flat.u.uCelOn, live ? 1 : 0);
        if (live) bindTex(gl, 3, live, r.flat.u.uCel);
        rows(r.flat, 'uCx', 'uCy', seen);
        gl.uniform4f(r.flat.u.uSheet, PAPER.x, PAPER.y, PAPER.w, PAPER.h);
        gl.disable(gl.BLEND);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        pull = 0;
      } else { pull = -1; freeTarget(gl, r.old); r.old = null; }
      r.sheet.clear();
    },
    setTone(o) {
      if (o.dark !== undefined) tone.dark = clamp01(o.dark);
      if (o.warm !== undefined) tone.warm = clamp01(o.warm);
    },

    async exportPainting(o) {
      const W = Math.min(maxTex, Math.max(64, Math.round(o.width))), H = Math.round((W * (PAPER.h + 60)) / (PAPER.w + 60));
      const out = target(gl, W, H), cel = target(gl, W, H, { float });
      const c: Camera = { x: PAPER.x + PAPER.w / 2, y: PAPER.y + PAPER.h / 2, zoom: W / (PAPER.w + 60), rot: 0 };
      clearLayers();
      r.sheet.update(0);
      const keep = { ...cam };
      Object.assign(cam, c);
      o.extra?.(self);
      Object.assign(cam, keep);
      matrices(c, W, H);
      drawCel(cel, c.zoom);
      clearLayers();
      composite(cel, out, W, H, c.zoom, true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
      const px = readLater(gl, W, H);
      freeTarget(gl, out);
      freeTarget(gl, cel);
      const got = await px;
      const img = new ImageData(W, H), row = W * 4;
      for (let y = 0; y < H; y++) img.data.set(got.subarray((H - 1 - y) * row, (H - y) * row), y * row);
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      cv.getContext('2d')!.putImageData(img, 0, 0);
      return new Promise<Blob>((ok, no) => cv.toBlob((bl) => (bl ? ok(bl) : no(new Error('PNG encoding failed'))), 'image/png'));
    },

    toWorld(sx, sy) {
      const c = Math.cos(cam.rot), s = Math.sin(cam.rot), dx = (sx - width / 2) / cam.zoom, dy = (sy - height / 2) / cam.zoom;
      return { x: cam.x + c * dx + s * dy, y: cam.y - s * dx + c * dy };
    },
    toScreen(x, y) {
      const c = Math.cos(cam.rot), s = Math.sin(cam.rot), dx = x - cam.x, dy = y - cam.y;
      return { x: (dx * c - dy * s) * cam.zoom + width / 2, y: (dx * s + dy * c) * cam.zoom + height / 2 };
    },
    destroy() {
      dead = true;
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      window.removeEventListener('resize', onSize);
      ro?.disconnect();
      if (lost) return;
      r.sheet.destroy();
      r.brush.destroy();
      for (const t of [r.noise, r.paper, r.cel, r.old]) freeTarget(gl, t);
      for (const p of [r.comp, r.compPull, r.flat]) gl.deleteProgram(p.p);
    },
  };
  return self;
}
