import type { EditOutcome, ToolActivity, ToolIntentCategory } from './types.ts'
import { privateProse, redactSecrets, sanitizeBrief } from './redact.ts'
import {
  containsPrivateTargetText, extractPrivateRefs, isPrivatePlaceholder, isPrivateTargetPath,
  normalizePrivateTargetKey, privateTargetPlaceholder, scrubPrivateRefs,
} from './privateTarget.ts'

export const STRUCTURED_EDIT_TOOLS = new Set([
  'apply_patch', 'write', 'edit', 'multi_edit', 'str_replace_editor',
])

const SHELL_TOOLS = new Set(['bash', 'pwsh', 'ops_bash', 'run_code', 'cua_run_code', 'shell', 'exec'])

export interface ClassifiedTool {
  commandLabel?: string
  publicIntent?: true
  intentCategory: ToolIntentCategory
  isStructuredFileEdit: boolean
  isRevertCommand: boolean
  actionLabelZh: string
  targetPath?: string
  targetSummary?: string
  /** Canonical paths structurally modified by this call (patch files, edit path, write path). */
  editedPaths: string[]
  argumentsBrief?: string
}

export function parseArguments(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw !== 'string' || raw.trim() === '') return {}
  try {
    const value: unknown = JSON.parse(raw)
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

export function basename(path: string): string {
  const clean = path.replace(/[\\/]+$/, '')
  const i = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'))
  return i >= 0 ? clean.slice(i + 1) : clean
}

export function normalizePath(path: string): string {
  let p = path.trim().replace(/^file:\/\//i, '').replace(/\\/g, '/')
  p = p.replace(/\/{2,}/g, '/')
  if (/^[A-Za-z]:\//.test(p)) p = p[0].toLowerCase() + p.slice(1)
  return p
}

/** Extract paths from apply_patch style input without touching the file system. */
export function extractPatchPaths(input: string): string[] {
  const out: string[] = []
  for (const line of input.split(/\r?\n/)) {
    const m = /^\*\*\*\s+(?:Add|Update|Delete)\s+File:\s*(.+?)\s*$/.exec(line)
    if (m?.[1]) {
      const path = normalizePath(m[1])
      if (!out.includes(path)) out.push(path)
    }
  }
  return out
}

export function isRevertCommandText(command: string): boolean {
  return /\bgit\s+(?:checkout\s+--\s+|restore\b|reset\s+--hard\b|revert\b)/i.test(command)
}

function isTestCommand(command: string): boolean {
  return /(?:^|[\s;&|])(?:pytest|vitest|jest|mocha|npm\s+(?:run\s+)?test|pnpm\s+(?:run\s+)?test|yarn\s+test|node\s+--test|python\s+-m\s+(?:pytest|unittest)|go\s+test|cargo\s+test|dotnet\s+test|mvn\s+test|gradle\s+test|phpunit)\b/i.test(command)
}

function isBuildCommand(command: string): boolean {
  return /(?:^|[\s;&|])(?:npm\s+run\s+build|pnpm\s+(?:run\s+)?build|yarn\s+build|vite\s+build|tsc(?:\s|$)|esbuild(?:\s|$)|cargo\s+build|go\s+build|dotnet\s+build|mvn\s+(?:package|install)|gradle\s+build|make(?:\s|$))/i.test(command)
}

function urlHost(url: string): string {
  try { const u=new URL(url); return /^https?:$/.test(u.protocol)?u.hostname:'' } catch { return '' }
}

function firstQuery(args: Record<string, unknown>): string {
  const q = args.queries ?? args.query ?? args.pattern ?? args.text
  if (typeof q === 'string') return q
  if (Array.isArray(q)) return q.filter((x) => typeof x === 'string').join(' / ')
  return ''
}

function shortLabel(value: string, limit = 38): string {
  const clean = redactSecrets(value).replace(/\s+/g, ' ').trim()
  return clean.length > limit ? `${clean.slice(0, limit - 1)}…` : clean
}

/**
 * Deterministically classify one model tool call. New edit tools are handled by
 * adding to STRUCTURED_EDIT_TOOLS; shell text is never parsed for edits.
 */
// Public display tokens only. Never publish free-form shell text, paths,
// environment assignments, arbitrary arguments or a user-defined script name.
const publicCommands = new Set(('python python3 py node npm pnpm yarn npx bun deno git rg grep find ls dir cat curl wget tar ffmpeg magick convert dotnet cargo go pip pip3 tsc pwsh powershell bash cmd echo test mkdir mv cp cd pwd where jest vitest pytest mocha vite esbuild make gradle mvn').split(' '))
// Verbs only belong to their own executable. In "echo status", status is private user data.
const verbs:Record<string,readonly string[]> = {
  git:'status diff show log add commit pull push checkout switch branch init clone restore'.split(' '),
  npm:'run install list pack ci start test'.split(' '), pnpm:'run install list pack start test build'.split(' '),
  yarn:'run install list pack start test build'.split(' '), cargo:['test','build','check'],
  go:['test','build','run'],dotnet:['test','build','run'],vite:['build'],
}
export function commandDisplayName(command:string,toolName:string):string {
  const leading=command.trimStart().replace(/^&\s+/u,'').split(/[;|&()<>\r\n]/u,1)[0]??''
  const parts=leading.trim().split(/\s+/u,3)
  const first=parts[0]?.toLowerCase().replace(/\.exe$/u,'')??''
  if(publicCommands.has(first)){
    const words=[first]
    if(verbs[first]?.includes(parts[1]))words.push(parts[1])
    if(['npm','pnpm','yarn'].includes(first)&&parts[1]==='run'&&['test','build','check','start'].includes(parts[2]))words.push(parts[2])
    return words.join(' ')
  }
  if(/^(?:Get|Set|New|Remove|Select|Test|Write|Read|Copy|Move|Invoke|Start|Stop|Resolve|ConvertTo|ConvertFrom|Measure|Import|Export|Expand|Compress|Join|Split|Add|Out)-(?:ChildItem|Content|Path|Item|Object|String|Json|Csv|Process|Command|Location|File|Archive|WebRequest|RestMethod|Hash|FileHash|Output|Host|Date|Module|ItemProperty)$/iu.test(parts[0]))return parts[0]
  return SHELL_TOOLS.has(toolName)?toolName:''
}
// A public title, never a shell excerpt. Only the invocation and the name
// of an entry script are displayable. Arguments and directory names stay out.
export function commandLabel(command:string,shell:string,files:ReadonlySet<string>):string|undefined {
 const executable=commandDisplayName(command,'')
 const source=command.trim().replace(/^&\s+/u,'')
 const launch=/^(?:node|py|python3?|deno|bun|pwsh|powershell)(?:\.exe)?\s+(?:-File\s+)?["']?([^"'\s;|&<>]+?\.(?:m?[jt]s|cjs|py|ps1))(?=["'\s;|&]|$)/iu.exec(source)
 const name=launch?.[1]?.split(/[\\/]/u).pop()
 const file=launch&&name&&files.has(name)&&/^[\p{L}\p{N}_][\p{L}\p{N}._-]{0,63}$/u.test(name)&&
   !privateProse(name)&&!isPrivateTargetPath(launch[1])&&!containsPrivateTargetText(launch[1])&&redactSecrets(name)===name?name:''
 const action=executable||(/^(?:import|from)\s/u.exec(source)?.[0].trim())
 if(!action)return undefined
 const label=[shell===action?'':shell,action,file].filter(Boolean).join(' ')
 return label+(source===action||file&&source===action+' '+file?'':' …')
}

function classifyToolRaw(toolName: string, rawArgs: unknown,files?:ReadonlySet<string>): ClassifiedTool {
  const name = toolName.toLowerCase()
  const args = parseArguments(rawArgs)
  const filePath = normalizePath(str(args.file_path) || str(args.path) || str(args.target_file))
  const base = filePath ? basename(filePath) : ''
  const argumentsBrief = sanitizeBrief(args, 220)
  const baseResult: ClassifiedTool = {
    intentCategory: 'other',
    isStructuredFileEdit: false,
    isRevertCommand: false,
    actionLabelZh: `调用 ${toolName}`,
    argumentsBrief,
    editedPaths: [],
  }

  if (name === 'read' || name === 'ops_inspect_local_file' || name === 'read_file') {
    return { ...baseResult, intentCategory: 'read', actionLabelZh: base ? `读取 ${base}` : '读取文件', targetPath: filePath || undefined, targetSummary: base || undefined }
  }
  if (name === 'read_image') {
    return { ...baseResult, intentCategory: 'read', actionLabelZh: base ? `查看图片 ${base}` : '查看图片', targetPath: filePath || undefined, targetSummary: base || undefined }
  }
  if (['grep', 'ops_grep', 'glob', 'ops_glob', 'search', 'find', 'list_dir', 'ls'].includes(name)) {
    const q = firstQuery(args) || base
    return { ...baseResult, intentCategory: 'search', actionLabelZh: q && q!=='*' ? '搜索 '+shortLabel(q,26) : '查找文件 · '+name, targetPath: filePath || undefined, targetSummary: shortLabel(q || filePath, 60) || undefined }
  }

  if (name === 'write') {
    return { ...baseResult, intentCategory: 'edit', isStructuredFileEdit: true, actionLabelZh: base ? `写入 ${base}` : '写入文件', targetPath: filePath || undefined, targetSummary: base || undefined, editedPaths: filePath ? [filePath] : [] }
  }
  if (name === 'edit' || name === 'multi_edit') {
    return { ...baseResult, intentCategory: 'edit', isStructuredFileEdit: true, actionLabelZh: base ? `修改 ${base}` : '修改文件', targetPath: filePath || undefined, targetSummary: base || undefined, editedPaths: filePath ? [filePath] : [] }
  }
  if (name === 'apply_patch' || name === 'ops_apply_patch') {
    const patch = str(args.input) || str(args.patch) || str(args.diff)
    const paths = extractPatchPaths(patch)
    const label = paths.length === 0 ? '应用补丁' : paths.length === 1 ? `修改 ${basename(paths[0])}` : `修改 ${paths.length} 个文件`
    return { ...baseResult, intentCategory: 'edit', isStructuredFileEdit: true, actionLabelZh: label, targetPath: paths[0], targetSummary: paths.map(basename).join('、') || undefined, editedPaths: paths }
  }
  if (name === 'str_replace_editor') {
    const command = str(args.command).toLowerCase()
    const isEdit = command !== 'view'
    return { ...baseResult, intentCategory: isEdit ? 'edit' : 'read', isStructuredFileEdit: isEdit, actionLabelZh: isEdit ? (base ? `修改 ${base}` : '编辑文件') : (base ? `读取 ${base}` : '查看文件'), targetPath: filePath || undefined, targetSummary: base || undefined, editedPaths: isEdit && filePath ? [filePath] : [] }
  }

  if (SHELL_TOOLS.has(name)) {
    const command = shellCommandFromArgs(args)
    const description = str(args.description)
    const test = isTestCommand(command)
    const build = !test && isBuildCommand(command)
    const revert = isRevertCommandText(command)
    const category: ToolIntentCategory = test ? 'test' : build ? 'build' : 'command'
    const verb=test?'运行测试':build?'构建项目':revert?'回退改动':'运行'
    const actionLabelZh=verb+' · '+commandDisplayName(command,name)
    // Without a description, never fill the display brief/title with the complete
    // (even redacted) command line. Keep the command only in argumentsBrief for
    // local receipt/recovery parsing; the generic action label is a safe title.
    const commandPresent = command.trim() !== ''
    const targetSummary = description.trim() !== ''
      ? shortLabel(description, 70) || undefined
      : commandPresent ? actionLabelZh : undefined
    return {
      ...baseResult,
      intentCategory: category,
      commandLabel:files?commandLabel(command,name,files):undefined,
      isRevertCommand: revert,
      actionLabelZh,
      targetSummary,
      // Carry the provenance of the public display description. Never promote
      // a command fallback, shortened text or a private replacement to prose.
      ...(targetSummary && targetSummary===description.trim() && targetSummary!==command.trim()?{publicIntent:true as const}:{}),
      argumentsBrief: sanitizeBrief({ command: redactSecrets(command), description }, 220),
    }
  }

  if (name === 'web_search' || name === 'web_fetch') {
    const q = firstQuery(args) || str(args.url)
    return { ...baseResult, intentCategory: 'web', actionLabelZh: name === 'web_search' ? '搜索网页 · web_search' : '访问网页 · web_fetch', targetSummary: name === 'web_fetch' ? shortLabel(urlHost(str(args.url)), 70) : shortLabel(q, 70) || undefined }
  }

  if (['subagent', 'subagent_fork', 'send_message', 'wait_agent', 'list_agents', 'workflow'].includes(name)) {
    const label = name === 'send_message' ? '发送协作助手消息' : name === 'wait_agent' ? '等待协作助手' : name === 'list_agents' ? '查看协作助手' : '派发子任务'
    return { ...baseResult, intentCategory: 'subagent', actionLabelZh: label, targetSummary: shortLabel(str(args.description) || str(args.name) || str(args.agent), 70) || undefined }
  }
  if (name === 'ask_user_question') {
    return { ...baseResult, intentCategory: 'ask_user', actionLabelZh: '向你提问', targetSummary: shortLabel(str(args.question) || str(args.title), 70) || undefined }
  }

  const friendly: Record<string, string> = {
    skill: '加载技能', present: '交付产出', todo_write: '更新任务清单', create_goal: '设定目标',
    update_goal: '更新目标', get_goal: '查看目标', cordis_inspect: '检查运行时',
    plugin_manager: '管理插件', web_search: '搜索网页', web_fetch: '抓取网页',
  }
  return { ...baseResult, actionLabelZh: friendly[name] ?? `调用 ${toolName}` }
}

const PRIVATE_ARG_HIDDEN = '[私有参数已隐藏]'

function scrubArgStrings(value: unknown, labelFor: (ref: string) => string, depth = 0): unknown {
  if (depth > 8) return value
  if (typeof value === 'string') return scrubPrivateRefs(value, labelFor)
  if (Array.isArray(value)) return value.map((entry) => scrubArgStrings(entry, labelFor, depth + 1))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) out[key] = scrubArgStrings(entry, labelFor, depth + 1)
    return out
  }
  return value
}

