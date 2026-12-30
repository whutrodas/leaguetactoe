# League Tac Toe

A League of Legends trivia take on tic-tac-toe, for two players, with shareable lobbies.

> Work in progress. The data pipeline and grid generator are done; the game engine, server and web app are still being built.

## How to play

Each round shows a 3×3 grid. Every row and every column has a category, such as "Demacia", "Has a shield" or "Has a Worlds winner skin". To claim a cell, name a champion that fits both its row category and its column category.

- Players take turns, starting with a random player. The starting player alternates between rounds.
- A correct answer claims the cell. A wrong answer loses your turn.
- A champion can be used only once per round.
- Each turn has a timer (30 seconds by default). If it runs out you lose the turn.
- Three claimed cells in a row, column or diagonal win the round. A full board with no line is a draw.
- Optional **steals**: claim a cell your opponent already holds, using a different unused champion. Each player gets 3 steals per round. A failed steal loses your turn and uses up the steal. Stolen cells can be stolen back.
- A draw can be offered on your own turn once 3 or fewer cells are empty, or after 8 turns. The turn timer keeps running while the offer is open.
- Series come in several formats (for example best of 1 or best of 5). Draws don't count toward the score, and every round has a new grid.

### Chat

Every room has a chat, in the waiting room and during the game. It shows what the players write and a log of what happened: plays, wrong answers, timeouts, draw offers, round and series results, and players leaving or coming back. The server writes the log, so both players see the same one, and a player who reconnects gets it back. The room keeps the newest 200 entries (saved with the lobby when `REDIS_URL` is set).

Messages are plain text of up to 200 characters, and a player can send about 6 every 10 seconds. Links are refused. Slurs are replaced with asterisks, using the short lists in `apps/server/src/chat/blocklist.ts`: add words there, per language. A player can mute the other one, which hides their messages on their own screen.

Categories come from several families: attributes (class, lane, range, resource), lore (regions, species), cosmetics (skin lines), pro play (Worlds finals, player champion pools) and kit (abilities such as dashes, shields and global ultimates).

## Repository layout

npm workspaces monorepo, TypeScript with ES modules.

| Path              | What it is                                                          |
| ----------------- | ------------------------------------------------------------------- |
| `packages/shared` | Types and helpers shared by the server and the web app              |
| `packages/data`   | Champion and category data, dataset fetchers and the grid generator |
| `apps/server`     | Game server                                                         |
| `apps/web`        | Web client                                                          |

## Local setup

You need Node.js 20.19 or newer (CI uses 22).

```sh
npm ci
npm run build
npm test
```

Other useful scripts, all run from the repository root:

| Script                 | What it does                                 |
| ---------------------- | -------------------------------------------- |
| `npm run typecheck`    | Type-check every workspace                   |
| `npm run lint`         | Run ESLint                                   |
| `npm run format:check` | Check formatting with Prettier               |
| `npm run check:esm`    | Check that built output imports as valid ESM |
| `npm run e2e`          | Play a game in two real browsers (see below) |

### Running the game locally

Start the server and the web app in two terminals:

```sh
npm run dev -w @leaguetactoe/server   # http://localhost:3001
npm run dev -w @leaguetactoe/web      # http://localhost:5173
```

The web app talks to `http://localhost:3001` unless `VITE_SERVER_URL` says otherwise. The server only accepts the web origins listed in `CORS_ORIGINS` (default `http://localhost:5173`). Other server settings are listed below.

To try local web changes against the deployed server, run `npm run dev:remote -w @leaguetactoe/web` instead. The dev server forwards game traffic to `DEV_PROXY_TARGET` (set in `apps/web/.env.remote`), so the deployed server's `CORS_ORIGINS` needs no change. You share lobbies with real players there.

### End-to-end test

`npm run e2e` starts the built server on port 3101 and its own build of the web app on port 5174 (in `apps/web/dist-e2e`, so your `apps/web/dist` is left alone), and has two browsers create a lobby, join it and play a Bo1 to a win. Run `npm run build` first for the server, and `npx playwright install chromium` once (from `apps/e2e`) to download the browser. It is not part of `npm test`, because it needs the browser and the build. In CI it is its own workflow (`e2e.yml`): it runs on pull requests that touch the web app, server, shared package, game data or lockfile, and the deploy workflow will run it before deploying.

### Server settings

The server reads these environment variables:

| Variable             | Default                 | What it does                                                                                                                                                  |
| -------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`               | `3001`                  | Port to listen on                                                                                                                                             |
| `HOST`               | `0.0.0.0`               | Address to bind                                                                                                                                               |
| `CORS_ORIGINS`       | `http://localhost:5173` | Comma-separated web origins allowed to connect, or `*`                                                                                                        |
| `TRUST_PROXY`        | off                     | Number of reverse proxies in front (`true` means 1). The client address for the lobby creation limit is read from `X-Forwarded-For`. Must match your hosting. |
| `LOBBY_CREATE_LIMIT` | `20`                    | Lobbies one address can create in a minute                                                                                                                    |
| `REDIS_URL`          | unset                   | Saves lobbies and games to Redis, so a restart or deploy doesn't end them                                                                                     |

The server runs as a single instance: lobbies live in its memory (and in Redis when `REDIS_URL` is set), so two copies behind a load balancer would not see each other's lobbies. One instance holds a few thousand games at once.

