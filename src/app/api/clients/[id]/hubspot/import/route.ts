import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth-utils'
import { importContacts } from '@/lib/services/hubspot-service'

export const maxDuration = 300

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin()
  if (user instanceof NextResponse) return user
  const { id } = await params

  const body = (await req.json().catch(() => ({}))) as { maxRecords?: number }
  const maxRecords =
    typeof body.maxRecords === 'number'
      ? Math.min(Math.max(body.maxRecords, 1), 10_000)
      : 2000

  try {
    const result = await importContacts(user.id, id, { maxRecords })
    return NextResponse.json(result)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Import failed'
    const status = message === 'Client not found' ? 404 : 400
    return NextResponse.json({ error: message }, { status })
  }
}
