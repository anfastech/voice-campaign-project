import { NextRequest, NextResponse } from 'next/server'
import { syncAgent } from '@/lib/services/agent-service'
import { requireAuth } from '@/lib/auth-utils'
import { prisma } from '@/lib/prisma'

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user
    const userId = user.adminUserId || user.id

    const { id } = await params
    const owned = await prisma.agent.findFirst({ where: { id, userId }, select: { id: true } })
    if (!owned) {
      return NextResponse.json({ error: 'Agent not found' }, { status: 404 })
    }
    const result = await syncAgent(id)
    return NextResponse.json(result)
  } catch (error) {
    if (error instanceof Error && error.message === 'Agent not found') {
      return NextResponse.json({ error: 'Agent not found' }, { status: 404 })
    }
    console.error('Agent sync error:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to sync agent' },
      { status: 500 },
    )
  }
}
