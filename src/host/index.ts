import type { IncomingMessage, ServerResponse } from 'node:http'
import { API_PREFIX, VoyagerHost } from './manager.ts'
import { PluginStorage, defaultDataDir } from './storage.ts'

export const name = 'dsh-process-voyager'

/**
 * Host half: read-only observer of the session log + one authenticated HTTP
 * API consumed by the Client half. No prompts/tools/session events are added.
 */
export function apply(ctx: any, config: any = {}): void {
  const dataDir = typeof config?.dataDir === 'string' && config.dataDir ? config.dataDir : defaultDataDir()
  const store = new PluginStorage(dataDir,{deferLoad:true})
  const host = new VoyagerHost(ctx, store, { requireProfileConsent: true })
  ctx.effect(() => host.start(), 'dsh-process-voyager: subscriptions and timer')
  ctx.inject(['webServer'], (scoped: any) => {
    scoped.effect(
      () => scoped.webServer.register({
        kind: 'prefix',
        path: API_PREFIX,
        auth: 'required',
        handler: (req: IncomingMessage, res: ServerResponse, peer: unknown) => host.handleHttp(req, res, peer),
      }),
      'dsh-process-voyager: HTTP API',
    )
  })
}