/**
 * P023-A public projection of one classified tool call. Every public field is
 * derived here: private targets become per-operation placeholders (never a
 * real path or basename), while public targets stay readable. Internal
 * operation identity is attached separately from the complete raw arguments.
 */
function projectClassifiedTool(toolName: string, rawArgs: unknown, raw: ClassifiedTool, seq: number): ClassifiedTool {
  const name = toolName.toLowerCase()
  const labels = new Map<string, string>()
  const registerRaw = (value: unknown): string => {
    if (typeof value !== 'string' || !value.trim()) return ''
    if (!isPrivateTargetPath(value)) return ''
    const key = normalizePrivateTargetKey(value)
    if (!key) return ''
    let label = labels.get(key)
    if (!label) {
      label = privateTargetPlaceholder(seq, labels.size + 1)
      labels.set(key, label)
    }
    return label
  }
  const labelForRef = (ref: string): string => {
    const key = normalizePrivateTargetKey(ref)
    const known = labels.get(key)
    if (known) return known
    const label = privateTargetPlaceholder(seq, labels.size + 1)
    labels.set(key, label)
    return label
  }
  const args = parseArguments(rawArgs)
  const structured = raw.intentCategory === 'edit' || raw.isStructuredFileEdit
  const structuredPaths = structured ? raw.editedPaths : []
  for (const p of structuredPaths) registerRaw(p)
  if (raw.targetPath) registerRaw(raw.targetPath)
  // Scan the raw argument strings so shell commands/descriptions/nested
  // fields cannot smuggle a private path into a brief or summary.
  const seen = new Set<unknown>()
  const scan = (value: unknown, depth: number): void => {
    if (depth > 8 || value === null || value === undefined) return
    if (typeof value === 'string') {
      const sample = value.length > 8192 ? value.slice(0, 8192) : value
      for (const ref of extractPrivateRefs(sample)) registerRaw(ref.text)
      return
    }
    if (typeof value !== 'object') return
    if (seen.has(value)) return
    seen.add(value)
    if (Array.isArray(value)) { for (const entry of value) scan(entry, depth + 1); return }
    for (const entry of Object.values(value as Record<string, unknown>)) scan(entry, depth + 1)
  }
  scan(args, 0)

  const toPublicPath = (p: string): string => registerRaw(p) || p
  const pubTargetPath = raw.targetPath ? toPublicPath(raw.targetPath) : undefined
  const pubEdited = raw.editedPaths.map((p) => toPublicPath(p))
  const privateEdited = raw.editedPaths.filter((p) => isPrivateTargetPath(p))
  const rawTargetPrivate = raw.targetPath ? isPrivateTargetPath(raw.targetPath) : false
  let actionLabelZh = raw.actionLabelZh
  let targetSummary = raw.targetSummary

  if (structured && privateEdited.length > 0) {
    const publicEdited = raw.editedPaths.filter((p) => !isPrivateTargetPath(p))
    const total = raw.editedPaths.length
    const verb = name === 'write' ? '写入' : '修改'
    if (publicEdited.length === 0) {
      actionLabelZh = total === 1 ? `${verb}私有文件` : `${verb} ${total} 个私有文件`
    } else {
      const names = publicEdited.slice(0, 2).map((p) => basename(p)).filter(Boolean).join('、')
      actionLabelZh = total === 1 ? `${verb} ${names}` : `${verb} ${names} 等 ${total} 个文件`
    }
    const rebuilt = pubEdited.map((p) => isPrivatePlaceholder(p) ? p : basename(p)).join('、')
    targetSummary = rebuilt || pubTargetPath
  } else if (rawTargetPrivate && raw.intentCategory === 'edit') {
    actionLabelZh = name === 'write' ? '写入私有文件' : '修改私有文件'
    targetSummary = pubTargetPath
  } else if (raw.intentCategory === 'read' || raw.intentCategory === 'search') {
    if (rawTargetPrivate && ['read', 'read_image', 'read_file', 'ops_inspect_local_file'].includes(name)) {
      actionLabelZh = name === 'read_image' ? '查看私有图片' : '读取私有文件'
      targetSummary = pubTargetPath
    } else if (raw.intentCategory === 'search') {
      const q = firstQuery(args) || (rawTargetPrivate ? '' : (raw.targetPath ? basename(raw.targetPath) : ''))
      let qDisplay = q
      if (q) {
        const scrubbedQ = scrubPrivateRefs(q, labelForRef)
        qDisplay = containsPrivateTargetText(scrubbedQ) ? '私有内容' : scrubbedQ
      }
      if (qDisplay) {
        actionLabelZh = `搜索 ${shortLabel(qDisplay, 26)}`
        targetSummary = shortLabel(qDisplay, 60) || undefined
      } else {
        actionLabelZh = rawTargetPrivate ? '搜索私有文件' : '搜索文件'
        targetSummary = pubTargetPath
      }
    }
  } else if (rawTargetPrivate) {
    if (raw.intentCategory === 'command' || raw.intentCategory === 'test' || raw.intentCategory === 'build') {
      // generic action labels are already safe; summary is scrubbed below
    } else if (raw.intentCategory === 'edit') {
      actionLabelZh = '修改私有文件'
      targetSummary = pubTargetPath
    } else {
      actionLabelZh = '读取私有文件'
      targetSummary = pubTargetPath
    }
  }

  if (typeof targetSummary === 'string' && targetSummary) {
    const scrubbed = scrubPrivateRefs(targetSummary, labelForRef)
    if (containsPrivateTargetText(scrubbed)) {
      targetSummary = pubTargetPath ?? (raw.intentCategory === 'search' ? '私有内容' : (rawTargetPrivate ? undefined : actionLabelZh || undefined))
    } else {
      targetSummary = scrubbed
    }
  }
  if (containsPrivateTargetText(actionLabelZh)) {
    const scrubbed = scrubPrivateRefs(actionLabelZh, labelForRef)
    actionLabelZh = containsPrivateTargetText(scrubbed) ? '调用工具' : scrubbed
  }

  let argumentsBrief = raw.argumentsBrief
  if (labels.size > 0 || containsPrivateTargetText(String(argumentsBrief ?? ''))) {
    let brief: string
    if (SHELL_TOOLS.has(name)) {
      // Mirror the raw shell brief shape (command + description only); never
      // add cwd/environment fields that were previously excluded.
      const command = shellCommandFromArgs(args)
      const description = str(args.description)
      brief = sanitizeBrief({
        command: redactSecrets(scrubPrivateRefs(command, labelForRef)),
        description: scrubPrivateRefs(description, labelForRef),
      }, 220)
    } else {
      const parsedObject = typeof rawArgs === 'object' && rawArgs !== null && !Array.isArray(rawArgs)
      const parsedJson = typeof rawArgs === 'string' && rawArgs.trim().startsWith('{') && Object.keys(args).length > 0
      if (parsedObject || parsedJson) brief = sanitizeBrief(scrubArgStrings(args, labelForRef), 220)
      else brief = sanitizeBrief(scrubPrivateRefs(String(raw.argumentsBrief ?? ''), labelForRef), 220)
    }
    brief = scrubPrivateRefs(brief, labelForRef)
    if (containsPrivateTargetText(brief)) brief = PRIVATE_ARG_HIDDEN
    argumentsBrief = brief
  }
  // A structured edit touching a private file may carry its old/new content in
  // the patch body. Do not echo a scrubbed fragment of that body: use the
  // generic hidden-argument label; the public target metadata/counts stay.
  if (structured && privateEdited.length > 0) argumentsBrief = PRIVATE_ARG_HIDDEN

  return {
    ...raw,
    actionLabelZh,
    ...(pubTargetPath !== undefined ? { targetPath: pubTargetPath } : {}),
    ...(targetSummary !== undefined ? { targetSummary } : {}),
    editedPaths: pubEdited,
    argumentsBrief,
  }
}

