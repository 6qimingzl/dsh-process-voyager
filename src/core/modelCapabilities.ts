/** Pure, I/O-free capability model for adaptive narration.
 *
 * Nothing in this file calls a model, reads configuration, or imports Node-only
 * modules, so the same rules run in the host and in the browser. Model names,
 * digests and parameter counts are identity/evidence bindings only: they never
 * decide a capability level by themselves. Every capability is either declared
 * by a metadata response, measured by an actual trial, or conservatively absent.
 */

export type ModelNarrativeMode = 'auto' | 'full' | 'light'
export type ModelProtocol = 'ollama' | 'openai' | 'dsh'
export type CapabilitySource = 'declared' | 'probed' | 'user' | 'quality' | 'conservative'
export type ModelArchitecture = 'dense' | 'moe' | 'unknown'
export type ModelThinking = 'unknown' | 'not-supported' | 'requested-off' | 'verified-off'

/** Aspects whose source can differ inside one profile (e.g. metadata declared,
 * native schema probed from the server version). Never contains free text. */
export type CapabilityAspect =
  | 'protocol'
  | 'identity'
  | 'architecture'
  | 'parameters'
  | 'quantization'
  | 'contextWindow'
  | 'jsonMode'
  | 'nativeSchema'
  | 'schemaFollow'
  | 'thinking'
  | 'outputCap'
  | 'usage'
  | 'stream'
  | 'quality'

/** Safe declared bounds retained from `/api/show`. Deliberately excludes the raw
 * template, system prompt, renderer/parser internals, modelfile paths, license
 * text, arbitrary parameters and credentials. */
export interface DeclaredCapabilityBounds {
  capabilities?: string[]
  family?: string
  parameterSize?: string
  quantization?: string
  thinkingValues?: (boolean | string)[]
  contextWindow?: number
}

/** Runtime-facing capability profile. Every field is either declared by the
 * endpoint, measured, supplied by the user, or conservative (false/unknown). */
export interface ModelCapabilities {
  protocol: ModelProtocol
  /** Stable hash binding route + endpoint/provider + model + digest + effective
   * context window. Used to bind quality evidence to this exact route/model. */
  modelKey?: string
  family?: string
  architecture?: ModelArchitecture
  parameterSize?: string
  parameterCountBillions?: number
  quantization?: string
  contextWindow?: number
  /** Whether the endpoint/adapter has a JSON output mode (Ollama `format:'json'`,
   * or an OpenAI-compatible JSON prompt path). Declared, not a guarantee. */
  jsonMode: boolean
  /** Whether a constrained native JSON schema can be requested. Ollama >= 0.5.0
   * with a declared `completion` capability only; never for OpenAI/DSH. */
  nativeSchema: boolean
  /** Measured: structure was actually followed in quality trials (or a probe). */
  schemaFollow?: boolean
  thinking: ModelThinking
  /** Whether the adapter can enforce a positive hard output limit. */
  supportsOutputCap: boolean
  /** The adapter exposes a streaming interface (local adapters may consume one
   * non-streaming response internally). */
  stream: boolean
  usageReported?: boolean
  source: CapabilitySource
  /** Aspect-level provenance; `source` is the dominant source. */
  sources?: Partial<Record<CapabilityAspect, CapabilitySource>>
  declaredRaw?: DeclaredCapabilityBounds
}

/** Safe metadata parsed from `/api/show`-shaped data. No raw template/path. */
export interface ModelMeta {
  protocol?: ModelProtocol
  modelKey?: string
  digest?: string
  family?: string
  architectureName?: string
  architecture?: ModelArchitecture
  parameterSize?: string
  parameterCountBillions?: number
  quantization?: string
  contextWindow?: number
  format?: string
  capabilities?: string[]
  thinkingSupported?: boolean
  thinkingValuesAvailable?: boolean
  thinkingOffAvailable?: boolean
}

/** Quality evidence from real trial generations. The key binds the exact route,
 * endpoint, model, digest and effective context configuration: a same-named
 * model on another digest/context is a different subject and must not reuse it. */
/** A capability trial certifies one exact contract, not a model-wide rank. */
export const BASIC_TRIAL_METHOD = 'r12-capability-live-l1-v1'
export const BASIC_TRIAL_PROMPT_VERSION='r12-light-v1'
export const TRIAL_TTL_MS=7*86400000
export const TRIAL_RUBRIC_VERSION = 'r1149-required-actions-v2'
export type TrialLength='concise'|'balanced'|'detailed'
export interface TrialScope {phase:'live'; level:1; length:TrialLength; promptVersion:string; rubricVersion:typeof TRIAL_RUBRIC_VERSION}
export interface NarrativeCapabilityEvidence {
  /** The small runtime trial is scoped protocol + mandatory facts, never a UI comparison. */
  measurementKind?: 'protocol-and-facts'
  visibleQuality?: 'not-measured'
  modeComparison?: 'not-compared'
  scope?: TrialScope
  qualifiedSamples?: number
  sampleIds?: string[]
  identityAttested?: boolean
  key: string
  samples: number
  adopted: number
  partial: number
  rejected: number
  factFailures: number
  recommendedMode: 'light' | 'full'
  verified: boolean
  testedAt: number
  model?: string
  method?: string
  reasonCodes?: string[]
  seeds?: (string | number)[]
  durations?: number[]
  /** Optional alias of `key` accepted when host/core persists the binding separately. */
  binding?: string
  /** Recommended narrative level when light mode is used (2 = enhanced light). */
  recommendedLevel?: 1 | 2 | 3
  provider?: string
  destination?: string
  averageMs?: number
  inputTokens?: number
  outputTokens?: number
  tokenSource?: 'actual' | 'estimated'
  summary?: string
}

