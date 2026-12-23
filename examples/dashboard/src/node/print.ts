/** Print the dashboard in the terminal: alerts, fuel, stock and recent events. */
import { alerts, formatMw, formatQuantity } from '../shared/alerts.js'
import { FUEL_WARNING_HOURS } from '../shared/depot.js'
import { groupEvents, notable } from '../shared/events.js'
import { type Depot, toReading } from '../shared/read.js'

export function printDepot(
  depot: Depot,
  fuelWarningHours = FUEL_WARNING_HOURS,
): void {
  const raised = alerts(toReading(depot), { fuelWarningHours }, Date.now())
  console.log(raised.length === 0 ? 'Alerts: none' : 'Alerts:')
  for (const a of raised)
    console.log(`  ${a.level.toUpperCase().padEnd(8)} ${a.message}`)
  for (const problem of depot.problems) console.log(`Note: ${problem}`)

  const { grid } = depot
  console.log(
    `Grid ${grid.on ? 'on' : 'OFF'}: ${formatMw(grid.usedMw)} MW used of ${formatMw(grid.capacityMw)} MW`,
  )
  for (const pool of grid.pools) {
    const kg = Number(pool.quantity) / 1e9
    const left =
      pool.runOutMs === null
        ? 'not burning'
        : `runs out ${new Date(Number(pool.runOutMs)).toLocaleString()}`
    console.log(`Fuel: ${kg.toFixed(2)} kg, ${left}`)
  }
  const online = grid.modules.filter((m) => m.status === 'online').length
  console.log(`Modules: ${online} of ${grid.modules.length} online`)
  if (depot.stock.length > 0) console.log('Stock:')
  for (const s of depot.stock)
    console.log(
      `  ${s.name.padEnd(8)} ${formatQuantity(s.counted, s.quantity).padStart(7)}   minimum ${formatQuantity(s.counted, s.minimum)}`,
    )
  console.log('Recent events:')
  for (const e of groupEvents(notable(depot.events ?? [])).slice(0, 8))
    console.log(
      `  ${e.timestamp}  ${e.text}${e.count > 1 ? ` (${e.count} times)` : ''}`,
    )
}
