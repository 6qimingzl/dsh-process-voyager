/**
 * R12.2 P023 ordinary-live overview.
 *
 * Pure presentation-layer selection over the already verified `TaskBrief`
 * (src/core/taskBrief.ts is untouched). The default live view answers in a few
 * seconds: what is happening now, is the user required, what was found or
 * produced, what remains unresolved. It never invents a reason or a success:
 * - `why` only carries public-basis items (confirmed/reported) or the already
 *   attributed public reply; `ai-interpretation` is never promoted here.
 * - failure and partial results stay separate lines/tags.
 * - exit codes, command lines, test filenames and tool details stay in the
 *   detailed view (full old TaskBrief) and evidence drawer.
 *
 * Four reading levels differ semantically, not by item count:
 * - extreme: current core + required user/action + key anomaly only
 * - high:    adds confirmed result + unresolved/partial + waiting
 * - medium:  adds public-basis why / turning points and source material
 * - low:     TaskBriefCard renders the full checked phases/actions/evidence
 */
import {safePublicTarget} from '../core/fileOutcome.ts'
import {containsPrivatePlaceholder,isPrivateTargetPath} from '../core/privateTarget.ts'
import type { SnapshotResponse } from '../core/types.ts'
import type { BriefItem, TaskBrief } from '../core/taskBrief.ts'
import type { SessionJourney, SummaryLevel, ToolActivity } from '../core/types.ts'

export type LiveLang = 'zh' | 'en'
export type LiveLineKind = 'result' | 'failure' | 'partial' | 'anomaly' | 'waiting' | 'why' | 'turning' | 'finding' | 'next'

export interface LiveLine {
  key: string
  kind: LiveLineKind
  text: string
  item?: BriefItem
  /** True only when a real evidence target exists in the evidence index. */
  evidence?: boolean
  code?: string
  confidence?: string
  tone: 'done' | 'failed' | 'pending' | 'waiting' | 'why' | 'finding'
}

// Group presentation only. Distinct references stay attached to the original
// rows so a user can still inspect every run, including repeated commands.
// Fold presentation only. Count distinct attributed operations of the same
// type and state, never combine sessions, turns, approvals or unlike outcomes.
export function foldLiveRows(lines:readonly LiveLine[]){
 const buckets=new Map<string,{rows:LiveLine[];ids:Set<string>}>()
 const groups:LiveLine[][]=[]
 for(const line of lines){
  const r=line.item?.ref,id=r?.callIds?.length===1?r.callIds[0]:undefined
  if(!r?.turnId||!r.unitId||!id||!line.code||/approval|permission|branch|question/u.test(line.code)){
   groups.push([line]);continue
  }
  const plainCommand=line.code==='command-receipt-unknown'&&line.item?.text==='命令 已返回，未确认最终执行结果'
  const key=JSON.stringify([r.turnId,line.kind,plainCommand?'receipt-recorded':line.code,line.confidence,line.tone,line.text])
  const group=buckets.get(key)
  if(group&&!group.ids.has(id)){group.ids.add(id);group.rows.push(line);continue}
  const rows=[line];groups.push(rows);buckets.set(key,{rows,ids:new Set([id])})
 }
 return groups
}

export function liveResultGroups(lines: LiveLine[], lang: LiveLang) {
  const groups: {text:string, rows:LiveLine[]}[]=[]
  const call=(line:LiveLine)=>{
    const ref=line.item?.ref
    return line.code==='test-exit-zero' && line.confidence==='confirmed' &&
      ref?.turnId && ref.callIds?.length===1 ? ref.callIds[0] : undefined
  }
  for(const line of lines){
    const previous=groups.at(-1), id=call(line)
    if(id && previous && previous.rows.every(r=>call(r) && call(r)!==id &&
      r.item?.ref.turnId===line.item?.ref.turnId && r.text===line.text)){
      previous.rows.push(line)
      const count=previous.rows.length
      previous.text=lang==='zh'?`${count} 次测试正常结束，通过数还没核实`:
        `${count} test runs ended normally. Pass counts are still unverified`
    }else groups.push({text:line.text, rows:[line]})
  }
  return groups
}

export interface LiveAction {
  kind: 'approval' | 'question'
  /** e.g. “需要你批准：运行测试” / “Needs your approval: running tests” */
  text: string
  /** Button label: 查看请求 / 查看问题 */
  label: string
  item: BriefItem
  toolCallId?: string
  evidence: boolean
}

export interface LiveNow {
  kind: 'waiting' | 'working' | 'ended' | 'failed' | 'partial' | 'user'
  text: string
  item?: BriefItem
  evidence?: boolean
}