export interface NarrativePlan {
  mode: 'light' | 'full'
  level: 1 | 2 | 3
  requested: ModelNarrativeMode
  auto: boolean
  reason: string
  confidence: 'none' | 'preliminary' | 'verified'
}

/** Minimum distinct, entirely accepted, complete cases for the measured live basic contract. */
export const EVIDENCE_MIN_SAMPLES = 3
export const EVIDENCE_MIN_ADOPTED = 3

const OFF_EFFORTS = [false, 'none', 'off', 'minimal'] as const

/* -------------------------------------------------------------------------- */
/* Pure SHA-256 (no node:crypto) for stable, opaque evidence/cache keys.       */
/* -------------------------------------------------------------------------- */

const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])
const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n))

/** Deterministic SHA-256 over UTF-8 text; exported only for tests/diagnostics. */
export function stableHash(text: string): string {
  const bytes = new TextEncoder().encode(text)
  const bitLen = bytes.length * 8
  const padded = new Uint8Array((((bytes.length + 9) + 63) >> 6) << 6)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000), false)
  view.setUint32(padded.length - 4, bitLen >>> 0, false)
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ])
  const w = new Uint32Array(64)
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false)
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!, b = w[i - 2]!
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10)
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0
    }
    let a = h[0]!, b = h[1]!, c = h[2]!, d = h[3]!, e = h[4]!, f = h[5]!, g = h[6]!, hh = h[7]!
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const t1 = (hh + S1 + ch + K256[i]! + w[i]!) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const t2 = (S0 + maj) >>> 0
      hh = g; g = f; f = e; e = (d + t1) >>> 0
      d = c; c = b; b = a; a = (t1 + t2) >>> 0
    }
    h[0] = (h[0]! + a) >>> 0; h[1] = (h[1]! + b) >>> 0; h[2] = (h[2]! + c) >>> 0; h[3] = (h[3]! + d) >>> 0
    h[4] = (h[4]! + e) >>> 0; h[5] = (h[5]! + f) >>> 0; h[6] = (h[6]! + g) >>> 0; h[7] = (h[7]! + hh) >>> 0
  }
  let out = ''
  for (let i = 0; i < 8; i++) out += h[i]!.toString(16).padStart(8, '0')
  return out
}

/* -------------------------------------------------------------------------- */
/* Identity keys                                                              */
/* -------------------------------------------------------------------------- */

export interface ModelIdentityInput {
  protocol: ModelProtocol | string
  model: string
  /** Loopback endpoint for local routes; omit for DSH routes. */
  baseUrl?: string
  /** DSH provider (or any additional route discriminator). */
  provider?: string
  /** Installed artifact digest (hex or sha256:hex), when the catalog exposes it. */
  digest?: string
  /** Effective context window / context configuration. */
  contextWindow?: number
}

const normalizeEndpoint = (v: string | undefined): string => (v ?? '').trim().replace(/\/+$/, '').toLowerCase()
const normalizeDigest = (v: string | undefined): string => {
  if (typeof v !== 'string') return ''
  const plain = v.replace(/^sha256:/i, '').toLowerCase()
  return /^[a-f0-9]{64}$/.test(plain) ? plain : v.trim()
}

/** Stable SHA-256 identity for a concrete route/model artifact. Model name is
 * only one component: a changed digest, endpoint, provider or context window
 * yields a different key. Pure and browser-safe. */
export function modelCapabilityKey(input: ModelIdentityInput): string {
  const parts = [
    'voyager-capability-v1',
    String(input.protocol ?? ''),
    normalizeEndpoint(input.baseUrl),
    String(input.provider ?? ''),
    String(input.model ?? ''),
    normalizeDigest(input.digest),
    Number.isFinite(input.contextWindow) && (input.contextWindow as number) > 0 ? String(Math.trunc(input.contextWindow as number)) : '',
  ]
  return stableHash(JSON.stringify(parts))
}

/** Alias used for quality-evidence keys: the evidence key is exactly the model
 * capability key computed for the same route/digest/context inputs. */
export const narrativeEvidenceKey = modelCapabilityKey

/** Host/manager binding input: whichever route facts are known. Any change to
 * source/provider/model/destination/protocol/endpoint, the thinking-control
 * mode/template digest, or the context/format configuration yields a new key,
 * so old evidence becomes stale instead of being reused across routes. */
export interface NarrativeBindingInput {
  source?: string
  provider?: string
  model?: string
  destination?: string
  protocol?: string
  baseUrl?: string
  thinkingControl?: string
  templateDigest?: string
  digest?: string
  contextWindow?: number
  config?: string
  [key: string]: unknown
}

/** Deterministic SHA-256 binding key over every supplied route fact. Pure and
 * browser-safe. All values are canonicalized (sorted keys, stable types); long
 * strings are hashed in full rather than dropped, so no configuration field
 * (long base URL, prompt/config blob) can silently collide with an absent one. */
export function narrativeBindingKey(input: NarrativeBindingInput): string {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  return stableHash(JSON.stringify(['voyager-narrative-binding-v1', canonicalValue(src, 0, new Set())]))
}

function canonicalValue(v: unknown, depth: number, seen: Set<unknown>): unknown {
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return v
  if (typeof v === 'number') return Number.isFinite(v) ? v : `number:${String(v)}`
  if (typeof v === 'bigint') return `bigint:${v.toString()}`
  if (typeof v === 'undefined') return 'undefined'
  if (typeof v !== 'object') return typeof v
  if (depth >= 8) return 'depth-limit'
  if (seen.has(v)) return 'cycle'
  seen.add(v)
  try {
    if (Array.isArray(v)) return v.map((x) => canonicalValue(x, depth + 1, seen))
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(v as Record<string, unknown>).sort()) {
      const val = (v as Record<string, unknown>)[key]
      if (val === undefined) continue
      out[key] = canonicalValue(val, depth + 1, seen)
    }
    return out
  } finally {
    seen.delete(v)
  }
}

