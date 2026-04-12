import { NextRequest, NextResponse } from 'next/server'
import { generateCampaignSummary } from '@/lib/services/summary-service'
import { requireAuth } from '@/lib/auth-utils'
import { prisma } from '@/lib/prisma'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user
    const userId = user.adminUserId || user.id

    const { id } = await params
    const owned = await prisma.campaign.findFirst({ where: { id, userId }, select: { id: true } })
    if (!owned) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 })
    }
    const summary = await generateCampaignSummary(id)
    return NextResponse.json({ summary })
  } catch (error) {
    console.error('Campaign summary error:', error)
    return NextResponse.json({ error: 'Failed to generate campaign summary' }, { status: 500 })
  }
}
