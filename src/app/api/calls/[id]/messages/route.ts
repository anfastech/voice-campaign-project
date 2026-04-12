import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAuth } from '@/lib/auth-utils'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user
    const { id } = await params

    const call = await prisma.call.findUnique({
      where: { id },
      select: { providerCallId: true, ultravoxCallId: true },
    })

    if (!call || (!call.providerCallId && !call.ultravoxCallId)) {
      return NextResponse.json({ error: 'Call not found' }, { status: 404 })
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
        // Skip internal system messages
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
    console.error('Messages fetch error:', error)
    return NextResponse.json({ error: 'Failed to fetch messages' }, { status: 500 })
  }
}