export function classifyTool(toolName: string, rawArgs: unknown, operationSeq = 0,files?:ReadonlySet<string>): ClassifiedTool {
  const raw = classifyToolRaw(toolName, rawArgs,files)
  return projectClassifiedTool(toolName, rawArgs, raw, operationSeq)
}

export function uniquePaths(paths: Array<string | undefined>): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const p of paths) {
    if (!p) continue
    const n = normalizePath(p)
    if (!seen.has(n)) { seen.add(n); out.push(n) }
  }
  return out
}

/**
 * rc.2: dsh-tools/src/batch.ts persists message.isError and error.info independently.
 * ToolResultMessage permits an omitted flag on a valid normal message; no output text
 * is parsed as status. Malformed flags/envelopes are unknown rather than success.
 */
export function persistedToolOutcome(message: unknown, error: unknown): 'success' | 'failed' | 'unknown' {
  const m = message && typeof message === 'object' && !Array.isArray(message) ? message as Record<string, unknown> : undefined
  const info = error && typeof error === 'object' && !Array.isArray(error) ? error as Record<string, unknown> : undefined
  if (m?.isError === true || (info && ['code', 'name', 'reason'].some(k => typeof info[k] === 'string' && (info[k] as string).trim() !== ''))) return 'failed'
  if (!m || (error !== undefined && error !== null && error !== false)
    || (m.isError !== undefined && typeof m.isError !== 'boolean')) return 'unknown'
  if (m.isError === false) return 'success'
  return m.role === 'tool' && Array.isArray(m.content) ? 'success' : 'unknown'
}

