import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, getAdminUserId } from '@/lib/auth-utils'
import { connect, disconnect, getIntegration } from '@/lib/services/hubspot-service'

export async function GET() {
  const user = await requireAuth()
  if (user instanceof NextResponse) return user
  const userId = await getAdminUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const integration = await getIntegration(userId)
  return NextResponse.json(integration ?? { isConnected: false })
}

export async function PUT(req: NextRequest) {
  const user = await requireAuth()
  if (user instanceof NextResponse) return user
  if (user.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const body = await req.json().catch(() => null) as { accessToken?: string } | null
  if (!body?.accessToken) {
    return NextResponse.json({ error: 'accessToken is required' }, { status: 400 })
  }

  try {
    const integration = await connect(user.id, body.accessToken)
    return NextResponse.json(integration)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to connect'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}

export async function DELETE() {
  const user = await requireAuth()
  if (user instanceof NextResponse) return user
  if (user.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  await disconnect(user.id)
  return NextResponse.json({ disconnected: true })
}
