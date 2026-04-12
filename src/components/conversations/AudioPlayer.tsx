'use client'

import { useState, useRef, useEffect, useImperativeHandle, forwardRef } from 'react'
import { Play, Pause, Volume2, VolumeX, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

interface AudioPlayerProps {
  src: string
  duration?: number | null
}

export interface AudioPlayerHandle {
  seekTo: (time: number) => void
}

export const AudioPlayer = forwardRef<AudioPlayerHandle, AudioPlayerProps>(
  function AudioPlayer({ src, duration }, ref) {
    const containerRef = useRef<HTMLDivElement>(null)
    const wavesurferRef = useRef<any>(null)
    const [isPlaying, setIsPlaying] = useState(false)
    const [currentTime, setCurrentTime] = useState(0)
    const [audioDuration, setAudioDuration] = useState(duration || 0)
    const [isLoading, setIsLoading] = useState(true)
    const [isMuted, setIsMuted] = useState(false)
    const [error, setError] = useState<string | null>(null)

    useImperativeHandle(ref, () => ({
      seekTo(time: number) {
        const ws = wavesurferRef.current
        if (!ws || audioDuration <= 0) return
        ws.seekTo(time / audioDuration)
        ws.play()
      },
    }), [audioDuration])

    useEffect(() => {
      if (!containerRef.current) return

      let ws: any = null
      let destroyed = false

      async function init() {
        const WaveSurfer = (await import('wavesurfer.js')).default
        if (destroyed || !containerRef.current) return

        ws = WaveSurfer.create({
          container: containerRef.current,
          waveColor: 'hsl(var(--muted-foreground) / 0.25)',
          progressColor: 'hsl(var(--primary))',
          cursorColor: 'hsl(var(--primary))',
          cursorWidth: 1,
          barWidth: 2,
          barGap: 1,
          barRadius: 2,
          height: 40,
          normalize: true,
          fetchParams: {
            credentials: 'same-origin' as RequestCredentials,
          },
        })

        ws.on('ready', () => {
          if (destroyed) return
          setIsLoading(false)
          setAudioDuration(ws.getDuration())
        })

        ws.on('timeupdate', (time: number) => {
          if (!destroyed) setCurrentTime(time)
        })

        ws.on('play', () => { if (!destroyed) setIsPlaying(true) })
        ws.on('pause', () => { if (!destroyed) setIsPlaying(false) })
        ws.on('finish', () => { if (!destroyed) setIsPlaying(false) })

        ws.on('error', (err: any) => {
          if (destroyed) return
          const msg = err?.message || String(err)
          if (msg.includes('abort') || msg.includes('Abort')) return
          console.error('WaveSurfer error:', err)
          setIsLoading(false)
          setError('Failed to load recording')
        })

        wavesurferRef.current = ws

        try {
          ws.load(src)
        } catch { /* load can throw on abort */ }
      }

      init()

      return () => {
        destroyed = true
        if (ws) {
          try { ws.destroy() } catch { /* already destroyed */ }
        }
        wavesurferRef.current = null
      }
    }, [src])

    const togglePlay = () => {
      wavesurferRef.current?.playPause()
    }

    const toggleMute = () => {
      const ws = wavesurferRef.current
      if (!ws) return
      const newMuted = !isMuted
      ws.setMuted(newMuted)
      setIsMuted(newMuted)
    }

    if (error) {
      return (
        <div className="border-t border-border px-4 py-3 flex items-center gap-3 bg-background">
          <p className="text-xs text-muted-foreground">{error}</p>
        </div>
      )
    }

    return (
      <div className="border-t border-border px-4 py-3 flex items-center gap-3 bg-background">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0"
          onClick={togglePlay}
          disabled={isLoading}
        >
          {isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : isPlaying ? (
            <Pause className="h-4 w-4" />
          ) : (
            <Play className="h-4 w-4" />
          )}
        </Button>

        <span className="text-xs text-muted-foreground tabular-nums w-10 shrink-0">
          {formatTime(currentTime)}
        </span>

        <div ref={containerRef} className="flex-1 min-w-0" />

        <span className="text-xs text-muted-foreground tabular-nums w-10 shrink-0 text-right">
          {formatTime(audioDuration)}
        </span>

        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0"
          onClick={toggleMute}
          disabled={isLoading}
        >
          {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
        </Button>
      </div>
    )
  }
)
