import { prisma } from '@/lib/prisma'
import { startNextBatch } from './campaign-service'
import { generateCallSummary } from './summary-service'
import { executeWorkflows, callStatusToEvent } from './workflow-engine'
import { pushCallEngagement } from './hubspot-service'

// ---------------------------------------------------------------------------
// Shared helper: apply a call outcome to Call + CampaignContact + Campaign stats
// ---------------------------------------------------------------------------

export async function applyCallOutcome(params: {
  callId: string
  campaignId: string | null
  contactId: string
  newStatus: 'IN_PROGRESS' | 'COMPLETED' | 'FAILED' | 'NO_ANSWER'
  duration?: number | null
  cost?: number | null
  transcript?: string | null
  summary?: string | null
  endedAt?: Date | null
  answeredAt?: Date | null
  errorMessage?: string | null
  recordingAvailable?: boolean
}) {
  const {
    callId, campaignId, contactId, newStatus,
    duration, cost, transcript, summary, endedAt, answeredAt, errorMessage, recordingAvailable,
  } = params

  // Idempotency guard — prevents double-incrementing campaign stats when
  // both webhook and polling fire for the same call
  const terminalStatuses = ['COMPLETED', 'FAILED', 'NO_ANSWER'] as const
  if ((terminalStatuses as readonly string[]).includes(newStatus)) {
    const existing = await prisma.call.findUnique({
      where: { id: callId },
      select: { status: true },
    })
    if (existing && (terminalStatuses as readonly string[]).includes(existing.status)) {
      return
    }
  }

  // Update the Call record
  await prisma.call.update({
    where: { id: callId },
    data: {
      status: newStatus,
      ...(duration != null ? { duration } : {}),
      ...(cost != null ? { cost } : {}),
      ...(transcript != null ? { transcript } : {}),
      ...(summary != null ? { summary } : {}),
      ...(endedAt != null ? { endedAt } : {}),
      ...(answeredAt != null ? { answeredAt } : {}),
      ...(errorMessage != null ? { errorMessage } : {}),
      ...(recordingAvailable === true ? { recordingAvailable: true } : {}),
    },
  })

  if (!campaignId) return

  // Update CampaignContact status (skip for IN_PROGRESS — contact stays CALLING)
  if (newStatus !== 'IN_PROGRESS') {
    await prisma.campaignContact.updateMany({
      where: { campaignId, contactId },
      data: { status: newStatus },
    })
  }

  // Update campaign aggregate stats (only for terminal statuses)
  if (newStatus === 'COMPLETED' || newStatus === 'FAILED' || newStatus === 'NO_ANSWER') {
    const isSuccess = newStatus === 'COMPLETED'
    await prisma.campaign.update({
      where: { id: campaignId },
      data: {
        completedCalls: { increment: 1 },
        ...(isSuccess
          ? { successfulCalls: { increment: 1 } }
          : { failedCalls: { increment: 1 } }),
        ...(cost != null ? { totalCost: { increment: cost } } : {}),
        ...(duration != null ? { totalDuration: { increment: duration } } : {}),
      },
    })
  }
}

// ---------------------------------------------------------------------------
// Webhook event processor (for providers that push events)
// ---------------------------------------------------------------------------

export async function processCallEvent(event: {
  type: string
  callId: string
  data?: Record<string, unknown>
}) {
  const { type, callId, data } = event

  const call = await prisma.call.findFirst({
    where: {
      OR: [
        { ultravoxCallId: callId },
        { providerCallId: callId },
      ],
    },
  })

  if (!call) {
    return { received: true }
  }

  switch (type) {
    case 'call.started':
    case 'call_started': {
      await applyCallOutcome({
        callId: call.id,
        campaignId: call.campaignId,
        contactId: call.contactId,
        newStatus: 'IN_PROGRESS',
        answeredAt: new Date(),
      })
      break
    }

    case 'call.ended':
    case 'call_ended': {
      const endReason = (data?.endReason as string) ?? ''
      const isSuccess = /normal|completed/i.test(endReason)

      const duration =
        typeof data?.duration === 'number'
          ? data.duration
          : typeof data?.durationSeconds === 'number'
            ? data.durationSeconds
            : null

      const isNoAnswer = !isSuccess && (
        (duration != null && duration < 15) ||
        /no.?answer|busy|rejected|timeout|not.?answered/i.test(endReason)
      )

      const cost =
        typeof data?.costCents === 'number'
          ? data.costCents / 100
          : typeof data?.cost === 'number'
            ? data.cost
            : null

      const transcript = (data?.transcript as string) ?? null
      const summary = (data?.summary as string) ?? null
      const callStatus = isSuccess ? 'COMPLETED' : isNoAnswer ? 'NO_ANSWER' : 'FAILED'
      const hasAudio = data?.has_audio === true

      await applyCallOutcome({
        callId: call.id,
        campaignId: call.campaignId,
        contactId: call.contactId,
        newStatus: callStatus,
        duration,
        cost,
        transcript,
        summary,
        endedAt: new Date(),
        recordingAvailable: hasAudio,
      })

      if (callStatus === 'COMPLETED' && transcript && !summary) {
        generateCallSummary(call.id).catch((err) =>
          console.error('Summary generation failed for call', call.id, err)
        )
      }

      // Fire workflow engine
      await fireCallWorkflows(call, callStatus, { duration, cost, transcript })

      // Push outcome to HubSpot (best-effort, no-op if not connected or no match)
      if (callStatus === 'COMPLETED' || callStatus === 'FAILED' || callStatus === 'NO_ANSWER') {
        pushCallEngagement(call.id).catch((err) =>
          console.error('HubSpot push failed for call', call.id, err)
        )
      }

      if (call.campaignId) {
        await checkAndFireCampaignWorkflow(call.campaignId)
      }
      break
    }

    case 'call.failed':
    case 'call_failed': {
      const errorMessage =
        (data?.error as string) ?? (data?.errorMessage as string) ?? 'Unknown error'

      const isNoAnswer = /no.?answer|busy|unavailable|timeout|rejected/i.test(errorMessage)
      const callStatus = isNoAnswer ? 'NO_ANSWER' : 'FAILED'

      await applyCallOutcome({
        callId: call.id,
        campaignId: call.campaignId,
        contactId: call.contactId,
        newStatus: callStatus,
        endedAt: new Date(),
        errorMessage,
      })

      // Fire workflow engine
      await fireCallWorkflows(call, callStatus, {})

      pushCallEngagement(call.id).catch((err) =>
        console.error('HubSpot push failed for call', call.id, err)
      )

      if (call.campaignId) {
        await checkAndFireCampaignWorkflow(call.campaignId)
      }
      break
    }
  }

  return { received: true }
}

