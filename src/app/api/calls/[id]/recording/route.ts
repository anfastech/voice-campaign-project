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
      select: { providerCallId: true, ultravoxCallId: true, recordingAvailable: true, recordingUrl: true },
    })

    if (!call || (!call.providerCallId && !call.ultravoxCallId)) {
      return new Response(JSON.stringify({ error: 'Call not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (!call.recordingAvailable) {
      return new Response(JSON.stringify({ error: 'Recording not available for this call' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const callId = call.ultravoxCallId || call.providerCallId
    const baseUrl = process.env.ULTRAVOX_BASE_URL || 'https://api.ultravox.ai/api'
    const apiKey = process.env.ULTRAVOX_API_KEY || ''

    // Try stored URL first, then Ultravox /recording endpoint (serves audio directly via redirect)
    let recordingUrl = call.recordingUrl

    if (!recordingUrl) {
      // Ultravox serves recordings at /calls/{id}/recording with a 302 redirect
      recordingUrl = `${baseUrl}/calls/${callId}/recording`
    }

    // Proxy the audio from the recording URL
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

    const headers = new Headers()
    headers.set('Content-Type', audioResponse.headers.get('Content-Type') || 'audio/mpeg')
    const contentLength = audioResponse.headers.get('Content-Length')
    if (contentLength) headers.set('Content-Length', contentLength)
    headers.set('Accept-Ranges', 'bytes')
    headers.set('Content-Disposition', `attachment; filename="recording-${id}.mp3"`)

    return new Response(audioResponse.body, { headers })
  } catch (error) {
    console.error('Recording fetch error:', error)
    return new Response(JSON.stringify({ error: 'Failed to fetch recording' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}
