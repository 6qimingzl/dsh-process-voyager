import { redactSecrets } from '../core/redact.ts'
import type { T } from './components/parts.tsx'
interface ProvenanceLike { source?: string; destination?: string; provider?: string; model?: string; language?: string; length?: string; promptVersion?: string; coveredSeq?: number }
interface OriginLike { provenance?: ProvenanceLike; sourceModel?: string; coveredSeq?: number }
const safe = (s: unknown) => typeof s === 'string' ? redactSecrets(s).replace(/[\r\n\t]+/g,' ').slice(0,120) : ''
const providerId = (id: unknown): string | undefined =>
 typeof id === 'string' && /^[a-z0-9_][a-z0-9_.-]{0,127}$/i.test(id) && redactSecrets(id) === id ? id : undefined

/** Format a receiver label; never render raw URL credentials, provider profile paths or query values. */
function receiver(p: ProvenanceLike): string | undefined {
 const s = p.destination
 if (typeof s !== 'string' || s.length > 2048) return
 if (p.source === 'local') {
  // Current dispatcher keys the receiver by protocol; pre-r10 snapshots can contain just a base URL.
  const prefixed = /^(local-(?:openai|ollama)):(https?:\/\/.+)$/i.exec(s)
  if (prefixed && p.provider !== prefixed[1]) return
  const value = prefixed ? prefixed[2] : s
  if (!/^https?:\/\//i.test(value) || /[\u0000-\u0020\u007f\\]/u.test(value)) return
  try {
   const u = new URL(value)
   if (!['localhost','127.0.0.1','[::1]'].includes(u.hostname.toLowerCase())) return
   // A current host never emits query/credentials/fragment or an arbitrary path in its canonical route.
   if (prefixed && (u.username || u.password || u.search || u.hash ||
       (prefixed[1] === 'local-openai' ? !/^\/(?:v1\/?)?$/.test(u.pathname) : u.pathname !== '/'))) return
   // Older bare inputs are reduced to a validated loopback origin; no other URL component is echoed.
   return u.origin
  } catch { return }
 }
 if (p.source !== 'follow' && p.source !== 'configured') return
 const id = providerId(p.provider)
 if (!id) return
 const base = 'DSH:' + id
 if (s === base || s === base + ' · current host') return base
 if (!s.startsWith(base)) return
 const opaque = /^ · profile:([0-9a-f]{16})$/i.exec(s.slice(base.length))
 return opaque ? base + ' #' + opaque[1].toLowerCase() : undefined
}
export function formatSummaryOrigin(ai: OriginLike | undefined, t:T): string {
 if (!ai) return ''
 const p=ai.provenance, val=(s:unknown)=>safe(s)||t('origin.unknown')
 if (!p) return t('origin.history') + ' · ' + t('origin.model') + ': '+ val(ai.sourceModel)
 const source=['follow','configured','local'].includes(p.source||'') ? t('origin.'+p.source) : t('origin.unknown')
 const length=['concise','balanced','detailed'].includes(p.length||'') ? t('origin.'+p.length) : t('origin.unknown')
 const dest=receiver(p)
 return [source, ...(dest?[t('origin.destination')+' '+dest]:[]), val(providerId(p.provider))+' / '+val(p.model), length, val(p.language), t('origin.prompt')+' '+val(p.promptVersion), t('origin.covered')+' '+(Number.isFinite(p.coveredSeq)?String(p.coveredSeq):t('origin.unknown'))].join(' · ')
}
