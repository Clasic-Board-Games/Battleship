# Broadside

An online naval strike game for family play. Hide five ships on a 10 by 10 ocean, call your shots on the enemy's
hidden grid, and sink their whole fleet first. Three ways to play, each with its own ranked ladder, and bots at four
levels so there is always someone to play.

Everything here is original: the name, the logo, the art and the rules text. Hidden-grid ship hunting is a classic
pencil-and-paper game; no other game's name, artwork or wording is used.

## Modes

| Mode | What's different |
| --- | --- |
| **Classic** | One shot a turn. Hear "hit" or "miss"; a ship is named when it sinks. |
| **Salvo** | Fire one shot for every ship you still have afloat, all at once. |
| **Hidden Salvo** | Salvo, but you only hear how many of your shots hit, never which ones. Sinkings are still called. |

The standard rules match the classic game: 10 by 10 grid (rows A to J, columns 1 to 10), Carrier 5, Battleship 4,
Cruiser 3, Submarine 3, Destroyer 2, placed across or down with no overlap (touching is allowed). Casual and kids
tables can add house rules: name the ship on every hit, a hit earns another turn, ships may not touch, the aim helper
(greys out squares where no ship can fit), and a 30, 60 or 120 second turn timer. Only tables with a mode's standard
rules are ranked.

## What's in here

| Folder | What it is |
| --- | --- |
| `packages/rules` | The whole game as one pure TypeScript module: fleet placement checks, every mode's rules, ranked-preset matching, what each player may see (Hidden Salvo hides results), and the four bot levels. |
| `packages/server` | The game server (Node.js + [Colyseus](https://colyseus.io) 0.16): lobby with live table list and chat, tables with bots, reconnects, spectators, host kick, reports, the turn timer. Sends signed match results to the launcher and hands out LiveKit voice tokens. |
| `packages/client` | The web client (Vite + plain TypeScript, CSS 3D boards): lobby with quick match per mode, create-table screen, 3D deploy board, battle view with missiles, fire, smoke and sinking ships, results, rankings and profile. Upright on phones (enemy waters on top, your fleet below), side by side on computers. Installs as a web app. |
| `packages/launcher-mock` | A small stand-in for the Game Launcher for local play: sign-in, settings, stats, ladders. |
| `deploy/` | Dockerfile (one image: game server + built client) and an optional LiveKit compose file. |

## Run it locally

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

This starts the dev launcher on :4000, the game server on :2567 and the client on http://localhost:5173. Type a name
to sign in through the dev launcher, then pick a mode under Quick match. Open a private window with another name to
play against yourself, or press Start to play the bot.

The game server reads its dev defaults from `packages/server/dev.env` (they match the dev launcher). Copy
`packages/server/.env.example` to `packages/server/.env` to change them. Voice needs a LiveKit server; without one the
game runs fine and the mic button stays hidden.

## Test

```bash
npm run build
npm test
```

The rules tests check fleet placement, every mode and house rule, that Hidden Salvo never leaks which shots hit, that
bots play legal games without seeing the enemy fleet, and that stronger bots need fewer shots. The server test plays a
ranked quick match between two people, checks spectators never see unsunk ships, and checks the signed result reaches
the launcher; a second test plays Salvo against the Expert bot.

## Deploy behind the Game Launcher

Broadside runs as its own container behind the launcher's proxy at `/play/broadside/`, the same way as Skyline
Syndicate.

```bash
docker build -f deploy/Dockerfile --build-arg VITE_BASE=/play/broadside/ -t broadside .
```

The container serves the client and the WebSocket on port 2567 and keeps undelivered results in `/data`. Set
`LAUNCHER_JWKS_URL` (or `LAUNCHER_JWT_SECRET`), `LAUNCHER_API_URL`, `LAUNCHER_RESULT_SECRET` and, for voice,
`LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`. See `docs/launcher-sync.md` for the full list.

## Bots

| Level | How it plays |
| --- | --- |
| Easy | Fires at random. Good for young players. |
| Normal | Fires at random until it hits, then circles the hit. |
| Hard | Searches on a checkerboard, then follows a line of hits to the end. |
| Expert | Works out every place each remaining ship could still be hiding and fires where most of them overlap. |

Bots only know what a player at the table would know (in Hidden Salvo, only how many shots hit).
