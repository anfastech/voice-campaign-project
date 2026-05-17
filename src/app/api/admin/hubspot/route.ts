import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth-utils'
import { listClientsWithStatus } from '@/lib/services/hubspot-service'

export async function GET() {
  const user = await requireAdmin()
  if (user instanceof NextResponse) return user

  const clients = await listClientsWithStatus(user.id)
  const summary = {
    totalClients: clients.length,
    connected: clients.filter((c) => c.hubspot?.isConnected).length,
    totalImportedContacts: clients.reduce((sum, c) => sum + c.contactCount, 0),
  }
  return NextResponse.json({ summary, clients })
}