export interface LiveOverview {
  stateLabel: string
  action?: LiveAction
  now?: LiveNow
  anomaly: LiveLine[]
  result: LiveLine[]
  failure: LiveLine[]
  partial: LiveLine[]
  waiting: LiveLine[]
  why: LiveLine[]
  turning: LiveLine[]
  findings: LiveLine[]
}

function raw(item: BriefItem, lang: LiveLang): string {
  return (lang === 'zh' ? item.text : item.textEn) || item.text || ''
}

function lowerFirst(s: string): string {
  return s ? s[0]!.toLowerCase() + s.slice(1) : s
}

function clamp(s: string, n: number): string {
  const chars = Array.from(s)
  return chars.length <= n ? s : chars.slice(0, n - 1).join('') + '…'
}

function cleanLabel(s: unknown, n = 26): string {
  if (typeof s !== 'string') return ''
  const v = s.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/gu, ' ').trim()
  return clamp(v, n)
}

function basename(p: string | undefined): string {
  if (!p) return ''
  return p.split(/[\\/]/u).filter(Boolean).pop() ?? ''
}

/** Resolve the owning tool only through the exact brief ref (turn + unit + callId). */
function toolFor(journey: SessionJourney, brief: TaskBrief, item: BriefItem | undefined): ToolActivity | undefined {
  if (!item?.ref?.unitId || !item.ref.callIds?.length || !brief.turnId) return undefined
  const turn = journey.turns.find((t) => t.turnId === brief.turnId)
  const unit = turn?.units.find((u) => u.unitId === item.ref.unitId)
  if (!unit) return undefined
  for (const id of item.ref.callIds) {
    const matches=turn?.units.flatMap(u=>(u.tools??[]).filter(t=>t.toolCallId===id).map(t=>({u,t})))??[]
    if(matches.length===1&&matches[0].u===unit&&matches[0].t.turnId===brief.turnId&&matches[0].t.sessionId===journey.sessionId)return matches[0].t
  }
  return undefined
}

function subjectZh(rawText: string): string {
  const s = rawText.trim()
  if (/^测试/u.test(s)) return '测试运行'
  if (/^命令/u.test(s)) return '命令执行'
  if (/^构建/u.test(s)) return '构建'
  if (/^读取/u.test(s)) return '读取文件'
  if (/^检索/u.test(s)) return '检索'
  if (/^修改/u.test(s)) return '文件修改'
  if (/^子任务|^第\s*\d+\s*项子任务/u.test(s)) return '子任务'
  return '操作'
}

function subjectEn(rawText: string): string {
  const s = rawText.trim()
  if (/^Tests?\b/u.test(s)) return 'the test run'
  if (/^Command\b/u.test(s)) return 'the command'
  if (/^Build\b/u.test(s)) return 'the build'
  if (/^Read\b|^Reading\b/u.test(s)) return 'the read'
  if (/^Search\b/u.test(s)) return 'the search'
  if (/^Edit\b|^Editing\b/u.test(s)) return 'the edit'
  if (/^Subtask\b|^Branch\b/u.test(s)) return 'the subtask'
  return 'the operation'
}

