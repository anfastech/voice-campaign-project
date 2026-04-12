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

    // Verify the call belongs to one of the client's agents
    const agentIds = await getClientAgentIds(user.id)
    const call = await prisma.call.findUnique({
      where: { id },
      select: { providerCallId: true, ultravoxCallId: true, recordingUrl: true, agentId: true },
    })

    if (!call || (!call.providerCallId && !call.ultravoxCallId)) {
      return new Response(JSON.stringify({ error: 'Call not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (!agentIds.includes(call.agentId)) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const callId = call.ultravoxCallId || call.providerCallId
    const baseUrl = process.env.ULTRAVOX_BASE_URL || 'https://api.ultravox.ai/api'
    const apiKey = process.env.ULTRAVOX_API_KEY || ''

    let recordingUrl = call.recordingUrl
    if (!recordingUrl) {
      recordingUrl = `${baseUrl}/calls/${callId}/recording`
    }

    const audioResponse = await fetch(recordingUrl, {
      headers: { 'X-API-Key': apiKey },
      redirect: 'follow',
    })
    if (!audioResponse.ok) {
      return new Response(JSON.stringify({ error: 'Failed to fetch recording' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const contentType = audioResponse.headers.get('Content-Type') || 'audio/wav'
    const ext = contentType.includes('wav') ? 'wav' : contentType.includes('mpeg') ? 'mp3' : 'wav'
    const headers = new Headers()
    headers.set('Content-Type', contentType)
    const contentLength = audioResponse.headers.get('Content-Length')
    if (contentLength) headers.set('Content-Length', contentLength)
    headers.set('Accept-Ranges', 'bytes')
    headers.set('Content-Disposition', `inline; filename="recording-${id}.${ext}"`)

    return new Response(audioResponse.body, { headers })
  } catch (error) {
    console.error('Client recording fetch error:', error)
    return new Response(JSON.stringify({ error: 'Failed to fetch recording' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}