export interface ResolveEditResultInput {
  toolName: string
  /** Requested targets parsed from the call arguments. */
  requestedPaths: string[]
  isError: boolean
  /** True when the event carries a truthy `data.error` even if `message.isError` is not set. */
  hasError?: boolean
  /** Explicit per-file result: `{ files: [{ path, ok?: boolean, status?: string }] }`. */
  structuredResult?: unknown
  resultText?: string
}

export interface ResolvedEditResult {
  editOutcome: Exclude<EditOutcome, 'pending'>
  confirmedEditedPaths: string[]
  failedEditedPaths: string[]
}

type FileEditState = 'success' | 'failed' | 'unknown'

function structuredEditFiles(raw: unknown): Array<Record<string, unknown>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const candidate = raw as { files?: unknown }
  const files = Array.isArray(raw) ? raw : Array.isArray(candidate.files) ? candidate.files : undefined
  if (!files) return undefined
  return files.filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
}

function fileEditState(entry: Record<string, unknown>): FileEditState {
  if (entry.ok === true) return 'success'
  if (entry.ok === false) return 'failed'
  const status = String(entry.status ?? entry.outcome ?? entry.result ?? '').trim().toLowerCase()
  if (['success', 'succeeded', 'ok', 'updated', 'written', 'applied', 'created', 'modified', 'done', 'changed'].includes(status)) return 'success'
  if (['failed', 'fail', 'error', 'rejected', 'denied', 'missing', 'not_found', 'not-found'].includes(status)) return 'failed'
  return 'unknown'
}

/**
 * Parse the explicit file list emitted by a successful `apply_patch`:
 * `Success. Updated the following files:\nA path\nM path\nD path`.
 * Returns undefined when that evidence is absent, so callers never infer edits
 * from a merely successful-looking result.
 */
export function parseApplyPatchSuccessPaths(resultText: string): string[] | undefined {
  if (!resultText) return undefined
  const marker = /Success\.\s+Updated the following files:\s*(?:\r?\n|$)/i.exec(resultText)
  if (!marker) return undefined
  const rest = resultText.slice(marker.index + marker[0].length)
  const paths: string[] = []
  for (const line of rest.split(/\r?\n/)) {
    if (!line.trim()) {
      if (paths.length > 0) break
      continue
    }
    const m = /^\s*([AMD])\s+(.+?)\s*$/.exec(line)
    if (!m) break
    const path = normalizePath(m[2])
    if (path && !paths.includes(path)) paths.push(path)
  }
  return paths.length > 0 ? paths : undefined
}

/**
 * Derive the result-confirmed state of one structured edit call. Only explicit
 * evidence confirms a path: a tool error fails all requested targets; an
 * explicit structured `files` list is authoritative; `apply_patch` confirms
 * the parsed success list (otherwise unknown); other structured edit tools
 * (`edit`/`write`/...) confirm their requested targets on success.
 */
