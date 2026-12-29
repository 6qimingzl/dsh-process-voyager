import * as React from 'react'
import {useRemovedReadingFocus} from '../readingFocus.ts'
import type { SnapshotResponse } from '../../core/types.ts'
import { settingsLang } from './settingsStrings.ts'
import { CHILD_GROUP_ORDER as GROUP_ORDER, childGroupOf, type ChildGroupKey as GroupKey } from '../childGroups.ts'

/**
 * R12.2 P023 multi-subagent overview.
 *
 * Five explicit groups replace the old flat list:
 *   confirm   待子任务确认（非主会话批准）  — the subtask/upstream is waiting; it is
 *                                             NOT a main-session approval request
 *   running   运行中
 *   done      已回复或已完成
 *   error     发生报错
 *   unverified 状态需要检查 / 不可读 / 未识别的状态
 *
 * Default is a compact grouped overview (counts + the explicit non-approval
 * note); the expanded region shows each row's task name, concrete contribution
 * or unresolved item, and its own independent evidence disclosure. A row with
 * `readable=false` never exposes a name/progress or a clickable evidence entry.
 * Duplicate names are never merged: rows are keyed by childId and both are
 * shown (marked 同名 i/n within the same group). Pure presentation over the
 * host-provided `snapshot.children`; no model/network/approval action exists here.
 */
const COPY = {
  zh: {
    title: (n: number) => `子任务 ${n} 个`,
    attention: (n: number) => `${n} 项需关注`,
    expand: '展开详情', collapse: '收起详情',
    groups: {
      confirm: '子任务待确认',
      running: '已关联或处理中',
      done: '已回复或已结束',
      error: '发生报错',
      unverified: '状态需要检查',
    } as Record<GroupKey, string>,
    short: {
      confirm: '待子任务确认', running: '已关联/处理中', done: '已回复/结束', error: '发生报错', unverified: '需要检查',
    } as Record<GroupKey, string>,
    confirmNote: '这里显示各子任务的确认进度。',
    confirmRowNote: '相关子任务正在等待确认。',
    unreadableName: '子任务（详情暂不可查看）',
    unreadableHint: '暂时无法查看该子任务及其记录。',
    unreadableStatus: '无法读取',
    noEvidence: '暂无可查看的独立依据',
    evidenceSummary: (n: number) => `查看子任务依据（${n} 条）`,
    ai: 'AI 解读', facts: '事实',
    updated: (t: string) => `更新 ${t}`,
    updatedUnknown: '更新时间未知',
    updatedUnreadable: '不可读取',
    sameName: (i: number, n: number) => `同名 ${i}/${n}`,
    noProgress: '暂无可读的进展说明',
    empty: '暂无子任务记录',
    unavailable: '无法读取子任务详情',
    listLabel: '子任务详情',
  },
  en: {
    title: (n: number) => (n === 1 ? '1 subtask' : `${n} subtasks`),
    attention: (n: number) => `${n} need${n === 1 ? 's' : ''} attention`,
    expand: 'Show details', collapse: 'Hide details',
    groups: {
      confirm: 'Subtasks awaiting confirmation',
      running: 'Linked or in progress',
      done: 'Replied or ended',
      error: 'Errored',
      unverified: 'Needs checking',
    } as Record<GroupKey, string>,
    short: {
      confirm: 'Subtask confirmation', running: 'Linked/active', done: 'Replied/ended', error: 'Errored', unverified: 'Needs checking',
    } as Record<GroupKey, string>,
    confirmNote: 'These are the confirmation states of the individual subtasks.',
    confirmRowNote: 'The related subtask is waiting for confirmation.',
    unreadableName: 'Subtask (details unavailable)',
    unreadableHint: 'This subtask and its records are currently unavailable.',
    unreadableStatus: 'Unreadable',
    noEvidence: 'No independent evidence to show yet',
    evidenceSummary: (n: number) => `View subtask evidence (${n})`,
    ai: 'AI interpretation', facts: 'Facts',
    updated: (t: string) => `Updated ${t}`,
    updatedUnknown: 'Update time unknown',
    updatedUnreadable: 'Unreadable',
    sameName: (i: number, n: number) => `Same name ${i}/${n}`,
    noProgress: 'No readable progress note yet',
    empty: 'No subtask records',
    unavailable: 'Subtask details are unavailable',
    listLabel: 'Subtask details',
  },
} as const

