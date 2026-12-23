/**
 * Where the dashboard reads from: the local network, unless .env.local names a
 * ship or structure on Stillness. Used by the page, `pnpm status` and
 * `pnpm alerts`; the game stand-in and `pnpm all` always use the local network.
 */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  createWorldClient,
  deriveObjectId,
  getWorldConfig,
  objectRegistry,
} from '@evefrontier/world-sdk'
import { FUEL_WARNING_HOURS } from '../shared/depot.js'
import type { DepotSource } from '../shared/read.js'
import { loadContext } from './context.js'

export interface Settings {
  source: DepotSource
  fuelWarningHours: number
}

export function loadSettings(): Settings {
  const file = fileURLToPath(new URL('../../.env.local', import.meta.url))
  // Variables that are already set win over the file.
  if (existsSync(file)) process.loadEnvFile(file)

  const hours = process.env.DASHBOARD_FUEL_WARNING_HOURS
  const fuelWarningHours = hours ? Number(hours) : FUEL_WARNING_HOURS
  if (!(fuelWarningHours > 0))
    throw new Error('DASHBOARD_FUEL_WARNING_HOURS must be a number above 0')

  const network = process.env.DASHBOARD_NETWORK || 'localnet'
  if (network === 'localnet')
    return { source: loadContext().source, fuelWarningHours }
  if (network === 'stillness')
    return {
      source: stillnessSource(process.env.DASHBOARD_ITEM_ID ?? ''),
      fuelWarningHours,
    }
  throw new Error('DASHBOARD_NETWORK must be localnet or stillness')
}

function stillnessSource(itemId: string): DepotSource {
  if (!/^\d+$/.test(itemId))
    throw new Error(
      'Set DASHBOARD_ITEM_ID in .env.local to the in-game ID of a ship or structure',
    )
  // "live" is Stillness, on Sui testnet.
  const world = getWorldConfig('live')
  // Object IDs derive from the core package's original ID, which the SDK's
  // Stillness config has only as part of the registry's type.
  const core = objectRegistry(world).type.split('::')[0]
  return {
    network: 'stillness',
    client: createWorldClient({ env: 'live' }),
    world,
    depot: deriveObjectId(
      { ...world, packageOriginalIds: { core } },
      { id: BigInt(itemId), tenant: 'stillness' },
    ),
    reader: '0x0',
    graphqlUrl: 'https://graphql.testnet.sui.io/graphql',
    tracked: [],
  }
}
