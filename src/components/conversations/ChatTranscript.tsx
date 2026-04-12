'use client'

import { useRef, useEffect } from 'react'
import { cn } from '@/lib/utils'
import { Phone, Play } from 'lucide-react'

export interface Message {
  role: 'agent' | 'user'
  text: string
  medium?: 'voice' | 'text'
  startTime?: number | null
  endTime?: number | null
}

function formatTimestamp(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
  return `${m}:${s.toString().padStart(2, '0')}`
}

export function parseTranscript(transcript: string | null): Message[] {
  if (!transcript) return []
  return transcript.split('\n').filter(Boolean).map((line) => {
    // Ultravox format: MESSAGE_ROLE_AGENT: text / MESSAGE_ROLE_USER: text
    const uvMatch = line.match(/^MESSAGE_ROLE_(AGENT|USER):\s*(.+)$/i)
    if (uvMatch) {
      const text = uvMatch[2].trim()
      if (/^\(New Call\)/i.test(text)) return null
      return { role: uvMatch[1].toLowerCase() === 'agent' ? 'agent' as const : 'user' as const, text }
    }
    // Simple format: agent: text / user: text
    const match = line.match(/^(agent|user):\s*(.+)$/i)
    if (match) return { role: match[1].toLowerCase() as 'agent' | 'user', text: match[2] }
    return { role: 'agent' as const, text: line }
  }).filter((m): m is Message => m !== null)
}

interface ChatTranscriptProps {
  messages: Message[]
  contactName: string | null
  agentName: string
  isEmpty: boolean
  onSeek?: (time: number) => void
}

export function ChatTranscript({ messages, contactName, agentName, isEmpty, onSeek }: ChatTranscriptProps) {
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  if (isEmpty) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="text-center">
          <Phone className="w-10 h-10 text-muted-foreground/30 mx-auto mb-3" />
          <p className="text-sm text-muted-foreground">Select a conversation to view</p>
        </div>
      </div>
    )
  }

  if (messages.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-sm text-muted-foreground">No transcript available</p>
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-4">
      {messages.map((msg, i) => {
        const hasTimestamp = msg.startTime != null
        const isUser = msg.role === 'user'

        return (
          <div key={i} className={cn('flex gap-2', isUser ? 'justify-end' : 'justify-start')}>
            {!isUser && (
              <div className="w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center shrink-0 mt-1">
                <Phone className="w-3 h-3 text-primary" />
              </div>
            )}
            <div className={cn('max-w-[70%] flex flex-col', isUser ? 'items-end' : 'items-start')}>
              {/* Timestamp + role label */}
              {hasTimestamp && (
                <div className={cn(
                  'flex items-center gap-1.5 mb-1',
                  isUser ? 'flex-row-reverse' : 'flex-row'
                )}>
                  <span className="text-[10px] text-muted-foreground/60 tabular-nums">
                    {formatTimestamp(msg.startTime!)}
                  </span>
                  <span className="text-[10px] text-muted-foreground/60">
                    {isUser ? (contactName || 'User') : agentName}
                  </span>
                </div>
              )}

              {/* Message bubble */}
              <div className={cn(
                'rounded-2xl px-4 py-3 text-sm leading-relaxed',
                isUser
                  ? 'bg-primary text-primary-foreground rounded-br-md'
                  : 'bg-muted text-foreground rounded-bl-md'
              )}>
                {msg.text}
              </div>

              {/* Per-message play button */}
              {hasTimestamp && onSeek && (
                <button
                  onClick={() => onSeek(msg.startTime!)}
                  className={cn(
                    'mt-1 flex items-center gap-1 text-[10px] text-muted-foreground/50 hover:text-primary transition-colors',
                    isUser ? 'flex-row-reverse' : 'flex-row'
                  )}
                >
                  <Play className="w-2.5 h-2.5 fill-current" />
                  <span>{formatTimestamp(msg.startTime!)} &ndash; {formatTimestamp(msg.endTime ?? msg.startTime!)}</span>
                </button>
              )}
            </div>
          </div>
        )
      })}
      <div ref={bottomRef} />
    </div>
  )
}
