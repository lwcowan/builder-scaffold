/**
 * Read everything the dashboard shows. Works in Node and in the browser: the
 * grid and stock come from one simulated transaction over gRPC, and the events
 * and contents from GraphQL. Nothing is sent.
 */
import {
  balanceOf,
  type ProjectedSnapshot,
  parseProjectedSnapshot,
  projectedSnapshot,
  type WorldConfig,
} from '@evefrontier/world-sdk'
import { bcs } from '@mysten/sui/bcs'
import type { SuiGrpcClient } from '@mysten/sui/grpc'
import { Transaction } from '@mysten/sui/transactions'
import type { DepotReading, StockLevel } from './alerts.js'
import { type Contents, readContents } from './contents.js'
import { INVENTORY, type StockItem } from './depot.js'
import { type DepotEvent, readEvents } from './events.js'
import { TIMEOUT_MS } from './graphql.js'

export interface DepotSource {
  network: 'localnet' | 'stillness'
  client: SuiGrpcClient
  world: WorldConfig
  /** The depot's object ID. */
  depot: string
  /** Any address: reads are simulated, so it signs nothing. */
  reader: string
  graphqlUrl: string
  /** Items to read from the depot's inventory and check against a minimum. */
  tracked: StockItem[]
}

export interface Depot {
  /** The chain's clock when the grid and stock were read, in Unix milliseconds. */
  chainTimeMs: number
  grid: ProjectedSnapshot
  stock: StockLevel[]
  /** Null if they could not be read; `problems` says why. */
  contents: Contents | null
  events: DepotEvent[] | null
  /** What is missing or out of date, for people. */
  problems: string[]
}

/** Say that data is out of date when its source is this far behind. */
const BEHIND_MS = 2 * 60_000

export async function readDepot(source: DepotSource): Promise<Depot> {
  // The grid is what the alerts need, so without it there is no reading. The
  // rest can be missing.
  const [state, contents, log] = await Promise.all([
    readState(source),
    settle(readContents(source.graphqlUrl, source.depot)),
    settle(readEvents(source.graphqlUrl, source.depot)),
  ])
  const problems: string[] = []
  const behind = (what: string, timeMs: number) => {
    const ms = Date.now() - timeMs
    if (ms > BEHIND_MS)
      problems.push(`${what} are ${Math.round(ms / 60_000)} minutes behind`)
  }
  behind('Fuel and power', state.chainTimeMs)
  if ('error' in contents)
    problems.push(`Could not read modules and storage: ${contents.error}`)
  if ('error' in log) problems.push(`Could not read events: ${log.error}`)
  else behind('Events, modules and storage', log.value.indexedAtMs)
  return {
    ...state,
    contents: 'error' in contents ? null : contents.value,
    events: 'error' in log ? null : log.value.events,
    problems,
  }
}

async function settle<T>(
  read: Promise<T>,
): Promise<{ value: T } | { error: string }> {
  try {
    return { value: await read }
  } catch (error) {
    return { error: (error as Error).message }
  }
}

async function readState(
  source: DepotSource,
): Promise<Pick<Depot, 'chainTimeMs' | 'grid' | 'stock'>> {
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
  if (res.$kind === 'FailedTransaction') {
    throw new Error(
      `could not read the depot: ${res.FailedTransaction.status.error?.message ?? 'unknown'}`,
    )
  }
  const results = res.commandResults
  if (!results) throw new Error('could not read the depot: no results')
  const u64 = (command: number) =>
    BigInt(bcs.u64().parse(results[command].returnValues[0].bcs))
  return {
    chainTimeMs: Number(u64(clockCommand)),
    grid: parseProjectedSnapshot(results[0].returnValues[0].bcs),
    stock: source.tracked.map((item, i) => ({
      name: item.name,
      counted: item.counted,
      quantity: u64(balanceCommands[i]),
      minimum: item.minimum,
    })),
  }
}

/** What the alerts need, from a depot reading. */
export function toReading({
  grid,
  stock,
}: Pick<Depot, 'grid' | 'stock'>): DepotReading {
  const switchedOn = grid.generators.filter((g) => g.online)
  // Each type of fuel is a pool of its own: go by the first to run out.
  const runOuts = grid.pools
    .map((pool) => pool.runOutMs)
    .filter((ms) => ms !== null)
  return {
    gridOn: grid.on,
    fuelEmpty:
      switchedOn.length > 0 && switchedOn.every((g) => g.status === 'noFuel'),
    fuelRunsOutAt: runOuts.sort((a, b) => Number(a - b))[0] ?? null,
    stock,
  }
}