export function resolveEditResult(input: ResolveEditResultInput): ResolvedEditResult {
  const requested = uniquePaths(input.requestedPaths)
  if (input.isError || input.hasError === true) {
    return { editOutcome: 'failed', confirmedEditedPaths: [], failedEditedPaths: requested }
  }
  const structured = structuredEditFiles(input.structuredResult)
  if (structured) {
    const states = new Map<string, FileEditState>()
    for (const entry of structured) {
      const rawPath = entry.path ?? entry.file ?? entry.file_path
      if (typeof rawPath !== 'string' || !rawPath.trim()) continue
      const path = normalizePath(rawPath)
      if (path) states.set(path, fileEditState(entry))
    }
    const confirmed: string[] = []
    const failed: string[] = []
    for (const [path, state] of states) {
      if (state === 'success') confirmed.push(path)
      else if (state === 'failed') failed.push(path)
    }
    const confirmedSet = new Set(confirmed)
    const failedSet = new Set(failed)
    const unconfirmedRequested = requested.filter((p) => !confirmedSet.has(p) && !failedSet.has(p))
    let editOutcome: ResolvedEditResult['editOutcome']
    if (confirmed.length > 0 && failed.length === 0 && unconfirmedRequested.length === 0) editOutcome = 'success'
    else if (confirmed.length > 0) editOutcome = 'partial'
    else if (failed.length > 0) editOutcome = 'failed'
    else editOutcome = 'unknown'
    return { editOutcome, confirmedEditedPaths: confirmed, failedEditedPaths: failed }
  }
  const name = input.toolName.toLowerCase()
  if (name === 'apply_patch' || name === 'ops_apply_patch') {
    const parsed = uniquePaths(parseApplyPatchSuccessPaths(input.resultText ?? '') ?? [])
    if (parsed.length === 0) return { editOutcome: 'unknown', confirmedEditedPaths: [], failedEditedPaths: [] }
    const confirmedSet = new Set(parsed)
    const unconfirmed = requested.filter((p) => !confirmedSet.has(p))
    return {
      editOutcome: unconfirmed.length > 0 ? 'partial' : 'success',
      confirmedEditedPaths: parsed,
      failedEditedPaths: [],
    }
  }
  if (requested.length > 0) return { editOutcome: 'success', confirmedEditedPaths: requested, failedEditedPaths: [] }
  return { editOutcome: 'unknown', confirmedEditedPaths: [], failedEditedPaths: [] }
}

interface ToolEditFacts {
  confirmed: string[]
  failed: string[]
  unconfirmed: string[]
  hasPending: boolean
  hasUnknown: boolean
}

function toolEditFacts(tool: ToolActivity): ToolEditFacts {
  const requested = uniquePaths(tool.editedPaths ?? (tool.targetPath ? [tool.targetPath] : []))
  const confirmedRaw = uniquePaths(tool.confirmedEditedPaths ?? [])
  const failedRaw = uniquePaths(tool.failedEditedPaths ?? [])
  const outcome = tool.editOutcome
  if (outcome === undefined) {
    // Legacy/manually built tool snapshot: keep old wording, but an error still never confirms an edit.
    if (tool.isError === true) {
      const failed = failedRaw.length > 0 ? failedRaw : requested
      const failedSet = new Set(failed)
      return { confirmed: [], failed, unconfirmed: requested.filter((p) => !failedSet.has(p)), hasPending: false, hasUnknown: false }
    }
    const confirmed = confirmedRaw.length > 0 ? confirmedRaw : requested
    const confirmedSet = new Set(confirmed)
    return { confirmed, failed: [], unconfirmed: requested.filter((p) => !confirmedSet.has(p)), hasPending: false, hasUnknown: false }
  }
  const confirmed = outcome === 'success' || outcome === 'partial' ? confirmedRaw : []
  const failed = outcome === 'failed' || outcome === 'partial' ? failedRaw : []
  const confirmedSet = new Set(confirmed)
  const failedSet = new Set(failed)
  const unconfirmed = requested.filter((p) => !confirmedSet.has(p) && !failedSet.has(p))
  return { confirmed, failed, unconfirmed, hasPending: outcome === 'pending', hasUnknown: outcome === 'unknown' }
}

function aggregateEditFacts(tools: ToolActivity[]) {
  const relevant = tools.filter((t) => t.intentCategory === 'edit' || t.isStructuredFileEdit)
  const confirmed: string[] = []
  const failed: string[] = []
  const unconfirmed: string[] = []
  let hasPending = false
  let hasUnknown = false
  for (const tool of relevant) {
    const facts = toolEditFacts(tool)
    confirmed.push(...facts.confirmed)
    failed.push(...facts.failed)
    unconfirmed.push(...facts.unconfirmed)
    if (facts.hasPending) hasPending = true
    if (facts.hasUnknown) hasUnknown = true
  }
  const confirmedList = uniquePaths(confirmed)
  const failedList = uniquePaths(failed)
  const unconfirmedList = uniquePaths(unconfirmed).filter((p) => !confirmedList.includes(p) && !failedList.includes(p))
  const targets = uniquePaths([...confirmedList, ...failedList, ...unconfirmedList])
  const hadFailure = relevant.some((t) =>
    t.isError === true || t.editOutcome === 'failed' || (t.failedEditedPaths?.length ?? 0) > 0,
  )
  return { confirmed: confirmedList, failed: failedList, unconfirmed: unconfirmedList, targets, hasPending, hasUnknown, hadFailure }
}

/** Human-facing deterministic summary of one unit, never generated by a model. */
export function factTitleForTools(tools: ToolActivity[]): string {
  if (tools.length === 0) return '分析当前问题'
  const reads = tools.filter((t) => t.intentCategory === 'read')
  const searches = tools.filter((t) => t.intentCategory === 'search')
  const edits = tools.filter((t) => t.intentCategory === 'edit')
  const tests = tools.filter((t) => t.intentCategory === 'test')
  const builds = tools.filter((t) => t.intentCategory === 'build')
  const webs = tools.filter((t) => t.intentCategory === 'web')
  const asks = tools.filter((t) => t.intentCategory === 'ask_user')
  const subs = tools.filter((t) => t.intentCategory === 'subagent')
  const cmds = tools.filter((t) => t.intentCategory === 'command')
  const readNames = uniquePaths(reads.map((t) => t.targetPath))
  const suffix = tools.some((t) => t.isError) ? '（有报错）' : ''

  if (edits.length > 0) {
    const facts = aggregateEditFacts(tools)
    if (facts.confirmed.length > 0) {
      const name = basename(facts.confirmed[0])
      let what = facts.confirmed.length > 1
        ? `修改 ${name || '文件'} 等 ${facts.confirmed.length} 个文件`
        : `修改 ${name || '文件'}`
      if (tests.length > 0 || builds.length > 0) what += '并验证'
      const notes: string[] = []
      if (facts.hadFailure) notes.push('部分失败')
      if (facts.unconfirmed.length > 0) notes.push(`另有 ${facts.unconfirmed.length} 个目标待确认`)
      if (notes.length === 0 && tools.some((t) => t.isError)) notes.push('有报错')
      return `${what}${notes.length > 0 ? `（${notes.join('，')}）` : ''}`
    }
    if (facts.targets.length > 0) {
      if (facts.failed.length > 0 || facts.hadFailure) return `修改失败 · 涉及 ${facts.targets.length} 个目标`
      if (facts.hasUnknown) return `修改结果待确认 · 涉及 ${facts.targets.length} 个目标`
      if (facts.hasPending) {
        const publicTargets = facts.targets.filter((p) => !isPrivatePlaceholder(p) && !isPrivateTargetPath(p))
        if (publicTargets.length > 0) {
          const name = basename(publicTargets[0])
          return facts.targets.length > 1 ? `尝试修改 ${name} 等 ${facts.targets.length} 个目标` : `尝试修改 ${name}`
        }
        return facts.targets.length > 1 ? `尝试修改 ${facts.targets.length} 个私有文件` : '尝试修改私有文件'
      }
      return `修改结果待确认 · 涉及 ${facts.targets.length} 个目标`
    }
    if (facts.hadFailure) return '修改失败 · 目标未确认'
    if (facts.hasUnknown) return '修改结果待确认'
    if (facts.hasPending) return '尝试修改'
    return '修改文件'
  }
  if (tests.length > 0) return `${tests.length > 1 ? `运行 ${tests.length} 次测试` : '运行测试'}${suffix}`
  if (builds.length > 0) return `构建项目${suffix}`
  if (asks.length > 0) {
    // Only an open question is a current block; a resolved ask is history.
    const openAsk = asks.some((t) => t.endedAt === undefined)
    return openAsk ? '等待你确认' : '曾请求确认'
  }
  if (subs.length > 0) {
    const names=new Set(subs.map(t=>t.toolName))
    if(names.has('subagent')||names.has('subagent_fork'))return '委派子任务'
    if(names.has('wait_agent'))return subs.some(t=>t.endedAt===undefined)?'等待成员进展':'核对协作进展'
    return names.has('send_message')?'跟进成员分工':'查看成员进度'
  }
  if (reads.length > 0) {
    if (readNames.length === 0) return reads.length > 1 ? `读取 ${reads.length} 个文件` : '读取文件'
    const publicReads = readNames.filter((p) => !isPrivatePlaceholder(p) && !isPrivateTargetPath(p))
    if (readNames.length > 1) {
      if (publicReads.length > 0) return `读取 ${basename(publicReads[0])} 等 ${readNames.length} 个文件`
      return `读取 ${readNames.length} 个私有文件`
    }
    return publicReads.length > 0 ? `读取 ${basename(publicReads[0])}` : '读取私有文件'
  }
  if (searches.length > 0) return searches.length > 1 ? `搜索 ${searches.length} 次` : '搜索代码'
  if (webs.length > 0) return webs.length > 1 ? `检索资料 ${webs.length} 次` : '检索资料'
  if (cmds.length > 0) return cmds.length > 1 ? `执行 ${cmds.length} 条命令` : '执行命令'
  return tools[0]?.actionLabelZh || '执行一步操作'
}

