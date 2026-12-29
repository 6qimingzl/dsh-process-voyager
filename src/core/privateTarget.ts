/**
 * P023-A: private-target policy, public projection labels and text scrubbing.
 *
 * A private target (`.env*`, private keys, credentials/secrets, `.ssh`/`.aws`/
 * `.gnupg`, home-like absolute paths) must never appear in a public field,
 * snapshot, cache, export, diagnostics or model request. Public fields may only
 * carry a per-operation, non-reversible placeholder (`私有目标#<seq>-<i>`);
 * placeholders are display labels only and are never a real target identity or
 * a cross-call matching key. Internal same-operation identity stays in the
 * existing non-enumerable recovery metadata (facts.ts) and is never serialized.
 */

const PLACEHOLDER_PREFIX = '私有目标#'
const PLACEHOLDER_RE = /^私有目标#(?:[0-9]+-[0-9]+|历史-[0-9]+)$/u
const PLACEHOLDER_ANY = /私有目标#(?:[0-9]+-[0-9]+|历史-[0-9]+)/u

/** Per-operation, non-reversible placeholder. `ordinal` is 1-based within the call. */
export function privateTargetPlaceholder(seq: number, ordinal: number): string {
  const safeSeq = Number.isSafeInteger(seq) && seq >= 0 ? seq : 0
  const safeOrdinal = Number.isSafeInteger(ordinal) && ordinal > 0 ? ordinal : 1
  return `${PLACEHOLDER_PREFIX}${safeSeq}-${safeOrdinal}`
}

/** True only for an exact placeholder label (never a real target path). */
export function isPrivatePlaceholder(value: unknown): boolean {
  return typeof value === 'string' && PLACEHOLDER_RE.test(value.trim())
}

export function containsPrivatePlaceholder(value: unknown): boolean {
  return typeof value === 'string' && PLACEHOLDER_ANY.test(value)
}

/** Stable within one operation only; used to map raw paths -> placeholders. */
export function normalizePrivateTargetKey(raw: string): string {
  let p = raw.trim().normalize('NFKC').replace(/\\/gu, '/').replace(/\/{2,}/gu, '/')
  if (/^[A-Za-z]:\//.test(p)) p = p[0].toLowerCase() + p.slice(1)
  if (p.length > 1) p = p.replace(/\/+$/u, '')
  return p
}

const POSIX_PRIVATE_ROOTS = new Set(['home', 'users', 'root', 'tmp', 'var', 'etc', 'private', 'mnt'])

/**
 * Whether a raw path/target is private under P023 policy. Ordinary project
 * paths (relative, `/a`, `/abs/...`, `D:/Work/...`, `C:/Repo/...`) stay public.
 */
export function isPrivateTargetPath(raw: unknown): boolean {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  if (!trimmed) return false
  if (PLACEHOLDER_RE.test(trimmed)) return true
  const folded = trimmed.normalize('NFKC').replace(/\\/gu, '/').replace(/\/{2,}/gu, '/')
  const lower = folded.toLowerCase()
  if (/^[a-z]:(?:\/|$)/.test(lower)) {
    const first = lower.slice(2).replace(/^\/+/u, '').split('/')[0] ?? ''
    if (first === 'users' || first === 'anonhome' || first === 'documents and settings' || first === 'home' || first === 'root') return true
  }
  if (lower.startsWith('//')) {
    const first = lower.slice(2).split('/')[0] ?? ''
    if (first === 'users' || first === 'anonhome' || first === 'home') return true
  }
  if (lower.startsWith('/')) {
    const first = lower.slice(1).split('/')[0] ?? ''
    if (POSIX_PRIVATE_ROOTS.has(first)) return true
  }
  if (/^(?:~|\$home|\$\{home\}|%userprofile%|%homepath%)(?:[\\/]|$)/i.test(trimmed)) return true
  const segs = lower.split('/').filter(Boolean)
  if (segs.some((s) => s === '.ssh' || s === '.aws' || s === '.gnupg' || s === '.kube')) return true
  if (segs.slice(0, -1).some((s) => s === 'secrets' || s === 'credentials')) return true
  const base = segs[segs.length - 1] ?? ''
  if (!base) return false
  if (/^\.env/u.test(base)) return true
  if (/^(?:id_rsa|id_ed25519|id_ecdsa|id_dsa)(?:\..*)?$/u.test(base)) return true
  if (/^(?:credentials?|secrets)(?:\..*)?$/u.test(base)) return true
  if (/\.(?:pem|key|pfx|p12|keystore|kdbx)$/u.test(base)) return true
  if (/^keystore(?:\..*)?$/u.test(base)) return true
  return false
}

export interface PrivateRefSpan {
  start: number
  end: number
  text: string
}

const TOKEN_RE = /[^\s"'`;,)）\]}<>]+/gu
const INNER_RE = /(?:^|[^A-Za-z0-9_.-])(\.env(?:\.[A-Za-z0-9_-]+)*|id_(?:rsa|ed25519|ecdsa|dsa)(?:\.[A-Za-z0-9]+)?|[^\s"'`;,)）\]}<>\\/]+\.(?:pem|key|pfx|p12|keystore|kdbx)|(?:credentials?|secrets)\.[A-Za-z0-9_-]+|(?:credentials?|secrets)(?=[\\/]))/giu
const LEAD_TRIM = /^[\s"'`=:,;(\[{（【]+/u
const TAIL_TRIM = /[.,;:!?，。；：、)）\]}>"'`】]+$/u

function pushSpan(out: PrivateRefSpan[], text: string, start: number, end: number): void {
  while (start < end && LEAD_TRIM.test(text[start])) start += 1
  while (end > start && TAIL_TRIM.test(text[end - 1])) end -= 1
  if (end <= start) return
  const value = text.slice(start, end)
  if (!value || isPrivatePlaceholder(value)) return
  if (!isPrivateTargetPath(value) && !INNER_RE_SAFE(value)) return
  INNER_RE.lastIndex = 0
  out.push({ start, end, text: value })
}

function INNER_RE_SAFE(value: string): boolean {
  const probe = new RegExp(INNER_RE.source, INNER_RE.flags)
  const m = probe.exec(value)
  if (!m) return false
  const token = m[1] ?? ''
  if (!token || isPrivatePlaceholder(token)) return false
  return isPrivateTargetPath(token)
}

function mergeSpans(spans: PrivateRefSpan[]): PrivateRefSpan[] {
  // Prefer the longest span when candidates overlap (e.g. full home path over
  // its basename); never return overlapping replacements.
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end)
  const out: PrivateRefSpan[] = []
  for (const span of sorted) {
    const prev = out[out.length - 1]
    if (!prev) { out.push(span); continue }
    if (span.start < prev.end) {
      if (span.end > prev.end) prev.end = span.end
      continue
    }
    out.push(span)
  }
  return out
}

/** Locate private target references in arbitrary text (for scrubbing/guards). */
export function extractPrivateRefs(text: string): PrivateRefSpan[] {
  if (typeof text !== 'string' || !text) return []
  const spans: PrivateRefSpan[] = []
  TOKEN_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = TOKEN_RE.exec(text)) !== null) {
    const rawStart = m.index
    const rawEnd = rawStart + m[0].length
    const token = m[0].replace(LEAD_TRIM, '').replace(TAIL_TRIM, '')
    if (!token || isPrivatePlaceholder(token)) continue
    if (isPrivateTargetPath(token)) {
      pushSpan(spans, text, rawStart, rawEnd)
    }
  }
  const inner = new RegExp(INNER_RE.source, INNER_RE.flags)
  while ((m = inner.exec(text)) !== null) {
    const group = m[1] ?? ''
    if (!group || isPrivatePlaceholder(group)) continue
    const start = m.index + (m[0].length - group.length)
    const end = start + group.length
    pushSpan(spans, text, start, end)
  }
  return mergeSpans(spans)
}

