import { prisma } from '@/lib/prisma'
import {
  getTokenInfo,
  iterateContacts,
  createNoteForContacts,
  searchContactByPhone,
  HubspotApiError,
  type HubspotContact,
} from '@/lib/integrations/hubspot'

// ---------------------------------------------------------------------------
// Authorization helper — admin owns clients; verify before mutating.
// ---------------------------------------------------------------------------

async function assertAdminOwnsClient(adminUserId: string, clientId: string) {
  const client = await prisma.client.findFirst({
    where: { id: clientId, userId: adminUserId },
    select: { id: true },
  })
  if (!client) throw new Error('Client not found')
}

// ---------------------------------------------------------------------------
// Connection management (per client)
// ---------------------------------------------------------------------------

export interface HubspotStatus {
  id: string
  clientId: string
  isConnected: boolean
  portalId: string | null
  hubDomain: string | null
  scopes: string[]
  connectedAt: Date
  lastSyncedAt: Date | null
  tokenMasked: string
}

export async function getIntegration(clientId: string): Promise<HubspotStatus | null> {
  const integration = await prisma.hubspotIntegration.findUnique({
    where: { clientId },
  })
  if (!integration) return null
  return {
    id: integration.id,
    clientId: integration.clientId,
    isConnected: integration.isConnected,
    portalId: integration.portalId,
    hubDomain: integration.hubDomain,
    scopes: integration.scopes,
    connectedAt: integration.connectedAt,
    lastSyncedAt: integration.lastSyncedAt,
    tokenMasked: maskToken(integration.accessToken),
  }
}

export async function connect(adminUserId: string, clientId: string, accessToken: string) {
  await assertAdminOwnsClient(adminUserId, clientId)

  const token = accessToken.trim()
  if (!token) throw new Error('Access token is required')

  let info
  try {
    info = await getTokenInfo(token)
  } catch (err) {
    if (err instanceof HubspotApiError) {
      throw new Error(`Invalid HubSpot token: ${err.message}`)
    }
    throw err
  }

  await prisma.hubspotIntegration.upsert({
    where: { clientId },
    create: {
      clientId,
      accessToken: token,
      portalId: String(info.hubId),
      hubDomain: info.hubDomain,
      scopes: info.scopes ?? [],
      isConnected: true,
    },
    update: {
      accessToken: token,
      portalId: String(info.hubId),
      hubDomain: info.hubDomain,
      scopes: info.scopes ?? [],
      isConnected: true,
      connectedAt: new Date(),
    },
  })

  return getIntegration(clientId)
}

export async function disconnect(adminUserId: string, clientId: string) {
  await assertAdminOwnsClient(adminUserId, clientId)
  await prisma.hubspotIntegration.deleteMany({ where: { clientId } })
}

/**
 * List every client owned by the admin with its HubSpot status (+contact count).
 * Powers the single admin page that shows all clients in one view.
 */
export async function listClientsWithStatus(adminUserId: string) {
  const clients = await prisma.client.findMany({
    where: { userId: adminUserId },
    select: {
      id: true,
      name: true,
      companyName: true,
      email: true,
      isActive: true,
      hubspotIntegration: {
        select: {
          isConnected: true,
          portalId: true,
          hubDomain: true,
          lastSyncedAt: true,
          connectedAt: true,
          accessToken: true,
          scopes: true,
        },
      },
    },
    orderBy: { name: 'asc' },
  })

  // Contact counts per client in one round-trip
  const counts = await prisma.contact.groupBy({
    by: ['hubspotClientId'],
    where: { hubspotClientId: { in: clients.map((c) => c.id) } },
    _count: { _all: true },
  })
  const countByClient = new Map<string, number>()
  for (const row of counts) {
    if (row.hubspotClientId) countByClient.set(row.hubspotClientId, row._count._all)
  }

  return clients.map((c) => ({
    id: c.id,
    name: c.name,
    companyName: c.companyName,
    email: c.email,
    isActive: c.isActive,
    hubspot: c.hubspotIntegration
      ? {
          isConnected: c.hubspotIntegration.isConnected,
          portalId: c.hubspotIntegration.portalId,
          hubDomain: c.hubspotIntegration.hubDomain,
          lastSyncedAt: c.hubspotIntegration.lastSyncedAt,
          connectedAt: c.hubspotIntegration.connectedAt,
          scopes: c.hubspotIntegration.scopes,
          tokenMasked: maskToken(c.hubspotIntegration.accessToken),
        }
      : null,
    contactCount: countByClient.get(c.id) ?? 0,
  }))
}

