import { NextRequest, NextResponse } from 'next/server'
import { createHmac, timingSafeEqual } from 'crypto'
import { processCallEvent } from '@/lib/services/webhook-service'

// Ultravox webhook signature verification
function verifySignature(rawBody: string, signatureHeader: string, secret: string): boolean {
  try {
    const parts = Object.fromEntries(
      signatureHeader.split(',').map((p) => p.split('=') as [string, string])
    )
    const timestamp = parts['t']
    const receivedSig = parts['v0']
    if (!timestamp || !receivedSig) return false

    const signedPayload = `${timestamp}.${rawBody}`
    const expectedSig = createHmac('sha256', secret).update(signedPayload).digest('hex')

    const receivedBuf = Buffer.from(receivedSig, 'hex')
    const expectedBuf = Buffer.from(expectedSig, 'hex')
    if (receivedBuf.length !== expectedBuf.length) return false
    return timingSafeEqual(receivedBuf, expectedBuf)
  } catch {
    return false
  }
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text()
    const secret = process.env.ULTRAVOX_WEBHOOK_SECRET

    // Verify signature if secret is configured
    if (secret) {
      const signatureHeader = req.headers.get('X-Ultravox-Signature') || ''
      if (!signatureHeader || !verifySignature(rawBody, signatureHeader, secret)) {
        return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
      }
    }

    let payload: Record<string, unknown>
    try {
      payload = JSON.parse(rawBody)
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
    }

    const event = (payload.event as string) || 'call.ended'
    const callId = (payload.callId as string) || (payload.call_id as string)
    if (!callId) return NextResponse.json({ received: true })

    const data = (payload.data as Record<string, unknown>) || payload

    // Normalize Ultravox webhook data
    // Ultravox may send duration in milliseconds or seconds
    const durationMs = typeof data.durationMs === 'number' ? data.durationMs : null
    const durationSeconds = typeof data.durationSeconds === 'number'
      ? data.durationSeconds
      : durationMs != null ? Math.round(durationMs / 1000) : null

    const normalizedData: Record<string, unknown> = {
      ...data,
      durationSeconds,
      endReason: data.endReason || data.end_reason || '',
      transcript: data.transcript,
      summary: data.summary,
      recordingUrl: data.recordingUrl || data.recording_url,
      has_audio: !!(data.recordingUrl || data.recording_url),
    }

    const result = await processCallEvent({ type: event, callId, data: normalizedData })
    return NextResponse.json(result)
  } catch (error) {
    console.error('Ultravox webhook error:', error)
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 })
  }
}