const LABELS: Record<string, { zh: string; en: string }> = {
  '已关联': { zh: '已关联', en: 'Linked' },
  '运行中': { zh: '运行中', en: 'Running' },
  '等待确认': { zh: '等待确认', en: 'Waiting for confirmation' },
  '发生报错': { zh: '发生报错', en: 'Errored' },
  '本轮结束': { zh: '本轮结束', en: 'Turn ended' },
  '已中止': { zh: '已中止', en: 'Stopped' },
  '状态需要检查': { zh: '需要检查', en: 'Needs checking' },
  '已完成': { zh: '已完成', en: 'Completed' },
  '已回复': { zh: '已回复', en: 'Replied' },
  '已回复或已完成': { zh: '已回复或已完成', en: 'Replied or completed' },
  'thinking': { zh: '处理中', en: 'Thinking' },
  'waiting_tool': { zh: '等待工具', en: 'Waiting for tool' },
  'waiting_background': { zh: '后台执行', en: 'Running in background' },
  'retrying': { zh: '重试中', en: 'Retrying' },
  'waiting_user': { zh: '等待确认', en: 'Waiting for confirmation' },
  'idle': { zh: '空闲', en: 'Idle' },
  'completed': { zh: '已完成', en: 'Completed' },
  'replied': { zh: '已回复', en: 'Replied' },
  'failed': { zh: '发生报错', en: 'Errored' },
  'aborted': { zh: '已中止', en: 'Stopped' },
  'running': { zh: '运行中', en: 'Running' },
  'unknown': { zh: '需要检查', en: 'Needs checking' },
  'Running': { zh: '运行中', en: 'Running' },
  'Replied': { zh: '已回复', en: 'Replied' },
  'Completed': { zh: '已完成', en: 'Completed' },
  'Errored': { zh: '发生报错', en: 'Errored' },
  'Failed': { zh: '发生报错', en: 'Errored' },
  'Waiting for confirmation': { zh: '等待确认', en: 'Waiting for confirmation' },
  'Needs checking': { zh: '需要检查', en: 'Needs checking' },
  'Linked': { zh: '已关联', en: 'Linked' },
}

/** Present a localized status label, falling back to the raw host text only for
 * readable rows; unreadable rows never echo unknown host fields. */
function statusLabel(status: unknown, readable: boolean, lang: 'zh' | 'en', c: (typeof COPY)['zh'] | (typeof COPY)['en']): string {
  if (!readable) return c.unreadableStatus
  const raw = typeof status === 'string' ? status.trim() : ''
  if (LABELS[raw]) return LABELS[raw][lang]
  const low = raw.toLowerCase()
  if (LABELS[low]) return LABELS[low][lang]
  return lang === 'zh' ? '状态未知' : 'Status unknown'
}

