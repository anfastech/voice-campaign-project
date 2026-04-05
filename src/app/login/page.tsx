'use client'

import { useState } from 'react'
import { signIn } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'

export default function LoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [debugLog, setDebugLog] = useState<string[]>([])

  function log(msg: string) {
    setDebugLog((prev) => [...prev, `[${new Date().toLocaleTimeString()}] ${msg}`])
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setDebugLog([])
    setLoading(true)

    try {
      log('Calling signIn("credentials")...')
      const start = Date.now()

      const result = await signIn('credentials', {
        email,
        password,
        redirect: false,
      })

      log(`Result (${Date.now() - start}ms): ${JSON.stringify(result)}`)

      if (!result || result.error) {
        log(`Login failed: ${result?.error || 'unknown error'}`)
        setError('Invalid email or password')
        setLoading(false)
        return
      }

      // Fetch session to determine role and redirect
      log('Login successful — fetching session...')
      const sessionRes = await fetch('/api/auth/session')
      const session = await sessionRes.json()
      log(`Session: ${JSON.stringify(session)}`)

      const role = session?.user?.role
      const dest = role === 'client' ? '/client/dashboard' : '/analytics'
      log(`Redirecting to ${dest}...`)
      router.push(dest)
      router.refresh()
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      log(`EXCEPTION: ${msg}`)
      setError(`Login failed: ${msg}`)
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-4">
        <Card className="shadow-none border">
          <CardHeader className="text-center pb-2">
            <div className="mx-auto w-10 h-10 rounded-lg bg-primary flex items-center justify-center mb-3">
              <Zap className="w-5 h-5 text-primary-foreground" fill="currentColor" />
            </div>
            <CardTitle className="text-xl">Sign in</CardTitle>
            <CardDescription>Access your dashboard</CardDescription>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>

              {error && (
                <p className="text-sm text-destructive">{error}</p>
              )}

              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? 'Signing in...' : 'Sign in'}
              </Button>
            </form>
          </CardContent>
        </Card>

        {debugLog.length > 0 && (
          <Card className="shadow-none border">
            <CardContent className="pt-4">
              <p className="text-xs font-semibold text-muted-foreground mb-2">Debug Log</p>
              <pre className="text-xs bg-muted p-3 rounded-lg overflow-auto max-h-80 whitespace-pre-wrap break-all">
                {debugLog.join('\n')}
              </pre>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