/* -------------------------------------------------------------------------- */
/* Metadata parsing (`/api/show` shaped data)                                 */
/* -------------------------------------------------------------------------- */

type Dict = Record<string, unknown>
const asDict = (v: unknown): Dict | undefined => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Dict : undefined)
const safeStr = (v: unknown, re: RegExp, max: number): string | undefined => (typeof v === 'string' && v.length <= max && re.test(v) ? v : undefined)
const safeCount = (v: unknown, max = 10_000_000): number | undefined => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= max ? v : undefined)

const EXPERT_TOTAL_KEYS = new Set([
  'expert_count', 'num_experts', 'num_local_experts', 'n_experts', 'n_routed_experts', 'moe_num_experts',
  'num_experts_total', 'total_experts', 'num_routed_experts',
])
const EXPERT_USAGE_KEYS = new Set([
  'num_experts_per_tok', 'num_experts_per_token', 'experts_per_token', 'expert_used_count',
  'n_activated_experts', 'moe_top_k', 'top_k_experts', 'num_selected_experts', 'router_top_k',
])

/** Infer dense/MoE only from generic numeric architecture fields (`expert_count`,
 * `num_experts`, `num_experts_per_tok`, `moe_*`, ...) in `model_info`. Never
 * from the model name, family label or parameter count. No evidence => unknown. */
export function inferArchitecture(input: unknown): ModelArchitecture {
  const root = asDict(input)
  if (!root) return 'unknown'
  const info = asDict(root.model_info) ?? root
  const total: number[] = []
  let usagePositive = false
  let moeField = false
  for (const [rawKey, value] of Object.entries(info)) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) continue
    const key = rawKey.slice(rawKey.lastIndexOf('.') + 1).toLowerCase()
    if (EXPERT_TOTAL_KEYS.has(key)) total.push(value)
    else if (EXPERT_USAGE_KEYS.has(key)) { if (value > 0) usagePositive = true }
    else if (key.startsWith('moe_')) { if (value > 0) moeField = true }
  }
  if (total.some((n) => n > 1) || usagePositive || moeField) return 'moe'
  if (total.length > 0 && total.every((n) => n === 1)) return 'dense'
  return 'unknown'
}

export interface ModelMetadataOverrides {
  protocol?: ModelProtocol
  digest?: string
  modelKey?: string
  /** Effective runtime context configuration; overrides the declared maximum. */
  contextWindow?: number
  architecture?: ModelArchitecture
  thinkingSupported?: boolean
  thinkingValuesAvailable?: boolean
  thinkingOffAvailable?: boolean
}

/** Parse safe metadata from a `/api/show`-shaped object and merge optional host
 * overrides (protocol/digest/effective context). Unknown or malformed fields are
 * dropped; raw templates, prompts, paths and arbitrary keys are never copied. */
export function mergeModelMetadata(show: unknown, extra: ModelMetadataOverrides = {}): ModelMeta {
  const root = asDict(show) ?? {}
  const details = asDict(root.details) ?? {}
  const info = asDict(root.model_info) ?? {}
  const meta: ModelMeta = { architecture: extra.architecture ?? inferArchitecture(root) }
  if (extra.protocol) meta.protocol = extra.protocol
  if (extra.modelKey) meta.modelKey = safeStr(extra.modelKey, /^[a-f0-9]{64}$/, 64)
  const digest = extra.digest === undefined ? undefined : normalizeDigest(extra.digest)
  if (digest && /^[a-f0-9]{64}$/.test(digest)) meta.digest = digest

  const family = safeStr(details.family, /^[A-Za-z0-9_.+@-]{1,64}$/, 64)
  if (family) meta.family = family
  const archName = safeStr(info['general.architecture'], /^[A-Za-z0-9_.+@-]{1,64}$/, 64)
  if (archName) meta.architectureName = archName
  const format = safeStr(details.format, /^[A-Za-z0-9_.+@-]{1,32}$/, 32)
  if (format) meta.format = format
  const paramSize = safeStr(details.parameter_size, /^[0-9][0-9A-Za-z.+-]{0,31}$/, 32)
  if (paramSize) meta.parameterSize = paramSize
  const quant = safeStr(details.quantization_level, /^[A-Za-z0-9_.+-]{1,32}$/, 32)
  if (quant) meta.quantization = quant

  // Parameter count: only explicit total-parameter fields, never estimated from a name.
  let totalParams = 0
  for (const [rawKey, value] of Object.entries(info)) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue
    const key = rawKey.slice(rawKey.lastIndexOf('.') + 1).toLowerCase()
    if (['parameter_count', 'total_parameters', 'total_params', 'num_parameters', 'parameters'].includes(key) && key !== 'parameters') {
      if (value > totalParams) totalParams = value
    }
  }
  if (totalParams >= 1_000_000) meta.parameterCountBillions = Math.round((totalParams / 1e9) * 1000) / 1000
  else if (paramSize) {
    const m = /^(\d+(?:\.\d+)?)\s*([BM])$/i.exec(paramSize)
    if (m) {
      const n = Number(m[1])
      if (Number.isFinite(n) && n > 0) meta.parameterCountBillions = Math.round(n * (m[2]!.toUpperCase() === 'M' ? 0.001 : 1) * 1000) / 1000
    }
  }

  // Context window: minimum positive declared `context_length` across general/architecture keys.
  let declaredContext: number | undefined
  const topContext = safeCount(root.context_length)
  if (topContext !== undefined) declaredContext = topContext
  for (const [rawKey, value] of Object.entries(info)) {
    if (!/(?:^|\.)context_length$/i.test(rawKey)) continue
    const n = safeCount(value)
    if (n !== undefined && (declaredContext === undefined || n < declaredContext)) declaredContext = n
  }
  const effective = safeCount(extra.contextWindow)
  if (effective !== undefined) meta.contextWindow = effective
  else if (declaredContext !== undefined) meta.contextWindow = declaredContext

  // Declared capabilities: bounded tokens only.
  let caps: string[] | undefined
  if (Array.isArray(root.capabilities)) {
    const list: string[] = []
    for (const item of root.capabilities.slice(0, 32)) {
      const token = safeStr(item, /^[a-z][a-z0-9_.-]{0,31}$/, 32)
      if (token && !list.includes(token)) list.push(token)
    }
    if (root.capabilities.length && list.length) caps = list
    if (list.length) meta.capabilities = list
  }

  // Declared thinking values: only booleans or short safe enum tokens.
  let values: (boolean | string)[] = []
  const thinking = asDict(root.thinking)
  if (thinking && Array.isArray(thinking.values)) {
    for (const raw of thinking.values.slice(0, 16)) {
      if (typeof raw === 'boolean') { if (!values.includes(raw)) values.push(raw) }
      else {
        const token = safeStr(raw, /^[A-Za-z][A-Za-z0-9_.-]{0,31}$/, 32)
        if (token && !values.includes(token)) values.push(token)
      }
    }
  }
  if (caps) {
    meta.thinkingSupported = caps.includes('thinking')
    // A capability list without `thinking` is authoritative: do not offer a guess.
    if (!meta.thinkingSupported) values = []
  } else if (values.length) meta.thinkingSupported = true
  if (extra.thinkingSupported !== undefined) meta.thinkingSupported = extra.thinkingSupported
  meta.thinkingValuesAvailable = values.length > 0
  meta.thinkingOffAvailable = values.some((v) => (OFF_EFFORTS as readonly (boolean | string)[]).includes(v))
  if (extra.thinkingValuesAvailable !== undefined) meta.thinkingValuesAvailable = extra.thinkingValuesAvailable
  if (extra.thinkingOffAvailable !== undefined) meta.thinkingOffAvailable = extra.thinkingOffAvailable
  return meta
}

