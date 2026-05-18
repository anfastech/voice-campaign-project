const HUBSPOT_API = 'https://api.hubapi.com'

export interface HubspotContact {
  id: string
  properties: {
    firstname?: string
    lastname?: string
    email?: string
    phone?: string
    mobilephone?: string
    company?: string
    [key: string]: string | undefined
  }
}

export interface HubspotTokenInfo {
  hubId: number
  hubDomain: string
  scopes: string[]
  appId?: number
  userId?: number
}

export class HubspotApiError extends Error {
  constructor(public status: number, message: string, public body?: unknown) {
    super(message)
    this.name = 'HubspotApiError'
  }
}

async function request<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${HUBSPOT_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  })

  if (!res.ok) {
    let body: unknown = null
    try {
      body = await res.json()
    } catch {
      body = await res.text().catch(() => null)
    }
    const msg =
      typeof body === 'object' && body && 'message' in body
        ? String((body as { message: unknown }).message)
        : `HubSpot ${res.status} on ${path}`
    throw new HubspotApiError(res.status, msg, body)
  }

  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

/**
 * Verify an access token and return portal info.
 *
 * Uses `/account-info/v3/details` which works for both Private App tokens
 * (`pat-*`) and OAuth tokens. The older `/oauth/v1/access-tokens/{token}`
 * endpoint rejects Private App tokens with "The access token must have the
 * correct format".
 *
 * Note: `/account-info/v3/details` does not return scopes. Scopes are
 * configured on the private app in HubSpot's UI; if they're missing, the
 * actual contact/note API calls will return 403 at use time.
 */
export async function getTokenInfo(accessToken: string): Promise<HubspotTokenInfo> {
  const data = await request<{
    portalId: number
    accountType?: string
    timeZone?: string
    companyCurrency?: string
    additionalCurrencies?: string[]
    uiDomain?: string
    dataHostingLocation?: string
  }>(accessToken, `/account-info/v3/details`)

  return {
    hubId: data.portalId,
    hubDomain: data.uiDomain ?? '',
    scopes: [],
  }
}

/**
 * Fetch a single page of contacts. Returns the page plus the after cursor.
 */
export async function listContactsPage(
  accessToken: string,
  opts: { after?: string; limit?: number } = {},
): Promise<{ results: HubspotContact[]; after?: string }> {
  const limit = Math.min(opts.limit ?? 100, 100)
  const qs = new URLSearchParams({
    limit: String(limit),
    properties: 'firstname,lastname,email,phone,mobilephone,company',
  })
  if (opts.after) qs.set('after', opts.after)

  const data = await request<{
    results: HubspotContact[]
    paging?: { next?: { after: string } }
  }>(accessToken, `/crm/v3/objects/contacts?${qs.toString()}`)

  return { results: data.results ?? [], after: data.paging?.next?.after }
}

/**
 * Iterate all contacts, capped at maxRecords to avoid runaway pulls.
 */
export async function* iterateContacts(
  accessToken: string,
  opts: { maxRecords?: number } = {},
): AsyncGenerator<HubspotContact> {
  const max = opts.maxRecords ?? 5000
  let after: string | undefined
  let yielded = 0
  while (yielded < max) {
    const page = await listContactsPage(accessToken, { after, limit: 100 })
    for (const c of page.results) {
      if (yielded >= max) return
      yield c
      yielded += 1
    }
    if (!page.after) return
    after = page.after
  }
}

/**
 * Search contacts by phone number (exact or contains).
 * Returns up to 5 matches.
 */
export async function searchContactByPhone(
  accessToken: string,
  phone: string,
): Promise<HubspotContact[]> {
  const data = await request<{ results: HubspotContact[] }>(
    accessToken,
    `/crm/v3/objects/contacts/search`,
    {
      method: 'POST',
      body: JSON.stringify({
        filterGroups: [
          {
            filters: [{ propertyName: 'phone', operator: 'EQ', value: phone }],
          },
          {
            filters: [{ propertyName: 'mobilephone', operator: 'EQ', value: phone }],
          },
        ],
        properties: ['firstname', 'lastname', 'email', 'phone', 'mobilephone'],
        limit: 5,
      }),
    },
  )
  return data.results ?? []
}

/**
 * Create a Note engagement and associate it with one or more contacts.
 * Uses the v3 engagements API with HubSpot's standard association type 202
 * (Note → Contact).
 */
export async function createNoteForContacts(
  accessToken: string,
  params: { contactIds: string[]; body: string; timestamp?: Date },
): Promise<{ id: string }> {
  const ts = (params.timestamp ?? new Date()).getTime()
  const data = await request<{ id: string }>(accessToken, `/crm/v3/objects/notes`, {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        hs_note_body: params.body,
        hs_timestamp: ts,
      },
      associations: params.contactIds.map((id) => ({
        to: { id },
        types: [
          {
            associationCategory: 'HUBSPOT_DEFINED',
            associationTypeId: 202,
          },
        ],
      })),
    }),
  })
  return { id: data.id }
}
