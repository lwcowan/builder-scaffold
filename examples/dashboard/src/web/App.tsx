import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { alerts, formatHours, formatMw, formatQuantity } from '../shared/alerts'
import { groupEvents, notable } from '../shared/events'
import { type Depot, readDepot, toReading } from '../shared/read'
import { fuelWarningHours, REFRESH_MS, source } from './config'
import { useTypeNames } from './type-names'

/** What each power status means, for people. */
const STATUS = {
  online: 'Online',
  off: 'Switched off',
  gridOff: 'Grid is off',
  noPower: 'Not enough power',
  noFuel: 'No fuel',
  baysOffline: 'Fuel bays are off',
}

interface State {
  depot?: Depot
  /** When `depot` was read. */
  readAt?: number
  /** Why the latest read failed, if it did. */
  error?: string
}

/** Read the depot now and every few seconds. */
function useDepot(): State & { now: number } {
  const [state, setState] = useState<State>({})
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const read = async () => {
      try {
        const depot = await readDepot(source)
        if (!stopped) setState({ depot, readAt: Date.now() })
      } catch (error) {
        if (!stopped)
          setState((s) => ({ ...s, error: (error as Error).message }))
      }
      // Wait for this read before the next, so slow ones don't pile up.
      if (!stopped) timer = setTimeout(read, REFRESH_MS)
    }
    void read()
    // Ticks on its own, so the time left and the age of the data stay right
    // even while a read is stuck.
    const clock = setInterval(() => setNow(Date.now()), 1_000)
    return () => {
      stopped = true
      clearTimeout(timer)
      clearInterval(clock)
    }
  }, [])
  return { ...state, now }
}

