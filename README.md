<h1 align="center">haboku</h1>

<p align="center">

<img src="https://img.shields.io/badge/TypeScript-000000.svg?style=for-the-badge&logo=typescript&logoColor=white">
<img src="https://img.shields.io/badge/Bun-000000.svg?style=for-the-badge&logo=bun&logoColor=white">
<img src="https://img.shields.io/badge/WebGL2-000000.svg?style=for-the-badge&logo=webgl&logoColor=white">
<img src="https://img.shields.io/badge/License-MIT-000000.svg?style=for-the-badge">

</p>

<p align="center">a brush writes a word. you and your friends fight on it.</p>

<p align="center"><b><a href="https://haboku.jass.gg">haboku.jass.gg</a></b></p>

<p align="center">
  <img src="demo/haboku.gif" width="660" alt="a brush writes the kanji for heart on paper. five ink fighters brawl on its strokes with a sword and a spear. each kill flashes black and white and leaves a stain, and the winner's red seal is stamped on the result.">
</p>

<p align="center"><sub>everyone in that gif is a bot.</sub></p>

2 to 6 people in a browser, about 15 seconds a round. 27 stages, each one a giant kanji. the strokes are the floors and walls, and bombs blow holes in them.

there are no health bars. your ink is your health, so someone who's nearly dead looks dry and streaky. blood is ink too, and it stays on the paper.

| | |
|-|-|
| <img src="demo/river.jpg" alt="kawa, river. three pillars in the water, and the brush is still writing the last one."> | <img src="demo/kill.jpg" alt="a kill. the page goes black, the ink goes white."> |
| <img src="demo/thunder.jpg" alt="thunder. hold to charge. it jumps to the next person."> | <img src="demo/drowned.jpg" alt="fune, boat. blown into the sea by a fan. the red kanji says how you died."> |
| <img src="demo/bomb.jpg" alt="hi, fire. bombs eat the stage."> | <img src="demo/seal.jpg" alt="kori, ice. the round is over and the winner's seal is on it."> |

when the match ends you get every round back as a painting, and you can save them.

<p align="center">
  <img src="demo/painting.jpg" width="560" alt="a finished round, framed: the kanji for heart, splashes of blue and gold ink, a red seal, the stage's haiku and who won.">
</p>

## how to play

open [haboku.jass.gg](https://haboku.jass.gg), make a room, send the link. or practise against bots, they come in three levels.

| | |
|-|-|
| move | A D |
| jump, wall jump | W or space |
| drop through thin ink, fall faster | S |
| aim, attack | mouse, left click |
| guard | right click. do it at the last moment and it's a parry |
| throw your weapon | E |

weapons fall as paper talismans, and the character on the paper is what you get. 刀 sword, 槍 spear, 弓 bow, 銃 matchlock, 弩 repeater, 星 shuriken, 爆 bombs, 風 fan, 火 fire, 雷 thunder, 鎖 chain, 筆 a brush that paints floor, 龍 a dragon.

you can throw all of them. a matchlock with no shots left still hurts.

red ink throws you clear the first time and kills you the second. after 25 seconds the stage starts to dry up and fall apart.

## the catch

- it runs on cloudflare's free plan, which gives everybody together about 18 player-hours a day. that's four friends for four and a half hours. when it's used up, online play is off until midnight utc. bots still work, they run in your browser.
- the server is in singapore. it's built to feel right at 120 ms and be playable at 200.
- it's balanced on 8,100 rounds of bots, not people.
- touch and gamepad controls are in there, but barely tested.

## run it

you need [bun](https://bun.sh).

```sh
git clone https://github.com/jassuwu/haboku
cd haboku
bun install
bun run build
bun run start      # http://localhost:8787
```

`scripts/share.sh` makes a public link with `cloudflared` that dies when you ctrl-c. no daily limit on that one. `bun run deploy` puts it on your own free cloudflare account.

## how it works

**ink.** raw webgl2, no engine. every stroke is a ribbon with pressure and an ink load, so it starts wet, runs dry and frays at the end. stains get baked into one big sheet of paper, and that sheet is the painting you keep.

**stages.** the strokes come from [kanjivg](https://kanjivg.tagaini.net), so the brush writes them in the right order. then they get cut into chunks, and each chunk can break.

**netcode.** one simulation in typescript, 60 ticks a second. the server runs it, your browser runs it, the bots run it. your browser guesses ahead so your own fighter never waits, and when the server disagrees it rewinds and plays your inputs again.

**hosting.** a cloudflare worker with one durable object that holds every room. the free plan charges for messages coming in, so two ticks of buttons go in one packet and someone standing still sends almost nothing.

**sound.** the music is a score written as text patterns, played by a synth taiko, shamisen, shakuhachi and koto. it follows the fight and changes on the bar. the hits and the old man shouting are recordings made with [elevenlabs](https://elevenlabs.io).

**bots.** they get the same buttons you do. they read the stage as a graph of jumps and plan a way round it.

one runtime dependency, `ws`, and only for the server.

## poke at it

```sh
bun run dev                  # page on 5173, server on 8787
bun run test
bun scripts/arena.ts         # bots against bots, for balance
bun scripts/film.ts          # how the gif was filmed
```

- [docs/DESIGN.md](docs/DESIGN.md) what it's meant to be, and where things live
- [docs/BALANCE.md](docs/BALANCE.md) which weapons win, and how long rounds last
- [docs/AUDIO.md](docs/AUDIO.md) the sound, and every prompt behind it
- [docs/DEPLOY.md](docs/DEPLOY.md) ways to host it
- [docs/CREDITS.md](docs/CREDITS.md) what isn't mine

## license

the code is [MIT](LICENSE). three things in here aren't:

- the kanji data and the stages traced from it are cc by-sa 3.0, from [kanjivg](https://kanjivg.tagaini.net).
- the recordings in `public/audio` were made on elevenlabs' free plan. non-commercial only, with credit. don't lift them out and pass them on.
- the fonts, radley, yuji boku and yuji syuku, are sil open font license.

Karthickpranav S N (jass).
