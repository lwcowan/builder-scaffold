/**
 * Print the depot's alerts, and exit with status 1 if there are any, so a
 * scheduled job or a bot can act on them:
 *
 *   pnpm alerts
 *
 * Exits with status 2 if the depot could not be read, so a failure is never
 * taken for "no alerts". Reads only; nothing is sent.
 */
import { alerts } from '../shared/alerts.js'
import { readDepot, toReading } from '../shared/read.js'
import { loadSettings } from './source.js'

try {
  const { source, fuelWarningHours } = loadSettings()
  const depot = await readDepot(source)
  const raised = alerts(toReading(depot), { fuelWarningHours }, Date.now())
  for (const a of raised) console.log(`${a.level.toUpperCase()}: ${a.message}`)
  for (const problem of depot.problems) console.error(`NOTE: ${problem}`)
  if (raised.length === 0) console.log('No alerts')
  process.exitCode = raised.length === 0 ? 0 : 1
} catch (error) {
  console.error(`UNKNOWN: ${(error as Error).message}`)
  process.exitCode = 2
}
