import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth-utils'
import { prisma } from '@/lib/prisma'

interface TwilioNumber {
  phone_number: string
  friendly_name: string
  capabilities: { voice: boolean; sms: boolean; mms: boolean }
}

export async function GET() {
  try {
    const user = await requireAdmin()
    if (user instanceof NextResponse) return user

    // Resolve the admin's Twilio credentials.
    // Priority: stored in BrandingSettings > environment variables.
    const settings = await prisma.brandingSettings.findUnique({
      where: { userId: user.id },
      select: { twilioAccountSid: true, twilioAuthToken: true },
    })

    const accountSid = settings?.twilioAccountSid || process.env.TWILIO_ACCOUNT_SID
    const authToken = settings?.twilioAuthToken || process.env.TWILIO_AUTH_TOKEN

    if (!accountSid || !authToken) {
      return NextResponse.json(
        { error: 'Twilio credentials not configured. Save your Twilio Account SID and Auth Token in Settings > Telephony first.' },
        { status: 400 },
      )
    }

    // Fetch all incoming phone numbers from the admin's Twilio account
    const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/IncomingPhoneNumbers.json?PageSize=200`
    const credentials = Buffer.from(`${accountSid}:${authToken}`).toString('base64')

    const res = await fetch(twilioUrl, {
      headers: { Authorization: `Basic ${credentials}` },
    })

    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText)
      if (res.status === 401) {
        return NextResponse.json({ error: 'Invalid Twilio credentials. Please update them in Settings > Telephony.' }, { status: 401 })
      }
      return NextResponse.json({ error: `Twilio API error: ${text}` }, { status: 502 })
    }

    const data = await res.json()
    const twilioNumbers: TwilioNumber[] = data.incoming_phone_numbers ?? []

    // Look up which phone numbers are already assigned to clients
    const assignedNumbers = await prisma.clientIntegration.findMany({
      where: { phoneNumber: { not: null } },
      select: {
        phoneNumber: true,
        client: { select: { id: true, name: true } },
      },
    })

    const assignmentMap = new Map(
      assignedNumbers
        .filter((a) => a.phoneNumber)
        .map((a) => [a.phoneNumber!, { clientId: a.client.id, clientName: a.client.name }]),
    )

    const numbers = twilioNumbers.map((tn) => {
      const assignment = assignmentMap.get(tn.phone_number)
      return {
        phoneNumber: tn.phone_number,
        friendlyName: tn.friendly_name,
        capabilities: {
          voice: tn.capabilities?.voice ?? false,
          sms: tn.capabilities?.sms ?? false,
          mms: tn.capabilities?.mms ?? false,
        },
        assignedTo: assignment ?? null,
      }
    })

    return NextResponse.json({ numbers })
  } catch (error) {
    console.error('Twilio numbers error:', error)
    return NextResponse.json({ error: 'Failed to fetch phone numbers' }, { status: 500 })
  }
}
