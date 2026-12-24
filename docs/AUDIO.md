# Recording HABOKU

Every sound in the game already works: the engine synthesises whatever has no recording. This file lists the
recordings that replace those stand-ins. The session was run once, on 24 December 2026, and the tables below describe
what was kept, so `node dev/audio-manifest.mjs` has nothing left to ask for. Add a row or raise `Takes` to record more.

## How to run the session

1. `node dev/audio-manifest.mjs` prints every file below that does not exist yet, with seconds and totals.
   Generate only what it prints. Nothing else needs to be paid for.
2. Save each take as `public/audio/<path>.<take>.mp3`, takes counting from 1: `public/audio/sfx/punch.1.mp3`.
3. `node dev/audio-manifest.mjs --write` lists them in `public/audio/manifest.json`. That is the whole integration.
4. `node dev/audio-takes.mjs sfx/punch,sfx/kick` or `voice` measures the takes and draws them, which finds most bad ones
   before anybody listens: silence, a second hit, sub-bass rumble, a late start.
5. Listen on the soundboard: `npx vite --port 5205`, then `/dev/audio.html`. Recorded sounds have a red border.
   To reject a take, delete the file, run step 3 again and lower `Takes` here. A name with no files goes back to the synth.

Do not normalise, trim or fade anything. The engine cuts leading silence, matches loudness, adds the room, varies
pitch and closes loops by itself. A missing or broken file is skipped. Mix levels are the `gain` column of the manifest.

Two more fields help a recording fit. `lead` is the most run-up in seconds that may be heard before the hit: a punch with
80 ms of swing in front of it feels late, so the engine starts it closer to the impact. `cut` is a high-pass in Hz for
takes that came with rumble.

Recordings are fetched after the first frame, the most needed first, and the synth plays until each one lands.

## Sound effects

Text to Sound Effects, `model_id: eleven_text_to_sound_v3`, `output_format: mp3_44100_128`. Append this to every prompt:

> Single isolated game sound effect, close microphone, dry, no reverb, no background noise, no music, no voices. Starts immediately.

Takes are separate generations of the same prompt. `Loop` rows set `loop: true`. Influence is `prompt_influence`.

### Record these

Organic, messy sounds, where a recording is most likely to beat the synth.