const styles = `
.dsv-child-rail{flex:0 0 auto;min-height:0;max-height:clamp(70px,38%,300px);margin:0 12px 5px;padding:0;background:var(--dsv-card);border:1px solid var(--dsv-border);border-radius:8px;display:flex;flex-direction:column;overflow:hidden}
.dsv-child-rail [data-child-fold]{display:flex;flex:0 0 auto;gap:4px 8px;align-items:center;flex-wrap:wrap;text-align:left;background:transparent;border:0;min-height:32px;padding:4px 8px;cursor:pointer;font:inherit;color:var(--dsv-fg)}
.dsv-child-rail [data-child-fold]:focus-visible{outline:2px solid var(--dsv-accent);outline-offset:-2px}
.dsv-child-rail [data-child-title]{font-weight:650}
.dsv-child-rail [data-child-count]{color:var(--dsv-warn-text)}
.dsv-child-rail [data-child-counts]{display:inline-flex;flex-wrap:wrap;gap:2px 5px;min-width:0}
.dsv-child-rail [data-child-count-group]{font-size:11px;line-height:1.5;padding:1px 6px;border-radius:6px;border:1px solid var(--dsv-hairline);color:var(--dsv-fg2);white-space:nowrap}
.dsv-child-rail [data-child-count-group="confirm"],.dsv-child-rail [data-child-count-group="error"]{color:var(--dsv-warn-text);border-color:color-mix(in srgb,var(--dsv-warn) 40%,var(--dsv-hairline))}
.dsv-child-rail [data-child-count-group="running"]{color:var(--dsv-accent)}
.dsv-child-rail [data-child-note]{margin:0;padding:0 9px 5px;font-size:11.5px;line-height:1.6;color:var(--dsv-fg2);overflow-wrap:anywhere}
.dsv-child-rail [data-child-approval-note]{color:var(--dsv-fg2);border-left:2px solid var(--dsv-warn);padding:2px 0 2px 8px;margin:0 9px 5px;font-size:11.5px;line-height:1.6;overflow-wrap:anywhere}
.dsv-child-rail [data-child-list]{overflow:auto;min-height:0;scrollbar-width:thin;overscroll-behavior:contain;scroll-padding:4px 0;padding:0 0 2px;border-top:1px solid var(--dsv-hairline)}
.dsv-child-rail [data-child-list]:focus-visible{outline:2px solid var(--dsv-accent);outline-offset:-2px}
.dsv-child-rail [data-child-group]{padding:6px 8px 2px;min-width:0}
.dsv-child-rail [data-child-group]+[data-child-group]{border-top:1px dashed var(--dsv-hairline);margin-top:3px}
.dsv-child-rail [data-child-group-title]{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;margin:0 0 3px;font-size:11.5px;line-height:1.55;font-weight:650;color:var(--dsv-fg)}
.dsv-child-rail [data-child-group-n]{font-weight:500;color:var(--dsv-fg2);font-size:11px;font-variant-numeric:tabular-nums}
.dsv-child-rail [data-child-group-note]{margin:0 0 4px;font-size:11px;line-height:1.55;color:var(--dsv-fg2);overflow-wrap:anywhere}
.dsv-child-rail [data-child-group="confirm"] [data-child-group-title],.dsv-child-rail [data-child-group="error"] [data-child-group-title]{color:var(--dsv-warn-text)}
.dsv-child-rail [data-child-row]{padding:5px 0 6px;border-top:1px solid var(--dsv-hairline);overflow-wrap:anywhere;line-height:1.42}
.dsv-child-rail [data-child-group-title]+[data-child-row]{border-top:0;padding-top:2px}
.dsv-child-rail [data-child-identity]{display:flex;gap:3px 7px;justify-content:space-between;align-items:baseline;flex-wrap:wrap}
.dsv-child-rail [data-child-name]{min-width:0;font-size:12.5px}
.dsv-child-rail [data-child-name] strong{font-weight:650}
.dsv-child-rail [data-child-status-label]{color:var(--dsv-fg2);font-size:11.5px}
.dsv-child-rail [data-child-row][data-child-group="confirm"] [data-child-status-label],.dsv-child-rail [data-child-row][data-child-group="error"] [data-child-status-label]{color:var(--dsv-warn-text)}
.dsv-child-rail [data-child-update]{font-size:11px;color:var(--dsv-fg2);white-space:nowrap}
.dsv-child-rail [data-child-same-name]{margin-inline-start:5px;font-size:10.5px;color:var(--dsv-fg2);border:1px solid var(--dsv-hairline);border-radius:5px;padding:0 4px;white-space:nowrap}
.dsv-child-rail [data-child-progress]{margin:2px 0 1px;padding-inline-start:2px;font-size:12px;line-height:1.6;overflow-wrap:anywhere}
.dsv-child-rail [data-child-rownote]{margin:2px 0 1px;font-size:11px;line-height:1.55;color:var(--dsv-fg2)}
.dsv-child-rail [data-child-message]{padding:4px 9px;font-size:11.5px;line-height:1.55;color:var(--dsv-fg2)}
.dsv-child-rail [data-child-no-evidence]{display:block;margin:2px 0 0;padding-inline-start:2px;font-size:11px;line-height:1.55;color:var(--dsv-fg2)}
.dsv-child-rail [data-child-evidence]{margin:2px 0 1px;padding-inline-start:2px}
.dsv-child-rail [data-child-evidence] summary{cursor:pointer;color:var(--dsv-fg2);font-size:11.5px;line-height:1.6;overflow-wrap:anywhere}
.dsv-child-rail [data-child-evidence] summary:focus-visible{outline:2px solid var(--dsv-accent);outline-offset:0}
.dsv-child-rail [data-child-evidence] ul{list-style:none;margin:3px 0 0;padding:0 0 0 14px;display:flex;flex-direction:column;gap:2px}
.dsv-child-rail [data-child-evidence] li{font-size:11px;line-height:1.55;color:var(--dsv-fg2);overflow-wrap:anywhere}
@media(forced-colors:active){.dsv-child-rail [data-child-count-group]{border-color:CanvasText;color:CanvasText}}
`

