# Balance

Measured on 2026-12-24 with `bun scripts/arena.ts --rounds 8100`: normal bots, 2 to 6 fighters, 300 rounds on each of the
27 stages. These are bots. They don't circle, taunt or hold grudges the way people do, so read the numbers as a first
guess and not as the truth.

## Rounds

The median round lasts 14.0 s. 43% fall between 15 and 45 s, which was the target, and 2.5% end in under 6 s. The stage
starts to dry up after 25 s, and 6.7% of rounds get that far.

In 8,100 rounds there were no NaNs, no fighters outside the world and no rounds that never ended. 96 times a bot stood
in one place for 8 s.

`HURT.scale` in `src/shared/sim/tuning.ts` is the dial for round length. At 0.8 the median was 12.5 s, at 0.65 it was
14.5 s, and the order of the weapons stayed the same. It is at 0.7.

## Weapons

| weapon | picked up | kills | kills per pickup |
|-|-|-|-|
| 龍 Dragon | 831 | 553 | 0.67 |
| 爆 Bombs | 3,571 | 2,260 | 0.63 |
| 刀 Katana | 6,108 | 3,710 | 0.61 |
| 風 War fan | 3,063 | 1,744 | 0.57 |
| 火 Flame | 3,184 | 1,674 | 0.53 |
| 銃 Matchlock | 4,033 | 1,728 | 0.43 |
| 雷 Thunder | 3,057 | 1,138 | 0.37 |
| 槍 Spear | 6,428 | 2,260 | 0.35 |
| 弩 Repeater | 4,098 | 1,417 | 0.35 |
| 弓 Longbow | 5,564 | 1,602 | 0.29 |
| 鎖 Chain hook | 3,202 | 901 | 0.28 |
| 星 Shuriken | 4,893 | 1,103 | 0.23 |
| 筆 The brush | 2,395 | 447 | 0.19 |
| 拳 Fists | | 3,180 | |

Fists take 13.4% of kills and thrown weapons 6.9%, so losing your weapon is not the end.

- **Strong:** the katana and the bombs. They are common and they both kill more than once per two pickups.
- **Weak:** shuriken and the longbow. Bots miss with both. People may not.
- **The brush** is a tool. It kills by shoving people with the wet tip.
- **The dragon** is meant to be unfair. It is also the rarest drop.

What kills people: falling 21.6%, being run through 19.9%, cuts 12.8%, bombs 6.6%, punches 6.5%, fire 6.1%, thrown things
5.6%, drowning 4.6%, shots 4.6%, thunder 3.8%, the hook 2.9%, kicks 2.3%, the dragon 1.4%, red ink 1.2%.

1.6% of deaths are bots walking or jumping off by themselves. 0.3% are their own weapon.

## Stages

| stage | median s | p5 | p95 | under 6 s | ring-outs |
|-|-|-|-|-|-|
| 一 ichi | 9.3 | 5.5 | 18.3 | 7.7% | 30.5% |
| 凶 kyo | 9.8 | 6.1 | 18.3 | 4.0% | 22.6% |
| 中 naka | 11.3 | 5.7 | 20.5 | 7.3% | 52.5% |
| 心 kokoro | 12.3 | 6.3 | 23.9 | 4.3% | 20.0% |
| 井 ido | 12.7 | 7.0 | 22.0 | 2.0% | 13.9% |
| 凸 totsu | 12.8 | 6.8 | 31.2 | 3.3% | 30.8% |
| 雨 ame | 12.8 | 7.6 | 21.0 | 0.3% | 24.7% |
| 回 mawaru | 13.1 | 7.4 | 24.0 | 1.7% | 32.2% |
| 十 ju | 13.4 | 6.7 | 26.2 | 3.3% | 49.4% |
| 川 kawa | 13.4 | 5.9 | 26.3 | 6.7% | 45.5% |
| 雷 kaminari | 13.7 | 7.0 | 23.2 | 3.3% | 26.9% |
| 死 shi | 13.7 | 7.3 | 24.6 | 1.3% | 24.6% |
| 山 yama | 13.8 | 8.0 | 26.9 | 0.0% | 17.3% |
| 月 tsuki | 13.8 | 7.5 | 25.1 | 1.3% | 15.9% |
| 水 mizu | 14.1 | 8.2 | 27.2 | 2.0% | 28.0% |
| 門 mon | 14.3 | 7.4 | 27.8 | 2.3% | 21.3% |
| 風 kaze | 14.6 | 7.1 | 27.6 | 1.3% | 30.0% |
| 凹 boko | 14.7 | 7.6 | 28.6 | 2.7% | 28.6% |
| 王 o | 15.3 | 7.2 | 25.6 | 2.7% | 15.6% |
| 舟 fune | 15.8 | 8.2 | 28.5 | 0.7% | 33.8% |
| 三 san | 16.1 | 9.5 | 27.9 | 1.7% | 26.3% |
| 囚 shu | 16.1 | 9.5 | 28.4 | 1.0% | 21.5% |
| 森 mori | 16.2 | 8.4 | 27.8 | 1.3% | 25.0% |
| 古 furui | 16.4 | 7.2 | 29.1 | 1.3% | 29.7% |
| 火 hi | 16.5 | 9.2 | 29.7 | 0.7% | 21.5% |
| 終 owari | 16.6 | 8.5 | 26.1 | 0.7% | 32.7% |
| 氷 kori | 17.9 | 9.3 | 29.3 | 1.3% | 20.5% |

A row is 300 rounds, so a median is good to about half a second.

- 一 and 凶 are the fastest. Both are one floor with everybody in one line of fire.
- 中, 十 and 川 are where people get knocked off the most, about half of all deaths.
- Every spawn can reach every other spawn on every stage. The insides of 凹 and 凸 are closed until somebody breaks in.
- With 5 or 6 fighters the last two spawns win a little less than their share: 0.91 and 0.93, where 1 is fair.

## Bots

540 duels per pair. Skill 2 beats 1 in 75%, 1 beats 0 in 87%, 2 beats 0 in 93%.

`scripts/arena-novice.ts` is a stand-in for somebody who has never played: late, wild aim, no guard. It takes 36% off
skill 0 and 12% off skill 1. It is a script too.

## Do it again

```sh
bun scripts/arena.ts --rounds 8100            # everything above, about a minute
bun scripts/arena.ts --level ichi             # one stage
bun scripts/arena.ts --duel --rounds 540      # the skill ladder
bun scripts/arena-look.ts yama:1 yama:graph   # contact sheet and movement graph, into .shots/bots/
```