export function statusForToolBatch(tools: ToolActivity[], now: number): { openCount: number; total: number; waitingUser: boolean; oldestOpen?: ToolActivity } {
  let oldestOpen: ToolActivity | undefined
  let openCount = 0
  let waitingUser = false
  for (const t of tools) {
    if (t.endedAt !== undefined) continue
    openCount += 1
    if (t.intentCategory === 'ask_user') waitingUser = true
    if (!oldestOpen || t.startedAt < oldestOpen.startedAt) oldestOpen = t
  }
  return { openCount, total: tools.length, waitingUser, oldestOpen }
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  if (totalSec < 60) return `${totalSec}s`
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  if (m < 60) return `${m}:${String(s).padStart(2, '0')}`
  const h = Math.floor(m / 60)
  return `${h}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/* ====================================================================
 * A9 — in-memory structured operation identity (never serialized)
 *
 * The display brief (`argumentsBrief`) is truncated/redacted for humans and
 * must never decide whether two operations are the same. Identity is derived
 * from the complete raw arguments, kept in a module-private WeakMap keyed by
 * the live ToolActivity object, and only ever compared via one-way digests.
 * It is not enumerable, not on the snapshot, not in diagnostics, and not
 * written to the cache. If the ToolActivity was rebuilt without this metadata
 * (e.g. cache-restored log without a fresh event replay), identity is unknown
 * and recovery stays unconfirmed.
 * ==================================================================== */

export type RecoveryOperationKind = 'shell' | 'edit' | 'other'

export interface ToolRecoveryIdentity {
  /** Lower-cased tool name; matching also requires equality. */
  toolName: string
  kind: RecoveryOperationKind
  /** True only when the complete arguments (and, for shell, a trusted absolute cwd) were available. */
  complete: boolean
  /** Shell: digest of the conservatively normalized full command. */
  commandDigest: string
  /** Shell: digest of the strict absolute cwd key. */
  cwdDigest: string
  /** Shell: confirmed scope settings only; non-shell: canonical full-args digest. */
  scopeDigest: string
  /** Non-shell: digest of the canonical full arguments (path fields strictly normalized). */
  argsDigest: string
  /** Strict target path key for file tools ('' when none/unknown). */
  targetKey: string
}

interface ToolRecoveryMeta {
  /** Conservative generation while session execution roots/hosts change; never persist their raw values. */
  workspaceEpoch: number
  hostKey: string
  identity: ToolRecoveryIdentity
  retryRefs: string[]
}

/**
 * Runtime-only metadata stored under a global, non-enumerable Symbol property.
 * JSON.stringify / Object.keys / spread ignore it, and Symbol.for keeps it
 * visible across separately bundled module instances (host tests render a
 * bundled UI copy that reads the same ToolActivity object).
 */
const RECOVERY_META_KEY = Symbol.for('dsh.process-voyager.recoveryMeta.v1')

function readRecoveryMeta(tool: unknown): ToolRecoveryMeta | undefined {
  if (!tool || typeof tool !== 'object') return undefined
  try { return (tool as Record<PropertyKey, unknown>)[RECOVERY_META_KEY] as ToolRecoveryMeta | undefined } catch { return undefined }
}

function writeRecoveryMeta(tool: object, meta: ToolRecoveryMeta): void {
  try {
    Object.defineProperty(tool, RECOVERY_META_KEY, { value: meta, enumerable: false, configurable: true, writable: true })
  } catch { /* frozen/exotic object: identity stays unknown (conservative) */ }
}

const RETRY_REF_KEYS = ['retryOf', 'retryOfToolCallId', 'retriedFrom', 'retryOfCallId', 'originalToolCallId'] as const

const PATH_ARG_KEYS = new Set([
  'path', 'file_path', 'target_file', 'file', 'files',
  'cwd', 'workdir', 'workingDirectory', 'working_directory', 'workingDir', 'work_dir', 'directory',
])

const CWD_ARG_KEYS = ['cwd', 'workdir', 'workingDirectory', 'working_directory', 'workingDir', 'work_dir', 'directory'] as const
const SHELL_COMMAND_KEYS = ['command', 'code', 'input', 'cmd', 'script'] as const

/** 128-bit-ish deterministic digest with length; used only for in-memory comparison/outputs. */
export function digestRecoveryText(value: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  let h3 = 0x85ebca6b
  let h4 = 0xc2b2ae35
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ c, 0x85ebca6b) >>> 0
    h3 = Math.imul(h3 ^ c, 0xc2b2ae35) >>> 0
    h4 = Math.imul(h4 ^ c, 0x27d4eb2f) >>> 0
  }
  return [h1, h2, h3, h4].map((x) => x.toString(16).padStart(8, '0')).join('') + ':' + value.length
}

function isShellToolName(toolName: string): boolean {
  const name = toolName.toLowerCase()
  return SHELL_TOOLS.has(name) || /(bash|shell|terminal|powershell|cmd|exec|run_command)/.test(name)
}

/**
 * Strict path key used only for identity comparison / recovery matching.
 * - Case is preserved (except a Windows drive letter, which is normalized to
 *   lower case); `/a` and `/A` never merge.
 * - Windows drive / UNC / relative backslashes are normalized to `/`, repeated
 *   slashes collapsed and trailing slashes removed (except roots).
 * - Paths containing unresolved env/home expansions are unknown ('').
 * - Relative paths stay relative; callers never resolve them against a guess.
 */
export function normalizeOperationPath(raw: string): string {
  let p = typeof raw === 'string' ? raw.trim() : ''
  if (!p) return ''
  // `$VAR`, `${VAR}`, `%VAR%`, `~` cannot be resolved from the event alone.
  if (/[%$]|^~/.test(p)) return ''
  const winDrive = /^[A-Za-z]:[\\/]/.test(p)
  const unc = /^\\\\/.test(p) || /^\/\//.test(p)
  if (winDrive || unc || !p.startsWith('/')) p = p.replace(/\\/g, '/')
  if (winDrive) p = p[0].toLowerCase() + p.slice(1)
  if (/^[A-Za-z]:\//.test(p)) {
    const rest = p.slice(3).replace(/\/{2,}/g, '/').replace(/\/+$/g, '')
    return `${p.slice(0, 3)}${rest}`
  }
  if (p.startsWith('//')) {
    const rest = p.slice(2).replace(/\/{2,}/g, '/').replace(/\/+$/g, '')
    return `//${rest}`
  }
  if (p.startsWith('/')) {
    const rest = p.replace(/\/{2,}/g, '/')
    return rest.length > 1 ? rest.replace(/\/+$/g, '') : '/'
  }
  return p.replace(/\/{2,}/g, '/').replace(/^\.\/+/, '').replace(/\/+$/g, '')
}

