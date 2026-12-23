import assert from 'node:assert/strict'
import { test } from 'node:test'
import { alerts, type DepotReading } from './shared/alerts.js'
import { groupEvents, notable } from './shared/events.js'
import { type Depot, toReading } from './shared/read.js'

const now = 1_000_000_000_000
const hour = 3_600_000
const settings = { fuelWarningHours: 2 }
const healthy: DepotReading = {
  gridOn: true,
  fuelEmpty: false,
  fuelRunsOutAt: BigInt(now + 10 * hour),
  stock: [{ name: 'Ore', counted: 'units', quantity: 60n, minimum: 50n }],
}

test('a healthy depot raises nothing', () => {
  assert.deepEqual(alerts(healthy, settings, now), [])
})

test('warns when the fuel runs out within the warning time', () => {
  const reading = { ...healthy, fuelRunsOutAt: BigInt(now + hour / 2) }
  assert.deepEqual(alerts(reading, settings, now), [
    { level: 'warning', message: 'Fuel runs out in 30 minutes' },
  ])
})

test('warns just inside the warning time, not at it', () => {
  const at = (ms: number) =>
    alerts({ ...healthy, fuelRunsOutAt: BigInt(now + ms) }, settings, now)
  assert.deepEqual(at(2 * hour), [])
  assert.deepEqual(at(2 * hour - 60_000), [
    { level: 'warning', message: 'Fuel runs out in 2.0 hours' },
  ])
})

test('an empty generator is critical, though nothing burns any more', () => {
  const reading = { ...healthy, fuelEmpty: true, fuelRunsOutAt: null }
  assert.deepEqual(alerts(reading, settings, now), [
    { level: 'critical', message: 'The fuel has run out' },
  ])
})

test('fuel that has run out is critical', () => {
  const reading = { ...healthy, fuelRunsOutAt: BigInt(now - 1) }
  assert.equal(alerts(reading, settings, now)[0].level, 'critical')
})

test('fuel that is not burning raises nothing', () => {
  assert.deepEqual(
    alerts({ ...healthy, fuelRunsOutAt: null }, settings, now),
    [],
  )
})

test('a grid that is off is critical', () => {
  assert.equal(
    alerts({ ...healthy, gridOn: false }, settings, now)[0].level,
    'critical',
  )
})

test('warns when stock is below its minimum, not at it', () => {
  const at: DepotReading = {
    ...healthy,
    stock: [{ name: 'Ore', counted: 'units', quantity: 50n, minimum: 50n }],
  }
  const below: DepotReading = {
    ...healthy,
    stock: [{ name: 'Ore', counted: 'units', quantity: 49n, minimum: 50n }],
  }
  assert.deepEqual(alerts(at, settings, now), [])
  assert.deepEqual(alerts(below, settings, now), [
    { level: 'warning', message: 'Ore is low: 49 left, minimum 50' },
  ])
})

test('shows stock counted by mass in kg', () => {
  const kg = 1_000_000_000n
  const below: DepotReading = {
    ...healthy,
    stock: [
      {
        name: 'Water',
        counted: 'mass',
        quantity: 12n * kg + kg / 2n,
        minimum: 20n * kg,
      },
    ],
  }
  assert.deepEqual(alerts(below, settings, now), [
    { level: 'warning', message: 'Water is low: 12.5 kg left, minimum 20 kg' },
  ])
})

/** Only the parts of a grid snapshot that toReading uses. */
const grid = (
  runOuts: (bigint | null)[],
  generators: { online: boolean; status: string }[],
) =>
  ({
    grid: {
      on: true,
      pools: runOuts.map((runOutMs) => ({ runOutMs })),
      generators,
    },
    stock: [],
  }) as unknown as Pick<Depot, 'grid' | 'stock'>

test('goes by the first of several fuels to run out', () => {
  const burning = [{ online: true, status: 'online' }]
  assert.equal(toReading(grid([null, 30n, 20n], burning)).fuelRunsOutAt, 20n)
  assert.equal(toReading(grid([null], burning)).fuelRunsOutAt, null)
})

test('the fuel is out only when every generator that is on has none', () => {
  const empty = { online: true, status: 'noFuel' }
  const fuelEmpty = (...generators: { online: boolean; status: string }[]) =>
    toReading(grid([], generators)).fuelEmpty
  assert.equal(fuelEmpty(empty, { online: false, status: 'off' }), true)
  assert.equal(fuelEmpty(empty, { online: true, status: 'online' }), false)
  assert.equal(fuelEmpty({ online: false, status: 'off' }), false)
  assert.equal(fuelEmpty(), false)
})

test('leaves out routine power events', () => {
  const event = (name: string) => ({ timestamp: '1', name, fields: {} })
  assert.deepEqual(notable([event('DrawChanged'), event('FuelAdded')]), [
    event('FuelAdded'),
  ])
})

test('merges repeated events in one transaction', () => {
  const event = (timestamp: string, name: string, fields = {}) => ({
    timestamp,
    name,
    fields,
  })
  assert.deepEqual(
    groupEvents([
      event('2', 'ItemMinted'),
      event('2', 'ItemMinted'),
      event('2', 'PowerToggled', { on: true }),
      event('1', 'FuelAdded', { amount: '12500000000' }),
    ]),
    [
      { timestamp: '2', text: 'ItemMinted', count: 2 },
      { timestamp: '2', text: 'PowerToggled: on', count: 1 },
      { timestamp: '1', text: 'FuelAdded: 12.5 kg', count: 1 },
    ],
  )
})
