'use client'

import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Activity, Webhook, Shield, CheckCircle2, XCircle,
  Moon, Sun, Globe, Save, Loader2, Eye, EyeOff,
  Volume2, Bot, Phone, Trash2, Plug,
} from 'lucide-react'
import { HubspotCard } from '@/components/integrations/HubspotCard'
import type { LucideIcon } from 'lucide-react'
import { useTheme } from 'next-themes'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'

function IntegrationCard({ name, icon: Icon, connected }: { name: string; icon: LucideIcon; connected: boolean }) {
  return (
    <Card className="shadow-none">
      <CardContent className="p-4 flex items-center gap-3">
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
          connected ? 'bg-emerald-500/10 text-emerald-600' : 'bg-muted text-muted-foreground'
        }`}>
          <Icon className="w-5 h-5" />
        </div>
        <div>
          <p className="text-sm font-semibold text-foreground">{name}</p>
          <Badge variant={connected ? 'default' : 'secondary'} className="mt-1 text-[10px] gap-1">
            {connected ? <><CheckCircle2 className="w-3 h-3" /> Connected</> : <><XCircle className="w-3 h-3" /> Not connected</>}
          </Badge>
        </div>
      </CardContent>
    </Card>
  )
}

export default function SettingsPage() {
  const queryClient = useQueryClient()
  const { theme, setTheme } = useTheme()

  const { data, isLoading } = useQuery({
    queryKey: ['settings'],
    queryFn: () => fetch('/api/settings').then((r) => r.json()),
  })

  const [webhookUrl, setWebhookUrl] = useState('')
  const [webhookSecret, setWebhookSecret] = useState('')
  const [showSecret, setShowSecret] = useState(false)

  // Telephony state
  const [twilioSid, setTwilioSid] = useState('')
  const [twilioToken, setTwilioToken] = useState('')
  const [showTwilioToken, setShowTwilioToken] = useState(false)

  const { data: telephonyData, isLoading: telephonyLoading } = useQuery({
    queryKey: ['telephony'],
    queryFn: () => fetch('/api/settings/telephony').then((r) => r.json()),
  })

  const saveTelephonyMutation = useMutation({
    mutationFn: (body: { accountSid: string; authToken: string }) =>
      fetch('/api/settings/telephony', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).then((r) => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['telephony'] })
      queryClient.invalidateQueries({ queryKey: ['settings'] })
      setTwilioSid('')
      setTwilioToken('')
    },
  })

  const removeTelephonyMutation = useMutation({
    mutationFn: () =>
      fetch('/api/settings/telephony', { method: 'DELETE' }).then((r) => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['telephony'] })
      queryClient.invalidateQueries({ queryKey: ['settings'] })
    },
  })

  useEffect(() => {
    if (data?.webhook) {
      setWebhookUrl(data.webhook.url || '')
    }
  }, [data])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, string | null>) =>
      fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).then((r) => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings'] })
      setWebhookSecret('')
    },
  })

  const handleSaveWebhook = () => {
    const body: Record<string, string | null> = { webhookUrl: webhookUrl || null }
    if (webhookSecret) body.webhookSecret = webhookSecret
    saveMutation.mutate(body)
  }

  const handleSaveTelephony = () => {
    if (!twilioSid || !twilioToken) return
    saveTelephonyMutation.mutate({ accountSid: twilioSid, authToken: twilioToken })
  }

  const handleRemoveTelephony = () => {
    if (!confirm('Remove Twilio configuration? Outbound calls will stop working until you reconfigure.')) return
    removeTelephonyMutation.mutate()
  }

  if (isLoading) {
    return (
      <div className="space-y-6 max-w-3xl">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="h-32 rounded-xl animate-pulse bg-muted border border-border" />
        ))}
      </div>
    )
  }

  const integrations = data?.integrations ?? {}
  const webhook = data?.webhook ?? {}

  return (
    <div className="space-y-8 max-w-3xl">
      {/* Integrations */}
      <section>
        <div className="mb-4">
          <h2 className="text-base font-bold text-foreground">Integrations</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Status of connected services</p>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <IntegrationCard name="Voice Engine" icon={Volume2} connected={integrations.voiceEngine?.connected ?? false} />
          <IntegrationCard name="AI Model" icon={Bot} connected={integrations.aiModel?.connected ?? false} />
          <IntegrationCard name="Telephony" icon={Phone} connected={integrations.telephony?.connected ?? false} />
          <IntegrationCard name="HubSpot" icon={Plug} connected={integrations.hubspot?.connected ?? false} />
        </div>
      </section>

      <Separator />

      {/* HubSpot */}
      <section>
        <div className="mb-4">
          <h2 className="text-base font-bold text-foreground">HubSpot</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Import contacts from HubSpot and log every call back as a note on the matching contact.
          </p>
        </div>
        <HubspotCard />
      </section>

      <Separator />

      {/* Telephony (Twilio) */}
      <section>
        <div className="mb-4">
          <h2 className="text-base font-bold text-foreground">Telephony</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Configure your Twilio account for outbound calls
          </p>
        </div>

        <Card className="shadow-none">
          <CardContent className="p-5 space-y-4">
            {telephonyLoading ? (
              <div className="h-20 rounded-lg animate-pulse bg-muted" />
            ) : telephonyData?.configured ? (
              <>
                <div className="flex items-center gap-2 p-3 rounded-lg text-sm bg-emerald-500/10 text-emerald-600">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  Twilio is configured on Ultravox
                </div>
                <div className="space-y-2">
                  <Label>Account SID</Label>
                  <Input
                    value={telephonyData.accountSid || ''}
                    readOnly
                    className="font-mono text-sm bg-muted cursor-default"
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  To update credentials, enter new values below and save.
                </p>
                <div className="space-y-2">
                  <Label htmlFor="twilio-sid-update">New Account SID</Label>
                  <Input
                    id="twilio-sid-update"
                    value={twilioSid}
                    onChange={(e) => setTwilioSid(e.target.value)}
                    placeholder="ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                    className="font-mono text-sm"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="twilio-token-update">New Auth Token</Label>
                  <div className="relative">
                    <Input
                      id="twilio-token-update"
                      type={showTwilioToken ? 'text' : 'password'}
                      value={twilioToken}
                      onChange={(e) => setTwilioToken(e.target.value)}
                      placeholder="Enter auth token"
                      className="font-mono text-sm pr-10"
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      className="absolute right-1 top-1 h-7 w-7"
                      onClick={() => setShowTwilioToken(!showTwilioToken)}
                    >
                      {showTwilioToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </Button>
                  </div>
                </div>
                <div className="flex justify-between pt-1">
                  <Button
                    variant="destructive"
                    onClick={handleRemoveTelephony}
                    disabled={removeTelephonyMutation.isPending}
                  >
                    {removeTelephonyMutation.isPending ? (
                      <Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5 mr-2" />
                    )}
                    Remove
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={handleSaveTelephony}
                    disabled={!twilioSid || !twilioToken || saveTelephonyMutation.isPending}
                  >
                    {saveTelephonyMutation.isPending ? (
                      <Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5 mr-2" />
                    )}
                    {saveTelephonyMutation.isPending ? 'Saving...' : 'Update Credentials'}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 p-3 rounded-lg text-sm bg-muted text-muted-foreground">
                  <XCircle className="w-4 h-4 shrink-0" />
                  Twilio is not configured. Add your credentials to enable outbound calls.
                </div>
                <div className="space-y-2">
                  <Label htmlFor="twilio-sid">Account SID</Label>
                  <Input
                    id="twilio-sid"
                    value={twilioSid}
                    onChange={(e) => setTwilioSid(e.target.value)}
                    placeholder="ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                    className="font-mono text-sm"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="twilio-token">Auth Token</Label>
                  <div className="relative">
                    <Input
                      id="twilio-token"
                      type={showTwilioToken ? 'text' : 'password'}
                      value={twilioToken}
                      onChange={(e) => setTwilioToken(e.target.value)}
                      placeholder="Enter auth token"
                      className="font-mono text-sm pr-10"
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      className="absolute right-1 top-1 h-7 w-7"
                      onClick={() => setShowTwilioToken(!showTwilioToken)}
                    >
                      {showTwilioToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </Button>
                  </div>
                </div>
                <div className="flex justify-end pt-1">
                  <Button
                    variant="secondary"
                    onClick={handleSaveTelephony}
                    disabled={!twilioSid || !twilioToken || saveTelephonyMutation.isPending}
                  >
                    {saveTelephonyMutation.isPending ? (
                      <Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5 mr-2" />
                    )}
                    {saveTelephonyMutation.isPending ? 'Saving...' : 'Save Credentials'}
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </section>

      <Separator />

      {/* Webhook Configuration — editable */}
      <section>
        <div className="mb-4">
          <h2 className="text-base font-bold text-foreground">Webhooks</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Receive notifications when calls and campaigns complete
          </p>
        </div>

        <Card className="shadow-none">
          <CardContent className="p-5 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="webhook-url">Webhook URL</Label>
              <Input
                id="webhook-url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://your-api.com/webhooks/voice"
                className="font-mono text-sm"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="webhook-secret">
                Webhook Secret
                {webhook.hasSecret && (
                  <span className="text-xs text-muted-foreground ml-2">(currently set)</span>
                )}
              </Label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Input
                    id="webhook-secret"
                    type={showSecret ? 'text' : 'password'}
                    value={webhookSecret}
                    onChange={(e) => setWebhookSecret(e.target.value)}
                    placeholder={webhook.hasSecret ? '••••••••••••' : 'Enter a secret for signature verification'}
                    className="font-mono text-sm pr-10"
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="absolute right-1 top-1 h-7 w-7"
                    onClick={() => setShowSecret(!showSecret)}
                  >
                    {showSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2 p-3 rounded-lg text-xs bg-muted border border-border">
              <Activity className="w-3.5 h-3.5 shrink-0 mt-0.5 text-muted-foreground" />
              <div className="text-muted-foreground">
                <p className="font-semibold mb-0.5 text-foreground">Supported Events</p>
                <p>
                  <code className="text-xs bg-background px-1 py-0.5 rounded border">call.completed</code>,{' '}
                  <code className="text-xs bg-background px-1 py-0.5 rounded border">call.failed</code>,{' '}
                  <code className="text-xs bg-background px-1 py-0.5 rounded border">call.no_answer</code>,{' '}
                  <code className="text-xs bg-background px-1 py-0.5 rounded border">campaign.completed</code>
                </p>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <Button onClick={handleSaveWebhook} disabled={saveMutation.isPending}>
                {saveMutation.isPending ? (
                  <Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5 mr-2" />
                )}
                {saveMutation.isPending ? 'Saving...' : 'Save Webhook'}
              </Button>
            </div>
          </CardContent>
        </Card>
      </section>

      <Separator />

      {/* Appearance */}
      <section>
        <div className="mb-4">
          <h2 className="text-base font-bold text-foreground">Appearance</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Customize how the dashboard looks</p>
        </div>

        <Card className="shadow-none">
          <CardContent className="p-5">
            <p className="text-xs font-semibold mb-3 text-foreground">Theme</p>
            <div className="grid grid-cols-3 gap-3">
              {[
                { value: 'light', label: 'Light', icon: Sun, previewClass: 'bg-white border-gray-200' },
                { value: 'dark', label: 'Dark', icon: Moon, previewClass: 'bg-zinc-900 border-zinc-700' },
                { value: 'system', label: 'System', icon: Globe, previewClass: 'bg-gradient-to-br from-white from-50% to-zinc-900 to-50% border-gray-400' },
              ].map((t) => {
                const Icon = t.icon
                const active = theme === t.value
                return (
                  <button
                    key={t.value}
                    onClick={() => setTheme(t.value)}
                    className={`flex flex-col items-center gap-2 p-4 rounded-xl transition-all ${
                      active
                        ? 'bg-primary/10 border-2 border-primary/40'
                        : 'bg-muted border-2 border-border hover:border-muted-foreground/30'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-xl border ${t.previewClass}`} />
                    <div className="flex items-center gap-1.5">
                      <Icon className={`w-3 h-3 ${active ? 'text-primary' : 'text-muted-foreground'}`} />
                      <span className={`text-xs font-medium ${active ? 'text-primary' : 'text-muted-foreground'}`}>
                        {t.label}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  )
}