/* -------------------------------------------------------------------------- */
/* Evidence                                                                   */
/* -------------------------------------------------------------------------- */

const isNonNegInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0

function consistentEvidence(e: Pick<NarrativeCapabilityEvidence, 'samples' | 'adopted' | 'partial' | 'rejected' | 'factFailures'> | null | undefined): boolean {
  if (!e) return false
  return isNonNegInt(e.samples) && isNonNegInt(e.adopted) && isNonNegInt(e.partial) && isNonNegInt(e.rejected) && isNonNegInt(e.factFailures)
    && e.adopted + e.partial + e.rejected === e.samples
}

/** Feature declarations never authorize a different contract. Legacy rows lacking
 * a scope, required-action coverage, immutable identity or distinct cases are diagnostics only. */
function lightThresholds(e: NarrativeCapabilityEvidence | null | undefined): boolean {
  if(!e || !consistentEvidence(e) || !Number.isFinite(e.testedAt) || e.testedAt<0 || typeof e.key!=='string' || !e.key || (e.binding!==undefined && e.binding!==e.key)) return false
  const s=e.scope, ids=e.sampleIds
  return e.method===BASIC_TRIAL_METHOD && e.identityAttested===true && !!s && s.phase==='live' && s.level===1
    && ['concise','balanced','detailed'].includes(s.length) && s.promptVersion===BASIC_TRIAL_PROMPT_VERSION && s.rubricVersion===TRIAL_RUBRIC_VERSION
    && e.samples>=EVIDENCE_MIN_SAMPLES && e.adopted===e.samples && e.qualifiedSamples===e.samples
    && e.rejected===0 && e.partial===0 && e.factFailures===0
    && Array.isArray(ids) && ids.length===e.samples && new Set(ids).size===ids.length && ids.every(id=>typeof id==='string'&&id.length>0)
}
export function evidenceQualifies(e: NarrativeCapabilityEvidence | null | undefined): boolean {
  return !!e && e.verified===true && e.recommendedMode==='light' && lightThresholds(e)
}

/** Preliminary evidence: 1–2 samples (below the verification threshold), all
 * structurally usable, at least one fully adopted, no rejections/fact failures.
 * It is diagnostic only and cannot authorize any automatic light level. */
export function evidenceIsPreliminary(e: NarrativeCapabilityEvidence | null | undefined): boolean {
  if (!e || !consistentEvidence(e)) return false
  return e.samples >= 1 && e.samples < EVIDENCE_MIN_SAMPLES && e.rejected === 0 && e.factFailures === 0 && e.adopted >= 1
}

/** Light is recommended only when evidence passes the verified thresholds. */
export function recommendedModeForEvidence(e: NarrativeCapabilityEvidence | null | undefined): 'light' | 'full' {
  return evidenceQualifies(e) ? 'light' : 'full'
}

export interface NarrativeTrialOutcome {
  sampleId?: string
  requiredCoverage?: boolean
  outcome: 'adopted' | 'partial' | 'rejected'
  facts?: 'pass' | 'partial' | 'fail' | 'not-assessed'
  structure?: 'valid' | 'invalid'
  seed?: string | number
  durationMs?: number
  reasonCodes?: string[]
}

