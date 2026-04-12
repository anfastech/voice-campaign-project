import { NextRequest, NextResponse } from 'next/server'
import { listCalls } from '@/lib/services/call-service'
import { prisma } from '@/lib/prisma'
import { getProvider } from '@/lib/providers'
import { requireAuth } from '@/lib/auth-utils'

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user
    const { searchParams } = new URL(req.url)
    const result = await listCalls({
      campaignId: searchParams.get('campaignId') || undefined,
      status: searchParams.get('status') || undefined,
      agentId: searchParams.get('agentId') || undefined,
      search: searchParams.get('search') || undefined,
      from: searchParams.get('from') || undefined,
      to: searchParams.get('to') || undefined,
      minDuration: searchParams.has('minDuration') ? parseInt(searchParams.get('minDuration')!) : undefined,
      maxDuration: searchParams.has('maxDuration') ? parseInt(searchParams.get('maxDuration')!) : undefined,
      sentiment: searchParams.get('sentiment') || undefined,
      page: parseInt(searchParams.get('page') || '1'),
      limit: parseInt(searchParams.get('limit') || '50'),
    })

    // Sync non-terminal calls and backfill missing transcripts/recordings from Ultravox
    const calls = result.calls || []
    const callsToSync = calls.filter(
      (c: any) => c.providerCallId && (
        ['INITIATED', 'IN_PROGRESS'].includes(c.status) || !c.transcript || !c.recordingAvailable || !c.duration
      )
    )

    if (callsToSync.length > 0) {
      await Promise.allSettled(
        callsToSync.slice(0, 5).map(async (call: any) => {
          try {
            const provider = getProvider(call.agent?.provider || 'ULTRAVOX')
            if (!provider.getCall) return

            const details = await provider.getCall(call.providerCallId)
            const updateData: Record<string, unknown> = {}

            let transcript = details.transcript ?? null
            if (!transcript && !call.transcript && provider.getTranscript) {
              transcript = await provider.getTranscript(call.providerCallId).catch(() => null)
            }
            if (transcript && !call.transcript) updateData.transcript = transcript

            if (details.durationSeconds && !call.duration) updateData.duration = details.durationSeconds
            if (details.summary && !call.summary) updateData.summary = details.summary
            if (details.hasAudio !== undefined) updateData.recordingAvailable = details.hasAudio
            if (details.endedAt && !call.endedAt) updateData.endedAt = new Date(details.endedAt)
            if (details.endReason) updateData.errorMessage = details.endReason
            if (details.status && details.status !== 'UNKNOWN' && details.status !== call.status) {
              updateData.status = details.status
            }

            if (Object.keys(updateData).length > 0) {
              await prisma.call.update({ where: { id: call.id }, data: updateData })
              Object.assign(call, updateData)
            }
          } catch (err) {
            console.error(`Call sync failed for ${call.id}:`, err instanceof Error ? err.message : err)
          }
        })
      )
    }

    return NextResponse.json(result)
  } catch (error) {
    console.error('Calls GET error:', error)
    return NextResponse.json({ error: 'Failed to fetch calls' }, { status: 500 })
  }
}