export function App() {
  const { depot, error, readAt = 0, now } = useDepot()
  const contents = depot?.contents
  const typeIds = useMemo(
    () => [
      ...(depot?.grid.pools.map((pool) => String(pool.poolFuelType)) ?? []),
      ...Object.values(contents?.moduleTypes ?? {}),
      ...(contents?.inventories.flatMap((inventory) =>
        inventory.items.map((item) => item.typeId),
      ) ?? []),
    ],
    [depot, contents],
  )
  const typeName = useTypeNames(typeIds)

  if (!depot)
    return (
      <main>
        {error ? (
          <p className="error">Could not read the depot: {error}</p>
        ) : (
          <p>Reading the depot…</p>
        )}
      </main>
    )

  const raised = alerts(toReading(depot), { fuelWarningHours }, now)
  const stale = error !== undefined || now - readAt > 4 * REFRESH_MS
  const { grid } = depot
  const online = grid.modules.filter((m) => m.status === 'online').length
  return (
    <main>
      <header>
        <h1>{contents?.name || 'Dashboard'}</h1>
        <span className="muted">
          {source.network === 'stillness' ? 'Stillness' : 'Local network'} ·
          updated {new Date(readAt).toLocaleTimeString()}
        </span>
      </header>

      <section className="alerts" aria-live="polite">
        {stale && (
          <p className="critical">
            Not updating since {new Date(readAt).toLocaleTimeString()}: what is
            below may be out of date.{error && ` (${error})`}
          </p>
        )}
        {raised.map((a) => (
          <p key={a.message} className={a.level}>
            {a.message}
          </p>
        ))}
        {depot.problems.map((problem) => (
          <p key={problem} className="note">
            {problem}
          </p>
        ))}
        {raised.length === 0 && !stale && (
          <p className="ok">
            No alerts. Warns when fuel runs out within {fuelWarningHours} hours.
          </p>
        )}
      </section>

      <div className="cards">
        <section className="card">
          <h2>Power</h2>
          <p className="big">{grid.on ? 'On' : 'Off'}</p>
          <p className="muted">
            {formatMw(grid.usedMw)} MW used of {formatMw(grid.capacityMw)} MW
          </p>
        </section>
        {grid.pools.length === 0 && (
          <section className="card">
            <h2>Fuel</h2>
            <p className="big">None</p>
          </section>
        )}
        {grid.pools.map((pool) => {
          const runOut = pool.runOutMs === null ? null : Number(pool.runOutMs)
          return (
            <section className="card" key={String(pool.poolFuelType)}>
              <h2>Fuel · {typeName(String(pool.poolFuelType))}</h2>
              <p className="big">
                {runOut === null
                  ? 'Not burning'
                  : runOut > now
                    ? `${formatHours((runOut - now) / 3_600_000)} left`
                    : 'Run out'}
              </p>
              <p className="muted">
                {(Number(pool.quantity) / 1e9).toFixed(1)} kg
                {runOut !== null &&
                  `, until about ${new Date(runOut).toLocaleString()} at the current draw`}
              </p>
            </section>
          )
        })}
      </div>

      {depot.stock.length > 0 && (
        <section className="card">
          <h2>Stock</h2>
          <Table head={['Item', 'Quantity', 'Minimum']}>
            {depot.stock.map((s) => (
              <tr
                key={s.name}
                className={s.quantity < s.minimum ? 'low' : undefined}
              >
                <td>{s.name}</td>
                <td>{formatQuantity(s.counted, s.quantity)}</td>
                <td>{formatQuantity(s.counted, s.minimum)}</td>
              </tr>
            ))}
          </Table>
        </section>
      )}

      <section className="card">
        <h2>
          Modules · {online} of {grid.modules.length} online
        </h2>
        <Table head={['Module', 'Status', 'Power']}>
          {grid.modules.map((m) => {
            const type = contents?.moduleTypes[String(m.moduleId)]
            return (
              <tr key={String(m.moduleId)}>
                <td>{type ? typeName(type) : `Module ${m.moduleId}`}</td>
                <td>{STATUS[m.status]}</td>
                <td>
                  {formatMw(m.drawMw)} of {formatMw(m.powerReq)} MW
                </td>
              </tr>
            )
          })}
        </Table>
      </section>

      <section className="card">
        <h2>Storage</h2>
        {!contents && <p className="muted">Not available right now</p>}
        {contents?.inventories.length === 0 && (
          <p className="muted">
            No on-chain storage. Items the game keeps off the chain can’t be
            shown.
          </p>
        )}
        {contents?.inventories.map((inventory) => (
          <div key={inventory.id}>
            <p className="muted">
              {typeName(contents.moduleTypes[inventory.id])}:{' '}
              {formatVolume(inventory.used)} of{' '}
              {formatVolume(inventory.capacity)} m³ used
              {inventory.items.length === 0 && ', empty'}
            </p>
            {inventory.items.length > 0 && (
              <Table head={['Item', 'Quantity']}>
                {inventory.items.map((item) => (
                  <tr key={`${item.typeId}-${item.variantId}`}>
                    <td>{typeName(item.typeId)}</td>
                    <td>{formatQuantity(item.counted, item.quantity)}</td>
                  </tr>
                ))}
              </Table>
            )}
            {inventory.more && (
              <p className="muted">Only the first 50 items are listed</p>
            )}
          </div>
        ))}
      </section>

      <section className="card">
        <h2>Recent events</h2>
        {!depot.events && <p className="muted">Not available right now</p>}
        <p className="muted">Leaves out routine changes in power draw</p>
        <ul className="events">
          {groupEvents(notable(depot.events ?? []))
            .slice(0, 15)
            .map((e) => (
              <li key={`${e.timestamp}-${e.text}`}>
                <time>{new Date(e.timestamp).toLocaleString()}</time> {e.text}
                {e.count > 1 && ` (${e.count} times)`}
              </li>
            ))}
        </ul>
      </section>
    </main>
  )
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <table>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  )
}

/** A volume in nano-m³, in m³ to one decimal. */
function formatVolume(volume: bigint): string {
  return (Number(volume) / 1e9).toFixed(1)
}
