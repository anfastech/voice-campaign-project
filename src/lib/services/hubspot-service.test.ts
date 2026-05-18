import { describe, it, expect, beforeEach, vi } from 'vitest'

// Mock the prisma client before importing the service
vi.mock('@/lib/prisma', () => ({
  prisma: {
    call: { findUnique: vi.fn() },
    contact: { update: vi.fn() },
    hubspotIntegration: { findUnique: vi.fn() },
  },
}))

// Mock the HubSpot REST client
vi.mock('@/lib/integrations/hubspot', () => ({
  searchContactByPhone: vi.fn(),
  createNoteForContacts: vi.fn(),
  // Re-export real values needed by the imported module
  iterateContacts: vi.fn(),
  getTokenInfo: vi.fn(),
  HubspotApiError: class HubspotApiError extends Error {
    constructor(public status: number, message: string) {
      super(message)
      this.name = 'HubspotApiError'
    }
  },
}))

import { prisma } from '@/lib/prisma'
import {
  searchContactByPhone,
  createNoteForContacts,
} from '@/lib/integrations/hubspot'
import {
  pushCallEngagement,
  renderNoteBody,
  maskToken,
} from './hubspot-service'

const mockedPrisma = prisma as unknown as {
  call: { findUnique: ReturnType<typeof vi.fn> }
  contact: { update: ReturnType<typeof vi.fn> }
  hubspotIntegration: { findUnique: ReturnType<typeof vi.fn> }
}

const ENV_TOKEN = 'pat-na2-env-test-token'

beforeEach(() => {
  process.env.HUBSPOT_ACCESS_TOKEN = ENV_TOKEN
  vi.mocked(searchContactByPhone).mockReset()
  vi.mocked(createNoteForContacts).mockReset()
  mockedPrisma.call.findUnique.mockReset()
  mockedPrisma.contact.update.mockReset()
  mockedPrisma.hubspotIntegration.findUnique.mockReset()
})

// ---------------------------------------------------------------------------
// renderNoteBody — pure helper
// ---------------------------------------------------------------------------

describe('renderNoteBody', () => {
  const base = {
    callStatus: 'COMPLETED',
    duration: 65,
    cost: 0.123,
    summary: 'Spoke with prospect.',
    transcript: 'A: hello\nB: hi',
    agentName: 'Sales Bot',
    campaignName: 'Q2 Outreach',
    startedAt: new Date('2026-05-18T12:00:00Z'),
  }

  it('includes call status, agent, campaign, duration, cost, started', () => {
    const html = renderNoteBody(base)

    expect(html).toContain('Voice AI call — COMPLETED')
    expect(html).toContain('Agent: Sales Bot')
    expect(html).toContain('Campaign: Q2 Outreach')
    expect(html).toContain('Duration: 1m 5s')
    expect(html).toContain('Cost: $0.123')
    expect(html).toContain('Started: 2026-05-18T12:00:00.000Z')
  })

  it('renders summary and transcript when present', () => {
    const html = renderNoteBody(base)

    expect(html).toContain('<strong>Summary</strong>')
    expect(html).toContain('Spoke with prospect.')
    expect(html).toContain('<strong>Transcript</strong>')
    expect(html).toContain('A: hello')
  })

  it('omits summary block when summary is null', () => {
    const html = renderNoteBody({ ...base, summary: null })

    expect(html).not.toContain('<strong>Summary</strong>')
  })

  it('omits transcript block when transcript is null', () => {
    const html = renderNoteBody({ ...base, transcript: null })

    expect(html).not.toContain('<strong>Transcript</strong>')
  })

  it('truncates transcripts longer than 4000 chars with marker', () => {
    const long = 'x'.repeat(5000)
    const html = renderNoteBody({ ...base, transcript: long })

    expect(html).toContain('…[truncated]')
    expect(html.length).toBeLessThan(long.length + 500)
  })

  it('escapes HTML special chars in agent, campaign, summary, transcript', () => {
    const html = renderNoteBody({
      ...base,
      agentName: '<script>alert(1)</script>',
      campaignName: 'Q2 & "Promo"',
      summary: '5 < 6 & 7 > 3',
      transcript: '<b>nope</b>',
    })

    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('Q2 &amp; &quot;Promo&quot;')
    expect(html).toContain('5 &lt; 6 &amp; 7 &gt; 3')
    expect(html).toContain('&lt;b&gt;nope&lt;/b&gt;')
  })

  it('formats sub-minute durations as Xs only', () => {
    const html = renderNoteBody({ ...base, duration: 45 })

    expect(html).toContain('Duration: 45s')
    expect(html).not.toContain('Duration: 0m 45s')
  })

  it('skips duration/cost lines when both are null', () => {
    const html = renderNoteBody({ ...base, duration: null, cost: null })

    expect(html).not.toContain('Duration:')
    expect(html).not.toContain('Cost:')
  })
})

// ---------------------------------------------------------------------------
// maskToken — pure helper
// ---------------------------------------------------------------------------

