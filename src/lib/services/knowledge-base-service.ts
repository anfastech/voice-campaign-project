import { prisma } from '@/lib/prisma'
import { ultravoxProvider } from '@/lib/providers/ultravox'

export async function listDocuments(userId: string, agentId?: string) {
  return prisma.knowledgeBaseDocument.findMany({
    where: { userId, ...(agentId ? { agentId } : {}) },
    orderBy: { createdAt: 'desc' },
  })
}

async function getOrCreateCorpus(userId: string, agentId: string, corpusName: string): Promise<string> {
  const existing = await prisma.knowledgeBaseDocument.findFirst({
    where: { userId, agentId, ultravoxCorpusId: { not: null } },
    select: { ultravoxCorpusId: true },
  })
  if (existing?.ultravoxCorpusId) return existing.ultravoxCorpusId
  return ultravoxProvider.createCorpus(corpusName)
}

async function getOrCreateGlobalCorpus(userId: string, corpusName: string): Promise<string> {
  const existing = await prisma.knowledgeBaseDocument.findFirst({
    where: { userId, agentId: null, ultravoxCorpusId: { not: null }, folderName: corpusName },
    select: { ultravoxCorpusId: true },
  })
  if (existing?.ultravoxCorpusId) return existing.ultravoxCorpusId
  return ultravoxProvider.createCorpus(corpusName)
}

export async function addTextDocument(userId: string, name: string, content: string, folderName?: string, agentId?: string) {
  if (!name?.trim()) throw new Error('Name is required')
  if (!content?.trim()) throw new Error('Content is required')

  const doc = await prisma.knowledgeBaseDocument.create({
    data: { userId, name, type: 'TEXT', content, syncStatus: 'PENDING', folderName: folderName?.trim() || null, agentId: agentId || null },
  })

  try {
    const corpusId = agentId
      ? await getOrCreateCorpus(userId, agentId, folderName?.trim() || name)
      : await getOrCreateGlobalCorpus(userId, folderName?.trim() || name)
    const ultravoxSourceId = await ultravoxProvider.addCorpusTextSource(corpusId, name, content)
    return prisma.knowledgeBaseDocument.update({
      where: { id: doc.id },
      data: { ultravoxSourceId, ultravoxCorpusId: corpusId, syncStatus: 'SYNCED', syncError: null },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    await prisma.knowledgeBaseDocument.update({
      where: { id: doc.id },
      data: { syncStatus: 'FAILED', syncError: message },
    })
    throw err
  }
}

export async function addUrlDocument(userId: string, name: string, url: string, folderName?: string, agentId?: string) {
  if (!name?.trim()) throw new Error('Name is required')
  if (!url?.trim()) throw new Error('URL is required')

  const doc = await prisma.knowledgeBaseDocument.create({
    data: { userId, name, type: 'URL', url, syncStatus: 'PENDING', folderName: folderName?.trim() || null, agentId: agentId || null },
  })

  try {
    const corpusId = agentId
      ? await getOrCreateCorpus(userId, agentId, folderName?.trim() || name)
      : await getOrCreateGlobalCorpus(userId, folderName?.trim() || name)
    const ultravoxSourceId = await ultravoxProvider.addCorpusUrlSource(corpusId, name, url)
    return prisma.knowledgeBaseDocument.update({
      where: { id: doc.id },
      data: { ultravoxSourceId, ultravoxCorpusId: corpusId, syncStatus: 'SYNCED', syncError: null },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    await prisma.knowledgeBaseDocument.update({
      where: { id: doc.id },
      data: { syncStatus: 'FAILED', syncError: message },
    })
    throw err
  }
}

export async function addFileDocument(
  userId: string,
  name: string,
  fileBuffer: Buffer,
  fileName: string,
  folderName?: string,
  agentId?: string
) {
  if (!name?.trim()) throw new Error('Name is required')

  const doc = await prisma.knowledgeBaseDocument.create({
    data: { userId, name, type: 'FILE', fileName, syncStatus: 'PENDING', folderName: folderName?.trim() || null, agentId: agentId || null },
  })

  try {
    const corpusId = agentId
      ? await getOrCreateCorpus(userId, agentId, folderName?.trim() || name)
      : await getOrCreateGlobalCorpus(userId, folderName?.trim() || name)
    const ultravoxSourceId = await ultravoxProvider.addCorpusFileSource(corpusId, name, fileBuffer, fileName)
    return prisma.knowledgeBaseDocument.update({
      where: { id: doc.id },
      data: { ultravoxSourceId, ultravoxCorpusId: corpusId, syncStatus: 'SYNCED', syncError: null },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    await prisma.knowledgeBaseDocument.update({
      where: { id: doc.id },
      data: { syncStatus: 'FAILED', syncError: message },
    })
    throw err
  }
}

export async function retrySyncDocument(userId: string, id: string) {
  const doc = await prisma.knowledgeBaseDocument.findFirst({ where: { id, userId } })
  if (!doc) throw new Error('Document not found')

  await prisma.knowledgeBaseDocument.update({
    where: { id },
    data: { syncStatus: 'PENDING', syncError: null },
  })

  try {
    const corpusId = doc.ultravoxCorpusId
      ?? (doc.agentId
        ? await getOrCreateCorpus(userId, doc.agentId, doc.folderName || doc.name)
        : await getOrCreateGlobalCorpus(userId, doc.folderName || doc.name))

    let ultravoxSourceId: string
    if (doc.type === 'TEXT') {
      if (!doc.content) throw new Error('Document has no content')
      ultravoxSourceId = await ultravoxProvider.addCorpusTextSource(corpusId, doc.name, doc.content)
    } else if (doc.type === 'URL') {
      if (!doc.url) throw new Error('Document has no URL')
      ultravoxSourceId = await ultravoxProvider.addCorpusUrlSource(corpusId, doc.name, doc.url)
    } else {
      throw new Error('File re-upload is not supported; please delete and re-add the document')
    }

    return prisma.knowledgeBaseDocument.update({
      where: { id },
      data: { ultravoxSourceId, ultravoxCorpusId: corpusId, syncStatus: 'SYNCED', syncError: null },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return prisma.knowledgeBaseDocument.update({
      where: { id },
      data: { syncStatus: 'FAILED', syncError: message },
    })
  }
}

export async function deleteDocument(userId: string, id: string) {
  const doc = await prisma.knowledgeBaseDocument.findFirst({
    where: { id, userId },
  })

  if (!doc) throw new Error('Document not found')

  if (doc.ultravoxSourceId && doc.ultravoxCorpusId) {
    try {
      await ultravoxProvider.deleteCorpusSource(doc.ultravoxCorpusId, doc.ultravoxSourceId)
    } catch (err) {
      console.error('Failed to delete KB source from Ultravox:', err)
    }
  }

  await prisma.knowledgeBaseDocument.delete({ where: { id } })
}
