import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth-utils'

export async function GET() {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user
    const apiKey = process.env.ULTRAVOX_API_KEY
    if (!apiKey) {
      return NextResponse.json({ error: 'Ultravox API key not configured' }, { status: 500 })
    }

    const baseUrl = process.env.ULTRAVOX_BASE_URL || 'https://api.ultravox.ai/api'
    const res = await fetch(`${baseUrl}/voices`, {
      headers: { 'X-API-Key': apiKey },
    })

    if (!res.ok) {
      return NextResponse.json({ error: 'Failed to fetch voices' }, { status: res.status })
    }

    const data = await res.json()
    const voices = (data.results || []).map((v: any) => ({
      voice_id: v.voiceId || v.name,
      name: v.name,
      category: v.description || 'default',
      labels: {},
      preview_url: v.previewUrl,
      description: v.description,
    }))

    return NextResponse.json(voices)
  } catch (error) {
    console.error('Voices error:', error)
    return NextResponse.json({ error: 'Failed to fetch voices' }, { status: 500 })
  }
}