/** Failure wording for the compact view. Exit codes / test filenames / command text are omitted. */
export function compactFailure(item: BriefItem, lang: LiveLang): string {
  const t = raw(item, lang).trim()
  if (lang === 'zh') {
    switch (item.code) {
      case 'command-nonzero':
        if (/^测试/u.test(t)) return '测试运行出错'
        if (/^命令/u.test(t)) return '命令执行失败'
        if (/^构建/u.test(t)) return '构建失败'
        return '操作执行失败'
      case 'test-failed': {
        const m = /(\d+) 项测试失败/u.exec(t)
        return m ? `测试有 ${m[1]} 项失败` : '测试未通过'
      }
      case 'command-timeout': return `${subjectZh(t)}超时`
      case 'command-stopped': return `${subjectZh(t)}已中止`
      case 'command-not-started': return '操作未执行'
      case 'background-job-failed': return '后台任务报告失败'
      case 'operation-error': {
        const label=/^读取文件 ([\p{L}\p{N}_. -]{1,45}) 返回错误$/u.exec(t)?.[1]
        if(label&&safePublicTarget(label)&&!isPrivateTargetPath(label)&&!containsPrivatePlaceholder(label)&&label!=='私有文件')return '没能读取 '+label
        return subjectZh(t)+'返回错误'
      }
      case 'files-failed': return t.replace(/\s+/gu, ' ')
      case 'branch-error': return '子任务返回错误'
      case 'permission-ended': return /取消/u.test(t) ? '审批已取消，尚未执行' : '审批已拒绝，尚未执行'
      case 'turn-interrupted': return '本轮已中止，未确认的结果不能算完成'
      case 'approval-unclear': return '审批结果与执行情况需要检查'
      default: return t.replace(/（退出码 -?\d+）/gu, '')
    }
  }
  switch (item.code) {
    case 'command-nonzero':
      if (/^Tests?\b/u.test(t)) return 'the tests failed'
      if (/^Command\b/u.test(t)) return 'the command failed'
      if (/^Build\b/u.test(t)) return 'the build failed'
      return 'the operation failed'
    case 'test-failed': {
      const m = /(\d+) tests? failed/u.exec(t)
      return m ? `${m[1]} tests failed` : 'the tests failed'
    }
    case 'command-timeout': return `${subjectEn(t)} timed out`
    case 'command-stopped': return `${subjectEn(t)} was stopped`
    case 'command-not-started': return 'the requested operation did not run'
    case 'background-job-failed': return 'the background job reported failure'
    case 'operation-error': {
      const label=/^Read(?: file)? ([\\p{L}\\p{N}_. -]{1,45}) returned an error$/u.exec(t)?.[1]
      return label&&safePublicTarget(label)&&!isPrivateTargetPath(label)&&!containsPrivatePlaceholder(label)?`Could not read ${label}`:`${subjectEn(t)} returned an error`
    }
    case 'files-failed': return t.replace(/\s+/gu, ' ')
    case 'branch-error': return 'a subtask returned an error'
    case 'permission-ended': return /cancel/iu.test(t) ? 'the approval was canceled; it has not run' : 'the approval was denied; it has not run'
    case 'turn-interrupted': return 'the turn was interrupted; unverified results do not count as complete'
    case 'approval-unclear': return 'the approval and execution need checking'
    default: return t.replace(/\s*\(exit -?\d+\)/gu, '')
  }
}

/** Partial/unconfirmed wording: never promoted into a confirmed result. */
export function compactPartial(item: BriefItem, lang: LiveLang, hasFailure: boolean): string {
  const t = raw(item, lang).trim()
  if (lang === 'zh') {
    switch (item.code) {
      case 'command-receipt-unknown': {
        const withCount = /^(.+?)：报告 (\d+) 项通过，未确认最终执行结果$/u.exec(t)
        if (withCount) {
          const prefix = hasFailure ? '另一次执行' : (/^测试/u.test(withCount[1]!) ? '测试' : withCount[1]!)
          return `${prefix}报告 ${withCount[2]} 项通过，完整结果还没出来`
        }
        const returned = /^(.+?) 已返回，未确认最终执行结果$/u.exec(t)
        if (returned) {
          if(returned[1]==='命令')return '命令已返回，结果未核实'
          const prefix = hasFailure ? '另一次执行' : (/^测试/u.test(returned[1]!) ? '测试' : returned[1]!)
          return `${prefix}已返回，完整结果还没出来`
        }
        return t.replace(/未确认最终执行结果/u, '完整结果还没出来')
      }
      case 'approval-unclear': return '审批结果与执行情况需要检查'
      case 'branch-unconfirmed': {
        const m = /^(.+?) 的回执状态待确认$/u.exec(t)
        return m ? `${m[1]} 是否已回复待确认` : t
      }
      case 'background-receipt': return '后台任务仍在执行，最终结果待确认'
      case 'files-unconfirmed':
      case 'receipt-unverified':
      case 'awaiting-receipt':
      default: return t
    }
  }
  switch (item.code) {
    case 'command-receipt-unknown': {
      const withCount = /^(.*?): reports (\d+) passing; final outcome unconfirmed$/u.exec(t)
      if (withCount) {
        const prefix = hasFailure ? 'another run' : 'the run'
        return `${prefix} reported ${withCount[2]} passing; the complete result is not available yet`
      }
      const returned = /^(.*?) returned; final outcome unconfirmed$/u.exec(t)
      if (returned) {
        if(item.text==='命令 已返回，未确认最终执行结果')return 'Command returned; outcome unverified'
        const prefix = hasFailure ? 'another run' : 'the run'
        return `${prefix} returned; the complete result is not available yet`
      }
      return t.replace(/final outcome unconfirmed/u, 'the complete result is not available yet')
    }
    case 'approval-unclear': return 'the approval and execution need checking'
    case 'branch-unconfirmed': return 'whether the subtask has replied is unconfirmed'
    case 'background-receipt': return 'the background task is still running; final outcome unconfirmed'
    case 'files-unconfirmed':
    case 'receipt-unverified':
    case 'awaiting-receipt':
    default: return t
  }
}

