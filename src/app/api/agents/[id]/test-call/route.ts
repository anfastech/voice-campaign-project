import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getProvider } from '@/lib/providers'
import { requireAuth } from '@/lib/auth-utils'

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user

    const userId = user.adminUserId || user.id
    const { id } = await params

    const agent = await prisma.agent.findFirst({ where: { id, userId } })
    if (!agent) return NextResponse.json({ error: 'Agent not found' }, { status: 404 })

    const provider = getProvider(agent.provider)

    // Create a WebRTC call (no phone number = browser-based)
    const result = await provider.createCall({
      systemPrompt: agent.systemPrompt,
      voice: agent.voice,
      temperature: agent.temperature,
      maxDuration: agent.maxDuration,
      providerAgentId: agent.ultravoxAgentId || undefined,
    })

    return NextResponse.json({
      provider: result.provider,
      callId: result.providerCallId,
      joinUrl: result.joinUrl,
      clientSecret: result.clientSecret,
      status: result.status,
    })
  } catch (error) {
    console.error('Test call error:', error)
    return NextResponse.json({ error: 'Failed to create test call' }, { status: 500 })
  }
}
