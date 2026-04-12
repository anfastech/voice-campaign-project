import { NextRequest, NextResponse } from 'next/server'
import { updateAgentTool, deleteAgentTool } from '@/lib/services/agent-service'
import { requireAuth } from '@/lib/auth-utils'
import { prisma } from '@/lib/prisma'

async function verifyAgentOwnership(agentId: string, userId: string) {
  return prisma.agent.findFirst({ where: { id: agentId, userId }, select: { id: true } })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string; toolId: string }> }) {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user
    const userId = user.adminUserId || user.id

    const { id, toolId } = await params
    if (!await verifyAgentOwnership(id, userId)) {
      return NextResponse.json({ error: 'Agent not found' }, { status: 404 })
    }
    const body = await req.json()
    const tool = await updateAgentTool(toolId, body)
    return NextResponse.json({ tool })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update tool'
    console.error('Tool update error:', error)
    return NextResponse.json({ error: message }, { status: 400 })
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string; toolId: string }> }) {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user
    const userId = user.adminUserId || user.id

    const { id, toolId } = await params
    if (!await verifyAgentOwnership(id, userId)) {
      return NextResponse.json({ error: 'Agent not found' }, { status: 404 })
    }
    await deleteAgentTool(toolId)
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Tool delete error:', error)
    return NextResponse.json({ error: 'Failed to delete tool' }, { status: 500 })
  }
}
