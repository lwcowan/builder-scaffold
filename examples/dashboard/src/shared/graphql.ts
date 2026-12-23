/** Give up on a read after this long, so a stuck one can't stop the dashboard. */
export const TIMEOUT_MS = 15_000

/** Run a GraphQL query and return its data, or throw with the first error. */
export async function query<T>(
  url: string,
  text: string,
  variables: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: text, variables }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) {
    throw new Error(`GraphQL: ${response.status} ${response.statusText}`)
  }
  const body = (await response.json()) as {
    data?: T | null
    errors?: { message: string }[]
  }
  if (body.errors?.length || !body.data)
    throw new Error(`GraphQL: ${body.errors?.[0]?.message ?? 'no data'}`)
  return body.data
}