/** True when text carries any private target reference (not a placeholder). */
export function containsPrivateTargetText(text: unknown): boolean {
  return typeof text === 'string' && text.length > 0 && extractPrivateRefs(text).length > 0
}

/** Replace every private reference with a caller-supplied non-reversible label. */
export function scrubPrivateRefs(text: string, labelFor: (ref: string, index: number) => string): string {
  if (typeof text !== 'string' || !text) return text
  const refs = extractPrivateRefs(text)
  if (refs.length === 0) return text
  let out = text
  for (let i = refs.length - 1; i >= 0; i -= 1) {
    const ref = refs[i]
    const label = labelFor(ref.text, i)
    out = out.slice(0, ref.start) + label + out.slice(ref.end)
  }
  return out
}

/** Scrub legacy/foreign text with history placeholders, preserving non-private parts. */
export function scrubPrivateTargetsText(text: string, labels: Map<string, string> = new Map()): string {
  if (typeof text !== 'string' || !text) return text
  return scrubPrivateRefs(text, (ref) => {
    const key = normalizePrivateTargetKey(ref)
    const known = labels.get(key)
    if (known) return known
    const label = `私有目标#历史-${labels.size + 1}`
    labels.set(key, label)
    return label
  })
}

/**
 * Display-safe target label for legacy/cached values that may still carry a
 * raw private path: placeholders stay, private names become a generic label,
 * and mixed public+private text is scrubbed reference-by-reference.
 */
export function publicTargetDisplay(value: unknown): string {
  if (typeof value !== 'string') return ''
  const v = value.trim()
  if (!v) return ''
  if (isPrivatePlaceholder(v)) return v
  if (isPrivateTargetPath(v)) return '私有文件'
  if (containsPrivateTargetText(v)) {
    const labels = new Map<string, string>()
    const out = scrubPrivateTargetsText(v, labels)
    return containsPrivateTargetText(out) ? '私有文件' : out
  }
  return v
}
