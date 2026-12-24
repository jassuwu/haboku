# Credits and licences

The code is [MIT](../LICENSE). These parts are not, because they came from somewhere else.

## Kanji

Stroke order, centrelines and stroke types come from [KanjiVG](https://kanjivg.tagaini.net)
([source](https://github.com/KanjiVG/kanjivg)), copyright (C) 2009-2026 Ulrich Apel and contributors,
released under the [Creative Commons Attribution-ShareAlike 3.0](https://creativecommons.org/licenses/by-sa/3.0/) licence.

`src/shared/kanji/data.ts` is a derived work: `scripts/kanji-build.ts` flattens the curves, reshapes the
endings and adds brush pressure. That file, and the stage geometry traced from it in `src/shared/levels/`,
are available under the same CC BY-SA 3.0 licence.

## Recordings

Everything in `public/audio/sfx` and `public/audio/voice` was generated with ElevenLabs
([elevenlabs.io](https://elevenlabs.io)). The announcer is an invented character, not an imitation of anybody.

They were made on ElevenLabs' free plan, so they [may only be used non-commercially and with this credit](https://elevenlabs.io/docs/help-center/legal/can-i-publish-the-content-i-generate-on-the-platform).
They are here so the game sounds right when you run it. They are not a sound pack: please don't lift them out and
pass them on. Without them the game synthesises every sound itself, and so does the music.

## Fonts

Radley, Yuji Boku and Yuji Syuku are under the SIL Open Font License 1.1. The licence of each is next to it in
`public/fonts`.