// ---------------------------------------------------------------------------
// Contact import (per client)
// ---------------------------------------------------------------------------

export async function importContacts(
  adminUserId: string,
  clientId: string,
  opts: { maxRecords?: number } = {},
): Promise<{ imported: number; updated: number; skipped: number; total: number; groupId?: string }> {
  await assertAdminOwnsClient(adminUserId, clientId)

  const integration = await prisma.hubspotIntegration.findUnique({
    where: { clientId },
  })
  if (!integration?.isConnected) {
    throw new Error('HubSpot is not connected for this client')
  }

  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: { name: true },
  })

  let imported = 0
  let updated = 0
  let skipped = 0
  let total = 0
  const importedIds: string[] = []

  for await (const c of iterateContacts(integration.accessToken, opts)) {
    total += 1
    const phone = pickPhone(c)
    if (!phone) {
      skipped += 1
      continue
    }

    const name =
      [c.properties.firstname, c.properties.lastname]
        .filter(Boolean)
        .join(' ')
        .trim() || null

    const result = await prisma.contact.upsert({
      where: { userId_phoneNumber: { userId: adminUserId, phoneNumber: phone } },
      create: {
        userId: adminUserId,
        phoneNumber: phone,
        name: name ?? undefined,
        email: c.properties.email ?? undefined,
        hubspotContactId: c.id,
        hubspotClientId: clientId,
        tags: ['hubspot'],
      },
      update: {
        name: name ?? undefined,
        email: c.properties.email ?? undefined,
        hubspotContactId: c.id,
        hubspotClientId: clientId,
      },
      select: { id: true, createdAt: true, updatedAt: true },
    })

    if (result.createdAt.getTime() === result.updatedAt.getTime()) {
      imported += 1
    } else {
      updated += 1
    }
    importedIds.push(result.id)
  }

  // Per-client group so the admin can target this client's HubSpot contacts in campaigns
  let groupId: string | undefined
  if (importedIds.length > 0) {
    const groupName = client?.name ? `HubSpot · ${client.name}` : `HubSpot · ${clientId}`
    const group = await prisma.contactGroup.upsert({
      where: { userId_name: { userId: adminUserId, name: groupName } },
      create: {
        userId: adminUserId,
        name: groupName,
        description: `Imported from HubSpot for client ${client?.name ?? clientId}`,
      },
      update: {},
    })
    groupId = group.id
    await prisma.contactGroupMember.createMany({
      data: importedIds.map((contactId) => ({ contactId, groupId: group.id })),
      skipDuplicates: true,
    })
  }

  await prisma.hubspotIntegration.update({
    where: { clientId },
    data: { lastSyncedAt: new Date() },
  })

  return { imported, updated, skipped, total, groupId }
}

// ---------------------------------------------------------------------------
// Push call outcome back to the right client's HubSpot.
// ---------------------------------------------------------------------------

/**
 * Best-effort push. Resolves to `{ pushed: false, reason }` instead of throwing
 * for expected misses (contact not from any client's HubSpot, not connected, etc.).
 */
export async function pushCallEngagement(callId: string): Promise<
  { pushed: true; noteId: string } | { pushed: false; reason: string }
