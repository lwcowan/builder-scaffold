/**
 * Print the dashboard in the terminal: alerts, fuel, stock and recent events.
 * Reads only; nothing is sent.
 */
import { readDepot } from '../shared/read.js'
import { printDepot } from './print.js'
import { loadSettings } from './source.js'

const { source, fuelWarningHours } = loadSettings()
printDepot(await readDepot(source), fuelWarningHours)