export interface EvidenceFromTrialsInput {
  scope?: TrialScope
  identityAttested?: boolean
  /** Route/model/digest/context-bound key (see narrativeEvidenceKey). Required. */
  key: string
  model?: string
  provider?: string
  destination?: string
  method?: string
  testedAt?: number
  /** Set false when the caller knows the enhanced (Level 2) light contract is unsuitable. */
  enhanced?: boolean
  summary?: string
  samples: NarrativeTrialOutcome[]
  /** Optional aggregate timings; sample-level `durationMs` takes precedence in aggregation. */
  durations?: number[]
  seeds?: (string | number)[]
  inputTokens?: number
  outputTokens?: number
  tokenSource?: 'actual' | 'estimated'
}

/** Aggregate observations. Only distinct, fully accepted and action-complete live L1 trials on the attested binding can qualify. */
export function evidenceFromTrials(input: EvidenceFromTrialsInput): NarrativeCapabilityEvidence {
  if (!input || typeof input.key !== 'string' || !input.key.trim()) throw new Error('narrative-evidence-key-required')
  const rows = Array.isArray(input.samples) ? input.samples.slice(0, 256) : []
  let adopted = 0, partial = 0, factFailures = 0, rejected = 0, qualifiedSamples=0
  const sampleIds:string[]=[]
  const seeds: (string | number)[] = []
  const durations: number[] = []
  const codes: string[] = []
  for (const seed of Array.isArray(input.seeds) ? input.seeds.slice(0, 64) : []) {
    if ((typeof seed === 'string' && seed.length > 0 && seed.length <= 64) || (typeof seed === 'number' && Number.isFinite(seed))) {
      if (!seeds.includes(seed)) seeds.push(seed)
    }
  }
  for (const d of Array.isArray(input.durations) ? input.durations.slice(0, 256) : []) {
    if (typeof d === 'number' && Number.isFinite(d) && d >= 0) durations.push(Math.round(d))
  }
  for (const row of rows) {
    const factsFail = row?.facts === 'fail'
    if(typeof row?.sampleId==='string' && /^[a-z0-9_.-]{1,64}$/i.test(row.sampleId)){
      sampleIds.push(row.sampleId)
      if(row.outcome==='adopted' && row.facts==='pass' && row.structure==='valid' && row.requiredCoverage===true)qualifiedSamples++
    }
    const structureInvalid = row?.structure === 'invalid'
    if (factsFail) factFailures++
    if (factsFail || structureInvalid || row?.outcome === 'rejected' || row?.outcome === undefined) rejected++
    else if (row.outcome === 'adopted') adopted++
    else if (row.outcome === 'partial') partial++
    else rejected++
    if ((typeof row?.seed === 'string' && row.seed.length > 0 && row.seed.length <= 64) || (typeof row?.seed === 'number' && Number.isFinite(row.seed))) {
      if (!seeds.includes(row.seed)) seeds.push(row.seed)
    }
    if (typeof row?.durationMs === 'number' && Number.isFinite(row.durationMs) && row.durationMs >= 0) durations.push(Math.round(row.durationMs))
    if (Array.isArray(row?.reasonCodes)) for (const c of row.reasonCodes.slice(0, 8)) {
      if (typeof c === 'string' && /^[a-z0-9][a-z0-9-]{0,47}$/.test(c) && !codes.includes(c)) codes.push(c)
    }
  }
  const samples = rows.length
  const verdict = {
    key: input.key, samples, adopted, partial, rejected, factFailures, scope:input.scope, qualifiedSamples, sampleIds, identityAttested:input.identityAttested===true, method:input.method,
  }
  const testedAt=input.testedAt===undefined?Date.now():Number.isFinite(input.testedAt)&&input.testedAt>=0?input.testedAt:-1
  const provisional: NarrativeCapabilityEvidence = {
    ...verdict, recommendedMode: 'full', verified: false, testedAt,
  }
  const verified = lightThresholds(provisional)
  const preliminary = evidenceIsPreliminary(provisional)
  const derived: string[] = []
  if (samples === 0) derived.push('no-samples')
  if (samples > 0 && samples < EVIDENCE_MIN_SAMPLES) derived.push('insufficient-samples')
  if (factFailures > 0) derived.push('fact-failures')
  if (rejected > 0) derived.push('rejected-samples')
  if (partial > 0) derived.push('partial-adoption')
  if (samples >= EVIDENCE_MIN_SAMPLES && !verified && factFailures === 0 && rejected === 0) derived.push('low-adoption')
  if(!input.identityAttested)derived.push('identity-unconfirmed')
  if(qualifiedSamples!==samples)derived.push('required-facts-incomplete')
  if(new Set(sampleIds).size!==samples)derived.push('distinct-samples-missing')
  if (verified) derived.push('verified-light')
  else if (preliminary) derived.push('preliminary-pass')
  const reasonCodes = [...new Set([...derived, ...codes])].slice(0, 32)
  const model = safeStr(input.model, /^[\p{L}\p{N}][\p{L}\p{N}_.:+/@-]{0,191}$/u, 192)
  const method = safeStr(input.method, /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/, 64)
  const label = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 && v.length <= 256 && !/[\u0000-\u001f\u007f]/.test(v) && v.trim() === v ? v : undefined)
  const provider = label(input.provider)
  const destination = label(input.destination)
  const summary = typeof input.summary === 'string' ? input.summary.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500) : ''
  const averageMs = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : undefined
  const tokens = (v: unknown): number | undefined => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : undefined)
  const inputTokens = tokens(input.inputTokens), outputTokens = tokens(input.outputTokens)
  const tokenSource = input.tokenSource === 'actual' || input.tokenSource === 'estimated' ? input.tokenSource : undefined
  return {
    ...verdict,
    measurementKind:'protocol-and-facts',visibleQuality:'not-measured',modeComparison:'not-compared',
    binding: input.key,
    recommendedMode: verified ? 'light' : 'full',
    recommendedLevel: 1,
    verified,
    testedAt,
    ...(model ? { model } : {}),
    ...(provider ? { provider } : {}),
    ...(destination ? { destination } : {}),
    ...(method ? { method } : {}),
    ...(averageMs !== undefined ? { averageMs } : {}),
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(tokenSource ? { tokenSource } : {}),
    ...(summary ? { summary } : {}),
    reasonCodes,
    ...(seeds.length ? { seeds } : {}),
    ...(durations.length ? { durations } : {}),
  }
}

