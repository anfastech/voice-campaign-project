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
// Connection management
// ---------------------------------------------------------------------------

export async function getIntegration(userId: string) {
  const integration = await prisma.hubspotIntegration.findUnique({
    where: { userId },
  })
  if (!integration) return null
  return {
    id: integration.id,
    isConnected: integration.isConnected,
    portalId: integration.portalId,
    hubDomain: integration.hubDomain,
    scopes: integration.scopes,
    connectedAt: integration.connectedAt,
    lastSyncedAt: integration.lastSyncedAt,
    tokenMasked: maskToken(integration.accessToken),
  }
}

export async function connect(userId: string, accessToken: string) {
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
    where: { userId },
    create: {
      userId,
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

  return getIntegration(userId)
}

export async function disconnect(userId: string) {
  await prisma.hubspotIntegration.deleteMany({ where: { userId } })
}

// ---------------------------------------------------------------------------
// Contact import
// ---------------------------------------------------------------------------

export async function importContacts(
  userId: string,
  opts: { maxRecords?: number } = {},
): Promise<{ imported: number; updated: number; skipped: number; total: number; groupId?: string }> {
  const integration = await prisma.hubspotIntegration.findUnique({
    where: { userId },
  })
  if (!integration?.isConnected) {
    throw new Error('HubSpot is not connected')
  }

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

    const name = [c.properties.firstname, c.properties.lastname]
      .filter(Boolean)
      .join(' ')
      .trim() || null

    const result = await prisma.contact.upsert({
      where: { userId_phoneNumber: { userId, phoneNumber: phone } },
      create: {
        userId,
        phoneNumber: phone,
        name: name ?? undefined,
        email: c.properties.email ?? undefined,
        hubspotContactId: c.id,
        tags: ['hubspot'],
      },
      update: {
        // Only patch fields HubSpot is authoritative for; keep existing tags
        name: name ?? undefined,
        email: c.properties.email ?? undefined,
        hubspotContactId: c.id,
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

  // Group all imported contacts for easy targeting in campaigns
  let groupId: string | undefined
  if (importedIds.length > 0) {
    const group = await prisma.contactGroup.upsert({
      where: { userId_name: { userId, name: 'HubSpot' } },
      create: {
        userId,
        name: 'HubSpot',
        description: 'Contacts imported from HubSpot',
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
    where: { userId },
    data: { lastSyncedAt: new Date() },
  })

  return { imported, updated, skipped, total, groupId }
}

// ---------------------------------------------------------------------------
// Push call outcome back to HubSpot as a Note engagement
// ---------------------------------------------------------------------------

/**
 * Best-effort push of a completed call's outcome to HubSpot. Resolves to
 * `{ pushed: false, reason }` instead of throwing for expected misses
 * (no integration, no HubSpot contact match, etc.).
 */
export async function pushCallEngagement(callId: string): Promise<
  { pushed: true; noteId: string } | { pushed: false; reason: string }
> {
  const call = await prisma.call.findUnique({
    where: { id: callId },
    include: {
      contact: { select: { id: true, name: true, phoneNumber: true, hubspotContactId: true } },
      agent: { select: { name: true, userId: true } },
      campaign: { select: { name: true } },
    },
  })
  if (!call) return { pushed: false, reason: 'call_not_found' }
  if (!call.agent?.userId) return { pushed: false, reason: 'no_owner' }

  const integration = await prisma.hubspotIntegration.findUnique({
    where: { userId: call.agent.userId },
  })
  if (!integration?.isConnected) return { pushed: false, reason: 'not_connected' }

  // Resolve the HubSpot contact id: stored on Contact, else search by phone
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

function maskToken(token: string): string {
  if (token.length <= 6) return '•'.repeat(token.length)
  return `${token.slice(0, 4)}${'•'.repeat(Math.max(0, token.length - 8))}${token.slice(-4)}`
}

function renderNoteBody(input: {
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
    const trimmed = input.transcript.length > 4000
      ? input.transcript.slice(0, 4000) + '\n…[truncated]'
      : input.transcript
    lines.push(
      `<p><strong>Transcript</strong></p><pre>${escapeHtml(trimmed)}</pre>`,
    )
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