| File | Takes | Secs | Influence | Loop | Prompt |
|-|-|-|-|-|-|
| `sfx/slash` | 3 | 0.5 | 0.6 | | Razor-sharp katana cutting fast through air, a tight high whoosh with a faint ring of steel at the end |
| `sfx/slash_hit` | 3 | 0.6 | 0.6 | | Katana slicing through wet cloth and flesh in one stroke, silk tearing, then a thick wet spatter |
| `sfx/thrust` | 2 | 0.5 | 0.6 | | Long wooden spear thrust forward hard and stopped dead, short tight whoosh and the shaft humming |
| `sfx/pierce` | 3 | 0.5 | 0.6 | | Arrowhead punching into a leather-covered body, sharp thock with a small wet squelch |
| `sfx/clash` | 2 | 1 | 0.6 | | Two katana blades slamming together edge on edge, bright metallic clang with a short grinding scrape |
| `sfx/deflect` | 2 | 0.5 | 0.6 | | Sword flicking an arrow out of the air, small bright steel ping followed by a fast whirr flying away |
| `sfx/punch` | 4 | 0.5 | 0.6 | | One hard bare-knuckle punch to the body, dry meaty smack with cloth snap, martial arts film |
| `sfx/punch_heavy` | 3 | 0.7 | 0.6 | | One devastating haymaker punch, deep heavy thud with a cracking slap on top, martial arts film |
| `sfx/kick` | 3 | 0.5 | 0.6 | | One flying kick landing in the ribs, short cloth whoosh into a deep leathery thump |
| `sfx/throw` | 3 | 0.6 | 0.6 | | Heavy wooden weapon thrown spinning end over end, three quick pulsing whooshes fading away |
| `sfx/bow_release` | 3 | 0.7 | 0.6 | | Large Japanese longbow released, deep string twang and the arrow hissing away |
| `sfx/arrow_stick` | 3 | 0.6 | 0.6 | | Arrow striking a thick wooden beam and sticking, hard thock then the shaft vibrating to rest |
| `sfx/teppo` | 2 | 2 | 0.5 | | Antique Japanese matchlock musket fired once, violent black powder crack, deep boom, short rolling echo off courtyard walls |
| `sfx/dokyu` | 4 | 0.5 | 0.7 | | One shot of a small wooden repeating crossbow, very short dry wooden clack with a light string snap |
| `sfx/shuriken` | 2 | 0.5 | 0.6 | | Three small steel throwing stars flung at once, thin fast metallic whirring |
| `sfx/shuriken_bounce` | 3 | 0.5 | 0.6 | | Small steel throwing star glancing off stone, one short bright ping |
| `sfx/chain_hit` | 2 | 0.8 | 0.6 | | Heavy iron hook biting into timber, solid clank and the chain snapping taut |
| `sfx/explosion` | 3 | 2.5 | 0.5 | | Black powder bomb exploding very close, sharp crack, massive low boom, wood splinters and torn paper raining down |
| `sfx/gust` | 3 | 1 | 0.6 | | Giant paper and bamboo war fan snapped open and swung once, crisp flap then one huge rushing gust of wind |
| `sfx/flame` | 1 | 4 | 0.6 | yes | Steady roaring stream of fire from a flamethrower, deep breathing roar with crackle |
| `sfx/ignite` | 2 | 0.7 | 0.6 | | Oil-soaked cloth catching fire all at once, soft low whoomp and first crackles |
| `sfx/thunder_charge` | 1 | 3 | 0.6 | | Static electricity building fast in the first half second, then held at a dangerous steady level, crackling air over a tense electrical hum |
| `sfx/thunder` | 3 | 3 | 0.5 | | Lightning striking right here, ripping tearing crack of the sky, then a heavy rolling boom |
| `sfx/dragon` | 2 | 3.5 | 0.4 | | Enormous ancient Asian dragon roaring as it is released, deep guttural growl rising into a howl with a thin flute-like shriek above it, rush of wind |
| `sfx/break` | 4 | 0.8 | 0.6 | | Slab of dried ink as hard as slate cracking apart, brittle snap and small pieces crumbling down |
| `sfx/splat` | 4 | 0.5 | 0.6 | | Thick black ink flung from a brush hitting paper, one fat wet splat and a few droplets |
| `sfx/splash` | 2 | 1.5 | 0.6 | | Body falling into a pool of thick black ink, heavy gulping splash, slow bubbles and drips |
| `sfx/brush_stroke` | 4 | 0.6 | 0.7 | | One confident calligraphy brush stroke on rough washi paper, press, drag, lift |
| `sfx/paper` | 3 | 0.7 | 0.6 | | Large sheet of handmade washi paper lifted and flicked over, crisp fluttering |
| `sfx/drop` | 2 | 1.2 | 0.6 | | Strip of stiff paper fluttering down through the air, with one faint glass wind chime far away |
| `sfx/stamp` | 2 | 0.7 | 0.7 | | Heavy stone seal stamped down hard onto paper on a wooden table, solid thunk, then peeled up with a tiny sticky sound |
| `sfx/death` | 2 | 2 | 0.5 | | Cinematic killing blow, one colossal taiko hit fused with a sword slash, very deep, short dark ringing tail |
| `sfx/fall` | 2 | 1 | 0.6 | | Comic falling whistle from kabuki theatre, breathy bamboo flute sliding down from high to low and fading into the distance |
| `sfx/land` | 3 | 0.5 | 0.6 | | Barefoot fighter landing from a jump on a thick paper-covered wooden floor, soft solid thump |

`sfx/bow_draw` and `sfx/thunder_charge` rise first and then hold. The helper sets `loop` for them in the manifest, the
second from which the held part repeats (1.2 and 0.8). Adjust it if a take peaks later.

### Keep the synth

These are tuned to D, the key of the score, or so short that the synth is exact. Record one only if somebody listening
dislikes it. The helper ignores this table unless asked with `--all`.

The first seven were recorded and rejected. `whoosh` and `bomb_throw` came out as sub-bass rumble, `bow_draw`, `brush_big`
and `bomb_fuse` close to silent, `chain_throw` as a thin hiss, `paint` with a second of silence in the loop. Soft air and
soft friction seem to be what the model is worst at, so change the prompt before trying them again.