/* -------------------------------------------------------------------------- */
/* Levels and plans                                                           */
/* -------------------------------------------------------------------------- */

/** Stable key of an evidence record: `key` is canonical; `binding` is accepted
 * as an alias when a host persisted the two separately. */
export function evidenceKeyOf(evidence: NarrativeCapabilityEvidence | null | undefined): string {
  if (!evidence) return ''
  if (typeof evidence.key === 'string' && evidence.key.length > 0) return evidence.key
  return typeof evidence.binding === 'string' ? evidence.binding : ''
}

const boundToCaps = (caps: ModelCapabilities, evidence: NarrativeCapabilityEvidence | null | undefined): NarrativeCapabilityEvidence | undefined => {
  if (!evidence) return undefined
  // Direct narrativeLevel(caps, evidence) calls require caps.modelKey to attest
  // the evidence identity. Missing modelKey means "cannot verify" => ignore the
  // evidence (Level 1), never accept it by name or by a bare matching string.
  if (caps.modelKey === undefined) return undefined
  if (evidenceKeyOf(evidence) !== caps.modelKey) return undefined
  return evidence
}

/* Only a tested live basic contract can qualify; profile metadata cannot prove how a model follows another prompt. */
export function narrativeLevel(caps: ModelCapabilities | null | undefined, evidence?: NarrativeCapabilityEvidence | null): 1 | 2 | 3 {
  // Only the live basic contract has a trial; schema capability is not L2 proof.
  const e=caps && boundToCaps(caps,evidence)
  return e && evidenceQualifies(e) ? e.scope!.level : 1
}

function evidenceBound(caps: ModelCapabilities, evidence: NarrativeCapabilityEvidence | null | undefined, currentKey: string | undefined): NarrativeCapabilityEvidence | undefined {
  if (!evidence) return undefined
  const key = evidenceKeyOf(evidence)
  // The current key must match the evidence key AND, when the capability
  // profile carries its own modelKey, the profile's identity too: evidence for
  // another model name/digest must never bind to this caps.modelKey.
  if (currentKey !== undefined) return key === currentKey && (caps.modelKey === undefined || caps.modelKey === currentKey) ? evidence : undefined
  if (caps.modelKey !== undefined) return key === caps.modelKey ? evidence : undefined
  return undefined
}

function confidenceFor(caps: ModelCapabilities, evidence: NarrativeCapabilityEvidence | null | undefined, currentKey: string | undefined): 'none' | 'preliminary' | 'verified' {
  const bound = evidenceBound(caps, evidence, currentKey)
  if (!bound || !isNonNegInt(bound.samples) || bound.samples <= 0) return 'none'
  return evidenceQualifies(bound) ? 'verified' : 'preliminary'
}

function resolveCapabilityPlan(
  requested: ModelNarrativeMode | undefined,
  caps: ModelCapabilities,
  evidence?: NarrativeCapabilityEvidence | null,
  currentKey?: string,
): NarrativePlan {
  const req: ModelNarrativeMode = requested === 'full' || requested === 'light' ? requested : 'auto'
  const hasCurrentKey = typeof currentKey === 'string' && currentKey.length > 0
  const bound = evidenceBound(caps, evidence, hasCurrentKey ? currentKey : undefined)

  if (req === 'full') {
    return { mode: 'full', level: 3, requested: 'full', auto: false, reason: 'explicit-full',
      confidence: confidenceFor(caps, evidence, hasCurrentKey ? currentKey : undefined) }
  }
  if (req === 'light') {
    // The current route key is authoritative: evaluate the profile against the
    // evidence key that was just proven current (even if caps.modelKey is absent
    // or came from another key scheme).
    const levelCaps = bound ? { ...caps, modelKey: evidenceKeyOf(bound) } : caps
    const level = Math.min(narrativeLevel(levelCaps, bound), 2) as 1 | 2
    return { mode: 'light', level, requested: 'light', auto: false, reason: 'explicit-light',
      confidence: confidenceFor(caps, evidence, hasCurrentKey ? currentKey : undefined) }
  }

  // auto: strict binding is required; nothing is inferred from the model identity.
  const autoBound = hasCurrentKey && evidence && evidenceKeyOf(evidence) === currentKey
    && (caps.modelKey === undefined || caps.modelKey === currentKey) ? evidence : undefined
  if (autoBound && evidenceQualifies(autoBound) && autoBound.scope!.length==='balanced' && Date.now()-autoBound.testedAt<=TRIAL_TTL_MS && autoBound.testedAt<=Date.now()+60_000) {
    const level = Math.min(narrativeLevel({ ...caps, modelKey: currentKey! }, autoBound), 2) as 1 | 2
    return { mode: 'light', level, requested: 'auto', auto: true, reason: 'auto-light-verified', confidence: 'verified' }
  }
  let reason: string
  let confidence: 'none' | 'preliminary' | 'verified'
  if (!evidence) { reason = 'auto-full-no-evidence'; confidence = 'none' }
  else if (!autoBound) { reason = 'auto-full-evidence-mismatch'; confidence = 'none' }
  else {
    reason = 'auto-full-unverified'
    confidence = isNonNegInt(autoBound.samples) && autoBound.samples > 0 ? 'preliminary' : 'none'
  }
  return { mode: 'full', level: 3, requested: 'auto', auto: true, reason, confidence }
}

