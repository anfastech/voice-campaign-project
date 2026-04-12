import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth-utils'
import { prisma } from '@/lib/prisma'

const UV_BASE = process.env.ULTRAVOX_BASE_URL || 'https://api.ultravox.ai/api'
const uvHeaders = () => ({
  'Content-Type': 'application/json',
  'X-API-Key': process.env.ULTRAVOX_API_KEY || '',
})

export async function GET() {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user

    const res = await fetch(`${UV_BASE}/telephony_configs/twilio`, {
      headers: uvHeaders(),
    })

    if (res.status === 404) {
      return NextResponse.json({ configured: false })
    }

    if (!res.ok) {
      return NextResponse.json({ error: 'Failed to fetch telephony config' }, { status: 502 })
    }

    const data = await res.json()
    return NextResponse.json({
      configured: true,
      accountSid: data.accountSid,
      authTokenPrefix: data.authTokenPrefix?.prefix,
      allowAllAgents: data.callCreationAllowAllAgents,
    })
  } catch (error) {
    console.error('Telephony config error:', error)
    return NextResponse.json({ error: 'Failed to load telephony config' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user

    const { accountSid, authToken } = await req.json()
    if (!accountSid || !authToken) {
      return NextResponse.json({ error: 'accountSid and authToken are required' }, { status: 400 })
    }

    // Delete existing config first (POST fails if one already exists)
    await fetch(`${UV_BASE}/telephony_configs/twilio`, {
      method: 'DELETE',
      headers: uvHeaders(),
    })

    const res = await fetch(`${UV_BASE}/telephony_configs/twilio`, {
      method: 'POST',
      headers: uvHeaders(),
      body: JSON.stringify({
        accountSid,
        authToken,
        callCreationAllowAllAgents: true,
      }),
    })

    if (!res.ok) {
      const text = await res.text()
      return NextResponse.json({ error: `Ultravox rejected the config: ${text}` }, { status: 400 })
    }

    const data = await res.json()

    // Persist Twilio credentials locally so we can call Twilio APIs directly
    // (e.g. listing phone numbers). Ultravox only returns a token prefix, not the full token.
    const userId = user.role === 'admin' ? user.id : user.adminUserId!
    await prisma.brandingSettings.upsert({
      where: { userId },
      update: { twilioAccountSid: accountSid, twilioAuthToken: authToken },
      create: { userId, twilioAccountSid: accountSid, twilioAuthToken: authToken },
    })

    return NextResponse.json({
      configured: true,
      accountSid: data.accountSid,
      authTokenPrefix: data.authTokenPrefix?.prefix,
    })
  } catch (error) {
    console.error('Telephony config error:', error)
    return NextResponse.json({ error: 'Failed to configure telephony' }, { status: 500 })
  }
}

export async function DELETE() {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user

    const res = await fetch(`${UV_BASE}/telephony_configs/twilio`, {
      method: 'DELETE',
      headers: uvHeaders(),
    })

    if (!res.ok && res.status !== 404) {
      return NextResponse.json({ error: 'Failed to remove telephony config' }, { status: 502 })
    }

    // Clear locally stored Twilio credentials
    const userId = user.role === 'admin' ? user.id : user.adminUserId!
    await prisma.brandingSettings.updateMany({
      where: { userId },
      data: { twilioAccountSid: null, twilioAuthToken: null },
    })

    return NextResponse.json({ configured: false })
  } catch (error) {
    console.error('Telephony config error:', error)
    return NextResponse.json({ error: 'Failed to remove telephony config' }, { status: 500 })
  }
}
