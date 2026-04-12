export interface AgentConfig {
  name: string
  systemPrompt: string
  firstMessage?: string
  voice?: string
  language?: string
  maxDuration?: number
  knowledge_base?: Array<{ type: 'id'; id: string }>
  tools?: Array<{
    type: 'webhook'
    name: string
    description: string
    parameters: Record<string, unknown>
    url: string
  }>
}

export interface VoiceCallConfig {
  systemPrompt: string
  voice?: string
  temperature?: number
  maxDuration?: number
  phoneNumber?: string // destination phone number (omit for WebRTC)
  fromNumber?: string // caller ID (if supported)
  providerAgentId?: string // reuse a persistent provider-side agent
  metadata?: Record<string, string>
  // Per-client Twilio credentials (looked up from ClientIntegration)
  twilioAccountSid?: string
  twilioAuthToken?: string
  twilioPhoneNumber?: string
}

export interface VoiceCallResult {
  providerCallId: string
  joinUrl?: string        // for WebRTC/browser-based calls
  clientSecret?: string   // for WebRTC auth
  status: string
  provider: string
}

export interface VoiceCallDetails {
  providerCallId: string
  status: string
  durationSeconds?: number
  costCents?: number
  transcript?: string
  summary?: string
  recordingUrl?: string
  endedAt?: string
  endReason?: string
  hasAudio?: boolean
}

export interface VoiceProviderService {
  readonly providerName: string
  createCall(config: VoiceCallConfig): Promise<VoiceCallResult>
  getCall(callId: string): Promise<VoiceCallDetails>
  endCall?(callId: string): Promise<void>
  getTranscript?(callId: string): Promise<string | null>
  // Agent lifecycle (optional — providers that support persistent agents implement these)
  createAgent?(config: AgentConfig): Promise<{ providerAgentId: string }>
  updateAgent?(providerAgentId: string, config: Partial<AgentConfig>): Promise<void>
  deleteAgent?(providerAgentId: string): Promise<void>
}

// Voice options per provider
export const PROVIDER_VOICES: Record<string, { id: string; label: string }[]> = {
  ULTRAVOX: [
    { id: 'Mark', label: 'Mark (Male, American)' },
    { id: 'Emily', label: 'Emily (Female, American)' },
    { id: 'Luna', label: 'Luna (Female, British)' },
    { id: 'Aria', label: 'Aria (Female, American)' },
    { id: 'Tanya', label: 'Tanya (Female, American)' },
    { id: 'James', label: 'James (Male, British)' },
    { id: 'Sofia', label: 'Sofia (Female, Spanish)' },
  ],
}

export const PROVIDER_META: Record<string, { label: string; color: string; bg: string; description: string; supportsWebRTC?: boolean }> = {
  ULTRAVOX: {
    label: 'Ultravox',
    color: 'oklch(0.55 0.215 270)',
    bg: 'oklch(0.55 0.215 270 / 10%)',
    description: 'Real-time voice AI with native speech understanding',
    supportsWebRTC: true,
  },
}

export const VOICE_OPTIONS = PROVIDER_VOICES.ULTRAVOX.map(v => ({ id: v.id, label: v.label }))