export function compactResult(item: BriefItem, lang: LiveLang): string {
  const t = raw(item, lang).trim()
  if (lang === 'zh') {
    switch (item.code) {
      case 'files-confirmed':
      case 'unit-files-confirmed': {
        const m = /^(.+?) 已确认修改(?:（行动记录）)?$/u.exec(t)
        return m ? `已修改 ${m[1]}` : t
      }
      case 'test-reported-pass': {
        const m = /^(.+?) 正常退出；报告 (\d+) 项通过$/u.exec(t)
        return m ? `测试报告 ${m[2]} 项通过` : t
      }
      case 'test-exit-zero': return '这次测试运行正常结束，通过数尚未核实'
      case 'command-exit-zero': return /^命令/u.test(t) ? '命令正常结束' : t.replace(/ 正常退出$/u, ' 正常结束')
      case 'branch-return': {
        const m = /^(.+?) 已返回回执$/u.exec(t)
        if (!m) return t
        if (/^第\s*\d+\s*项子任务$/u.test(m[1]!)) return '有一项子任务已回复'
        if (m[1] === '子任务') return '子任务已回复'
        return `「${m[1]}」已回复`
      }
      case 'search-locations': return t
      case 'linked-recovery': return t
      default: return t
    }
  }
  switch (item.code) {
    case 'files-confirmed':
    case 'unit-files-confirmed': {
      const m = /^(.+?) confirmed modified(?: \(action record\))?$/u.exec(t)
      return m ? `Edited ${m[1]}` : t
    }
    case 'test-reported-pass': {
      const m = /^(?:.*?);?\s*(\d+) tests? reported passing$/u.exec(t)
      return m ? `Tests reported ${m[1]} passing` : t
    }
    case 'test-exit-zero': return 'This test run finished normally; its pass count has not been verified'
    case 'command-exit-zero': return 'The command exited normally'
    case 'branch-return': {
      const m = /^(.+?) returned a receipt$/u.exec(t)
      if (!m) return t
      if (/^Branch \d+$/u.test(m[1]!)) return 'A subtask replied'
      if (m[1] === 'subtask' || m[1] === 'Branch') return 'A subtask replied'
      return `“${m[1]}” replied`
    }
    case 'search-locations': return t
    case 'linked-recovery': return t
    default: return t
  }
}

export function compactFinding(item: BriefItem, lang: LiveLang): string {
  const t = raw(item, lang).trim()
  if (lang === 'zh') {
    if (item.code === 'read-confirmed') return t.replace(/^已查看\s+/u, '已读取 ')
    if (item.code === 'search-no-match') return t.replace(/（仅限此次检索）/u, '')
    return t
  }
  if (item.code === 'read-confirmed') return t.replace(/^Viewed\s+/u, 'Read ')
  if (item.code === 'search-no-match') return t.replace(/\s*\(within its scope\)$/u, '')
  return t
}

function actionPhrase(tool: ToolActivity | undefined, lang: LiveLang): string {
  if (!tool) return ''
  const cat = tool.intentCategory
  const name = cleanLabel(basename(tool.targetPath ?? tool.editedPaths?.[0]), 22)
  if (lang === 'zh') {
    if (cat === 'edit') return name ? `修改 ${name}` : '修改文件'
    if (cat === 'test') return '运行测试'
    if (cat === 'build') return '运行构建'
    if (cat === 'command') return '执行命令'
    if (cat === 'read') return name ? `读取 ${name}` : '读取文件'
    if (cat === 'search') return '执行检索'
    if (cat === 'web') return '获取网页结果'
    if (cat === 'subagent') return '派发子任务'
    if (cat === 'ask_user') return '提问'
    return '执行操作'
  }
  if (cat === 'edit') return name ? `editing ${name}` : 'editing a file'
  if (cat === 'test') return 'running tests'
  if (cat === 'build') return 'running the build'
  if (cat === 'command') return 'running a command'
  if (cat === 'read') return name ? `reading ${name}` : 'reading a file'
  if (cat === 'search') return 'searching'
  if (cat === 'web') return 'fetching a web result'
  if (cat === 'subagent') return 'launching a subtask'
  if (cat === 'ask_user') return 'asking a question'
  return 'performing an operation'
}

