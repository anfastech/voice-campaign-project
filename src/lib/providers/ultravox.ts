import type { AgentConfig, VoiceCallConfig, VoiceCallDetails, VoiceCallResult, VoiceProviderService } from './types'

const BASE_URL = process.env.ULTRAVOX_BASE_URL || 'https://api.ultravox.ai/api'

async function ultravoxFetch(path: string, options?: RequestInit) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': process.env.ULTRAVOX_API_KEY || '',
      ...options?.headers,
    },
  })
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText)
    throw new Error(`Ultravox API ${res.status}: ${text}`)
  }
  // DELETE and similar responses may have no body
  if (res.status === 204 || res.headers.get('content-length') === '0') {
    return null
  }
  return res.json()
}

function getWebhookUrl(): string {
  const appUrl = process.env.APP_URL || process.env.NEXTAUTH_URL || ''
  return `${appUrl}/api/webhooks/ultravox`
}

function normalizeStatus(raw: string, endReason?: string): string {
  switch (raw) {
    case 'created':
    case 'ringing':
      return 'INITIATED'
    case 'active':
      return 'IN_PROGRESS'
    case 'ended': {
      if (!endReason) return 'COMPLETED'
      const reason = endReason.toLowerCase()
      if (reason.includes('error') || reason.includes('fail')) return 'FAILED'
      if (reason.includes('busy') || reason.includes('no-answer') || reason.includes('no_answer')) return 'NO_ANSWER'
      return 'COMPLETED'
    }
    default:
      return 'UNKNOWN'
  }
}

function buildSelectedTools(config: AgentConfig): unknown[] {
  const tools: unknown[] = [{ builtInTool: 'hangUp' }]

  // Add a queryCorpus tool per corpus so Ultravox knows which corpus to query
  if (config.knowledge_base && config.knowledge_base.length > 0) {
    for (const kb of config.knowledge_base) {
      tools.push({
        toolName: 'queryCorpus',
        parameterOverrides: { corpus_id: kb.id, max_results: 5 },
      })
    }
  }

  // Convert webhook tools to temporaryTool format
  if (config.tools && config.tools.length > 0) {
    for (const tool of config.tools) {
      const dynamicParameters = Object.entries(tool.parameters).map(([name, schema]) => ({
        name,
        location: 'PARAMETER_LOCATION_BODY',
        schema,
      }))
      tools.push({
        temporaryTool: {
          modelToolName: tool.name,
          description: tool.description,
          dynamicParameters,
          http: {
            baseUrlPattern: tool.url,
            httpMethod: 'POST',
          },
        },
      })
    }
  }

  return tools
}

/** Ultravox requires agent names to match ^[a-zA-Z0-9_-]{1,64}$ */
function sanitizeAgentName(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)
}

export class UltravoxProvider implements VoiceProviderService {
  readonly providerName = 'ULTRAVOX' as const

  async createAgent(config: AgentConfig): Promise<{ providerAgentId: string }> {
    const body: Record<string, unknown> = {
      name: sanitizeAgentName(config.name),
      systemPrompt: config.systemPrompt,
      voice: config.voice || 'Mark',
      languageHint: config.language || 'en',
      maxDuration: `${config.maxDuration || 300}s`,
      initialOutputMedium: 'MESSAGE_MEDIUM_VOICE',
      selectedTools: buildSelectedTools(config),
      callEndedWebhookUrl: getWebhookUrl(),
    }

    if (config.firstMessage) {
      body.firstSpeaker = 'FIRST_SPEAKER_AGENT'
      body.initialMessages = [{ role: 'MESSAGE_ROLE_AGENT', text: config.firstMessage }]
    }

    const data = await ultravoxFetch('/agents', {
      method: 'POST',
      body: JSON.stringify(body),
    })

    return { providerAgentId: data.agentId }
  }

