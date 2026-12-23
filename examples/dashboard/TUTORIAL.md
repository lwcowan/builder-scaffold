# Tutorial: Build a Dashboard with Alerts

> [!WARNING]
> This tutorial uses Cycle 8's world contracts, which are still in development, so details may still change. The example code is pinned to the world-contracts snapshot set in [`examples/world.env`](../world.env), and tested against it; where this tutorial and the code disagree, the code is correct.
>
> It runs on a **local Sui network**. The dashboard can also read a ship or structure on Stillness: see [Taking it further](#taking-it-further).

In this tutorial you build a dashboard for a storage structure, a depot: what it holds, how long its fuel lasts, and what has happened to it lately. It raises alerts when the fuel is about to run out or stock drops below a minimum, on a web page and from a script a scheduled job or a bot can run.

Everything here only **reads**. Reading the chain needs no wallet, no signature and no gas, so a dashboard can be public, and anyone can run one for any structure.

You'll:

1. Read a structure's state in one simulated transaction.
2. Read its history from events.
3. Turn both into alerts.
4. Show them on a page, and from a script.

**The code** is in this folder, `examples/dashboard` in builder-scaffold. Its [README](README.md) is the short version of this tutorial. All the code is already written: you run the commands, and the code blocks show what they do. Each block starts with a comment naming its file.

---

## Step 0: Set up

You need Docker, the latest [Node.js](https://nodejs.org/) 26 release, and [pnpm](https://pnpm.io/installation) 12 or later. You don't need the Sui CLI.

Run it, from `examples/dashboard`:

```bash
pnpm localnet:start
pnpm install
pnpm game:setup
```

`localnet:start` runs the local network all the examples share. If it is already running for another example, that's fine: this example uses its own depot.

`game:setup` is a stand-in for the game. On a real server the game builds the depot when a player does; here it builds one holding 100 ore and 30 kg of water, with a generator that powers its storage, and only about an hour of fuel.

---

## Step 1: Read the state

Two kinds of reading answer different questions:

- **State**: what is true now. Read it with view functions, such as the power grid's `projected_snapshot` and the inventory's `balance_of`.
- **Events**: what changed, and when. Read them through Sui's GraphQL service.

View functions are Move functions that return a value. To call them without sending anything, build a transaction and **simulate** it: the node runs it and returns each call's result, and nothing is signed or stored. One simulation can make many calls:

```ts
// src/shared/read.ts
const tx = new Transaction()
tx.setSender(source.reader)
const depot = tx.object(source.depot)
projectedSnapshot(tx, source.world, depot)
// balanceOf adds a command that builds the variant key before the read, so
// note which command each read is.
const balanceCommands = source.tracked.map(
  (item) =>
    balanceOf(tx, source.world, depot, {
      componentId: INVENTORY,
      key: item.key,
    }).Result,
)
const clockCommand = tx.moveCall({
  target: '0x2::clock::timestamp_ms',
  arguments: [tx.object.clock()],
}).Result
const res = await source.client.simulateTransaction({
  transaction: tx,
  include: { commandResults: true },
  signal: AbortSignal.timeout(TIMEOUT_MS),
})
```

`projected_snapshot` returns the whole grid **as of now**: it works out how much fuel has burned since the chain last recorded it, so its numbers are current, not as of the last transaction. That matters for fuel, which burns all the time without any event.

`reader` can be any address, because nothing is signed.

The stock levels come back as base units. Ore is counted by units, so its base unit is one item. Water is counted by mass, like fuel, so its base unit is 1e-9 kg, and 30 kg comes back as `30_000_000_000`. Each item in [`src/shared/depot.ts`](src/shared/depot.ts) says how it's counted, and `formatQuantity` in [`src/shared/alerts.ts`](src/shared/alerts.ts) shows mass in kg. See [Items, Fuel and Units](../../docs/items-fuel-and-units.md#units).

---

## Step 2: Read the events

Every change to the depot emits events: items bridged in (`ItemMinted`) or out (`ItemBurned`), fuel added (`FuelAdded`), the grid switched on (`PowerToggled`), and more. [Events](../../docs/events.md) lists them all.

GraphQL can't filter events by structure, and every structure in the world emits the same ones. But it can filter **transactions** by an object they used, and every change to the depot is a transaction that uses it. So the reader asks for the last 50 of those with their events, and keeps the depot's by `entity_id`, as a trade's events cover two structures:

```ts
// src/shared/events.ts (simplified)
// transactions(last: 50, filter: { affectedObject: $id }) {
//   nodes { effects { timestamp events(last: 50) { … } } }
// }
for (const { effects } of page.transactions.nodes) {
  for (const { contents } of effects.events.nodes) {
    if (contents.json.entity_id !== id) continue
    // …
  }
}
```

Events come from GraphQL's indexer, which follows the chain, so a new event can take a moment to appear after its transaction. State read with a simulated transaction is always current.

---

## Step 3: Turn readings into alerts

The alert rules are one pure function, with no chain access, so they have unit tests:

```ts
// src/shared/alerts.ts
export function alerts(
  reading: DepotReading,
  settings: AlertSettings,
  nowMs: number,
): Alert[] {
  const result: Alert[] = []
  if (!reading.gridOn) {
    result.push({
      level: 'critical',
      message: 'The grid is off: nothing on it has power',
    })
  }
  // Once the fuel is gone the chain has no run-out time to give, so the empty
  // generators are the only sign of it.
  if (reading.fuelEmpty) {
    result.push({ level: 'critical', message: 'The fuel has run out' })
  } else if (reading.fuelRunsOutAt !== null) {
    const hoursLeft = (Number(reading.fuelRunsOutAt) - nowMs) / 3_600_000
    if (hoursLeft <= 0) {
      result.push({ level: 'critical', message: 'The fuel has run out' })
    } else if (hoursLeft < settings.fuelWarningHours) {
      result.push({
        level: 'warning',
        message: `Fuel runs out in ${formatHours(hoursLeft)}`,
      })
    }
  }
  for (const item of reading.stock) {
    if (item.quantity < item.minimum) {
      result.push({
        level: 'warning',
        message: `${item.name} is low: ${formatQuantity(item.counted, item.quantity)} left, minimum ${formatQuantity(item.counted, item.minimum)}`,
      })
    }
  }
  return result
}
```

The fuel's run-out time comes straight from the grid snapshot (`runOutMs`), which already accounts for how fast the fuel is burning. Once the fuel is gone, nothing burns it, so there is no run-out time any more: `fuelEmpty` covers that, from the generators' status. The minimums and the warning time are in [`src/shared/depot.ts`](src/shared/depot.ts).

Run it:

```bash
pnpm test
pnpm status
```

```
Alerts:
  WARNING  Fuel runs out in 60 minutes
Grid on: 1 MW used of 10 MW
Fuel: 39.98 kg, runs out …
Stock:
  Ore          100   minimum 50
  Water      30 kg   minimum 20 kg
```

---

## Step 4: Show it

### On a page

```bash
pnpm dev
```

Open http://127.0.0.1:5174. The page uses the same reader and alert rules as the scripts, and reads again every 5 seconds. It needs no wallet: there is nothing to sign.

In another terminal, from the same folder, move some stock and watch the page follow. This sends 15 kg of water out to the game and brings 20 ore in:

```bash
pnpm game:activity
```

The water drops to 15 kg, below its minimum of 20 kg, so a second alert appears, and `ItemBurned` and `ItemMinted` show in the events. Then add 400 kg of fuel:

```bash
pnpm game:refuel
```

The fuel alert clears.

### From a script

```bash
pnpm alerts
```

It prints the alerts, and exits with status 1 if there are any, so a scheduled job, a CI check or a chat bot can act on them without parsing the text. It exits with status 2 if it could not read the depot, so a failure is never taken for "no alerts".

To run every step with checks, run `pnpm all` on a fresh local network.

---

## Taking it further

- **Watch your own ship or structure on Stillness:** put its in-game ID in `.env.local`, as the [README](README.md#read-your-own-ship-or-structure-on-stillness) shows. [`src/node/source.ts`](src/node/source.ts) has what differs from the local network.
- **Send the alerts somewhere:** call `pnpm alerts` from a scheduled job, and post to your chat when it exits with status 1.
- **Act on them:** an owner's script can react, for example by switching modules off to make the fuel last. See the [power automation example](../power-automation/README.md).
- **Sales history:** a trading post's own payment events, such as the trading post example's `Paid`, are events like these, in your package's module.

## Troubleshooting

- **`pnpm all` fails at the game setup** on a network where it already ran: start from a fresh network with `pnpm localnet:stop` and `pnpm localnet:start`.
- **The page says it can't read the depot:** on the local network, start the network and run `pnpm game:setup`, then restart `pnpm dev`, which reads the IDs when it starts.
- **`world.json not found`:** start the network with `pnpm localnet:start`.

## See also

- [Events](../../docs/events.md)
- [Items, Fuel and Units](../../docs/items-fuel-and-units.md)
- [Architecture](../../docs/architecture.md)
- [The example's README](README.md)