// ---------------------------------------------------------------------------
// Workflow integration helpers
// ---------------------------------------------------------------------------

async function fireCallWorkflows(
  call: { id: string; agentId: string | null; contactId: string; campaignId: string | null },
  status: string,
  extra: { duration?: number | null; cost?: number | null; transcript?: string | null },
) {
  const event = callStatusToEvent(status)
  if (!event) return

  const agent = call.agentId
    ? await prisma.agent.findUnique({ where: { id: call.agentId }, select: { name: true, userId: true } })
    : null
  if (!agent?.userId) return

  const contact = await prisma.contact.findUnique({
    where: { id: call.contactId },
    select: { name: true, phoneNumber: true },
  })
  const campaign = call.campaignId
    ? await prisma.campaign.findUnique({ where: { id: call.campaignId }, select: { name: true } })
    : null

  executeWorkflows(agent.userId, event, {
    callId: call.id,
    status,
    duration: extra.duration ?? undefined,
    cost: extra.cost ?? undefined,
    transcript: extra.transcript ?? undefined,
    contactId: call.contactId,
    contactName: contact?.name ?? undefined,
    contactPhone: contact?.phoneNumber ?? undefined,
    agentId: call.agentId ?? undefined,
    agentName: agent.name ?? undefined,
    campaignId: call.campaignId ?? undefined,
    campaignName: campaign?.name ?? undefined,
  }).catch((err) => console.error('Workflow execution failed:', err))
}

async function checkAndFireCampaignWorkflow(campaignId: string) {
  const result = await checkCampaignCompletion(campaignId)

  if (result === 'completed') {
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      select: {
        name: true, userId: true, completedCalls: true, successfulCalls: true,
        agent: { select: { id: true, name: true } },
        _count: { select: { contacts: true } },
      },
    })
    if (campaign) {
      executeWorkflows(campaign.userId, 'campaign.completed', {
        campaignId,
        campaignName: campaign.name,
        agentId: campaign.agent?.id,
        agentName: campaign.agent?.name,
        totalContacts: campaign._count.contacts,
        completedCalls: campaign.completedCalls,
        successfulCalls: campaign.successfulCalls,
      }).catch((err) => console.error('Campaign workflow failed:', err))
    }
  }
}

// ---------------------------------------------------------------------------
// Campaign completion / batch continuation logic
// ---------------------------------------------------------------------------

export async function checkCampaignCompletion(
  campaignId: string
): Promise<'waiting' | 'continued' | 'paused' | 'completed'> {
  // 1. Any contacts still being called? → wait
  const callingContacts = await prisma.campaignContact.count({
    where: { campaignId, status: 'CALLING' },
  })

  if (callingContacts > 0) {
    return 'waiting'
  }

  // 2. Any PENDING contacts left? → start next batch
  const pendingContacts = await prisma.campaignContact.count({
    where: { campaignId, status: 'PENDING' },
  })

  if (pendingContacts > 0) {
    await startNextBatch(campaignId)
    return 'continued'
  }

  // 3. Any retryable NO_ANSWER contacts?
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { maxRetries: true },
  })

  if (!campaign) return 'completed'

  const retryable = await prisma.campaignContact.count({
    where: {
      campaignId,
      status: 'NO_ANSWER',
      attempts: { lt: campaign.maxRetries },
    },
  })

  if (retryable > 0) {
    await prisma.campaign.update({
      where: { id: campaignId },
      data: { status: 'PAUSED' },
    })
    return 'paused'
  }

  // 4. All done
  await prisma.campaign.update({
    where: { id: campaignId },
    data: { status: 'COMPLETED', completedAt: new Date() },
  })
  return 'completed'
}