// The disclosure owns only a boolean. Always read the current authorized
// snapshot, never a copy of the evidence from the time the row was opened.
function ChildEvidenceList({evidence, label, list}: {
  evidence: readonly import('../../host/subagents.ts').ChildEvidence[]
  label: string
  list: React.RefObject<HTMLDivElement | null>
}) {
  const [open, setOpen] = React.useState(false)
  const ref = React.useRef<HTMLDetailsElement>(null)
  React.useLayoutEffect(() => {
    const details = ref.current, body = list.current
    if (!open || !details) return
    if (!details.open || !body) return
    const row = details.closest('[data-child-row]'), latest = details.querySelector('li')
    if (!row || !latest) return
    const parent = body.getBoundingClientRect(), rowY = row.getBoundingClientRect(), proof = latest.getBoundingClientRect()
    // Never use scrollIntoView: it would also move host, timeline or popover.
    // Keep latest status and its own newest evidence on screen together where they fit.
    if (proof.bottom > parent.bottom) body.scrollTop += proof.bottom - parent.bottom + 3
    else if (rowY.top < parent.top && proof.bottom - rowY.top <= body.clientHeight - 4) body.scrollTop += rowY.top - parent.top - 2
  }, [open, list])
  return <details ref={ref} data-child-evidence="" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{label}</summary>
    {open ? <ul data-child-evidence-list="">{[...evidence].reverse().map((v, i) => <li key={`${v.seq}:${v.kind}:${i}`}>#{v.seq} · {v.kind}{v.note ? ' · ' + v.note : ''}</li>)}</ul> : null}
  </details>
}

export function ChildProgress({ snapshot, initiallyExpanded = false }: { snapshot: SnapshotResponse; initiallyExpanded?: boolean }) {
  const [expanded, setExpanded] = React.useState(initiallyExpanded)
  const list = React.useRef<HTMLDivElement>(null), root=React.useRef<HTMLElement>(null)
  useRemovedReadingFocus(root,'[data-child-row]','[data-child-fold]')
  const children = snapshot.children
  const lang: 'zh' | 'en' = settingsLang() === 'en' ? 'en' : 'zh'
  const c = COPY[lang]
  if (!children?.enabled || snapshot.preferences.childSummaryMode !== 'auto') return null
  const rows = children.available === true && Array.isArray(children.rows) ? children.rows.filter(r=>!!r&&typeof r==='object') : []
  const total = children.available === true && Number.isFinite(children.total) ? children.total : rows.length
  const readable = rows.filter((r) => r.readable === true)
  const unreadable = rows.length - readable.length
  const grouped: Record<GroupKey, typeof rows> = { confirm: [], running: [], done: [], error: [], unverified: [] }
  for (const row of rows) {
    const key = childGroupOf(row.status, row.readable === true)
    grouped[key].push(row)
  }
  const counts: Record<GroupKey, number> = { confirm: 0, running: 0, done: 0, error: 0, unverified: 0 }
  for (const key of GROUP_ORDER) counts[key] = grouped[key].length
  // Attention is an informational marker only. A confirm/error child is never
  // a main-session user approval request, and no ack/approval control is rendered.
  const attention = rows.filter((r) => r.needsAttention === true && r.readable === true).length
  // Stable name occurrence index for duplicate task names (never merge rows).
  const nameCounts = new Map<string, number>()
  if(expanded)for (const row of readable) {
    const name = typeof row.name === 'string' ? row.name.trim() : ''
    if (name) nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1)
  }
  // Stable within the same set of independently identified children, even if a status moves a row between groups.
  const idsByName=new Map<string,string[]>()
  for(const r of readable){const n=typeof r.name==='string'?r.name.trim():'';if(n&&nameCounts.get(n)!>1&&typeof r.childId==='string'){const xs=idsByName.get(n)??[];xs.push(r.childId);idsByName.set(n,xs)}}
  const ranks=new Map<string,Map<string,number>>()
  for(const [name,ids] of idsByName){
    const index=new Map<string,number>()
    ids.sort().forEach((id,i)=>{index.set(id,index.has(id)?-1:i)})
    ranks.set(name,index)
  }

  const renderRow = (child: (typeof rows)[number], group: GroupKey) => {
    const isReadable = child.readable === true
    const rawName = typeof child.name === 'string' ? child.name.trim() : ''
    const name = isReadable ? (rawName || (lang === 'zh' ? '未命名子任务' : 'Untitled subtask')) : c.unreadableName
    const dup = isReadable && rawName ? (nameCounts.get(rawName) ?? 0) : 0
    let dupLabel = ''
    if (dup > 1) {
      const ids=idsByName.get(rawName),i=ranks.get(rawName)?.get(child.childId)??-1
      // No ordinal is safer than re-identifying ambiguous duplicate ids.
      if(ids&&i>=0)dupLabel=c.sameName(i+1,dup)
    }
    const evidence = isReadable && Array.isArray(child.evidence) ? child.evidence : []
    const allowSaved=child.source!=='ai'||(snapshot.preferences.firstRunNoticeAck===true&&!snapshot.preferences.factsOnly)
    const progress = isReadable && allowSaved && typeof child.progress === 'string' ? child.progress.trim() : ''
    const updated = child.updatedAt ? (() => { try { return new Date(child.updatedAt).toLocaleTimeString() } catch { return '' } })() : ''
    return <article key={`${child.childId}:${group}`} data-child-row={isReadable?child.childId:'unreadable'} data-child-row-group={group} data-child-status={isReadable && group!=='unverified' && typeof child.status === 'string' ? child.status : 'unknown'} data-child-readable={isReadable ? 'true' : 'false'} data-child-needs-attention={child.needsAttention === true && isReadable ? 'true' : 'false'} data-child-source={isReadable && allowSaved ? (child.source === 'ai' ? 'ai' : 'facts') : 'facts'}>
      <div data-child-identity="">
        <span data-child-name=""><strong>{name}</strong>{dupLabel ? <span data-child-same-name="">{dupLabel}</span> : null} · <span data-child-status-label="">{statusLabel(child.status, isReadable, lang, c)}</span></span>
        <span data-child-update="">{isReadable ? (updated ? c.updated(updated) : c.updatedUnknown) : c.updatedUnreadable}</span>
      </div>
      {isReadable
        ? (progress ? <div data-child-progress="">{progress} <span className="dsv-muted">· {child.source === 'ai' ? c.ai : c.facts}</span></div> : <div data-child-progress="" data-child-progress-empty="">{c.noProgress}</div>)
        : null}
      {isReadable
        ? (evidence.length
          ? <ChildEvidenceList key={JSON.stringify([snapshot.journey.sessionId, child.childId])} evidence={evidence} label={c.evidenceSummary(evidence.length)} list={list} />
          : <span data-child-no-evidence="">{c.noEvidence}</span>)
        : <span data-child-no-evidence="" data-child-unreadable="">{c.unreadableHint}</span>}
    </article>
  }

  const anyRows = rows.length > 0
  return <section ref={root} className="dsv-child-rail" aria-label={lang === 'zh' ? '子任务进展' : 'Subtask progress'} data-dsv-child-progress="" data-child-grouped="true" data-child-total={total} data-child-visible={rows.length}>
    <style>{styles}</style>
    <button type="button" data-child-fold="" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
      <span data-child-title="">{c.title(total)}</span>
      {attention > 0 ? <span data-child-count="" data-child-attention-count={attention}>{c.attention(attention)}</span> : null}
      {anyRows ? <span data-child-counts="" aria-label={lang === 'zh' ? '按状态分组计数' : 'Counts by group'}>
        {GROUP_ORDER.filter((k) => counts[k] > 0).map((k) => <span key={k} data-child-count-group={k} data-child-group-count={counts[k]}>{c.short[k]} {counts[k]}</span>)}
      </span> : null}
      <span className="dsv-spacer" /><span className="dsv-muted">{expanded ? `${c.collapse} ▴` : `${c.expand} ▾`}</span>
    </button>
    {!children.available && !expanded ? <div data-child-message="" data-child-unavailable="">{c.unavailable}</div> : null}
    {!expanded && counts.confirm > 0 ? <p data-child-approval-note="not-main-approval">{c.confirmNote}</p> : null}
    {!expanded && children.available===true && children.message ? <div data-child-message="" className="dsv-muted">{children.message}</div> : null}
    {expanded ? <div ref={list} data-child-list="" role="region" aria-label={c.listLabel} tabIndex={0}>
      {children.available===true && children.message ? <div data-child-message="" className="dsv-muted">{children.message}</div> : null}
      {!children.available ? <div data-child-message="" data-child-unavailable="">{c.unavailable}</div> : null}
      {children.available && !anyRows ? <div data-child-message="" data-child-empty="">{c.empty}</div> : null}
      {children.available ? GROUP_ORDER.map((group) => {
        const groupRows = grouped[group]
        if (!groupRows.length) return null
        return <section key={group} data-child-group={group} data-child-group-count={counts[group]} aria-label={c.groups[group]}>
          <h4 data-child-group-title="">{c.groups[group]}<span data-child-group-n="">{counts[group]}</span></h4>
          {group === 'confirm' ? <p data-child-group-note="" data-child-approval-note="not-main-approval">{c.confirmRowNote}</p> : null}
          {groupRows.map((child) => renderRow(child, group))}
        </section>
      }) : null}
      {!children.available && unreadable > 0 ? <div data-child-message="" data-child-unreadable="">{c.unreadableHint}</div> : null}
    </div> : null}
  </section>
}
