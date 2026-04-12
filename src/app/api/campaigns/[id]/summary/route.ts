import { NextRequest, NextResponse } from 'next/server'
import { generateCampaignSummary } from '@/lib/services/summary-service'
import { requireAuth } from '@/lib/auth-utils'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user

    const { id } = await params
    const summary = await generateCampaignSummary(id)
    return NextResponse.json({ summary })
  } catch (error) {
    console.error('Campaign summary error:', error)
    return NextResponse.json({ error: 'Failed to generate campaign summary' }, { status: 500 })
  }
}