> {
  const call = await prisma.call.findUnique({
    where: { id: callId },
    include: {
      contact: {
        select: {
          id: true,
          name: true,
          phoneNumber: true,
          hubspotContactId: true,
          hubspotClientId: true,
        },
      },
      agent: { select: { name: true } },
      campaign: { select: { name: true } },
    },
  })
  if (!call) return { pushed: false, reason: 'call_not_found' }
  if (!call.contact.hubspotClientId) {
    return { pushed: false, reason: 'contact_not_from_hubspot' }
  }

  const integration = await prisma.hubspotIntegration.findUnique({
    where: { clientId: call.contact.hubspotClientId },
  })
  if (!integration?.isConnected) {
    return { pushed: false, reason: 'client_not_connected' }
  }

  // Resolve HubSpot contact id: stored on Contact, else search by phone
  let hubspotContactId = call.contact.hubspotContactId ?? null
  if (!hubspotContactId && call.contact.phoneNumber) {
    try {
      const matches = await searchContactByPhone(integration.accessToken, call.contact.phoneNumber)
      hubspotContactId = matches[0]?.id ?? null
      if (hubspotContactId) {
        await prisma.contact.update({
          where: { id: call.contact.id },
          data: { hubspotContactId },
        })
      }
    } catch (err) {
      console.error('HubSpot contact search failed:', err)
    }
  }
  if (!hubspotContactId) return { pushed: false, reason: 'no_hubspot_contact' }

  const body = renderNoteBody({
    callStatus: call.status,
    duration: call.duration,
    cost: call.cost,
    summary: call.summary,
    transcript: call.transcript,
    agentName: call.agent.name,
    campaignName: call.campaign?.name ?? null,
    startedAt: call.startedAt,
  })

  try {
    const note = await createNoteForContacts(integration.accessToken, {
      contactIds: [hubspotContactId],
      body,
      timestamp: call.endedAt ?? call.startedAt,
    })
    return { pushed: true, noteId: note.id }
  } catch (err) {
    console.error('HubSpot note creation failed:', err)
    return {
      pushed: false,
      reason: err instanceof Error ? err.message : 'unknown_error',
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function pickPhone(c: HubspotContact): string | null {
  const raw = c.properties.phone || c.properties.mobilephone
  if (!raw) return null
  return raw.trim()
}

export function maskToken(token: string): string {
  if (token.length <= 6) return '•'.repeat(token.length)
  return `${token.slice(0, 4)}${'•'.repeat(Math.max(0, token.length - 8))}${token.slice(-4)}`
}

export function renderNoteBody(input: {
  callStatus: string
  duration: number | null
  cost: number | null
  summary: string | null
  transcript: string | null
  agentName: string | null
  campaignName: string | null
  startedAt: Date
}): string {
  const lines: string[] = []
  lines.push(`<p><strong>Voice AI call — ${input.callStatus}</strong></p>`)
  const meta: string[] = []
  if (input.agentName) meta.push(`Agent: ${escapeHtml(input.agentName)}`)
  if (input.campaignName) meta.push(`Campaign: ${escapeHtml(input.campaignName)}`)
  if (input.duration != null) meta.push(`Duration: ${formatDuration(input.duration)}`)
  if (input.cost != null) meta.push(`Cost: $${input.cost.toFixed(3)}`)
  meta.push(`Started: ${input.startedAt.toISOString()}`)
  lines.push(`<p>${meta.join(' · ')}</p>`)

  if (input.summary) {
    lines.push(`<p><strong>Summary</strong></p><p>${escapeHtml(input.summary)}</p>`)
  }
  if (input.transcript) {
    const trimmed =
      input.transcript.length > 4000 ? input.transcript.slice(0, 4000) + '\n…[truncated]' : input.transcript
    lines.push(`<p><strong>Transcript</strong></p><pre>${escapeHtml(trimmed)}</pre>`)
  }
  return lines.join('')
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return m > 0 ? `${m}m ${s}s` : `${s}s`
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
