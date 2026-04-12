import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth-utils'
import { getClientAgentIds } from '@/lib/services/client-service'
import { addTextDocument, addUrlDocument } from '@/lib/services/knowledge-base-service'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'

export async function GET() {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user
    if (user.role !== 'client') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const agentIds = await getClientAgentIds(user.id)

    const documents = await prisma.knowledgeBaseDocument.findMany({
      where: {
        OR: [
          { agentId: { in: agentIds } },
          { clientId: user.id },
        ],
      },
      include: { agent: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    })

    return NextResponse.json({ documents })
  } catch (error) {
    console.error('Client KB GET error:', error)
    return NextResponse.json({ error: 'Failed to fetch documents' }, { status: 500 })
  }
}

const createSchema = z.object({
  name: z.string().min(1),
  type: z.enum(['TEXT', 'URL']),
  content: z.string().optional(),
  url: z.string().url().optional(),
  agentId: z.string().optional(),
})

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuth()
    if (user instanceof NextResponse) return user
    if (user.role !== 'client') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const agentIds = await getClientAgentIds(user.id)
    const body = await req.json()
    const data = createSchema.parse(body)

    // Verify agent belongs to client
    if (data.agentId && !agentIds.includes(data.agentId)) {
      return NextResponse.json({ error: 'Agent not assigned to your account' }, { status: 403 })
    }

    // Resolve the admin userId this client belongs to
    const client = await prisma.client.findUnique({
      where: { id: user.id },
      select: { userId: true },
    })
    if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 })
    const adminUserId = client.userId

    let doc
    if (data.type === 'TEXT') {
      if (!data.content) return NextResponse.json({ error: 'content is required for TEXT type' }, { status: 400 })
      doc = await addTextDocument(adminUserId, data.name, data.content, undefined, data.agentId)
    } else {
      if (!data.url) return NextResponse.json({ error: 'url is required for URL type' }, { status: 400 })
      doc = await addUrlDocument(adminUserId, data.name, data.url, undefined, data.agentId)
    }

    // Tag the document with the client who created it
    doc = await prisma.knowledgeBaseDocument.update({
      where: { id: doc.id },
      data: { clientId: user.id },
    })

    return NextResponse.json({ document: doc }, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid data', details: error.issues }, { status: 400 })
    }
    console.error('Client KB POST error:', error)
    return NextResponse.json({ error: 'Failed to create document' }, { status: 500 })
  }
}
