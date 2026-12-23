/**
 * What a ship or structure is made of, from GraphQL: the type of each module,
 * and every inventory with its items. The grid snapshot in read.ts gives the
 * modules' power; this gives them names.
 */
import type { Counted } from './alerts.js'
import { query } from './graphql.js'

export interface Inventory {
  id: string
  /** In nano-m³. */
  used: bigint
  capacity: bigint
  items: {
    typeId: string
    variantId: string
    counted: Counted
    quantity: bigint
  }[]
  /** Whether it holds more items than one page, which are not listed. */
  more: boolean
}

export interface Contents {
  /** The name its owner gave it, or '' if it has none. */
  name: string
  /** Type ID by module ID. */
  moduleTypes: Record<string, string>
  inventories: Inventory[]
}

const COMPONENTS = `query ($id: SuiAddress!, $after: String) {
  object(address: $id) {
    dynamicFields(first: 50, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { contents {
        name: extract(path: "name") { json }
        value: extract(path: "value") {
          type { repr }
          json
          items: extract(path: "inner.items.balances.id") {
            asAddress { addressAt { dynamicFields(first: 50) {
              pageInfo { hasNextPage }
              nodes { name { json } value { ... on MoveValue { json } } }
            } } }
          }
        }
      } }
    }
  }
}`

interface ItemPage {
  pageInfo: { hasNextPage: boolean }
  nodes: {
    name: { json: { type_id: string; variant_id: string } }
    value: { json: { value: { quantity: string; decimals: number } } }
  }[]
}

interface ComponentPage {
  object: {
    dynamicFields: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null }
      nodes: {
        contents: {
          name: { json: { pos0?: string } }
          value: {
            type: { repr: string }
            json: { inner?: Record<string, string> }
            items: {
              asAddress: { addressAt: { dynamicFields: ItemPage } | null }
            } | null
          }
        }
      }[]
    }
  } | null
}

export async function readContents(
  graphqlUrl: string,
  id: string,
): Promise<Contents> {
  const contents: Contents = { name: '', moduleTypes: {}, inventories: [] }
  let after: string | null = null
  do {
    const page: ComponentPage = await query(graphqlUrl, COMPONENTS, {
      id,
      after,
    })
    if (!page.object) throw new Error('not found')
    const { nodes, pageInfo } = page.object.dynamicFields
    for (const { contents: field } of nodes) {
      const { type, json, items } = field.value
      const componentId = field.name.json.pos0
      const inner = json.inner
      if (componentId === undefined || !inner) continue
      if (type.repr.includes('::metadata::Metadata>')) {
        contents.name = inner.name
      } else if (type.repr.includes('::generic_module::GenericModule>')) {
        contents.moduleTypes[componentId] = inner.type_id
      } else if (type.repr.includes('::inventory::Inventory>')) {
        contents.moduleTypes[componentId] = inner.type_id
        const itemPage = items?.asAddress.addressAt?.dynamicFields
        contents.inventories.push({
          id: componentId,
          used: BigInt(inner.used),
          capacity: BigInt(inner.capacity),
          items: (itemPage?.nodes ?? []).map(({ name, value }) => ({
            typeId: name.json.type_id,
            variantId: name.json.variant_id,
            // 9 decimals is kg in base units of 1e-9 kg; 0 is a count of items.
            counted: value.json.value.decimals === 0 ? 'units' : 'mass',
            quantity: BigInt(value.json.value.quantity),
          })),
          more: itemPage?.pageInfo.hasNextPage ?? false,
        })
      }
    }
    after = pageInfo.hasNextPage ? pageInfo.endCursor : null
  } while (after)
  return contents
}
