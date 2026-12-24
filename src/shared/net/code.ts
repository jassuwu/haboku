/** Room codes: four letters, easy to read aloud, impossible to spell a word with. */

/** No vowels (so no words), no I/O (look like digits), no Y (acts as a vowel). */
export const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
export const CODE_LEN = 4;

/** Vowel-less spellings people still read as something rude, matched anywhere in the code. */
const RUDE = [
  'KKK', 'FCK', 'FKC', 'FKN', 'FKK', 'FVK', 'PHK', 'PHC', 'SHT', 'CNT', 'KNT', 'QNT', 'NGR', 'NGG', 'NGZ', 'NKR', 'DCK', 'DKH', 'CCK', 'KCK', 'CKS',
  'BTC', 'BCH', 'SLT', 'WHR', 'HRS', 'TWT', 'TTS', 'TTZ', 'CLT', 'VGN', 'PSS', 'PNS', 'PNZ', 'PNX', 'DLD', 'JZZ', 'JZM', 'SPM', 'CMM', 'PRN', 'SXX', 'XXX',
  'RPS', 'RPD', 'RPT', 'RTR', 'FGT', 'FGG', 'FGS', 'DKK', 'LZB', 'TRN', 'NZS', 'NTZ', 'HTL', 'HTR', 'JWS', 'SSS', 'GKK', 'GSS', 'SPC', 'SPK', 'CHN', 'KLL', 'DTH', 'WTF', 'STF', 'KMS',
  'BLW', 'SCK', 'BNG', 'BBS', 'BBZ', 'BMS', 'CRP', 'DMN', 'WNK', 'BSTR', 'MTH', 'MFK', 'MFC',
];

export const isRude = (code: string): boolean => RUDE.some((r) => code.includes(r));

export function makeCode(random: () => number, taken: (code: string) => boolean): string {
  for (;;) {
    let c = '';
    for (let i = 0; i < CODE_LEN; i++) c += CODE_LETTERS[Math.floor(random() * CODE_LETTERS.length) % CODE_LETTERS.length];
    if (!isRude(c) && !taken(c)) return c;
  }
}

/** Forgiving parse of whatever a player typed or pasted: case, spaces, dashes, a whole link. */
export function parseCode(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 200) return null;
  const link = /\/r\/([a-z]+)/i.exec(raw);
  const s = (link ? link[1]! : raw).toUpperCase().replace(/[^A-Z]/g, '');
  if (s.length !== CODE_LEN) return null;
  for (const ch of s) if (!CODE_LETTERS.includes(ch)) return null;
  return s;
}
