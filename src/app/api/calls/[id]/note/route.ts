import { NextRequest, NextResponse } from 'next/server'
import { updateCallMetadata } from '@/lib/services/call-service'
import { requireAuth } from '@/lib/auth-utils'

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user
    const { id } = await params
    const { note } = await req.json()
    if (typeof note !== 'string') {
      return NextResponse.json({ error: 'note must be a string' }, { status: 400 })
    }
    const updated = await updateCallMetadata(id, { note })
    return NextResponse.json(updated)
  } catch (error) {
    console.error('Call note error:', error)
    return NextResponse.json({ error: 'Failed to update note' }, { status: 500 })
  }
}
