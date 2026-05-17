import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  getTokenInfo,
  listContactsPage,
  searchContactByPhone,
  createNoteForContacts,
  iterateContacts,
  HubspotApiError,
} from './hubspot'

const fetchMock = vi.fn()
beforeEach(() => {
  fetchMock.mockReset()
  globalThis.fetch = fetchMock as unknown as typeof fetch
})

function ok(body: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => body,
  } as unknown as Response
}

function fail(status: number, body: unknown) {
  return {
    ok: false,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response
}

describe('HubSpot REST client', () => {
  describe('getTokenInfo', () => {
    it('returns parsed token info on 200', async () => {
      fetchMock.mockResolvedValueOnce(
        ok({ hubId: 12345, hubDomain: 'acme.hubspot.com', scopes: ['crm.objects.contacts.read'] }),
      )

      const info = await getTokenInfo('pat-test')

      expect(info.hubId).toBe(12345)
      expect(info.hubDomain).toBe('acme.hubspot.com')
      expect(info.scopes).toEqual(['crm.objects.contacts.read'])

      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe('https://api.hubapi.com/oauth/v1/access-tokens/pat-test')
      expect((init as RequestInit).headers).toMatchObject({
        Authorization: 'Bearer pat-test',
      })
    })

    it('throws HubspotApiError with status + message on 400', async () => {
      fetchMock.mockResolvedValueOnce(
        fail(400, { message: 'The access token must have the correct format' }),
      )

      await expect(getTokenInfo('garbage')).rejects.toMatchObject({
        name: 'HubspotApiError',
        status: 400,
        message: 'The access token must have the correct format',
      })
    })

    it('falls back to generic message when body has no message field', async () => {
      fetchMock.mockResolvedValueOnce(fail(500, { unexpected: 'shape' }))

      let caught: unknown
      try {
        await getTokenInfo('x')
      } catch (e) {
        caught = e
      }
      expect(caught).toBeInstanceOf(HubspotApiError)
      expect(caught).toMatchObject({ status: 500 })
    })
  })

  describe('listContactsPage', () => {
    it('returns results + next cursor when present', async () => {
      fetchMock.mockResolvedValueOnce(
        ok({
          results: [{ id: '1', properties: { phone: '555-0001' } }],
          paging: { next: { after: 'cursor-xyz' } },
        }),
      )

      const page = await listContactsPage('tok', { limit: 50 })

      expect(page.results).toHaveLength(1)
      expect(page.after).toBe('cursor-xyz')

      const [url] = fetchMock.mock.calls[0]
      expect(url).toContain('/crm/v3/objects/contacts')
      expect(url).toContain('limit=50')
      expect(url).toContain('properties=firstname%2Clastname%2Cemail%2Cphone%2Cmobilephone%2Ccompany')
    })

    it('caps limit at 100', async () => {
      fetchMock.mockResolvedValueOnce(ok({ results: [] }))

      await listContactsPage('tok', { limit: 9999 })

      const [url] = fetchMock.mock.calls[0]
      expect(url).toContain('limit=100')
    })

    it('returns empty after when paging.next missing', async () => {
      fetchMock.mockResolvedValueOnce(ok({ results: [{ id: '1', properties: {} }] }))

      const page = await listContactsPage('tok')

      expect(page.after).toBeUndefined()
    })

    it('passes after cursor in subsequent calls', async () => {
      fetchMock.mockResolvedValueOnce(ok({ results: [] }))

      await listContactsPage('tok', { after: 'cursor-abc' })

      const [url] = fetchMock.mock.calls[0]
      expect(url).toContain('after=cursor-abc')
    })
  })

  describe('iterateContacts', () => {
    it('stops at maxRecords even if HubSpot has more', async () => {
      fetchMock.mockResolvedValueOnce(
        ok({
          results: Array.from({ length: 5 }, (_, i) => ({ id: String(i), properties: {} })),
          paging: { next: { after: 'next' } },
        }),
      )

      const collected: string[] = []
      for await (const c of iterateContacts('tok', { maxRecords: 3 })) {
        collected.push(c.id)
      }

      expect(collected).toEqual(['0', '1', '2'])
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('paginates through multiple pages until no cursor', async () => {
      fetchMock.mockResolvedValueOnce(
        ok({
          results: [{ id: '1', properties: {} }, { id: '2', properties: {} }],
          paging: { next: { after: 'p2' } },
        }),
      )
      fetchMock.mockResolvedValueOnce(
        ok({
          results: [{ id: '3', properties: {} }],
        }),
      )

      const collected: string[] = []
      for await (const c of iterateContacts('tok', { maxRecords: 100 })) {
        collected.push(c.id)
      }

      expect(collected).toEqual(['1', '2', '3'])
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
  })

  describe('searchContactByPhone', () => {
    it('POSTs phone-search payload and returns results', async () => {
      fetchMock.mockResolvedValueOnce(
        ok({ results: [{ id: '42', properties: { phone: '555-0001' } }] }),
      )

      const results = await searchContactByPhone('tok', '555-0001')

      expect(results).toHaveLength(1)
      expect(results[0].id).toBe('42')

      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toContain('/crm/v3/objects/contacts/search')
      expect((init as RequestInit).method).toBe('POST')
      const body = JSON.parse((init as RequestInit).body as string)
      expect(body.filterGroups[0].filters[0]).toEqual({
        propertyName: 'phone',
        operator: 'EQ',
        value: '555-0001',
      })
      expect(body.filterGroups[1].filters[0].propertyName).toBe('mobilephone')
    })

    it('returns [] when results is missing', async () => {
      fetchMock.mockResolvedValueOnce(ok({}))

      const results = await searchContactByPhone('tok', '555-0001')

      expect(results).toEqual([])
    })
  })

  describe('createNoteForContacts', () => {
    it('posts a note with HUBSPOT_DEFINED association type 202 for each contact', async () => {
      fetchMock.mockResolvedValueOnce(ok({ id: 'note-9' }))
      const ts = new Date('2026-05-18T10:00:00Z')

      const result = await createNoteForContacts('tok', {
        contactIds: ['c1', 'c2'],
        body: '<p>hi</p>',
        timestamp: ts,
      })

      expect(result).toEqual({ id: 'note-9' })

      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toContain('/crm/v3/objects/notes')
      expect((init as RequestInit).method).toBe('POST')

      const body = JSON.parse((init as RequestInit).body as string)
      expect(body.properties.hs_note_body).toBe('<p>hi</p>')
      expect(body.properties.hs_timestamp).toBe(ts.getTime())
      expect(body.associations).toHaveLength(2)
      expect(body.associations[0]).toEqual({
        to: { id: 'c1' },
        types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 202 }],
      })
    })

    it('defaults timestamp to now when omitted', async () => {
      fetchMock.mockResolvedValueOnce(ok({ id: 'n' }))
      const before = Date.now()

      await createNoteForContacts('tok', { contactIds: ['c1'], body: 'x' })

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.properties.hs_timestamp).toBeGreaterThanOrEqual(before)
    })
  })
})