/** Build the compact decision from the verified brief + exact refs only. */
export function buildLiveOverview(
  brief: TaskBrief,
  journey: SessionJourney,
  opts: { lang: LiveLang; level: SummaryLevel },
): LiveOverview {
  const { lang, level } = opts
  const zh = lang === 'zh'
  const stateLabel = brief.state === 'waiting-user' ? (zh ? '需要你' : 'Your input is needed')
    : brief.state === 'waiting-receipt' ? (zh ? '等待结果' : 'Awaiting results')
      : brief.state === 'needs-review' ? (zh ? '需要检查' : 'Needs review')
        : brief.state === 'interrupted' ? (zh ? '已中断' : 'Interrupted')
          : brief.state === 'reply-sent' ? (zh ? '已答复' : 'Reply sent')
            : brief.state === 'ended' ? (zh ? '本轮已结束' : 'Turn ended')
              : brief.state === 'working' ? (zh ? '进行中' : 'In progress') : ''

  /* ---- user action (one clear merged action) ---- */
  let action: LiveAction | undefined
  const extraUrgent: BriefItem[] = []
  if (brief.intervention.length) {
    const item = brief.intervention[0]!
    const kind: LiveAction['kind'] = item.code === 'question-request' ? 'question' : 'approval'
    const tool = toolFor(journey, brief, item)
    let text: string
    let label: string
    if (kind === 'approval') {
      let phrase = actionPhrase(tool, lang)
      if (!phrase) {
        const t = raw(item, lang)
        if (zh) {
          const subject = t.replace(/\s*等待你的批准$/u, '')
          phrase = /^测试/u.test(subject) ? '运行测试' : /^命令/u.test(subject) ? '执行命令' : /^构建/u.test(subject) ? '运行构建' : /^修改|^读取|^检索|^派发|^执行|^获取/u.test(subject) ? subject : '一项操作'
        } else {
          const subject = t.replace(/\s*awaits? your approval$/iu, '').trim()
          phrase = /^tests?\b/iu.test(subject) ? 'running tests'
            : /^command\b/iu.test(subject) ? 'running a command'
              : /^build\b/iu.test(subject) ? 'running the build'
                : /^edit|^read|^search|^launch|^fetch|^ask/iu.test(subject) ? lowerFirst(subject)
                  : 'an operation'
        }
      }
      if (!zh) phrase = lowerFirst(phrase)
      text = zh ? `需要你批准：${phrase}` : `Needs your approval: ${phrase}`
      label = zh ? '查看请求' : 'View request'
    } else {
      const q = cleanLabel(tool?.targetSummary, 36)
      if (zh) {
        text = q ? `需要你回答：${q}` : '需要你回答一个问题'
        label = '查看问题'
      } else {
        text = q ? `Needs your answer: ${q}` : 'A question needs your answer'
        label = 'View question'
      }
    }
    action = { kind, text, label, item, toolCallId: tool?.toolCallId ?? item.ref.callIds?.[0], evidence: !!item.ref.unitId }
    extraUrgent.push(...brief.intervention.slice(1))
  }

  /* ---- now / waiting from current (exact callIds only) ---- */
  const extraCurrent: BriefItem[] = []
  const extraAwaiting: BriefItem[] = []
  // Describe a waiting tool from its exact resolved activity; no guessed name
  // and no raw command/exit details (those stay in the full brief/evidence).
  const awaitingInfo = (item: BriefItem): { text: string; tool?: ToolActivity; name: string } => {
    const tool = toolFor(journey, brief, item)
    const cat = tool?.intentCategory
    const original=tool?.intentCategory==='read'?tool.targetPath??tool.targetSummary:tool?.targetSummary??tool?.targetPath
    const target=tool?.intentCategory==='read'?basename(original):original
    const name = typeof original==='string'&&typeof target==='string'&&safePublicTarget(original)&&!isPrivateTargetPath(original)&&!containsPrivatePlaceholder(original)?cleanLabel(target,26):''
    let text: string
    if (cat === 'subagent') {
      text = zh ? (name ? `正在等「${name}」回复` : '正在等待子任务回复') : (name ? `Waiting for “${name}” to reply` : 'Waiting for a subtask to reply')
    } else if (cat === 'test') {
      text = zh ? '正在运行测试，尚无结果' : 'Running tests; no result yet'
    } else if (cat === 'build') {
      text = zh ? '正在运行构建，尚无结果' : 'Running the build; no result yet'
    } else if (cat === 'command') {
      text = zh ? '正在执行命令，尚无结果' : 'Running a command; no result yet'
    } else if (cat === 'edit') {
      text = zh ? `正在修改${name ? ' ' + name : '文件'}` : `Editing ${name || 'a file'}`
    } else if (cat === 'read') {
      text = zh ? `正在读取${name ? ' ' + name : '文件'}` : `Reading ${name || 'a file'}`
    } else if (cat === 'search') {
      text = zh ? '正在检索' : 'Searching'
    } else if (cat === 'web') {
      text = zh ? '正在获取网页结果' : 'Fetching a web result'
    } else if (tool) {
      text = zh ? '正在等待工具返回' : 'Waiting for a tool to return'
    } else {
      const fallback = raw(item, lang).replace(/\s*尚无回执$/u, '')
      text = zh ? `正在等待：${fallback}` : fallback
    }
    return { text, tool, name }
  }
  const extraWaiting = (item: BriefItem): string => {
    const info = awaitingInfo(item)
    if (info.tool?.intentCategory === 'subagent') {
      if (zh) return info.name ? `还在等「${info.name}」回复` : '还在等待子任务回复'
      return info.name ? `Also waiting for “${info.name}” to reply` : 'Also waiting for a subtask to reply'
    }
    if(info.tool?.intentCategory==='test')return zh?'还有测试在运行':'Tests are still running'
    return zh ? info.text : `Also waiting: ${info.text}`
  }
  let nowLine: LiveNow | undefined
  for (const item of brief.current) {
    if (item.code === 'awaiting-receipt' && !nowLine) {
      nowLine = { kind: 'waiting', text: awaitingInfo(item).text, item, evidence: !!item.ref.unitId }
    } else if (item.code === 'awaiting-receipt') {
      extraAwaiting.push(item)
    } else if (item.code !== 'permission-granted' && item.code !== 'live-no-action') {
      extraCurrent.push(item)
    }
  }

  /* ---- confirmed failures / pending partials / results ---- */
  const failure: LiveLine[] = []
  const partial: LiveLine[] = []
  for (const item of brief.review) {
    if (item.confidence === 'confirmed') {
      failure.push({ key: item.key, kind: 'failure', text: compactFailure(item, lang), item, evidence: !!item.ref.unitId, code: item.code, confidence: item.confidence, tone: 'failed' })
    } else {
      partial.push({ key: item.key, kind: 'partial', text: compactPartial(item, lang, failure.length > 0), item, evidence: !!item.ref.unitId, code: item.code, confidence: item.confidence, tone: 'pending' })
    }
  }
  for (const item of brief.next) {
    if (item.code === 'final-result-unverified' || item.code === 'completion-unverified') {
      partial.push({
        key: item.key, kind: 'next',
        text: zh ? '本轮最终结果尚待核实' : 'The final outcome of this turn remains unverified',
        item, evidence: false, code: item.code, confidence: item.confidence, tone: 'pending',
      })
    }
  }
  for (const item of brief.current) {
    if (item !== nowLine?.item && (item.code === 'permission-granted' || item.code === 'live-no-action')) {
      if (item.code === 'permission-granted') {
        const t = raw(item, lang).replace(/已获准，尚无执行回执/u, '已获准，尚未执行').replace(/was authorized; execution unconfirmed/u, 'was authorized; it has not run yet')
        partial.push({ key: item.key, kind: 'partial', text: t, item, evidence: !!item.ref.unitId, code: item.code, confidence: item.confidence, tone: 'pending' })
      }
    }
  }
  // Pending review lines were computed before all failures were known in one
  // pass; recompute the "another run" attribution once the failure set is final.
  for (const line of partial) {
    if (line.item && line.item.code === 'command-receipt-unknown') line.text = compactPartial(line.item, lang, failure.length > 0)
  }

  const result: LiveLine[] = []
  const reads: BriefItem[] = []
  for (const item of brief.progress) {
    if (item.code === 'reply-recorded') continue
    if (item.code === 'read-confirmed') { reads.push(item); continue }
    result.push({ key: item.key, kind: 'result', text: compactResult(item, lang), item, evidence: false, code: item.code, confidence: item.confidence, tone: 'done' })
  }
  const findings: LiveLine[] = []
  if (!result.length && reads.length) {
    // Read-only work: what was read is the result at the concise level.
    result.push(...reads.map(item=>({key:item.key,kind:'result' as const,text:compactFinding(item,lang),item,evidence:true,code:item.code,confidence:item.confidence,tone:'done' as const})))
  } else if (reads.length) {
    // Every verified read remains addressable, including the fourth file and
    // same-name files. Folding is a presentation choice, not evidence loss.
    for (const item of reads) findings.push({key:item.key,kind:'finding',text:compactFinding(item,lang),item,evidence:true,code:item.code,confidence:item.confidence,tone:'finding'})
  }
  for (const item of brief.excluded) {
    findings.push({ key: item.key, kind: 'finding', text: compactFinding(item, lang), item, evidence: !!item.ref.unitId, code: item.code, confidence: item.confidence, tone: 'finding' })
  }

  /* ---- public-basis why / turning points / reported quote (medium+) ---- */
  const why: LiveLine[] = []
  const turning: LiveLine[] = []
  for (const item of brief.why) {
    // AI interpretation is not public basis; it is only shown, labelled, in the full detail.
    if (item.confidence !== 'confirmed' && item.confidence !== 'reported') continue
    if (item.code === 'retry-linked') {
      turning.push({ key: item.key, kind: 'turning', text: raw(item, lang), item, evidence: !!item.ref.unitId, code: item.code, confidence: item.confidence, tone: 'why' })
    } else {
      why.push({ key: item.key, kind: 'why', text: raw(item, lang), item, evidence: !!item.ref.unitId, code: item.code, confidence: item.confidence, tone: 'why' })
    }
  }
  for (const q of brief.reported ?? []) {
    if (!q || q.confidence !== 'reported' || (q.code !== 'public-reply' && q.code !== 'prior-public-note')) continue
    const text = q.text.trim()
    if (!text) continue
    why.push({
      key: `quote:${q.key}`, kind: 'why',
      text: zh ? `原答复称：${text}（未独立核实）` : `Original reply: “${text}” (not independently verified)`,
      item: q, evidence: false, code: q.code, confidence: 'reported', tone: 'why',
    })
  }

  /* ---- waiting extras when the action is already the main line ---- */
  const waiting: LiveLine[] = []
  let now: LiveNow | undefined
  if (action) {
    if (nowLine) {
      const kind = nowLine.item ? toolFor(journey, brief, nowLine.item)?.intentCategory : undefined
      let text: string
      if (kind === 'subagent') {
        const m = zh ? /^正在等「(.+)」回复$/u.exec(nowLine.text) : /^Waiting for “(.+)” to reply$/u.exec(nowLine.text)
        const name = m?.[1] ?? ''
        text = zh ? (name ? `还在等「${name}」回复` : '还在等待子任务回复') : (name ? `Also waiting for “${name}” to reply` : 'Also waiting for a subtask to reply')
      } else {
        text = zh ? nowLine.text : `Also waiting: ${nowLine.text}`
      }
      waiting.push({ key: 'waiting:current', kind: 'waiting', text, item: nowLine.item, evidence: !!nowLine.evidence, tone: 'waiting' })
    }
    for (const item of extraUrgent) {
      const t = raw(item, lang)
      waiting.push({ key: `urgent:${item.key}`, kind: 'waiting', text: zh ? `另有待确认：${t.replace(/\s*等待你的批准$/u, '')}` : `Also awaiting confirmation: ${t.replace(/\s*awaits your approval$/u, '')}`, item, evidence: false, tone: 'waiting' })
    }
    for (const item of extraCurrent) {
      if (item.code === 'live-no-action') continue
      waiting.push({ key: `current:${item.key}`, kind: 'waiting', text: raw(item, lang), item, evidence: !!item.ref.unitId, tone: 'waiting' })
    }
    for (const item of extraAwaiting) {
      waiting.push({ key: `awaiting:${item.key}`, kind: 'waiting', text: extraWaiting(item), item, evidence: !!item.ref.unitId, tone: 'waiting' })
    }
  } else {
    now = nowLine
    for (const item of extraCurrent) {
      if (item.code === 'live-no-action') continue
      waiting.push({ key: `current:${item.key}`, kind: 'waiting', text: raw(item, lang), item, evidence: !!item.ref.unitId, tone: 'waiting' })
    }
    for (const item of extraAwaiting) {
      waiting.push({ key: `awaiting:${item.key}`, kind: 'waiting', text: extraWaiting(item), item, evidence: !!item.ref.unitId, tone: 'waiting' })
    }
    if (!now) {
      let text = ''
      let kind: LiveNow['kind'] = 'working'
      if (brief.state === 'working') { text = zh ? '正在继续处理' : 'Continuing to work'; kind = 'working' }
      else if (brief.state === 'waiting-receipt') { text = zh ? '正在等待结果' : 'Waiting for results'; kind = 'waiting' }
      else if (brief.state === 'needs-review') {
        if (failure.length&&journey.turns.at(-1)?.endReason==='completed'&&brief.review.some(i=>i.code==='receipt-recorded')) {
          text=zh?'本轮已结束，过程中有报错待核对':'Turn ended. Review earlier errors';kind='partial'
        } else if (failure.length) { text = zh ? '本轮已结束，仍有失败未恢复' : 'The turn ended with unresolved failures'; kind = 'failed' }
        else if(brief.review.every(i=>i.code==='receipt-recorded'||i.code==='command-receipt-unknown')){text=zh?'本轮已结束，部分结果未核实':'Turn ended. Some outcomes are unverified';kind='partial'}
        else { text = zh ? '本轮已结束，结果尚未确认' : 'The turn ended; results are unconfirmed'; kind = 'partial' }
      } else if (brief.state === 'interrupted') { text = zh ? '本轮已中止' : 'The turn was interrupted'; kind = 'failed' }
      else if (brief.state === 'ended') { text = zh ? '本轮已结束' : 'The turn ended'; kind = 'ended' }
      else if (brief.state === 'reply-sent') { text = zh ? '已发出本轮答复' : 'A reply was sent for this turn'; kind = 'ended' }
      else if (brief.state === 'waiting-user') { text = zh ? '需要你确认' : 'Needs your confirmation'; kind = 'user' }
      if (text) now = { kind, text, evidence: false }
    }
  }

  const anomaly = (failure.length ? [failure[0]!] : partial.length ? [partial[0]!] : []).map((l) => ({ ...l, kind: 'anomaly' as const }))
  // Level selection is semantic, not a count-the-same-list truncation:
  // extreme → action/now + one key anomaly; high → result/failure/partial/
  // waiting; medium → + public-basis why/turning + findings. (Detailed/low
  // renders the full checked TaskBrief instead of this overview.)
  const extreme = level === 'extreme'
  const standardPlus = level === 'medium' || level === 'low'
  const selected = {
    anomaly: extreme ? anomaly : [],
    result: extreme ? [] : result,
    failure: extreme ? [] : failure,
    partial: extreme ? [] : partial,
    waiting: extreme ? [] : waiting,
    why: standardPlus ? why : [],
    turning: standardPlus ? turning : [],
    findings: standardPlus ? [...findings.filter(line=>line.code==='read-confirmed'), ...findings.filter(line=>line.code!=='read-confirmed').slice(0,6)] : [],
  }
  return {
    stateLabel,
    action,
    now: action ? undefined : now,
    ...selected,
  }
}


