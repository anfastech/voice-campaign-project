'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2, XCircle, Loader2, Save, Trash2, DownloadCloud,
  Eye, EyeOff, ExternalLink, Plug, Users, RefreshCw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'

interface HubspotStatus {
  isConnected: boolean
  portalId: string | null
  hubDomain: string | null
  scopes: string[]
  connectedAt: string
  lastSyncedAt: string | null
  tokenMasked: string
}

interface ClientRow {
  id: string
  name: string
  companyName: string | null
  email: string
  isActive: boolean
  hubspot: HubspotStatus | null
  contactCount: number
}

interface OverviewPayload {
  summary: { totalClients: number; connected: number; totalImportedContacts: number }
  clients: ClientRow[]
}

interface ImportResult {
  imported: number
  updated: number
  skipped: number
  total: number
  groupId?: string
}

export default function HubspotAdminPage() {
  const queryClient = useQueryClient()
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [tokens, setTokens] = useState<Record<string, string>>({})
  const [showTokens, setShowTokens] = useState<Record<string, boolean>>({})
  const [importResults, setImportResults] = useState<Record<string, ImportResult>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})

  const { data, isLoading } = useQuery<OverviewPayload>({
    queryKey: ['hubspot-admin'],
    queryFn: () => fetch('/api/admin/hubspot').then((r) => r.json()),
  })

  const setError = (clientId: string, msg: string | null) =>
    setErrors((prev) => {
      const next = { ...prev }
      if (msg) next[clientId] = msg
      else delete next[clientId]
      return next
    })

  const connect = useMutation({
    mutationFn: async ({ clientId, accessToken }: { clientId: string; accessToken: string }) => {
      const res = await fetch(`/api/clients/${clientId}/hubspot`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || 'Failed to connect')
      return body
    },
    onSuccess: (_data, { clientId }) => {
      setTokens((prev) => ({ ...prev, [clientId]: '' }))
      setError(clientId, null)
      queryClient.invalidateQueries({ queryKey: ['hubspot-admin'] })
    },
    onError: (err, { clientId }) => setError(clientId, (err as Error).message),
  })

  const disconnect = useMutation({
    mutationFn: async (clientId: string) => {
      const res = await fetch(`/api/clients/${clientId}/hubspot`, { method: 'DELETE' })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || 'Failed to disconnect')
      return body
    },
    onSuccess: (_data, clientId) => {
      setImportResults((prev) => {
        const next = { ...prev }
        delete next[clientId]
        return next
      })
      setError(clientId, null)
      queryClient.invalidateQueries({ queryKey: ['hubspot-admin'] })
    },
    onError: (err, clientId) => setError(clientId, (err as Error).message),
  })

  const importMut = useMutation({
    mutationFn: async (clientId: string): Promise<ImportResult> => {
      const res = await fetch(`/api/clients/${clientId}/hubspot/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maxRecords: 2000 }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || 'Import failed')
      return body as ImportResult
    },
    onSuccess: (result, clientId) => {
      setImportResults((prev) => ({ ...prev, [clientId]: result }))
      setError(clientId, null)
      queryClient.invalidateQueries({ queryKey: ['hubspot-admin'] })
      queryClient.invalidateQueries({ queryKey: ['contacts'] })
    },
    onError: (err, clientId) => setError(clientId, (err as Error).message),
  })

  const summary = data?.summary
  const clients = data?.clients ?? []

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <Plug className="w-5 h-5 text-orange-500" />
          <h2 className="text-xl font-bold text-foreground">HubSpot</h2>
        </div>
        <p className="text-sm text-muted-foreground mt-1">
          Connect each client&apos;s HubSpot portal to import their contacts and automatically log every call back as a note on the matching contact.
        </p>
      </div>

      {/* Summary tiles */}
      <div className="grid sm:grid-cols-3 gap-4">
        <SummaryTile
          label="Total clients"
          value={summary?.totalClients ?? 0}
          icon={Users}
          loading={isLoading}
        />
        <SummaryTile
          label="HubSpot connected"
          value={summary?.connected ?? 0}
          icon={CheckCircle2}
          accent="emerald"
          loading={isLoading}
        />
        <SummaryTile
          label="Imported contacts"
          value={summary?.totalImportedContacts ?? 0}
          icon={DownloadCloud}
          loading={isLoading}
        />
      </div>

      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-foreground uppercase tracking-wide">Clients</h3>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => queryClient.invalidateQueries({ queryKey: ['hubspot-admin'] })}
        >
          <RefreshCw className="w-3.5 h-3.5 mr-2" />
          Refresh
        </Button>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-20 rounded-lg animate-pulse bg-muted" />
          ))}
        </div>
      ) : clients.length === 0 ? (
        <Card className="shadow-none">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Users className="w-10 h-10 text-muted-foreground/30 mb-3" />
            <p className="text-sm text-muted-foreground">No clients yet. Create one to connect their HubSpot.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {clients.map((c) => {
            const connected = c.hubspot?.isConnected ?? false
            const expanded = expandedId === c.id
            const token = tokens[c.id] ?? ''
            const showToken = !!showTokens[c.id]
            const importResult = importResults[c.id]
            const errMsg = errors[c.id]

            return (
              <Card key={c.id} className="shadow-none">
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-sm font-semibold text-primary shrink-0">
                        {c.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium text-foreground truncate">{c.name}</p>
                        <p className="text-xs text-muted-foreground truncate">
                          {c.companyName ? `${c.companyName} · ${c.email}` : c.email}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      {connected ? (
                        <>
                          <Badge variant="default" className="gap-1 bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/20">
                            <CheckCircle2 className="w-3 h-3" />
                            Portal {c.hubspot?.portalId}
                          </Badge>
                          <Badge variant="secondary" className="gap-1">
                            <DownloadCloud className="w-3 h-3" />
                            {c.contactCount} contacts
                          </Badge>
                          <span className="text-xs text-muted-foreground hidden md:inline">
                            {c.hubspot?.lastSyncedAt
                              ? `synced ${new Date(c.hubspot.lastSyncedAt).toLocaleString()}`
                              : 'never synced'}
                          </span>
                        </>
                      ) : (
                        <Badge variant="secondary" className="gap-1">
                          <XCircle className="w-3 h-3" />
                          Not connected
                        </Badge>
                      )}

                      <Button
                        variant={expanded ? 'secondary' : 'outline'}
                        size="sm"
                        onClick={() => setExpandedId(expanded ? null : c.id)}
                      >
                        {expanded ? 'Close' : connected ? 'Manage' : 'Connect'}
                      </Button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="pt-3 border-t border-border space-y-3">
                      {connected ? (
                        <>
                          <div className="grid sm:grid-cols-3 gap-3 text-xs">
                            <div>
                              <Label className="text-xs">Portal</Label>
                              <p className="mt-1 text-foreground font-mono">
                                {c.hubspot?.portalId}
                                {c.hubspot?.hubDomain && (
                                  <a
                                    href={`https://${c.hubspot.hubDomain}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="ml-2 inline-flex items-center gap-1 underline-offset-2 hover:underline"
                                  >
                                    open <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </p>
                            </div>
                            <div>
                              <Label className="text-xs">Token</Label>
                              <p className="mt-1 text-foreground font-mono">{c.hubspot?.tokenMasked}</p>
                            </div>
                            <div>
                              <Label className="text-xs">Last sync</Label>
                              <p className="mt-1 text-foreground">
                                {c.hubspot?.lastSyncedAt
                                  ? new Date(c.hubspot.lastSyncedAt).toLocaleString()
                                  : 'Never'}
                              </p>
                            </div>
                          </div>

                          {importResult && (
                            <div className="text-xs p-3 rounded-lg bg-muted text-muted-foreground">
                              <strong className="text-foreground">Import complete:</strong>{' '}
                              {importResult.imported} new, {importResult.updated} updated,{' '}
                              {importResult.skipped} skipped of {importResult.total} processed.
                            </div>
                          )}

                          {errMsg && (
                            <div className="text-xs p-3 rounded-lg bg-destructive/10 text-destructive">
                              {errMsg}
                            </div>
                          )}

                          <div className="flex justify-between pt-1">
                            <Button
                              variant="destructive"
                              size="sm"
                              onClick={() => {
                                if (!confirm(`Disconnect HubSpot for ${c.name}? Pulled contacts stay; future call sync stops.`)) return
                                disconnect.mutate(c.id)
                              }}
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
                              size="sm"
                              onClick={() => importMut.mutate(c.id)}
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
                          <div className="space-y-2">
                            <Label htmlFor={`token-${c.id}`}>Private App access token</Label>
                            <div className="relative">
                              <Input
                                id={`token-${c.id}`}
                                type={showToken ? 'text' : 'password'}
                                value={token}
                                onChange={(e) => setTokens((prev) => ({ ...prev, [c.id]: e.target.value }))}
                                placeholder="pat-na1-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                                className="font-mono text-sm pr-10"
                              />
                              <Button
                                variant="ghost"
                                size="icon"
                                className="absolute right-1 top-1 h-7 w-7"
                                onClick={() => setShowTokens((prev) => ({ ...prev, [c.id]: !prev[c.id] }))}
                              >
                                {showToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                              </Button>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              Required scopes: <code>crm.objects.contacts.read</code>,{' '}
                              <code>crm.objects.contacts.write</code>. Generate in HubSpot:
                              Settings → Integrations → Private Apps.
                            </p>
                          </div>

                          {errMsg && (
                            <div className="text-xs p-3 rounded-lg bg-destructive/10 text-destructive">
                              {errMsg}
                            </div>
                          )}

                          <div className="flex justify-end pt-1">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => connect.mutate({ clientId: c.id, accessToken: token.trim() })}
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
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}

function SummaryTile({
  label, value, icon: Icon, accent, loading,
}: {
  label: string
  value: number
  icon: React.ComponentType<{ className?: string }>
  accent?: 'emerald'
  loading?: boolean
}) {
  return (
    <Card className="shadow-none">
      <CardContent className="p-4 flex items-center gap-3">
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
          accent === 'emerald' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-muted text-muted-foreground'
        }`}>
          <Icon className="w-5 h-5" />
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="text-xl font-bold text-foreground">
            {loading ? <span className="inline-block w-8 h-5 rounded bg-muted animate-pulse" /> : value}
          </p>
        </div>
      </CardContent>
    </Card>
  )
}
