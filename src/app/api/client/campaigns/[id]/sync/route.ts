import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth-utils'
import { getClientAgentIds } from '@/lib/services/client-service'
import { prisma } from '@/lib/prisma'
import { syncCampaignCalls } from '@/lib/services/campaign-sync-service'

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user
    if (user.role !== 'client') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { id } = await params
    const agentIds = await getClientAgentIds(user.id)

    const campaign = await prisma.campaign.findFirst({
      where: { id, agentId: { in: agentIds } },
      select: { id: true },
    })

    if (!campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 })
    }

    const result = await syncCampaignCalls(id)
    return NextResponse.json(result)
  } catch (error) {
    console.error('Client campaign sync error:', error)
    return NextResponse.json({ error: 'Failed to sync campaign' }, { status: 500 })
  }
}
