# 破墨 HABOKU

*Haboku*, "broken ink": the splashed-ink school of Japanese painting. Also: a browser brawler for
2 to 6 friends. Ink figures, falling weapons, sudden deaths, short rounds, next stage, again.

## The three ideas

1. **You fight on the word.** Every stage is a giant kanji. A brush writes it stroke by stroke at the start
   of the round, then the strokes are the floors and walls. 山 is a mountain, 月 has moon gravity, 川 is
   three pillars in a river. Bombs blow holes in the strokes.
2. **The word is the weapon.** Weapons fall as fluttering paper talismans (御札). The kanji on it is what
   you get: 刀, 弓, 雷, 龍.
3. **Every round is a painting.** Blood is ink. It stains the paper for good. When the round ends the winner's
   red seal is stamped on it, and after the match you can keep the paintings.

Nothing on screen should look like a game engine drew it. It is one sheet of washi and somebody very
skilled and very angry with a brush. If a screenshot of a fight would not look good framed, it is not done.

## Look

- Warm washi paper, sumi black, one vermilion (朱). Slot pigments (`shared/identity.ts`) are the only other colours.
- Everything has **brush physics**: pressure (width), ink load (solid → streaky 飛白 *hakuhitsu*), a loaded start,
  a frayed end. No uniform-width lines, no perfect circles, no gradients that read as digital, no glow.
- Cels redraw at ~10 fps wobble ("boil") while moving at full frame rate.
- **HP is ink.** A healthy fighter is soaked black; a hurt one is dry, streaky, falling apart. No health bars.
- Bodies are the slot's `deep` pigment (near-black), with a long scarf in the bright `hex`. The scarf is how you
  find yourself, so it must read at any zoom.
- The killing blow is a manga impact frame: paper goes black, ink goes white, focus lines, a kanji for *how* you
  died (斬 爆 落 …) slammed on in brush, then slow motion.
- Vermilion means one of: death, a seal, or deadly ink. Nothing else is red (except the vermilion player).

## Feel

Snappy control, loose bodies. The *collider* is a precise platformer character; the *drawing* is a floppy
drunk puppet. Hits are heavy: hit-stop, big knockback, limp tumbling. Most deaths should be funny or
beautiful. Rounds last 15–45 s.

Controls: A/D move, W/Space jump (hold = higher; wall-slide and wall-jump), S drop through / fast-fall,
mouse aims, left click attacks (hold to charge or spray), right click guards (perfect parry in the first
9 ticks), E/F/Q throws your weapon, 1–4 emotes. Gamepads and touch too.

The numbers it started from (today's are in `src/shared/sim/tuning.ts`): gravity 2700, run 560, air accel ~65% of ground, jump 1000 (≈185 up),
max fall 1500 (fast-fall 1900), wall-slide 230, wall-jump (620, -940), coyote 6 ticks, jump buffer 7.
Body is 92 tall. HP 100. Punch 11/11/20 with the third launching. No regeneration.

### Weapons

Also where they started. Damage and timing have moved since.

| | | behaviour |
|-|-|-|
| 刀 katana | melee | wide fast arc, 42 dmg, two-hit combo, active frames cut projectiles out of the air, small lunge. Two blades meeting clash |
| 槍 spear | melee | long thrust with lunge, 38, strong push. Thrown spear is the best throw in the game (65) |
| 弓 bow | hold | draw up to 40 ticks; 18–62 dmg, arcs, sticks in stage and in people |
| 銃 matchlock | click | 85 dmg, near-instant, huge recoil that launches *you*, smoke, 55 tick reload |
| 弩 repeater | hold | every 6 ticks, 9 dmg, recoil lets you hover when firing down |
| 星 shuriken | click | fan of three, 13 each, two bounces |
| 爆 bomb | click | lobbed, fuse 85 ticks or on contact with a body, r 175, up to 90 with falloff, carves the stage |
| 風 war fan | click | cone of wind: enormous push, 5 dmg, turns projectiles around |
| 火 flame | hold | short stream, damage over time, sets people alight, eats strokes slowly |
| 雷 thunder | hold | charge 32 ticks, then jagged instant bolt, range 950, 55, chains once |
| 鎖 chain hook | click | hooks a body: yank them to you + stun; hooks the stage: yank you there |
| 筆 the brush | hold | paint solid ground at the cursor (within ~330 of you), lasts 8 s |
| 龍 dragon | click | rare. An ink dragon hunts for ~3 s, flies through strokes and eats them, 80 |

Dry weapon → thrown away automatically on the next attack press (still hits). Every weapon can be thrown.
A guard faces your aim: blocks ~80%, drains `guard`, breaks into stun when empty. Perfect parry: reflects
projectiles, stuns the melee attacker and knocks the weapon from their hand.

### Match

Lobby is itself a playable stage with infinite respawns. Intro 100 ticks (the stage is written; players
are frozen, visible, invulnerable), then **始め**. First weapon drops ~1.5 s in, then one every ~3–5 s
(faster with more players). After 25 s the ink dries: strokes crumble from the outside in until someone falls.
Last one standing wins the round, RoundEnd lasts ~200 real ticks starting at ts 0.2 easing back to 1.
First to `target`. When anyone is one win away, use the `final` pool. Never repeat a stage back to back.
Everyone dead in the same few ticks = 相打ち, no winner, no point.

## Netcode

Server authoritative at 60 Hz, snapshots at 30 Hz over one WebSocket (binary). The client runs the *same
sim*, keeps itself a little ahead of the server so inputs arrive just in time, and on every snapshot rewinds
to it and re-simulates to the present with its stored inputs, assuming everybody else keeps holding what they
held. Corrections are blended away visually over ~100 ms. Local play uses the same Session interface with no
network. Must feel good at 120 ms RTT and be playable at 200.

## Where things live

The shared types every part agrees on are in `src/shared/types.ts`, `constants.ts`, `identity.ts`, `weapons.ts` and each
folder's `api.ts`.

| | where | what it gives the rest |
|-|-|-|
| simulation | `src/shared/sim` | `index.ts`: step a world by one tick, the same on every machine |
| stages | `src/shared/levels`, `src/shared/kanji` | `LEVELS`, and `glyph(ch)` for the strokes of a character |
| bots | `src/shared/bot` | `makeBot`: looks at a world, returns the buttons to press |
| netcode | `src/shared/net`, `src/client/net` | rooms and protocol on one side, a `Session` on the other |
| servers | `src/server`, `src/cloud` | the same rooms on a normal machine and on Cloudflare |
| ink | `src/client/gfx` | `createInk(canvas)`: brush strokes, splats, paper, in raw WebGL2 |
| fighters | `src/client/fighter` | `createActors`: the puppets, their scarves and weapons |
| stage drawing | `src/client/stage` | `createStage`: the brush that writes it, backdrops, sea |
| menus | `src/client/ui` | `createUI` |
| sound | `src/client/audio` | `createAudio`: the band, the effects, the announcer |
| the game itself | `src/client/app` | ties all of it together |

Most of them have a page of their own under `/dev/` while `bun run dev` is running: `/dev/ink.html`, `/dev/fighter.html`,
`/dev/stage.html`, `/dev/ui.html`, `/dev/audio.html`, `/dev/net.html`, `/dev/levels.html`, `/dev/bots.html`.