If `TRUST_PROXY` doesn't match the proxies in front, the server logs a warning on the first connection that shows it. Too low, and every player shares one creation limit; too high, and clients can fake their address.

With `REDIS_URL` set, each change to a lobby is saved within about 100 ms, and everything is written on shutdown (`SIGTERM`). After a restart, a lobby is loaded when its first player comes back; the current turn starts over with its full time. Saved lobbies expire after an hour without changes. If Redis is down the game keeps running and saving resumes once it is back.

### Translations

The web app's texts are in `apps/web/src/i18n`, one file per language; `en.json` is the source and a test fails when another language is missing a key. Champion names come from Riot's Data Dragon with the dataset. The class names and skin line names in the other languages are Riot's own words: `npm run fetch:terms -w @leaguetactoe/data` fetches them from Data Dragon (classes) and Community Dragon (skin lines, mirrored from the game client) and writes them into the language files. Run it after the data refresh adds a skin line. The rest of the texts (the interface, regions, positions and ability labels) have no Riot source and are written by hand, so they should be reviewed by native speakers.

### Refreshing the datasets

The datasets in `packages/data/data` are generated. A scheduled workflow refreshes them every Wednesday and opens a pull request when something changed. To run it yourself:

```sh
npm run refresh:data -w @leaguetactoe/data
```

A normal run only asks Leaguepedia for data once a new Worlds has finished, so it is quick. Leaguepedia rate-limits hard, so fetching all of its data again with `npm run fetch:pro-play -w @leaguetactoe/data -- --refresh` takes a few minutes. The refresh doesn't touch the hand-curated files (`curated-tags.yaml`, `kit-tags.yaml`, `lore-tags.yaml`, `pro-players.yaml`); edit those by hand.

Pro player photos are not part of the weekly refresh. After adding a player to `pro-players.yaml` (with `page:` when their Leaguepedia page isn't their name), run `npm run fetch:pro-faces -w @leaguetactoe/data` to update `apps/web/src/lib/proFaces.json`.

The refresh also keeps the official category icons in `apps/web/src/assets/official-icons` in line with the categories, which change when a skin line overtakes another. It downloads every icon from its source in `apps/web/src/lib/officialIcons.json`, replaces the ones that changed and deletes the ones no category uses. For a new skin line it looks on the League of Legends Wiki for a logo, crest or Teamfight Tactics trait with exactly that name. If there is none, the category shows a drawn icon and the pull request says so. If a site is down, the current icon stays. Icons drawn for this game are `null` in the list and are never replaced.

To add or change a source by hand, edit `officialIcons.json` and run:

```sh
npm run fetch:icons -w @leaguetactoe/data
```

## Deploying

Every push to `master` runs the end-to-end test (`e2e.yml`) and, only if it passes, deploys the server to [Fly.io](https://fly.io) and the web app to [Vercel](https://vercel.com) (`deploy.yml`).

The server keeps lobbies and games in memory, so Fly must run **one machine** (`fly.toml` keeps it always on). Without `REDIS_URL`, every deploy or restart ends the games in progress.

The server deploys first and the web app only after it. If the web deploy then fails, production runs the new server with the previous web app until the job is re-run, and open tabs keep the old client until they reload. So a server change must still work with the previous web app for one deploy: add a new event or field before removing the old one.

One-time setup:

1. **Server.** Install `flyctl` and set `app` (your app name) and `primary_region` in `fly.toml`. Then, from the repository root:

   ```sh
   flyctl apps create <app-name>          # the same name as in fly.toml
   flyctl secrets set CORS_ORIGINS=https://<your-web-domain> --app <app-name>
   flyctl deploy --ha=false              # one machine only, never two
   ```

   Optionally add `REDIS_URL` as a secret so deploys don't end games.

2. **Web.** Create a Vercel project for this repository (framework preset "Other"; `vercel.json` sets the build). Take the org and project ids from `.vercel/project.json` after running `npx vercel link` once. Its domain is the `CORS_ORIGINS` value above. `vercel.json` turns off Vercel's own Git deployments, so only `deploy.yml` deploys, after the test passes.

3. **GitHub.** In the repository settings add the secrets `FLY_API_TOKEN` (`flyctl tokens create deploy`), `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`, and the variable `SERVER_URL` (for example `https://<app-name>.fly.dev`). The web app is built with `VITE_SERVER_URL` set to it.

## Credits

- Champion data and icons come from Riot's [Data Dragon](https://developer.riotgames.com/docs/lol#data-dragon).
- Skin and skin line data comes from [CommunityDragon](https://www.communitydragon.org/).
- Pro play data comes from [Leaguepedia](https://lol.fandom.com/), which is available under the [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) licence: Worlds finals are fetched from it, and player champion pools start from it and are then edited by hand.
- Category icons are Riot's own, except a few drawn for this game to match. Copies of them are kept in `apps/web/src/assets/official-icons`; they come from [CommunityDragon](https://www.communitydragon.org/), the [Universe](https://universe.leagueoflegends.com/) site's region crests, Legends of Runeterra's Data Dragon and the [League of Legends Wiki](https://wiki.leagueoflegends.com/). `apps/web/src/lib/officialIcons.json` lists the source of each one.
- Pro player photos are loaded from Leaguepedia's image host. They are not under its CC BY-SA licence: Leaguepedia marks them as game or fair-use images, so they are credited in the footer, not relicensed.

## Legal

League Tac Toe isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
