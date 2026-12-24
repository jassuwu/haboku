// What is left to record, according to docs/AUDIO.md:   node dev/audio-manifest.mjs [--all]
// List the recordings that exist in the manifest:        node dev/audio-manifest.mjs --write
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dir = path.join(root, 'public/audio');
const target = path.join(dir, 'manifest.json');
const has = (f) => process.argv.includes(f);
const manifest = JSON.parse(fs.readFileSync(target, 'utf8'));
/** Second from which a sound that first rises, then holds, repeats. */
const HOLDS = { bow_draw: 1.2, thunder_charge: 0.8 };

if (has('--write')) {
  let n = 0;
  for (const group of ['sfx', 'voice', 'music']) {
    const found = {};
    for (const f of fs.existsSync(path.join(dir, group)) ? fs.readdirSync(path.join(dir, group)).sort() : []) {
      const m = /^(\w+?)(?:\.\d+)?\.(mp3|wav|ogg|m4a|opus)$/.exec(f);
      if (!m) continue;
      if (!manifest[group][m[1]]) console.warn(`ignored ${group}/${f}: the game has no such sound`);
      else (found[m[1]] ??= []).push(`${group}/${f}`), n++;
    }
    for (const [name, e] of Object.entries(manifest[group])) {
      e.files = found[name] ?? [];
      if (group !== 'sfx' || !HOLDS[name]) continue;
      if (e.files.length) e.loop ??= HOLDS[name];
      else delete e.loop;
    }
  }
  // One sound per line, so a change of mix is a one-line diff.
  const row = (o) => JSON.stringify(o, null, 1).replace(/\n\s*/g, ' ').replace(/\[ /g, '[').replace(/ \]/g, ']');
  const groups = Object.entries(manifest).map(([g, all]) => `  "${g}": {\n${Object.entries(all).map(([k, e]) => `    "${k}": ${row(e)}`).join(',\n')}\n  }`);
  fs.writeFileSync(target, `{\n${groups.join(',\n')}\n}\n`);
  console.log(`${n} recordings listed in public/audio/manifest.json`);
} else {
  const doc = fs.readFileSync(path.join(root, 'docs/AUDIO.md'), 'utf8').split('## Music')[0];
  const [wanted, rest] = doc.split('### Keep the synth');
  const [optional, voice] = rest.split('## The announcer');
  const rows = (t) => t.split('\n').filter((l) => /^\| `(sfx|voice)\//.test(l)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim().replaceAll('`', '')));
  const missing = (f) => !['mp3', 'wav', 'ogg', 'm4a', 'opus'].some((x) => fs.existsSync(path.join(dir, `${f}.${x}`)));
  let secs = 0;
  const effects = rows(wanted + (has('--all') ? optional : '')).flatMap(([f, takes, s, influence, loop, prompt]) =>
    Array.from({ length: Number(takes) }, (_, i) => `${f}.${i + 1}`).filter(missing).map((file) => ((secs += Number(s)), `${file}.mp3  ${s}s  influence ${influence}${loop ? '  loop' : ''}  ${prompt}`)));
  const lines = rows(voice).filter(([f]) => missing(f)).map(([f, text]) => `${f}.mp3  ${text}`);
  for (const l of [...effects, ...lines]) console.log(l);
  console.log(`\nto record: ${effects.length} effects (${secs.toFixed(1)} s), ${lines.length} voice lines`);
  const known = new Set([...rows(wanted), ...rows(optional), ...rows(voice)].map(([f]) => f.replace(/\.\d+$/, '')));
  for (const g of ['sfx', 'voice']) for (const n of Object.keys(manifest[g])) if (!known.has(`${g}/${n}`)) console.log(`docs/AUDIO.md forgot ${g}/${n}`);
  for (const k of known) if (!manifest[k.split('/')[0]][k.split('/')[1]]) console.log(`docs/AUDIO.md lists ${k}, which the game does not have`);
}
