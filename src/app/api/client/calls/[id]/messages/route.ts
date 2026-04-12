import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAuth } from '@/lib/auth-utils'
import { getClientAgentIds } from '@/lib/services/client-service'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user
    if (user.role !== 'client') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    const { id } = await params

    const agentIds = await getClientAgentIds(user.id)
    const call = await prisma.call.findUnique({
      where: { id },
      select: { providerCallId: true, ultravoxCallId: true, agentId: true },
    })

    if (!call || (!call.providerCallId && !call.ultravoxCallId)) {
      return NextResponse.json({ error: 'Call not found' }, { status: 404 })
    }
    if (!agentIds.includes(call.agentId)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const callId = call.ultravoxCallId || call.providerCallId
    const baseUrl = process.env.ULTRAVOX_BASE_URL || 'https://api.ultravox.ai/api'
    const apiKey = process.env.ULTRAVOX_API_KEY || ''

    const res = await fetch(`${baseUrl}/calls/${callId}/messages`, {
      headers: { 'X-API-Key': apiKey },
    })

    if (!res.ok) {
      return NextResponse.json({ error: 'Failed to fetch messages' }, { status: 502 })
    }

    const data = await res.json()
    const messages = (data.results || [])
      .filter((m: any) => {
        if (m.role === 'MESSAGE_ROLE_USER' && /^\(New Call\)/i.test(m.text)) return false
        return true
      })
      .map((m: any) => ({
        role: m.role === 'MESSAGE_ROLE_AGENT' ? 'agent' : 'user',
        text: m.text,
        medium: m.medium === 'MESSAGE_MEDIUM_VOICE' ? 'voice' : 'text',
        startTime: m.timespan?.start ? parseFloat(m.timespan.start) : null,
        endTime: m.timespan?.end ? parseFloat(m.timespan.end) : null,
      }))

    return NextResponse.json({ messages })
  } catch (error) {
    console.error('Client messages fetch error:', error)
    return NextResponse.json({ error: 'Failed to fetch messages' }, { status: 500 })
  }
}
