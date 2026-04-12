import type { VoiceProviderService } from './types'
import { ultravoxProvider } from './ultravox'

export { ultravoxProvider } from './ultravox'
export * from './types'

export function getProvider(_providerName?: string): VoiceProviderService {
  return ultravoxProvider
}