/** Object input used by the manager/narrativeMode integration. */
export interface NarrativeModePlanInput {
  phase?: 'live'|'closeout'|'backfill'
  length?: TrialLength
  promptVersion?: string
  requested?: ModelNarrativeMode | string
  /** Binding recomputed from the current resolved route. */
  binding?: string
  evidence?: NarrativeCapabilityEvidence | null
  now?: number
  /** Consecutive auto-selected light generations that were unusable. */
  autoLightFailures?: number
  /** Evidence older than this (ms) is stale and cannot select or enhance light. */
  staleAfterMs?: number
  /** Optional metadata profile; declarations cannot authorize a narrative tier. */
  caps?: ModelCapabilities
}

export interface NarrativeModePlanResult {
  requested: 'auto' | 'full' | 'light'
  effective: 'light' | 'full'
  level: 1 | 2 | 3
  autoReason: string
  capabilityStale?: boolean
  degradedToFull?: boolean
  fallbackReason?: string
}

function resolveModePlan(input: NarrativeModePlanInput): NarrativeModePlanResult {
  const req: 'auto' | 'full' | 'light' = input?.requested === 'full' || input?.requested === 'light' ? input.requested : 'auto'
  const evidence = input?.evidence ?? null
  const binding = typeof input?.binding === 'string' && input.binding.length > 0 ? input.binding : undefined
  const now = typeof input?.now === 'number' && Number.isFinite(input.now) ? input.now : Date.now()
  const key = evidenceKeyOf(evidence)
  const failures = typeof input?.autoLightFailures === 'number' && Number.isFinite(input.autoLightFailures) ? Math.max(0, Math.floor(input.autoLightFailures)) : 0
  const staleAfterMs = typeof input?.staleAfterMs === 'number' && Number.isFinite(input.staleAfterMs) && input.staleAfterMs >= 0 ? Math.min(input.staleAfterMs,TRIAL_TTL_MS) : TRIAL_TTL_MS
  const bindingMismatch = !!evidence && (!binding || key !== binding || (evidence.binding !== undefined && evidence.binding !== key))
  const expired = !!evidence && staleAfterMs !== undefined && typeof evidence.testedAt === 'number' && (now - evidence.testedAt > staleAfterMs || evidence.testedAt > now + 60_000)
  const capabilityStale = !!evidence && (bindingMismatch || expired)
  const fresh = !!evidence && !capabilityStale
  const wrongContract=!!evidence && evidenceQualifies(evidence) && (
    evidence.scope!.phase!==(input.phase??'live') || evidence.scope!.length!==(input.length??'balanced')
    || (input.promptVersion!==undefined && input.promptVersion!==evidence.scope!.promptVersion))
  const lightQualified = fresh && !wrongContract && evidenceQualifies(evidence)
  // Once the current route binding matches the evidence, that key is the
  // authoritative identity for level evaluation regardless of caps.modelKey.


  if (req === 'full') return { requested: 'full', effective: 'full', level: 3, autoReason: 'full-explicit' }

  if (req === 'light') {
    return { requested:'light', effective:'light', level:1, autoReason:'light-capability-level1', ...(capabilityStale?{capabilityStale:true}:{}) }
  }

  if (failures >= 2) {
    return { requested: 'auto', effective: 'full', level: 3, autoReason: 'auto-light-fallback', degradedToFull: true, fallbackReason: 'auto-light-fallback' }
  }
  if (!evidence) return { requested: 'auto', effective: 'full', level: 3, autoReason: 'auto-no-evidence' }
  if (capabilityStale) {
    const wouldQualify = evidenceQualifies(evidence)
    return {
      requested: 'auto', effective: 'full', level: 3, autoReason: 'auto-evidence-stale', capabilityStale: true,
      ...(wouldQualify ? { degradedToFull: true } : {}),
      fallbackReason: bindingMismatch ? 'evidence-binding-mismatch' : 'evidence-expired',
    }
  }
  if(wrongContract)return {requested:'auto',effective:'full',level:3,autoReason:'auto-scope-untested',fallbackReason:'untested-contract'}
  if (!lightQualified) {
    return {
      requested: 'auto', effective: 'full', level: 3, autoReason: 'auto-evidence-unverified',
      ...(evidence.recommendedMode === 'light' ? { degradedToFull: true } : {}),
      fallbackReason: evidence.recommendedMode === 'light' ? 'evidence-unverified' : 'evidence-not-light',
    }
  }
  return { requested:'auto',effective:'light',level:evidence.scope!.level,autoReason:'auto-verified-light' }
}

/** Resolve explicit modes or automatic mode. Light eligibility is limited to the tested live L1 scope, all distinct required actions passing, and the current binding. The legacy positional overload assumes live/balanced; metadata, partial or older proofs cannot upgrade the level. */
export function resolveNarrativePlan(requested: ModelNarrativeMode | undefined, caps: ModelCapabilities, evidence?: NarrativeCapabilityEvidence | null, currentKey?: string): NarrativePlan
export function resolveNarrativePlan(input: NarrativeModePlanInput): NarrativeModePlanResult
export function resolveNarrativePlan(
  requestedOrInput: ModelNarrativeMode | undefined | NarrativeModePlanInput,
  caps?: ModelCapabilities,
  evidence?: NarrativeCapabilityEvidence | null,
  currentKey?: string,
): NarrativePlan | NarrativeModePlanResult {
  if (requestedOrInput !== null && typeof requestedOrInput === 'object') return resolveModePlan(requestedOrInput)
  return resolveCapabilityPlan(requestedOrInput as ModelNarrativeMode | undefined, caps as ModelCapabilities, evidence, currentKey)
}

