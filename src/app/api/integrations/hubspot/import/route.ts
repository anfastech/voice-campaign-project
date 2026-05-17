import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth-utils'
import { importContacts } from '@/lib/services/hubspot-service'

export const maxDuration = 300

export async function POST(req: NextRequest) {
  const user = await requireAuth()
  if (user instanceof NextResponse) return user
  if (user.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const body = (await req.json().catch(() => ({}))) as { maxRecords?: number }
  const maxRecords = typeof body.maxRecords === 'number'
    ? Math.min(Math.max(body.maxRecords, 1), 10_000)
    : 2000

  try {
    const result = await importContacts(user.id, { maxRecords })
    return NextResponse.json(result)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Import failed'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
