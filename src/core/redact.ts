/** Lightweight textual redaction. Never a substitute for the first-run privacy gate. */

const VALUE = '[REDACTED]'

const TOKEN_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{12,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{12,}\b/g,
  /\bAKIA[0-9A-Z]{12,}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
]

const NAMED_SECRET = /\b(api[_-]?key|access[_-]?token|auth[_-]?token|refresh[_-]?token|client[_-]?secret|secret|password|passwd|authorization)\b(\s*[:=]\s*|"|\s+is\s+)(["']?)([^\s"',;}{)(\]]{4,})/gi
const BEARER = /\bBearer\s+([A-Za-z0-9._~+/-]{8,}=*)/gi
const URL_CREDS = /\b([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi

/** Mask common secret shapes while keeping surrounding prose readable. */
export function redactSecrets(input: string): string {
  if (!input) return input
  let text = input
  for (const pattern of TOKEN_PATTERNS) text = text.replace(pattern, VALUE)
  text = text.replace(BEARER, (_m, token: string) => `Bearer ${mask(token)}`)
  text = text.replace(URL_CREDS, (_m, scheme: string) => `${scheme}${VALUE}:${VALUE}@`)
  text = text.replace(NAMED_SECRET, (_m, name: string, sep: string, quote: string, value: string) => {
    // Preserve a key name that is part of ordinary code such as `token: string`.
    if (/^(string|number|boolean|unknown|any|void|never|object)$/i.test(value)) return `${name}${sep}${quote}${value}`
    return `${name}${sep}${quote}${mask(value)}`
  })
  return text
}

function mask(value: string): string {
  if (value.length <= 4) return VALUE
  return `${value.slice(0, 2)}…${VALUE}`
}

/** Compact a tool result / argument into a single readable line for evidence and prompts. */
export function sanitizeBrief(input: unknown, limit = 180): string {
  let text = ''
  if (typeof input === 'string') text = input
  else if (input !== undefined && input !== null) {
    try { text = JSON.stringify(input) } catch { text = String(input) }
  }
  text = redactSecrets(text).replace(/\s+/g, ' ').trim()
  if (text.length > limit) text = `${text.slice(0, Math.max(0, limit - 1))}…`
  return text
}

export function truncateChars(text: string, limit: number): { text: string; truncated: boolean } {
  const chars = Array.from(text)
  if (chars.length <= limit) return { text, truncated: false }
  return { text: chars.slice(0, limit).join(''), truncated: true }
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Reject the entire public sentence before clipping, including old cached prose.
 * Ordinary relative code names such as src/cache.ts are useful evidence. */
export function privateProse(value:unknown):boolean {
  if(typeof value!=='string')return false
  const s=value.normalize('NFKC').replace(/\p{Cf}/gu,'').replace(/\\/gu,'/')
  // A display/prompt sentence is not the place for a personal mailbox or a
  // network-share address. Do not treat the // in an http(s) URL as a UNC root.
  // Han prose does not put a space on either side of a Latin address. A
  // package version (name@1.0.0) is not a mailbox with a DNS top-level label.
  if (/[A-Za-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,58})(?![a-z0-9_-])/iu.test(s))return true
  for(const m of s.matchAll(/\/\/(?!\/)[A-Za-z0-9_\p{Script=Han}][A-Za-z0-9_.\p{Script=Han}-]*\/[^/\s?#]+/gu)){
    const before=s.slice(0,m.index)
    if(!/https?:$/iu.test(before)&&(!before||/[\p{Script=Han}\s"'(（\[【:：=，,。；;]$/u.test(before)))return true
  }
  return redactSecrets(s)!==s ||
    /\b(?=[\w-]{24,}\b)(?=[\w-]*[A-Za-z])(?=[\w-]*\d)[\w-]{24,}\b/u.test(s) ||
    /(?:[a-z]:\/(?!\/)|\/\/[^/\s]+\/(?:users|home|private|admin\$)\/|(?:~|\.{2})\/|\/(?:users|home|root|private|etc|tmp|mnt|var)\/)/iu.test(s) ||
    /(?:^|[^a-z0-9_-])(?:\.env|\.ssh|\.aws|\.gnupg|\.npmrc|\.netrc|id_(?:rsa|ed25519|ecdsa)|credentials?|secrets?|private[_ .-]?key)(?![a-z0-9_-])/iu.test(s) ||
    /\.(?:pem|key|pfx|p12|kdbx)\b|(?:api[_-]?key|password|passwd|token|secret|密钥|密码)\s*[:=]\s*\S|(?:session|user|account|request|trace|toolCall)[_-]?id\s*[:=]\s*\S/iu.test(s)
}
