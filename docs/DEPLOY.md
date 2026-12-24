# Playing with other people

Whoever can open the page can play. Pick the row that fits.

| who is playing | use | cost | setup |
|-|-|-|-|
| same room, same Wi-Fi | your machine | free | 1 minute |
| friends elsewhere, tonight | your machine + Cloudflare tunnel | free | 1 minute |
| a link that always works | Cloudflare Workers | free, no card | 5 minutes |
| the same, without a daily limit | Fly.io | a few dollars a month at most, near zero when idle | 10 minutes |

## Same Wi-Fi

```sh
bun install
bun run build
bun run start
```

Find your machine's address (`ipconfig getifaddr en0` on a Mac) and open `http://<address>:8787` on every device. If
macOS asks whether Bun may accept incoming connections, allow it. If other devices cannot connect, the Wi-Fi
probably isolates its guests (common in cafés and hostels): use the tunnel below.

## Friends elsewhere, from your own machine

```sh
scripts/share.sh
```

It builds the game, starts the server, opens a Cloudflare quick tunnel and prints a link like
`https://quiet-ink-falls.trycloudflare.com`. Send it, and open that same link yourself, so the room links you
copy from the game work for everyone. Ctrl-C ends the server and the link.

- No Cloudflare account is needed. The address is new every time.
- The script keeps the Mac awake while it runs. Closing the lid still ends the game.
- Your upload matters: about 40 kbit/s per player. Any broadband line will do.
- The link is public to anyone who has it. Rooms still need their code unless they are public.
- `PORT=9000 scripts/share.sh` if 8787 is taken.

Cloudflare offers quick tunnels for testing, without uptime promises. Fine for an evening, not for a site.

## Cloudflare Workers, free

```sh
bunx wrangler@4.177.0 login     # once; a free account is enough
bun run deploy
```

It prints the address, `https://haboku.<your-subdomain>.workers.dev`. Run `bun run deploy` again after any change.
Deploying ends running matches.

`src/cloud/worker.ts` is the server for this; `src/server` is the one for a normal machine. Both run the same
rooms (`src/shared/net`). All rooms live in one Durable Object, so the same code always leads to the same room.
It is in Singapore (`REGION` in `wrangler.jsonc`), the closest place to India that can hold one.

**The daily limit.** The free plan counts 100,000 requests a day, and 20 messages from a player make one request.
Players send about 30 messages a second, so a day holds roughly **18 player-hours**: 4 friends for 4.5 hours, or 6
for 3. Someone who touches nothing costs almost nothing, and practice against bots runs in the browser and is not
counted. When the limit is reached online play stops until 00:00 UTC (05:30 in India). It never turns into a bill:
the free plan has no way to charge you.

- **Watching:** `https://<address>/api/health`, and the Workers page of the Cloudflare dashboard for the usage.
- **Trying it here:** `bun run build && bunx wrangler@4.177.0 dev`.
- **Taking it down:** `bunx wrangler@4.177.0 delete`.

### haboku.jass.gg

Cloudflare only gives an app a domain whose DNS it runs, and this one is run elsewhere. So Vercel stands in front
instead: `hosting/vercel` has no code, only a rule that passes every page on to the Worker. Sockets skip it. The page names the Worker's address in a tag and connects there directly.

```sh
bun run deploy                       # the Worker has to know the address first: HOME in wrangler.jsonc
cd hosting/vercel
bunx vercel login
bunx vercel deploy --prod --project haboku
bunx vercel domains add haboku.jass.gg haboku
```

Then add the CNAME record Vercel asks for wherever the domain's DNS is. With another domain, change `HOME` and the name above. After that only `bun run deploy` matters; Vercel needs
another deploy only if the Worker's address changes.

## Fly.io

**About Mumbai:** Fly no longer lists a Mumbai region, and it is
[going from 17 regions to 6](https://fly.io/changelog/2027-region-consolidation/) by the end of March 2027.
Singapore stays and is the closest to India, so `fly.toml` uses `sin`. The netcode is built for that distance:
it is tuned to feel right at 120 ms round trip and stay playable at 200.

```sh
brew install flyctl
fly auth login
fly apps create <your-name>        # then put that name in fly.toml
fly deploy --ha=false
```

`--ha=false` matters. Rooms live in memory, so there must be exactly **one** machine: with two, friends with the
same code could land on different ones and never meet. Check with `fly scale show`, fix with `fly scale count 1`.

- **Idle:** the machine stops when nobody is connected and starts again on the next visit.
- **Deploying** restarts it and ends running matches. Open tabs are told to refresh if the rules changed.
- **Watching:** `fly logs`, and `https://<your-name>.fly.dev/api/health`. `load` is the share of the time budget
  the simulation uses; worry above 0.6 and give it `size = "shared-cpu-2x"`.
- **Your own domain:** `fly certs add play.example.com`, then the DNS records it prints.

### If it has to be in India

The `Dockerfile` runs anywhere. On a small VM in a Mumbai or Bangalore data centre of any provider:

```sh
docker build -t haboku .
docker run -d --restart unless-stopped -p 127.0.0.1:8080:8080 -e TRUST_PROXY=1 haboku
```

Put Caddy in front for HTTPS (`play.example.com { reverse_proxy 127.0.0.1:8080 }`); it passes WebSockets through.
`TRUST_PROXY=1` lets the server see real addresses for its per-address limits. Set it only behind a proxy.
Any other proxy must keep the `Host` header or send `X-Forwarded-Host`: the game only accepts connections from its own page.

## Settings

| variable | default | |
|-|-|-|
| `PORT` | 8787 (8080 in Docker) | |
| `HOST` | 0.0.0.0 | `127.0.0.1` to hide it from the network |
| `DIST` | `dist/` | where the built client is |
| `MAX_ROOMS` | 200 | |
| `MAX_PER_ADDRESS` | 24 | connections from one address; raise it for a party behind one router |
| `TRUST_PROXY` | off | `1` to believe `X-Forwarded-For`. Fly and local tunnels are recognised without it |

## How much it can take

`bun scripts/net-load.ts --rooms 20 --players 6` starts a server, fills it with headless players and reports its
CPU time. On an M-series Mac 20 rooms of 6 used about a fifth of one core under Bun and a third under Node, about
90 to 120 MB of memory, and 35 kbit/s down per player. Bots cost more than people because the server thinks for them.
