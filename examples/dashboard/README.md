# Dashboard with Alerts (Cycle 8)

A web dashboard and an alerts script for a storage structure: its stock, its fuel and power, and its recent events, with a warning when the fuel is about to run out or stock drops below a minimum. It only reads, so it needs no wallet and sends nothing.

> **Early.** Cycle 8's world contracts are still in development. This example is pinned to the snapshot set in [`examples/world.env`](../world.env), and tested against it on a local network. It can also [read a ship or structure on Stillness](#read-your-own-ship-or-structure-on-stillness).

The full walkthrough is **[Tutorial: Build a Dashboard with Alerts](TUTORIAL.md)**. This README is the short version.

## What you build

| Part              | What it does                                                                                                     | Code                                                            |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| The reader        | Reads the grid and the stock in one simulated transaction, and the events, modules and storage through GraphQL   | [`src/shared/read.ts`](src/shared/read.ts)                      |
| The alerts        | Low fuel, grid off, and stock below a minimum                                                                    | [`src/shared/alerts.ts`](src/shared/alerts.ts), with unit tests |
| The web page      | Shows it all, refreshes every few seconds, and says when data is missing or out of date                          | [`src/web/App.tsx`](src/web/App.tsx)                            |
| The alerts script | Prints the alerts, and exits with status 1 if there are any, or 2 if it can't read, for a scheduled job or a bot | [`src/node/alerts.ts`](src/node/alerts.ts)                      |

The page and the scripts share the reader and the alerts.

## Requirements

Docker, the latest [Node.js](https://nodejs.org/) 26 release, and [pnpm](https://pnpm.io/installation) 12 or later. You don't need the Sui CLI. The commands work the same on macOS, Linux and Windows.

## Run it

From this folder:

```bash
pnpm localnet:start
pnpm install
pnpm all
pnpm dev
```

`pnpm localnet:start` starts the local network all the examples share. `pnpm all` runs the steps below, each checking what the dashboard reports. `pnpm dev` serves the web page, at http://localhost:5174.

Or one step at a time:

| Command              | Who             | What it does                                                           |
| -------------------- | --------------- | ---------------------------------------------------------------------- |
| `pnpm game:setup`    | Game (stand-in) | Builds a depot with 100 ore, 30 kg of water, and about an hour of fuel |
| `pnpm status`        | Anyone          | Prints the dashboard in the terminal                                   |
| `pnpm alerts`        | Anyone          | Prints the alerts. Exit status 1 if there are any                      |
| `pnpm game:activity` | Game (stand-in) | 15 kg of water go out to the game and 20 ore come in                   |
| `pnpm game:refuel`   | Game (stand-in) | Adds 400 kg of fuel                                                    |
| `pnpm dev`           |                 | The web page                                                           |
| `pnpm test`          |                 | Unit tests for the alerts                                              |

`pnpm all` expects a fresh local network: run `pnpm localnet:stop` and `pnpm localnet:start` first if you have run it before.

## Read your own ship or structure on Stillness

No Docker, wallet or keys needed: Stillness is public, and the dashboard only reads.

1. Copy `.env.example` to `.env.local`, which git ignores, and set `DASHBOARD_ITEM_ID` to the in-game ID of your ship or structure.
2. Run `pnpm install` and `pnpm dev`, and open http://127.0.0.1:5174. Only your computer can open it. Press Ctrl+C to stop it.

`pnpm status` and `pnpm alerts` read it too. To see the fuel warning before your fuel is low, raise `DASHBOARD_FUEL_WARNING_HOURS` above the time left. `pnpm all` and the `game:` commands always use the local network. To go back to it for the rest, set `DASHBOARD_NETWORK=localnet`.

## Layout

```
src/
  shared/depot.ts     the depot's IDs, items, minimums and fuel warning time
  shared/alerts.ts    which alerts to raise (alerts.test.ts tests it)
  shared/read.ts      read the grid and stock, and put the rest with them
  shared/events.ts    read the events (GraphQL)
  shared/contents.ts  read the modules' types and the storage (GraphQL)
  web/                the page (React, Vite)
  node/source.ts      which network and structure to read, from .env.local
  node/status.ts      the dashboard in the terminal
  node/alerts.ts      the alerts script
  node/game/          the game stand-in for localnet: setup, activity, refuel
vite.config.ts        passes the depot's IDs to the page
```

## Known gaps

- The time left assumes the power draw stays as it is now.
- Only storage that is on the chain is shown: an inventory component, such as a Docking Exchange Storage. Items the game keeps off the chain are not.
- Events cover the last 50 transactions that touched the structure.
- On Stillness, the page looks up type names in the game's public API, sending it only the type IDs.
- On a real server the game builds the depot, and its IDs come from the game. The stand-in creates a character for `PLAYER_A` to own the depot, so it doesn't touch the other examples.
- The page reads events with Sui's GraphQL service, at `http://127.0.0.1:9125/graphql` on localnet and Sui's public testnet service for Stillness.