function isTrustedAbsolutePathKey(key: string): boolean {
  return key === '/' || /^\/[^/]/.test(key) || /^\/\/[^/]/.test(key) || /^[a-z]:\//.test(key)
}

/**
 * Conservative shell-command normalization: CRLF/CR -> LF, trailing newlines
 * removed, trailing spaces/tabs removed only when outside quotes. Every
 * character inside single/double quotes is preserved exactly, and case is
 * never folded.
 */
export function canonicalShellCommand(command: string): string {
  const lines = command.replace(/\r\n?/g, '\n').replace(/\n+$/g, '').split('\n')
  return lines.map((line) => {
    const inside: boolean[] = new Array(line.length)
    let quote: '' | '"' | "'" = ''
    for (let i = 0; i < line.length; i++) {
      inside[i] = quote !== ''
      const ch = line[i]
      if (quote === "'") {
        if (ch === "'") quote = ''
        continue
      }
      if (quote === '"') {
        if (ch === '\\') { if (i + 1 < line.length) inside[i + 1] = true; i++; continue }
        if (ch === '"') quote = ''
        continue
      }
      if (ch === '\\') { if (i + 1 < line.length) inside[i + 1] = false; i++; continue }
      if (ch === "'" || ch === '"') quote = ch
    }
    let end = line.length
    while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t') && inside[end - 1] === false) end--
    return line.slice(0, end)
  }).join('\n')
}

function parseRawArgumentsStrict(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const parsed: unknown = JSON.parse(trimmed)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null
  } catch {
    // Incomplete / truncated arguments are unknown, never inferred from a brief.
    return null
  }
}

function stableIdentityString(value: unknown, key?: string): string {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'string') {
    const normalized = key && PATH_ARG_KEYS.has(key) ? normalizeOperationPath(value) : value
    return JSON.stringify(normalized)
  }
  if (typeof value === 'number' || typeof value === 'boolean') return JSON.stringify(value)
  if (Array.isArray(value)) {
    return '[' + value.map((entry) => {
      if (key && PATH_ARG_KEYS.has(key) && typeof entry === 'string') return JSON.stringify(normalizeOperationPath(entry))
      return stableIdentityString(entry)
    }).join(',') + ']'
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    const keys = Object.keys(record).filter((k) => record[k] !== undefined).sort()
    return '{' + keys.map((k) => `${JSON.stringify(k)}:${stableIdentityString(record[k], k)}`).join(',') + '}'
  }
  return 'null'
}

function shellCommandFromArgs(args: Record<string, unknown>): string {
  for (const key of SHELL_COMMAND_KEYS) {
    const value = args[key]
    if (typeof value === 'string' && value.trim() !== '') return value
  }
  return ''
}

function cwdFromArgs(args: Record<string, unknown>): string {
  for (const key of CWD_ARG_KEYS) {
    const value = args[key]
    if (typeof value === 'string' && value.trim() !== '') return value
  }
  return ''
}

function rawTargetFromArgs(args: Record<string, unknown>): string {
  for (const key of ['file_path', 'path', 'target_file']) {
    const value = args[key]
    if (typeof value === 'string' && value.trim() !== '') return value
  }
  return ''
}

function editTargetKey(toolName: string, args: Record<string, unknown>): string {
  const name = toolName.toLowerCase()
  if (name === 'apply_patch' || name === 'ops_apply_patch') {
    const patch = typeof args.input === 'string' ? args.input : (typeof args.patch === 'string' ? args.patch : (typeof args.diff === 'string' ? args.diff : ''))
    const keys = extractPatchPaths(patch).map((p) => normalizeOperationPath(p)).filter(Boolean)
    return Array.from(new Set(keys)).sort().join('|')
  }
  return normalizeOperationPath(rawTargetFromArgs(args))
}

/** Normalize only path positions of a structured edit so equivalent Windows/Unix
 * spellings share one identity without folding case or unrelated arguments. */
function canonicalEditArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out = { ...args }
  for (const k of ['file_path', 'path', 'target_file', 'file', 'target']) {
    if (typeof out[k] === 'string') {
      const n = normalizeOperationPath(out[k] as string)
      if (n) out[k] = n
    }
  }
  for (const k of ['input', 'patch', 'diff']) {
    if (typeof out[k] !== 'string') continue
    out[k] = (out[k] as string).replace(/^(\*\*\*\s+(?:Add|Update|Delete)\s+File:\s*)(.+?)\s*$/gm, (_, prefix: string, raw: string) => {
      const n = normalizeOperationPath(raw)
      return prefix + (n || raw)
    })
  }
  return out
}

/**
 * Derive the in-memory operation identity from the COMPLETE raw arguments.
 * Invalid/truncated JSON, or a shell call without a trusted absolute cwd,
 * yields `complete: false` (never a comparison based on display text).
 */