| File | Takes | Secs | Influence | Loop | Prompt |
|-|-|-|-|-|-|
| `sfx/whoosh` | 4 | 0.5 | 0.6 | | Fist and sleeve swinging through air and missing, soft low cloth whoosh |
| `sfx/bow_draw` | 2 | 3 | 0.6 | | Large Japanese bamboo longbow slowly drawn to full tension in the first second, wood and hemp string creaking faster and faster, then held at full draw with small steady creaks and tremble |
| `sfx/chain_throw` | 2 | 0.7 | 0.6 | | Iron chain with a hook thrown hard, links rattling out faster and faster |
| `sfx/bomb_throw` | 2 | 0.5 | 0.6 | | Heavy round clay bomb lobbed underhand, low soft whoosh with a spitting fuse |
| `sfx/bomb_fuse` | 1 | 3 | 0.6 | yes | Burning gunpowder fuse, steady close sizzling and crackling |
| `sfx/paint` | 1 | 4 | 0.6 | yes | Very large wet calligraphy brush dragged continuously across rough paper, soft bristle hiss with a slick wet undertone |
| `sfx/brush_big` | 2 | 1.2 | 0.6 | | Broom-sized calligraphy brush loaded with ink slapped onto paper and swept in one long wet stroke |
| `sfx/parry` | 2 | 1.3 | 0.7 | | Perfect sword parry, hard wooden crack and one pure high steel note in D ringing on |
| `sfx/block` | 3 | 0.5 | 0.7 | | Blow stopped by a lacquered wooden shield, short dull knock |
| `sfx/pickup` | 2 | 0.8 | 0.7 | | Paper talisman snatched out of the air, then two quick rising koto notes, D and A |
| `sfx/empty` | 2 | 0.5 | 0.7 | | Two small dry wooden clicks of an empty mechanism |
| `sfx/jump` | 3 | 0.5 | 0.7 | | Light fighter springing off the ground, quick soft cloth flick |
| `sfx/walljump` | 3 | 0.5 | 0.7 | | Foot scuffing off a wooden wall, quick scrape and cloth flick |
| `sfx/step` | 4 | 0.5 | 0.7 | | One very soft footstep in cotton tabi socks on paper over wood |
| `sfx/telegraph` | 2 | 0.8 | 0.7 | | Wooden clappers rattling faster and louder as a warning, stopping dead |
| `sfx/taiko` | 3 | 1.8 | 0.7 | | One powerful hit in the centre of a very large o-daiko drum |
| `sfx/taiko_roll` | 2 | 2.7 | 0.7 | | Taiko drum roll accelerating for one and a half seconds into one huge final hit |
| `sfx/gong` | 1 | 7 | 0.7 | | Giant Japanese temple bell struck once with a wooden beam, deep, slowly beating as it fades |
| `sfx/ui_hover` | 2 | 0.5 | 0.8 | | One tiny soft wooden tick |
| `sfx/ui_press` | 2 | 0.5 | 0.8 | | One crisp clap of hyoshigi, two hardwood sticks |
| `sfx/ui_back` | 2 | 0.5 | 0.8 | | Two soft low taps on a hollow wooden temple block, the second lower |
| `sfx/ui_error` | 1 | 0.5 | 0.8 | | Two dull low knocks on a wooden temple block, refusing |

## The announcer

One voice for everything, designed from this description and saved as "Haboku Announcer".

> An eighty-year-old Japanese man, master of ceremonies at a small kabuki theatre for sixty years. Deep, gravelly,
> cracked voice with enormous projection. Theatrical, rolling, drawn-out vowels. Mischievous: he enjoys other people's
> misfortune a little too much and is always about to laugh. Native Japanese speaker, heavy Japanese accent in English.
> Studio quality, close microphone, no music, no echo.

Text to Speech, `model_id: eleven_v4`, `stability: 0.35`, `similarity_boost: 0.8`, `output_format: mp3_44100_128`. Send
`language_code: ja` for lines that are only Japanese, and leave it out for mixed ones. Words in [brackets] are delivery
tags and belong in the text. Takes of one file differ in text on purpose; the game picks one at random.

The limits are real. The game calls はじめ 1.7 seconds after the round number, and a line that runs long gets cut off.
Plain shouts fit easily. Lines with a laugh or a sigh in them ran to twice their limit, and eight were dropped for it.