  async updateAgent(providerAgentId: string, config: Partial<AgentConfig>): Promise<void> {
    const body: Record<string, unknown> = {}

    if (config.name !== undefined) body.name = sanitizeAgentName(config.name)
    if (config.systemPrompt !== undefined) body.systemPrompt = config.systemPrompt
    if (config.voice !== undefined) body.voice = config.voice
    if (config.language !== undefined) body.languageHint = config.language
    if (config.maxDuration !== undefined) body.maxDuration = `${config.maxDuration}s`

    // Rebuild tools if any tool-related field changed
    if (config.tools !== undefined || config.knowledge_base !== undefined) {
      body.selectedTools = buildSelectedTools(config as AgentConfig)
    }

    await ultravoxFetch(`/agents/${providerAgentId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    })
  }

  async deleteAgent(providerAgentId: string): Promise<void> {
    await ultravoxFetch(`/agents/${providerAgentId}`, { method: 'DELETE' })
  }

  async createCall(config: VoiceCallConfig): Promise<VoiceCallResult> {
    const body: Record<string, unknown> = {}

    if (!config.providerAgentId) {
      body.systemPrompt = config.systemPrompt
      body.voice = config.voice || 'Mark'
      body.temperature = config.temperature ?? 0.7
      body.maxDuration = `${config.maxDuration || 300}s`
      body.model = 'fixie-ai/ultravox-70B'
    }

    // Prefer per-client credentials passed via config, fall back to env vars
    const twilioSid = config.twilioAccountSid || process.env.TWILIO_ACCOUNT_SID
    const twilioToken = config.twilioAuthToken || process.env.TWILIO_AUTH_TOKEN
    const twilioFrom = config.twilioPhoneNumber || process.env.TWILIO_PHONE_NUMBER

    if (twilioSid && twilioToken && twilioFrom && config.phoneNumber) {
      body.medium = {
        twilio: {
          phoneNumber: config.phoneNumber,
          from: config.fromNumber || twilioFrom,
          accountSid: twilioSid,
          authToken: twilioToken,
        },
      }
    }

    if (config.phoneNumber && !body.medium) {
      throw new Error('Twilio credentials are required for outbound phone calls. Configure them in the client Phone Integration settings or set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_PHONE_NUMBER environment variables.')
    }

    // Deployed agents use /agents/{id}/calls, inline calls use /calls
    const endpoint = config.providerAgentId
      ? `/agents/${config.providerAgentId}/calls`
      : '/calls'

    const data = await ultravoxFetch(endpoint, {
      method: 'POST',
      body: JSON.stringify(body),
    })

    return {
      providerCallId: data.callId,
      joinUrl: data.joinUrl,
      clientSecret: data.clientSecret,
      status: normalizeStatus(data.status || 'created'),
      provider: 'ULTRAVOX',
    }
  }

  async getCall(callId: string): Promise<VoiceCallDetails> {
    const data = await ultravoxFetch(`/calls/${callId}`)
    return {
      providerCallId: data.callId,
      status: normalizeStatus(data.status || 'ended', data.endReason),
      durationSeconds: data.durationSeconds,
      costCents: data.costCents,
      transcript: data.transcript,
      summary: data.summary,
      recordingUrl: data.recording?.url ?? data.recordingUrl,
      hasAudio: !!(data.recording?.url ?? data.recordingUrl),
      endedAt: data.ended,
      endReason: data.endReason,
    }
  }

  async endCall(callId: string): Promise<void> {
    await ultravoxFetch(`/calls/${callId}`, { method: 'DELETE' })
  }

  async getTranscript(callId: string): Promise<string | null> {
    try {
      const data = await ultravoxFetch(`/calls/${callId}/messages`)
      if (!Array.isArray(data?.results)) return null
      return data.results
        .map((m: { role: string; text: string }) => `${m.role}: ${m.text}`)
        .join('\n')
    } catch {
      return null
    }
  }

  async getRecordingUrl(callId: string): Promise<string | null> {
    try {
      const data = await ultravoxFetch(`/calls/${callId}`)
      return data.recording?.url ?? null
    } catch {
      return null
    }
  }

  // Corpus / Knowledge Base operations

  async createCorpus(name: string): Promise<string> {
    const data = await ultravoxFetch('/corpora', {
      method: 'POST',
      body: JSON.stringify({ name }),
    })
    return data.corpusId as string
  }

  async deleteCorpus(corpusId: string): Promise<void> {
    await ultravoxFetch(`/corpora/${corpusId}`, { method: 'DELETE' })
  }

  async addCorpusTextSource(corpusId: string, name: string, content: string): Promise<string> {
    const data = await ultravoxFetch(`/corpora/${corpusId}/sources`, {
      method: 'POST',
      body: JSON.stringify({ name, inlineData: { content } }),
    })
    return data.sourceId as string
  }

  async addCorpusUrlSource(corpusId: string, name: string, url: string): Promise<string> {
    const data = await ultravoxFetch(`/corpora/${corpusId}/sources`, {
      method: 'POST',
      body: JSON.stringify({ name, loadedUrl: { url } }),
    })
    return data.sourceId as string
  }

  async addCorpusFileSource(
    corpusId: string,
    name: string,
    fileBuffer: Buffer,
    fileName: string,
  ): Promise<string> {
    // Derive mime type from file extension
    const ext = fileName.split('.').pop()?.toLowerCase() || ''
    const mimeMap: Record<string, string> = {
      pdf: 'application/pdf',
      txt: 'text/plain',
      csv: 'text/csv',
      json: 'application/json',
      md: 'text/markdown',
      html: 'text/html',
      htm: 'text/html',
      doc: 'application/msword',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      xls: 'application/vnd.ms-excel',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }
    const mimeType = mimeMap[ext] || 'application/octet-stream'

    // 1. Get a presigned upload URL from Ultravox
    const upload = await ultravoxFetch(`/corpora/${corpusId}/uploads`, {
      method: 'POST',
      body: JSON.stringify({ mimeType, fileName }),
    })

    // 2. PUT the raw file bytes to the presigned URL
    const putRes = await fetch(upload.presignedUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: new Uint8Array(fileBuffer),
    })
    if (!putRes.ok) {
      const text = await putRes.text().catch(() => putRes.statusText)
      throw new Error(`Presigned upload failed ${putRes.status}: ${text}`)
    }

    // 3. Create the corpus source referencing the uploaded document
    const data = await ultravoxFetch(`/corpora/${corpusId}/sources`, {
      method: 'POST',
      body: JSON.stringify({ name, uploadedDocument: { documentId: upload.documentId } }),
    })
    return data.sourceId as string
  }

  async deleteCorpusSource(corpusId: string, sourceId: string): Promise<void> {
    await ultravoxFetch(`/corpora/${corpusId}/sources/${sourceId}`, { method: 'DELETE' })
  }
}

export const ultravoxProvider = new UltravoxProvider()