export function extractToolRecoveryIdentity(toolName: string, rawArgs: unknown): ToolRecoveryIdentity {
  const name = typeof toolName === 'string' ? toolName.toLowerCase() : ''
  const kind: RecoveryOperationKind = isShellToolName(name)
    ? 'shell'
    : (STRUCTURED_EDIT_TOOLS.has(name) || name === 'ops_apply_patch' ? 'edit' : 'other')
  const unknown: ToolRecoveryIdentity = {
    toolName: name, kind, complete: false, commandDigest: '', cwdDigest: '', scopeDigest: '', argsDigest: '', targetKey: '',
  }
  const args = parseRawArgumentsStrict(rawArgs)
  if (!args) return unknown

  if (kind === 'shell') {
    const command = shellCommandFromArgs(args)
    const normalized = command ? canonicalShellCommand(command) : ''
    const rawCwd = cwdFromArgs(args)
    const cwdKey = rawCwd ? normalizeOperationPath(rawCwd) : ''
    const trustedCwd = cwdKey && isTrustedAbsolutePathKey(cwdKey) ? cwdKey : ''
    if (!normalized.trim() || !trustedCwd) return { ...unknown, complete: false }
    // The rc.2 bash schema has NO env map. Its optional exec-host wrapper
    // uses a configurable parameter (default host). An unknown parameter can
    // be a different host, so don't compare it or retain its keys/values.
    const supported = new Set<string>([...SHELL_COMMAND_KEYS, ...CWD_ARG_KEYS, ...RETRY_REF_KEYS,
      'description', 'justification', 'host', 'sandbox_permissions', 'run_in_background', 'timeoutMs'])
    if (Object.keys(args).some(k => !supported.has(k))
      || (args.host !== undefined && typeof args.host !== 'string')
      || (args.timeoutMs !== undefined && (typeof args.timeoutMs !== 'number' || !Number.isFinite(args.timeoutMs)))
      || (args.sandbox_permissions !== undefined && typeof args.sandbox_permissions !== 'string')
      || (args.run_in_background !== undefined && typeof args.run_in_background !== 'boolean')) return unknown
    const scopeDigest = digestRecoveryText(JSON.stringify([args.host ?? null, args.sandbox_permissions ?? null,
      args.run_in_background ?? false, args.timeoutMs ?? null]))
    const commandDigest = digestRecoveryText(normalized)
    const cwdDigest = digestRecoveryText(trustedCwd)
    return {
      toolName: name, kind, complete: true, commandDigest, cwdDigest,
      scopeDigest, argsDigest: '', targetKey: '',
    }
  }

  const argsDigest = digestRecoveryText(stableIdentityString(kind === 'edit' ? canonicalEditArgs(args) : args))
  const targetKey = kind === 'edit' ? editTargetKey(name, args) : normalizeOperationPath(rawTargetFromArgs(args))
  return {
    toolName: name, kind, complete: true, commandDigest: '', cwdDigest: '',
    scopeDigest: argsDigest, argsDigest, targetKey,
  }
}

/** Explicit retry references present on an event payload / runtime record. */
export function extractExplicitRetryRefs(source: unknown): string[] {
  if (!source || typeof source !== 'object') return []
  const record = source as Record<string, unknown>
  const out: string[] = []
  for (const key of RETRY_REF_KEYS) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) out.push(value.trim())
    else if (typeof value === 'number' && Number.isFinite(value)) out.push(String(value))
  }
  return Array.from(new Set(out))
}

/** Attach in-memory identity/retry metadata to a ToolActivity (adapter + fixture helper). */
export function attachToolRecoveryIdentity(tool: ToolActivity, rawArgs: unknown, retryRefs?: readonly string[], workspaceEpoch = 0): void {
  if (!tool || typeof tool !== 'object') return
  const refs: string[] = []
  for (const ref of retryRefs ?? []) if (typeof ref === 'string' && ref.trim()) refs.push(ref.trim())
  try {
    const args = parseRawArgumentsStrict(rawArgs)
    if (args) refs.push(...extractExplicitRetryRefs(args))
  } catch { /* ignore */ }
  const args = parseRawArgumentsStrict(rawArgs)
  writeRecoveryMeta(tool, {
    workspaceEpoch,
    hostKey: typeof args?.host === 'string' ? digestRecoveryText(args.host) : '',
    identity: extractToolRecoveryIdentity(tool.toolName, rawArgs),
    retryRefs: Array.from(new Set(refs)),
  })
}

export function getToolRecoveryIdentity(tool: ToolActivity | undefined | null): ToolRecoveryIdentity | undefined {
  return readRecoveryMeta(tool)?.identity
}

/** Adapter-owned explicit retry refs plus defensive runtime-only own props (legacy callers). */
export function getToolExplicitRetryRefs(tool: ToolActivity | undefined | null): string[] {
  if (!tool || typeof tool !== 'object') return []
  const out: string[] = []
  const meta = readRecoveryMeta(tool)
  if (meta) out.push(...meta.retryRefs)
  // Runtime-only properties that an upstream adapter may have attached directly
  // (never declared on ToolActivity, so never serialized by the reducer).
  out.push(...extractExplicitRetryRefs(tool as unknown as Record<string, unknown>))
  return Array.from(new Set(out.filter(Boolean)))
}

/** Copy hidden metadata when the reducer clones tool records for a snapshot. */
export function copyToolRecoveryMeta(from: ToolActivity | undefined, to: ToolActivity | undefined): void {
  if (!from || !to || from === to) return
  const meta = readRecoveryMeta(from)
  if (meta) writeRecoveryMeta(to, { ...meta, retryRefs: [...meta.retryRefs] })
}

/**
 * Same operation: equal tool name + equal kind + equal complete structured
 * identity. Shell requires the full normalized command AND a trusted cwd;
 * other tools require the full canonical arguments and strict target path.
 * Display briefs, targetSummary and truncated text are never consulted.
 */
export function sameExecutionScope(a: ToolActivity, b: ToolActivity): boolean {
  const ma = readRecoveryMeta(a)
  const mb = readRecoveryMeta(b)
  if (!ma && !mb) return true // legacy fixture; its other stricter evidence checks still apply
  return !!ma && !!mb && ma.workspaceEpoch === mb.workspaceEpoch && ma.hostKey === mb.hostKey
}

export function sameRecoveryOperation(a: ToolActivity | undefined | null, b: ToolActivity | undefined | null): boolean {
  if (!a || !b || a === b) return false
  const ia = getToolRecoveryIdentity(a)
  const ib = getToolRecoveryIdentity(b)
  if (!ia || !ib || !ia.complete || !ib.complete) return false
  if (ia.toolName !== ib.toolName || ia.kind !== ib.kind) return false
  if (ia.kind === 'shell') {
    return !!ia.commandDigest && ia.commandDigest === ib.commandDigest && !!ia.cwdDigest && ia.cwdDigest === ib.cwdDigest && ia.scopeDigest === ib.scopeDigest
  }
  return ia.argsDigest === ib.argsDigest && ia.targetKey === ib.targetKey
}
