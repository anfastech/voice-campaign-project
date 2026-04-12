import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAuth } from '@/lib/auth-utils'

const ULTRAVOX_BASE = process.env.ULTRAVOX_BASE_URL || 'https://api.ultravox.ai/api'

async function uvFetch(path: string) {
  const res = await fetch(`${ULTRAVOX_BASE}${path}`, {
    headers: { 'X-API-Key': process.env.ULTRAVOX_API_KEY || '' },
  })
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText)
    return { error: `Ultravox API ${res.status}: ${text}` }
  }
  return res.json()
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user
    const { id } = await params

    const agent = await prisma.agent.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        ultravoxAgentId: true,
        provider: true,
        calls: {
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: {
            id: true,
            status: true,
            duration: true,
            providerCallId: true,
            ultravoxCallId: true,
            errorMessage: true,
            createdAt: true,
            endedAt: true,
          },
        },
      },
    })

    if (!agent) {
      return NextResponse.json({ error: 'Agent not found' }, { status: 404 })
    }

    const diagnosis: Record<string, unknown> = {
      agent: {
        id: agent.id,
        name: agent.name,
        provider: agent.provider,
        ultravoxAgentId: agent.ultravoxAgentId,
      },
      recentCalls: agent.calls,
      webhookUrl: {
        configured: `${(process.env.APP_URL || '').replace(/\/$/, '')}/api/webhooks/ultravox`,
        appUrlEnv: process.env.APP_URL || '(not set)',
      },
    }

    // Fetch Ultravox agent details if synced
    if (agent.ultravoxAgentId) {
      const uvAgent = await uvFetch(`/agents/${agent.ultravoxAgentId}`)
      diagnosis.ultravoxAgent = {
        webhookUrl: uvAgent?.callEndedWebhookUrl,
        status: uvAgent.error ? 'error' : 'found',
        ...(uvAgent.error ? { error: uvAgent.error } : {}),
      }
    }

    // Fetch Ultravox call details for recent calls
    const callDiags = []
    for (const call of agent.calls.slice(0, 3)) {
      const callId = call.ultravoxCallId || call.providerCallId
      if (!callId) continue
      const callDetails = await uvFetch(`/calls/${callId}`)
      callDiags.push({
        callId: call.id,
        providerCallId: callId,
        dbStatus: call.status,
        uvStatus: callDetails.status,
        uvEndReason: callDetails.endReason,
        ...(callDetails.error ? { fetchError: callDetails.error } : {}),
      })
    }
    diagnosis.callDetails = callDiags

    return NextResponse.json(diagnosis)
  } catch (error) {
    console.error('Agent diagnose error:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Diagnosis failed' },
      { status: 500 },
    )
  }
}
