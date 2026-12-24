/**
 * Rebuilds public/fonts from the original typefaces, keeping only the characters the game uses.
 *
 *   bun scripts/fonts.ts           download (cached), subset, write licences and the character list
 *   bun scripts/fonts.ts --check   no network: fail if the source now uses a character the shipped fonts lack
 *
 * Needs `pyftsubset` (pip install fonttools brotli, or brew install fonttools) for a rebuild.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public/fonts');
const cache = join(root, 'node_modules/.cache/haboku-fonts');
const listFile = join(root, 'scripts/fonts.chars.json');
const base = 'https://raw.githubusercontent.com/google/fonts/main/ofl/';

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i)).join('');
const LATIN = range(0x20, 0x7e) + range(0xa1, 0xff) + 'ĀāĒēĪīŌōŪūŒœŠšŽžŁł–—‘’“”…';
const KANA = range(0x3041, 0x3096) + range(0x309d, 0x309e) + range(0x30a1, 0x30fa) + 'ー・、。「」『』々〆　！？';

const FONTS = [
  // English headings, names, room codes, vertical Japanese and the stage's haiku.
  // Carries all of kana and accented Latin, because players type their own names.
  { file: 'yuji-syuku', dir: 'yujisyuku', src: 'YujiSyuku-Regular.ttf', text: () => LATIN + KANA + han },
  // Big brushed Japanese and seals. Only what the interface itself says; anything else falls back to Syuku.
  // No Latin on purpose: its k and R read as other letters.
  { file: 'yuji-boku', dir: 'yujiboku', src: 'YujiBoku-Regular.ttf', text: () => used(BRUSHED, /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u) },
  // Small English. Its digits are left out in ui.css: the old-style 1 looks like a capital I.
  { file: 'radley', dir: 'radley', src: 'Radley-Regular.ttf', text: () => LATIN },
];

function* files(dir: string): Generator<string> {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (['.ts', '.css', '.html', '.json'].includes(extname(p))) yield p;
  }
}

/** Every matching character that appears anywhere under `paths`, comments included. It is a small price. */
function used(paths: string[], match: RegExp): string {
  const set = new Set<string>();
  for (const path of paths) {
    const p = join(root, path);
    if (!existsSync(p)) continue;
    for (const f of statSync(p).isDirectory() ? files(p) : [p])
      for (const ch of readFileSync(f, 'utf8')) if (match.test(ch) && ch !== '々') set.add(ch);
  }
  return [...set].sort().join('');
}

const BRUSHED = ['src/client/ui', 'src/shared/identity.ts', 'src/shared/weapons.ts'];
const han = used(['src', 'index.html'], /\p{Script=Han}/u);
if (process.argv.includes('--check')) {
  const kept = JSON.parse(readFileSync(listFile, 'utf8')) as { han: string; brushed: string };
  const missing = [...[...han].filter((c) => !kept.han.includes(c)), ...[...FONTS[1]!.text()].filter((c) => !kept.brushed.includes(c))];
  if (missing.length) {
    console.error(`Not in the shipped fonts: ${missing.join('')}\nRun: bun scripts/fonts.ts`);
    process.exit(1);
  }
  console.log(`Fonts cover all ${han.length} kanji in the source.`);
  process.exit(0);
}

mkdirSync(out, { recursive: true });
mkdirSync(cache, { recursive: true });
async function fetched(path: string): Promise<string> {
  const to = join(cache, path.replaceAll('/', '_'));
  if (!existsSync(to)) {
    const res = await fetch(base + path);
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    writeFileSync(to, Buffer.from(await res.arrayBuffer()));
  }
  return to;
}

for (const f of FONTS) {
  const src = await fetched(`${f.dir}/${f.src}`);
  const chars = join(cache, f.file + '.txt');
  writeFileSync(chars, f.text());
  const to = join(out, f.file + '.woff2');
  execFileSync('pyftsubset', [
    src, `--text-file=${chars}`, `--output-file=${to}`, '--flavor=woff2', '--layout-features=kern,liga,vert,vrt2,palt,vpal', '--no-hinting',
  ], { stdio: ['ignore', 'ignore', 'inherit'] });
  writeFileSync(join(out, f.file + '.OFL.txt'), readFileSync(await fetched(`${f.dir}/OFL.txt`)));
  console.log(`${f.file}.woff2  ${(statSync(to).size / 1024).toFixed(0)} KB`);
}
writeFileSync(listFile, JSON.stringify({ han, brushed: FONTS[1]!.text() }, null, 1) + '\n');
console.log(`${han.length} kanji kept.`);