/** Match a verified public quotation, never a partial overlap. The source
 * number is essential: repeated wording in a later turn is not a match. */
export function samePublicStatement(item: BriefItem | undefined, source: {text:string;ref:{turnId:string;turnIndex:number;eventSeq?:number}}): boolean {
  const clean=(s:string)=>s.trim().replace(/[。.]$/u,'').trim()
  return !!item && item.confidence==='reported' && item.ref.turnId===source.ref.turnId &&
    item.ref.turnIndex===source.ref.turnIndex && Number.isSafeInteger(item.ref.eventSeq) &&
    item.ref.eventSeq===source.ref.eventSeq && clean(item.text)===clean(source.text)
}

/** Only an intact public note from the existing taskBrief gate is eligible.
 * This is not an alternate path for raw model output or delivery payloads. */
export function publicOverviewNote(snapshot:SnapshotResponse, brief:TaskBrief, item:BriefItem|undefined, now:number, historical:boolean, stale:boolean){
  const {journey:j,preferences:p}=snapshot
  if(!item||historical||stale||!Number.isFinite(now)||!Number.isFinite(snapshot.serverNow)||
    snapshot.serverNow>now+2000||snapshot.panelActive!==true||snapshot.hostCapabilityWarning||
    p.factsOnly||p.paused||!p.firstRunNoticeAck||j.catchUp||brief.intervention.length)return
  const turn=j.turns.at(-1), seq=item.ref.eventSeq
  if(!turn||turn.turnId!==brief.turnId||turn.turnIndex!==brief.turnIndex||
    !brief.reported.includes(item)||!['public-reply','prior-public-note'].includes(item.code)||
    !Number.isSafeInteger(seq)||!seq||seq<1||seq>j.latestSeq||turn.finalAnswer?.seq!==seq||
    (turn.publicUserGoal?.seq??0)>seq||item.confidence!=='reported'||
    item.ref.turnId!==turn.turnId||item.ref.turnIndex!==turn.turnIndex)return
  return item
}

/** Only two non-overlapping test runs can be put in this order. A normal
 * process exit is neither proof of passing cases nor evidence of recovery. */
export function earlierTestFailure(j: SessionJourney, brief:TaskBrief, overview: LiveOverview):boolean{
  if(overview.failure.length!==1||overview.result.length!==1||overview.partial.length)return false
  const a=overview.failure[0]!.item,b=overview.result[0]!.item
  if(a?.code!=='command-nonzero'||b?.code!=='test-exit-zero'||a.ref.callIds?.length!==1||b.ref.callIds?.length!==1)return false
  const failed=toolFor(j,brief,a),later=toolFor(j,brief,b)
  return !!failed&&!!later&&failed.toolCallId!==later.toolCallId&&failed.intentCategory==='test'&&later.intentCategory==='test'&&
    !!failed.resultSeq&&failed.seq<failed.resultSeq&&failed.resultSeq<later.seq&&!!later.resultSeq&&later.seq<later.resultSeq&&later.resultSeq<=j.latestSeq
}
