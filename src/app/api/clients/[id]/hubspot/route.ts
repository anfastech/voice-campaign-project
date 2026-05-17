import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth-utils'
import { prisma } from '@/lib/prisma'
import { connect, disconnect, getIntegration } from '@/lib/services/hubspot-service'

async function loadClient(adminUserId: string, clientId: string) {
  return prisma.client.findFirst({
    where: { id: clientId, userId: adminUserId },
    select: { id: true },
  })
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin()
  if (user instanceof NextResponse) return user
  const { id } = await params

  const client = await loadClient(user.id, id)
  if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 })

  const integration = await getIntegration(id)
  return NextResponse.json(integration ?? { isConnected: false, clientId: id })
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin()
  if (user instanceof NextResponse) return user
  const { id } = await params

  const body = (await req.json().catch(() => null)) as { accessToken?: string } | null
  if (!body?.accessToken) {
    return NextResponse.json({ error: 'accessToken is required' }, { status: 400 })
  }

  try {
    const integration = await connect(user.id, id, body.accessToken)
    return NextResponse.json(integration)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to connect'
    const status = message === 'Client not found' ? 404 : 400
    return NextResponse.json({ error: message }, { status })
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin()
  if (user instanceof NextResponse) return user
  const { id } = await params

  try {
    await disconnect(user.id, id)
    return NextResponse.json({ disconnected: true })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to disconnect'
    const status = message === 'Client not found' ? 404 : 400
    return NextResponse.json({ error: message }, { status })
  }
}