describe('maskToken', () => {
  it('masks middle, keeps first 4 and last 4 chars', () => {
    const masked = maskToken('pat-na1-abcdef-1234-5678-9999-aabbccddeeff')
    expect(masked.startsWith('pat-')).toBe(true)
    expect(masked.endsWith('eeff')).toBe(true)
    expect(masked).toContain('•')
  })

  it('fully masks very short tokens', () => {
    const masked = maskToken('abc')
    expect(masked).toBe('•••')
  })
})

// ---------------------------------------------------------------------------
// pushCallEngagement — routing logic
// ---------------------------------------------------------------------------

describe('pushCallEngagement', () => {
  const makeCall = (overrides: Partial<{
    contact: {
      id: string
      name: string | null
      phoneNumber: string
      hubspotContactId: string | null
      hubspotClientId: string | null
    }
    agent: { name: string }
    campaign: { name: string } | null
    status: string
    duration: number | null
    cost: number | null
    transcript: string | null
    summary: string | null
    startedAt: Date
    endedAt: Date | null
  }> = {}) => ({
    id: 'call-1',
    status: 'COMPLETED',
    duration: 60,
    cost: 0.05,
    transcript: 'transcript',
    summary: 'summary',
    startedAt: new Date('2026-05-18T10:00:00Z'),
    endedAt: new Date('2026-05-18T10:01:00Z'),
    contact: {
      id: 'contact-1',
      name: 'Jane',
      phoneNumber: '+15550001',
      hubspotContactId: 'hs-123',
      hubspotClientId: 'client-A',
    },
    agent: { name: 'Bot' },
    campaign: { name: 'Camp' },
    ...overrides,
  })

  it('returns call_not_found when the call does not exist', async () => {
    mockedPrisma.call.findUnique.mockResolvedValue(null)

    const result = await pushCallEngagement('missing')

    expect(result).toEqual({ pushed: false, reason: 'call_not_found' })
    expect(mockedPrisma.hubspotIntegration.findUnique).not.toHaveBeenCalled()
  })

  it('skips when contact has no hubspotClientId (not from HubSpot)', async () => {
    mockedPrisma.call.findUnique.mockResolvedValue(
      makeCall({ contact: { id: 'c', name: null, phoneNumber: '+1', hubspotContactId: null, hubspotClientId: null } }),
    )

    const result = await pushCallEngagement('call-1')

    expect(result).toEqual({ pushed: false, reason: 'contact_not_from_hubspot' })
    expect(mockedPrisma.hubspotIntegration.findUnique).not.toHaveBeenCalled()
  })

  it('skips when client has no integration', async () => {
    mockedPrisma.call.findUnique.mockResolvedValue(makeCall())
    mockedPrisma.hubspotIntegration.findUnique.mockResolvedValue(null)

    const result = await pushCallEngagement('call-1')

    expect(result).toEqual({ pushed: false, reason: 'client_not_connected' })
    expect(mockedPrisma.hubspotIntegration.findUnique).toHaveBeenCalledWith({
      where: { clientId: 'client-A' },
    })
  })

  it('skips when integration exists but isConnected is false', async () => {
    mockedPrisma.call.findUnique.mockResolvedValue(makeCall())
    mockedPrisma.hubspotIntegration.findUnique.mockResolvedValue({
      accessToken: 't',
      isConnected: false,
    })

    const result = await pushCallEngagement('call-1')

    expect(result).toEqual({ pushed: false, reason: 'client_not_connected' })
  })

  it('creates a note using the stored hubspotContactId (happy path)', async () => {
    mockedPrisma.call.findUnique.mockResolvedValue(makeCall())
    mockedPrisma.hubspotIntegration.findUnique.mockResolvedValue({
      accessToken: ENV_TOKEN,
      isConnected: true,
    })
    vi.mocked(createNoteForContacts).mockResolvedValue({ id: 'note-99' })

    const result = await pushCallEngagement('call-1')

    expect(result).toEqual({ pushed: true, noteId: 'note-99' })
    expect(searchContactByPhone).not.toHaveBeenCalled()
    expect(createNoteForContacts).toHaveBeenCalledWith(ENV_TOKEN, expect.objectContaining({
      contactIds: ['hs-123'],
      body: expect.stringContaining('Voice AI call — COMPLETED'),
      timestamp: new Date('2026-05-18T10:01:00Z'),
    }))
  })

  it('falls back to phone search and caches the id when hubspotContactId is missing', async () => {
    mockedPrisma.call.findUnique.mockResolvedValue(
      makeCall({
        contact: {
          id: 'contact-1',
          name: 'Jane',
          phoneNumber: '+15550001',
          hubspotContactId: null,
          hubspotClientId: 'client-A',
        },
      }),
    )
    mockedPrisma.hubspotIntegration.findUnique.mockResolvedValue({
      accessToken: ENV_TOKEN,
      isConnected: true,
    })
    vi.mocked(searchContactByPhone).mockResolvedValue([
      { id: 'hs-from-search', properties: {} },
    ])
    vi.mocked(createNoteForContacts).mockResolvedValue({ id: 'note-1' })

    const result = await pushCallEngagement('call-1')

    expect(result).toEqual({ pushed: true, noteId: 'note-1' })
    expect(searchContactByPhone).toHaveBeenCalledWith(ENV_TOKEN, '+15550001')
    expect(mockedPrisma.contact.update).toHaveBeenCalledWith({
      where: { id: 'contact-1' },
      data: { hubspotContactId: 'hs-from-search' },
    })
    expect(createNoteForContacts).toHaveBeenCalledWith(
      ENV_TOKEN,
      expect.objectContaining({ contactIds: ['hs-from-search'] }),
    )
  })

  it('returns no_hubspot_contact when phone search comes back empty', async () => {
    mockedPrisma.call.findUnique.mockResolvedValue(
      makeCall({
        contact: {
          id: 'contact-1',
          name: null,
          phoneNumber: '+15550001',
          hubspotContactId: null,
          hubspotClientId: 'client-A',
        },
      }),
    )
    mockedPrisma.hubspotIntegration.findUnique.mockResolvedValue({
      accessToken: ENV_TOKEN,
      isConnected: true,
    })
    vi.mocked(searchContactByPhone).mockResolvedValue([])

    const result = await pushCallEngagement('call-1')

    expect(result).toEqual({ pushed: false, reason: 'no_hubspot_contact' })
    expect(createNoteForContacts).not.toHaveBeenCalled()
    expect(mockedPrisma.contact.update).not.toHaveBeenCalled()
  })

  it('does not throw when phone search itself errors (swallowed)', async () => {
    mockedPrisma.call.findUnique.mockResolvedValue(
      makeCall({
        contact: {
          id: 'contact-1',
          name: null,
          phoneNumber: '+15550001',
          hubspotContactId: null,
          hubspotClientId: 'client-A',
        },
      }),
    )
    mockedPrisma.hubspotIntegration.findUnique.mockResolvedValue({
      accessToken: ENV_TOKEN,
      isConnected: true,
    })
    vi.mocked(searchContactByPhone).mockRejectedValue(new Error('HubSpot 500'))
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const result = await pushCallEngagement('call-1')

    expect(result).toEqual({ pushed: false, reason: 'no_hubspot_contact' })
    errSpy.mockRestore()
  })

  it('returns failure reason when note creation throws', async () => {
    mockedPrisma.call.findUnique.mockResolvedValue(makeCall())
    mockedPrisma.hubspotIntegration.findUnique.mockResolvedValue({
      accessToken: ENV_TOKEN,
      isConnected: true,
    })
    vi.mocked(createNoteForContacts).mockRejectedValue(new Error('Rate limited'))
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const result = await pushCallEngagement('call-1')

    expect(result).toEqual({ pushed: false, reason: 'Rate limited' })
    errSpy.mockRestore()
  })

  it('uses the env token for every client (single-tenant mode)', async () => {
    // Client A
    mockedPrisma.call.findUnique.mockResolvedValueOnce(
      makeCall({
        contact: {
          id: 'c1', name: 'a', phoneNumber: '+1', hubspotContactId: 'hs-A',
          hubspotClientId: 'client-A',
        },
      }),
    )
    mockedPrisma.hubspotIntegration.findUnique.mockResolvedValueOnce({
      accessToken: 'env-managed', isConnected: true,
    })
    vi.mocked(createNoteForContacts).mockResolvedValueOnce({ id: 'note-A' })

    await pushCallEngagement('call-A')

    expect(createNoteForContacts).toHaveBeenLastCalledWith(ENV_TOKEN, expect.anything())

    // Client B
    mockedPrisma.call.findUnique.mockResolvedValueOnce(
      makeCall({
        contact: {
          id: 'c2', name: 'b', phoneNumber: '+2', hubspotContactId: 'hs-B',
          hubspotClientId: 'client-B',
        },
      }),
    )
    mockedPrisma.hubspotIntegration.findUnique.mockResolvedValueOnce({
      accessToken: 'env-managed', isConnected: true,
    })
    vi.mocked(createNoteForContacts).mockResolvedValueOnce({ id: 'note-B' })

    await pushCallEngagement('call-B')

    expect(mockedPrisma.hubspotIntegration.findUnique).toHaveBeenLastCalledWith({
      where: { clientId: 'client-B' },
    })
    expect(createNoteForContacts).toHaveBeenLastCalledWith(ENV_TOKEN, expect.anything())
  })

  it('skips when HUBSPOT_ACCESS_TOKEN env is not set', async () => {
    delete process.env.HUBSPOT_ACCESS_TOKEN
    const result = await pushCallEngagement('call-1')
    expect(result).toEqual({ pushed: false, reason: 'hubspot_not_configured' })
  })
})
