/** Read what happened to a ship or structure lately, from GraphQL. */
import { formatQuantity } from './alerts.js'
import { query } from './graphql.js'

export interface DepotEvent {
  timestamp: string
  /** The event's name, such as `ItemMinted`. */
  name: string
  fields: Record<string, unknown>
}

export interface EventLog {
  /** Newest first. */
  events: DepotEvent[]
  /** How far GraphQL's indexer has got, in Unix milliseconds. */
  indexedAtMs: number
}

const EVENTS = `query ($id: SuiAddress!) {
  checkpoint { timestamp }
  transactions(last: 50, filter: { affectedObject: $id }) {
    nodes { effects {
      timestamp
      events(last: 50) {
        nodes { contents { type { repr } json } }
      }
    } }
  }
}`

interface EventsPage {
  checkpoint: { timestamp: string }
  transactions: {
    nodes: {
      effects: {
        timestamp: string
        events: {
          nodes: {
            contents: { type: { repr: string }; json: Record<string, unknown> }
          }[]
        }
      }
    }[]
  }
}

/**
 * The events of the last 50 transactions that touched the depot.
 *
 * GraphQL can't filter events by structure, but it can filter transactions by
 * an object they used. A transaction can hold other structures' events too, so
 * keep the depot's.
 */
export async function readEvents(url: string, id: string): Promise<EventLog> {
  const page = await query<EventsPage>(url, EVENTS, { id })
  const events: DepotEvent[] = []
  for (const { effects } of page.transactions.nodes) {
    for (const { contents } of effects.events.nodes) {
      if (contents.json.entity_id !== id) continue
      events.push({
        timestamp: effects.timestamp,
        name: contents.type.repr.split('::').at(-1) ?? contents.type.repr,
        fields: contents.json,
      })
    }
  }
  return {
    events: events.reverse(),
    indexedAtMs: Date.parse(page.checkpoint.timestamp),
  }
}

/**
 * Events the game causes over and over as modules share the generator's
 * output. They would push everything else off a short list.
 */
const ROUTINE = ['DrawChanged', 'GeneratorOutputChanged', 'PowerSpecChanged']

/** Events worth a line on the dashboard: all but the routine ones. */
export function notable(events: DepotEvent[]): DepotEvent[] {
  return events.filter((event) => !ROUTINE.includes(event.name))
}

/** An event for people, such as "FuelAdded: 400 kg" or "PowerToggled: on". */
export function describeEvent({ name, fields }: DepotEvent): string {
  if (name === 'FuelAdded')
    return `${name}: ${formatQuantity('mass', BigInt(String(fields.amount)))}`
  const on = fields.on ?? fields.online
  return typeof on === 'boolean' ? `${name}: ${on ? 'on' : 'off'}` : name
}

/** Events with repeats in one transaction, such as a draw change per module, merged. */
export function groupEvents(
  events: DepotEvent[],
): { timestamp: string; text: string; count: number }[] {
  const groups: { timestamp: string; text: string; count: number }[] = []
  for (const event of events) {
    const text = describeEvent(event)
    const same = groups.find(
      (g) => g.timestamp === event.timestamp && g.text === text,
    )
    if (same) same.count++
    else groups.push({ timestamp: event.timestamp, text, count: 1 })
  }
  return groups
}
