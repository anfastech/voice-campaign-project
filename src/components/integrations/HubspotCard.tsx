'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2, XCircle, Loader2, Save, Trash2, DownloadCloud,
  Eye, EyeOff, ExternalLink,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'

interface HubspotIntegration {
  isConnected: boolean
  portalId?: string | null
  hubDomain?: string | null
  scopes?: string[]
  connectedAt?: string
  lastSyncedAt?: string | null
  tokenMasked?: string
}

interface ImportResult {
  imported: number
  updated: number
  skipped: number
  total: number
  groupId?: string
}

export function HubspotCard() {
  const queryClient = useQueryClient()
  const [token, setToken] = useState('')
  const [showToken, setShowToken] = useState(false)
  const [importResult, setImportResult] = useState<ImportResult | null>(null)

  const { data, isLoading } = useQuery<HubspotIntegration>({
    queryKey: ['hubspot'],
    queryFn: () => fetch('/api/integrations/hubspot').then((r) => r.json()),
  })

  const connect = useMutation({
    mutationFn: async (accessToken: string) => {
      const res = await fetch('/api/integrations/hubspot', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || 'Failed to connect')
      return body
    },
    onSuccess: () => {
      setToken('')
      queryClient.invalidateQueries({ queryKey: ['hubspot'] })
    },
  })

  const disconnect = useMutation({
    mutationFn: () => fetch('/api/integrations/hubspot', { method: 'DELETE' }),
    onSuccess: () => {
      setImportResult(null)
      queryClient.invalidateQueries({ queryKey: ['hubspot'] })
    },
  })

  const importMut = useMutation({
    mutationFn: async (): Promise<ImportResult> => {
      const res = await fetch('/api/integrations/hubspot/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maxRecords: 2000 }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || 'Import failed')
      return body as ImportResult
    },
    onSuccess: (result) => {
      setImportResult(result)
      queryClient.invalidateQueries({ queryKey: ['hubspot'] })
      queryClient.invalidateQueries({ queryKey: ['contacts'] })
    },
  })

  const handleConnect = () => {
    if (!token.trim()) return
    connect.mutate(token.trim())
  }

  const handleDisconnect = () => {
    if (!confirm('Disconnect HubSpot? Pulled contacts stay, but new imports and call sync will stop.')) return
    disconnect.mutate()
  }

  if (isLoading) {
    return <div className="h-32 rounded-xl animate-pulse bg-muted border border-border" />
  }

  const connected = data?.isConnected ?? false

  return (
    <Card className="shadow-none">
      <CardContent className="p-5 space-y-4">
        {connected ? (
          <>
            <div className="flex items-center justify-between gap-2 p-3 rounded-lg text-sm bg-emerald-500/10 text-emerald-600">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Connected to portal {data?.portalId}
                  {data?.hubDomain ? ` (${data.hubDomain})` : ''}
                </span>
              </div>
              {data?.hubDomain && (
                <a
                  href={`https://${data.hubDomain}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs underline-offset-2 hover:underline inline-flex items-center gap-1"
                >
                  Open <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs text-muted-foreground">
              <div>
                <Label className="text-xs">Token</Label>
                <p className="font-mono mt-1 text-foreground">{data?.tokenMasked}</p>
              </div>
              <div>
                <Label className="text-xs">Last sync</Label>
                <p className="mt-1 text-foreground">
                  {data?.lastSyncedAt ? new Date(data.lastSyncedAt).toLocaleString() : 'Never'}
                </p>
              </div>
            </div>

            {importResult && (
              <div className="text-xs p-3 rounded-lg bg-muted text-muted-foreground space-y-0.5">
                <p>
                  <strong className="text-foreground">Import complete:</strong>{' '}
                  {importResult.imported} new, {importResult.updated} updated,{' '}
                  {importResult.skipped} skipped of {importResult.total} processed.
                </p>
                <p>Contacts added to the &quot;HubSpot&quot; group.</p>
              </div>
            )}

            {importMut.isError && (
              <div className="text-xs p-3 rounded-lg bg-destructive/10 text-destructive">
                {(importMut.error as Error).message}
              </div>
            )}

            <div className="flex justify-between pt-1">
              <Button
                variant="destructive"
                onClick={handleDisconnect}
                disabled={disconnect.isPending}
              >
                {disconnect.isPending ? (
                  <Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5 mr-2" />
                )}
                Disconnect
              </Button>
              <Button
                variant="secondary"
                onClick={() => importMut.mutate()}
                disabled={importMut.isPending}
              >
                {importMut.isPending ? (
                  <Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />
                ) : (
                  <DownloadCloud className="w-3.5 h-3.5 mr-2" />
                )}
                {importMut.isPending ? 'Importing...' : 'Import contacts'}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2 p-3 rounded-lg text-sm bg-muted text-muted-foreground">
              <XCircle className="w-4 h-4 shrink-0" />
              Not connected. Paste a HubSpot Private App access token to enable contact import and
              automatic call logging back to HubSpot.
            </div>

            <div className="space-y-2">
              <Label htmlFor="hubspot-token">Private App access token</Label>
              <div className="relative">
                <Input
                  id="hubspot-token"
                  type={showToken ? 'text' : 'password'}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="pat-na1-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  className="font-mono text-sm pr-10"
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1 h-7 w-7"
                  onClick={() => setShowToken((s) => !s)}
                >
                  {showToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Required scopes: <code>crm.objects.contacts.read</code>,{' '}
                <code>crm.objects.contacts.write</code>. Create the token in HubSpot under
                Settings → Integrations → Private Apps.
              </p>
            </div>

            {connect.isError && (
              <div className="text-xs p-3 rounded-lg bg-destructive/10 text-destructive">
                {(connect.error as Error).message}
              </div>
            )}

            <div className="flex justify-end pt-1">
              <Button
                variant="secondary"
                onClick={handleConnect}
                disabled={!token.trim() || connect.isPending}
              >
                {connect.isPending ? (
                  <Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5 mr-2" />
                )}
                {connect.isPending ? 'Verifying...' : 'Connect'}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
