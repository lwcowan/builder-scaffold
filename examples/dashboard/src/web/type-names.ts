import { useEffect, useState } from 'react'
import { TYPE_NAMES_URL } from './config'

/** Every lookup so far, by type ID. Names don't change, so each runs once. */
const lookups = new Map<string, Promise<string | null>>()

async function lookUp(typeId: string): Promise<string | null> {
  try {
    const response = await fetch(`${TYPE_NAMES_URL}/${typeId}`)
    return ((await response.json()) as { name?: string }).name || null
  } catch {
    lookups.delete(typeId) // Try again on the next read.
    return null
  }
}

/** Name a type ID: its name in the game, or "Type 98614" without one. */
export function useTypeNames(typeIds: string[]): (typeId: string) => string {
  const [names, setNames] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!TYPE_NAMES_URL) return
    for (const typeId of new Set(typeIds)) {
      if (lookups.has(typeId)) continue
      const lookup = lookUp(typeId)
      lookups.set(typeId, lookup)
      void lookup.then((name) => {
        if (name) setNames((known) => ({ ...known, [typeId]: name }))
      })
    }
  }, [typeIds])
  return (typeId) => names[typeId] ?? `Type ${typeId}`
}