| File | Text | Say it | Max secs | Direction |
|-|-|-|-|-|
| `voice/title.1` | [low] 破墨。 | ha-bo-ku, flat, no stress | 2 | Unrolling an old scroll. Savour it. Silence after |
| `voice/welcome.2` | おお、 fresh ink. [chuckles] | oh, long | 3 | Pleased, looking them up and down |
| `voice/round_1.1` | [shouts] Round one! | | 1.4 | To the back row |
| `voice/round_1.2` | [shouts] 一本目！ | ip-pom-me | 1.4 | Kendo referee |
| `voice/round_2.1` | [shouts] Round two! | | 1.4 | Warming up |
| `voice/round_2.2` | [shouts] 二本目！ | ni-hom-me | 1.4 | Kendo referee |
| `voice/round_3.1` | [shouts] Round three! | | 1.4 | Rolling the r |
| `voice/round_3.2` | [shouts] 三本目！ | sam-bom-me | 1.4 | Kendo referee |
| `voice/round_4.1` | [shouts] Round four! | | 1.4 | Greedy for more |
| `voice/round_4.2` | [shouts] 四本目！ | yon-hom-me | 1.4 | Kendo referee |
| `voice/round_5.1` | [shouts] Round five! | | 1.4 | Barely containing himself |
| `voice/round_5.2` | [shouts] 五本目！ | go-hom-me | 1.4 | Kendo referee |
| `voice/round_n.1` | [shouts] 次！ Next! | tsu-gi | 1.4 | Clearing the table |
| `voice/round_n.2` | [excited] もう一枚！ | moh i-chi-mai, "one more sheet" | 1.4 | A man who cannot stop |
| `voice/final_round.1` | [shouts] Final round! | | 1.5 | Everything he has |
| `voice/final_round.2` | [low, intense] 最後の一筆！ | sai-go no hi-to-fu-de, "the last brushstroke" | 1.6 | Quiet menace, then a bark on the last word |
| `voice/hajime.1` | [shouts] はじめ！ | ha-ji-MEH, the last vowel punched | 0.9 | A door kicked open. Short |
| `voice/hajime.2` | [shouts] はじめぇ！ | ha-ji-MEEH | 1.1 | Same, with a growl in the tail |
| `voice/ippon.1` | [shouts] 一本！ | IP-pon, a hard stop between the p's | 0.9 | Judge's hand coming down |
| `voice/aiuchi.1` | [shouts] 相打ち！ | ai-u-chi | 1.3 | Astonished |
| `voice/shobu_ari.1` | [shouts] 勝負あり！ | SHOH-bu ah-ri, held | 2 | The end of a sumo tournament. Let the vowels roll |
| `voice/double_kill.1` | [excited] 二人斬り！ | fu-ta-ri gi-ri, "two cut down" | 1.2 | Eyebrows up |
| `voice/triple_kill.1` | [shouts, ecstatic] 三人斬り！ | san-nin gi-ri, "three cut down" | 1.4 | He is standing on his chair |
| `voice/mikiri.1` | [whispers, delighted] 見切り。 | mi-ki-ri | 0.8 | Connoisseur noticing something small and perfect |
| `voice/mikiri.2` | [impressed] ほう。 | hoh | 0.7 | One raised eyebrow |
| `voice/ryu.1` | [shouts, in awe] 龍だ！ | RYUU da, one syllable, long | 1.2 | Terror and love |
| `voice/match_point.1` | [low] Match point. | | 1.6 | Leaning in |
| `voice/last_two.1` | [low] 残り二人。 | no-ko-ri fu-ta-ri, "two remain" | 1.4 | The room goes quiet |
| `voice/last_two.2` | [whispers] Two left. | | 1.1 | Same |
| `voice/victory.2` | [warm] The paper is yours. | | 2 | Suddenly sincere |
| `voice/defeat.2` | [warm, gruff] また来い。 Come back angrier. | ma-ta koi | 2.5 | Grandfather, sort of |

## Music

Leave it alone unless somebody asks. The generated score changes on bar lines, plays its own fills and never repeats
exactly, and a loop does none of that. When a state gets a recording, transitions still land on its bars as long as `bpm`
and `beats` are right. The drum fill into the next state is still played by the engine.

Music API, `model_id: music_v2_5`, instrumental. Ask for about 60 seconds. Cut from a downbeat and keep one bar more than
the loop needs. Then set `loopStart` to one bar and `loopEnd` to `loopStart` plus a whole number of bars, so MP3 padding
does not matter. One bar lasts `beats * 60 / bpm` seconds.

| File | bpm | Beats | Prompt |
|-|-|-|-|
| `music/title` | 54 | 4 | Sparse solo shakuhachi over a low drone in D, occasional koto phrases in miyako-bushi scale, a distant o-daiko, long silences, instrumental |
| `music/lobby` | 106 | 4 | Playful Edo festival groove in D miyako-bushi, shamisen riff, shime-daiko, hand gong, woodblocks, swung sixteenths, slightly drunk, instrumental |
| `music/fight` | 148 | 4 | Driving taiko ensemble with aggressive Tsugaru shamisen ostinato in D miyako-bushi, relentless, no cymbals, no strings, instrumental |
| `music/clutch` | 168 | 4 | Tense and sparse, heartbeat o-daiko, ticking rim clicks, shamisen tremolo on E flat resolving to D, breathy shakuhachi blasts, instrumental |
| `music/final` | 156 | 4 | Full taiko ensemble at maximum intensity, shakuhachi and shamisen in octaves on a heroic D miyako-bushi melody, rolling koto, instrumental |
| `music/results` | 69 | 4 | Calm resolution, koto melody in D yo scale over soft sho chords, one temple bell, warm evening light, instrumental |

## How it fits together

| Path | What |
|-|-|
| `public/audio/manifest.json` | Files and mix numbers per sound: gain, pitch spread, voices, priority, minimum gap (ms), room, music duck (dB) |
| `src/client/audio/synth/recipes.ts` | The synthesised effects |
| `src/client/audio/synth/phrases.ts` | What plays when the announcer has no recording |
| `src/client/audio/music/score.ts` | The score, as text patterns |
| `dev/audio.html` | Soundboard |
| `dev/audio-render.mjs` | Renders and measures everything offline into `.shots/audio/` |
| `dev/audio-check.mjs` | Live behaviour: unlock, limits, fallbacks, broken files |
