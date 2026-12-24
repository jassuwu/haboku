/** One painting per round, kept until the next match, mounted like a scroll when it leaves the game. */

import { PAPER_COLOR, SUMI } from '../../shared/identity.ts';
import { LEVELS } from '../../shared/levels/index.ts';
import type { World } from '../../shared/types.ts';
import type { InkRenderer } from '../gfx/api.ts';
import type { PaintingCard } from '../ui/api.ts';
import { inWords } from './tell.ts';

export interface Gallery {
  readonly cards: PaintingCard[];
  /** `winner` is a name, or null when nobody was left. */
  capture(r: InkRenderer, w: World, winner: string | null, extra: (r: InkRenderer) => void): Promise<void>;
  save(i: number): void;
  /** Resolves to what to tell the player, or null when there is nothing to say. */
  share(i: number): Promise<string | null>;
  clear(): void;
}

const css = (c: number) => '#' + c.toString(16).padStart(6, '0');

/** The painting on its mount: margins, the character, its poem, and how the round went. */
async function mount(painting: Blob, w: { level: number; round: number }, winner: string | null): Promise<Blob> {
  const lv = LEVELS[w.level];
  const [img] = await Promise.all([
    createImageBitmap(painting),
    document.fonts?.load("150px 'Yuji Syuku'", lv?.kanji ?? '').catch(() => null),
    document.fonts?.load("40px 'Radley'").catch(() => null),
  ]);
  const M = 72;
  const FOOT = 250;
  const cv = document.createElement('canvas');
  cv.width = img.width + M * 2;
  cv.height = img.height + M + FOOT;
  const c = cv.getContext('2d')!;
  c.fillStyle = css(PAPER_COLOR);
  c.fillRect(0, 0, cv.width, cv.height);
  c.drawImage(img, M, M);
  img.close();
  c.strokeStyle = 'rgba(23, 19, 15, 0.28)';
  c.lineWidth = 1.5;
  c.strokeRect(M - 9, M - 9, cv.width - M * 2 + 18, cv.height - M - FOOT + 18);

  const top = M + (cv.height - M - FOOT);
  const base = top + 150;
  c.fillStyle = css(SUMI);
  c.textBaseline = 'alphabetic';
  let x = M;
  if (lv) {
    c.font = "150px 'Yuji Syuku', serif";
    c.fillText(lv.kanji, x, base + 26);
    x += c.measureText(lv.kanji).width + 40;
    c.font = "46px 'Radley', serif";
    c.fillText(lv.romaji, x, base - 38);
    c.fillStyle = '#54493c';
    c.font = "32px 'Radley', serif";
    c.fillText(lv.meaning, x, base + 8);
    c.font = "30px 'Radley', serif";
    c.textAlign = 'center';
    lv.haiku.en.forEach((line, i) => c.fillText(line, cv.width / 2, base - 62 + i * 42));
  }
  c.textAlign = 'right';
  c.fillStyle = css(SUMI);
  c.font = "38px 'Radley', serif";
  c.fillText(winner ? `Won by ${winner}` : 'Nobody was left standing', cv.width - M, base - 34);
  c.fillStyle = '#54493c';
  c.font = "28px 'Radley', 'Yuji Syuku', serif";
  // Somebody who is sent this should be able to find the game, unless it only runs on this machine.
  const home = /^(localhost|127\.|\[::1\]|192\.168\.|10\.)/.test(location.hostname) ? '' : `  ${location.host}`;
  c.fillText(`Haboku, round ${inWords(w.round)}${home}`, cv.width - M, base + 10);
  return new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('PNG encoding failed'))), 'image/png'));
}

export function createGallery(): Gallery {
  let cards: PaintingCard[] = [];
  /** Mounted copies, made ahead of time: sharing must start straight from the press. */
  let mounted: (Blob | null)[] = [];
  let gen = 0;

  const fileName = (c: PaintingCard) => `haboku-${String(c.round).padStart(2, '0')}-${c.kanji || 'painting'}.png`;

  function download(i: number) {
    const c = cards[i]!;
    const b = mounted[i];
    const url = b ? URL.createObjectURL(b) : c.url;
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName(c);
    a.click();
    if (b) setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  return {
    get cards() {
      return cards;
    },
    async capture(r, w, winner, extra) {
      const g = gen;
      const lv = LEVELS[w.level];
      const at = { level: w.level, round: w.round };
      const card = { url: '', round: w.round, kanji: lv?.kanji ?? '', meaning: lv?.meaning ?? '', winner: w.winner };
      const blob = await r.exportPainting({ width: 1920, extra });
      if (g !== gen) return;
      card.url = URL.createObjectURL(blob);
      const i = cards.push(card) - 1;
      mounted[i] = null;
      const m = await mount(blob, at, winner).catch(() => null);
      if (g === gen) mounted[i] = m;
    },
    save(i) {
      if (cards[i]) download(i);
    },
    async share(i) {
      const c = cards[i];
      const b = mounted[i];
      if (!c) return null;
      if (!b) {
        download(i);
        return 'Saved to your downloads.';
      }
      const file = new File([b], fileName(c), { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'Haboku' });
          return null;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return null;
        }
      }
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]);
        return 'Copied. Paste it anywhere.';
      } catch {
        download(i);
        return 'Saved to your downloads.';
      }
    },
    clear() {
      gen++;
      for (const c of cards) URL.revokeObjectURL(c.url);
      cards = [];
      mounted = [];
    },
  };
}