/* -------------------------------------------------------------------------- */
/* Plain-language summary for UI/reports                                      */
/* -------------------------------------------------------------------------- */

export interface CapabilitySummary {
  availability: string
  speed: string
  chinese: string
  facts: string
  classification: string
  recommendedMode: 'light' | 'full'
  preliminary: boolean
  tested: boolean
  text: string
}

const isPlan = (v: NarrativePlan | NarrativeCapabilityEvidence | null | undefined): v is NarrativePlan =>
  !!v && typeof v === 'object' && 'mode' in v && 'level' in v

/** Ordinary-language capability summary. Untested aspects always say "未测试";
 * only real trial evidence can claim sampled adoption/fact results, and even
 * then it is described as a sample, never a general guarantee. A declaration
 * (JSON mode, native schema, thinking values) is reported as declared only. */
export function capabilitySummary(
  caps: ModelCapabilities | null | undefined,
  planOrEvidence?: NarrativePlan | NarrativeCapabilityEvidence | null,
  maybeEvidence?: NarrativeCapabilityEvidence | null,
): CapabilitySummary {
  const plan = isPlan(planOrEvidence) ? planOrEvidence : null
  const rawEvidence = isPlan(planOrEvidence) ? (maybeEvidence ?? null) : (planOrEvidence ?? null)
  // Evidence is attributable only when its key equals the profile's modelKey.
  // A mismatched/stale record is never displayed as this model's test result and
  // never recommends light on its own; only an explicit plan may still say light.
  const attributable = !!rawEvidence && !!caps?.modelKey && evidenceKeyOf(rawEvidence) === caps.modelKey
  const evidenceMismatch = !!rawEvidence && !attributable
  const evidence = attributable ? rawEvidence : null
  const tested = !!evidence && isNonNegInt(evidence.samples) && evidence.samples > 0
  const samples = tested ? evidence!.samples : 0
  const verifiedEvidence = tested && evidenceQualifies(evidence)
  const recommendedMode: 'light' | 'full' = plan ? plan.mode : (verifiedEvidence ? 'light' : 'full')
  const preliminary = evidenceMismatch ? true
    : !(verifiedEvidence && (!plan || plan.confidence === 'verified'))

  const availability = !caps && !tested ? '未确认'
    : tested ? `路由已解析，并已完成 ${samples} 次抽样试生成`
    : '路由已解析，尚未试生成'

  const durations = tested && Array.isArray(evidence!.durations) ? evidence!.durations.filter((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0) : []
  const speed = durations.length
    ? `实测平均约 ${Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)} ms/次（${durations.length} 次样本，不等同于稳定保证）`
    : '未测试（需实机试生成）'

  const chinese = '未测试（需中文样本实机核对）'

  let facts: string
  if (!tested) facts = '未测试'
  else if ((evidence!.factFailures ?? 0) > 0) facts = `抽样发现 ${evidence!.factFailures} 次事实核对失败（未通过）`
  else facts = `抽样 ${samples} 次，未记录事实核对失败（抽样不代表全面保证）`

  let classification: string
  if (tested) {
    classification = `已做 ${samples} 次质量抽样：采纳 ${evidence!.adopted}、部分采纳 ${evidence!.partial}、拒收 ${evidence!.rejected}`
    if (caps?.nativeSchema) classification += '；声明支持原生结构化输出'
    else if (caps?.jsonMode) classification += '；声明支持 JSON 输出'
  } else if (caps?.nativeSchema) classification = '已声明支持原生结构化输出（尚未实测遵循）'
  else if (caps?.jsonMode) classification = '已声明支持 JSON 输出（尚未实测遵循）'
  else classification = '未测试（未声明 JSON 模式）'

  const modeText = recommendedMode === 'light'
    ? `轻量模式${plan ? `（Level ${plan.level}）` : ''}`
    : `完整模式${plan ? `（Level ${plan.level}）` : ''}`
  const verdictText = preliminary
    ? (tested ? '仅有初步抽样，尚未达到验证门槛' : plan?.confidence === 'preliminary' ? '仅有初步证据，尚未达到验证门槛' : '尚无经验证的质量证据')
    : '抽样质量证据已达到验证门槛（仍非全面保证）'
  const basis = plan ? `；依据：${plan.reason}` : ''
  const staleNote = evidenceMismatch ? '（已忽略与当前模型/配置不匹配的旧证据）' : ''
  const thinking = caps ? (caps.thinking === 'verified-off' ? '；思考已按受控方式关闭'
    : caps.thinking === 'requested-off' ? '；已请求关闭思考并在每次响应核对'
    : caps.thinking === 'not-supported' ? '；模型未声明思考模式' : '；思考能力未知') : ''
  const text = `推荐${modeText}；${verdictText}${basis}${staleNote}。可用性：${availability}。速度：${speed}。中文：${chinese}。事实：${facts}。结构/分类：${classification}${thinking}。`

  return { availability, speed, chinese, facts, classification, recommendedMode, preliminary, tested, text }
}

/** True when the evidence, if used for a plan, is strictly bound to both keys. */
export function evidenceBoundTo(evidence: NarrativeCapabilityEvidence | null | undefined, modelKey: string | undefined, currentKey: string | undefined): boolean {
  if (!evidence) return false
  const key = evidenceKeyOf(evidence)
  if (currentKey !== undefined && key !== currentKey) return false
  if (modelKey !== undefined && key !== modelKey) return false
  return currentKey !== undefined || modelKey !== undefined
}
