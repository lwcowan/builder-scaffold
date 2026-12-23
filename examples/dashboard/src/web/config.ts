import { createWorldClient, type WorldConfig } from '@evefrontier/world-sdk'
import { ITEMS } from '../shared/depot'
import type { DepotSource } from '../shared/read'

/** Built by vite.config.ts from the same settings the scripts read. */
export interface PageConfig {
  network: DepotSource['network']
  graphqlUrl: string
  world: WorldConfig
  depot: string
  reader: string
  fuelWarningHours: number
}

declare const __PAGE_CONFIG__: PageConfig
const { fuelWarningHours, ...config } = __PAGE_CONFIG__

export { fuelWarningHours }

export const source: DepotSource = {
  ...config,
  // Resolves the @evefrontier MVR names the world SDK uses to package IDs, and
  // connects to the network the world is on.
  client: createWorldClient({ config: config.world }),
  tracked: config.network === 'localnet' ? ITEMS : [],
}

/** Stillness is read over public endpoints that everyone shares, so less often. */
export const REFRESH_MS = config.network === 'localnet' ? 5_000 : 15_000

/** The game's public API for item type names. The local network has none. */
export const TYPE_NAMES_URL =
  config.network === 'stillness'
    ? 'https://world-api-stillness.live.pub.evefrontier.com/v2/types'
    : null
