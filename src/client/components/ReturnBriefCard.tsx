import * as React from 'react'
import type { SessionJourney, SnapshotResponse, SummaryLevel } from '../../core/types.ts'
import type {T} from './parts.tsx'
import {StorySentences,foldedStoryReading} from './StoryBriefContent.tsx'
import {useStoryPreview,storyReadingEnabled} from '../storyPreview.ts'
import type { ReturnBrief, ReturnItem, ReturnLang, ReturnWhen } from '../../core/returnBrief.ts'
import type { EvidenceOpenOptions } from './EvidenceDrawer.tsx'
import {recapEvidenceResolver} from '../returnEvidence.ts'
import {CloseoutOutcomeBlock} from './TaskBriefCard.tsx'
import type { ReturnReadingContext } from '../returnReading.ts'
import { useRemovedReadingFocus } from '../readingFocus.ts'
import {groupedReturnStages,type ReturnEvidenceGroup} from '../returnEvidenceGroups.ts'

/**
 * R12.2 P022 compact return brief. One primary current state (plus a real
 * request button only when the user really has to decide), at most two
 * sentences of key changes, then two secondary links. Stages, transitions and
 * per-item evidence stay collapsed until asked for; expanding never acknowledges
 * the unread range, and only "回到最新进展" asks the parent to ack the exact
 * displayed range and locate the current action/request.
 */
const COPY = {
  zh: {
    kicker: '离开期间的进展', away: '离开约', hours: '小时', minutes: '分钟',
    view: '查看期间记录', hide: '收起这段经过', back: '查看最新进展', ack: '查看最新进展后，这段记录会标为已读。', ackFailed:'没能标为已读。这段速览已保留。',
    more: (n: number) => `展开其余 ${n} 条依据`,
    evidence: '操作记录', evidenceAria: (s: string) => `查看操作记录：${s}`,
    detailsTitle: '经过与依据', range: (a: number, b: number) => `依据范围 #${a}–#${b}`,
    priorGoal: '原目标', currentGoal: '当前目标', oldGoal: '旧目标',
    before: '离开前', during: '离开期间', now: '刚刚',
    waitingBefore: '离开前已发起', waitingDuring: '离开期间发起', waitingNow: '刚刚发起',
    waitingOngoing: '仍在等待',
    empty: '这一段没有可展示的经过。',
    hint: '这里只展开已记录的经过，不会标记已读。',
  },
  en: {
    kicker: 'Welcome back', away: 'Away about', hours: 'h', minutes: 'm',
    view: 'See what changed', hide: 'Hide changes', back: 'View current progress', ack: 'This also marks this recap as read.', ackFailed:'Could not mark this recap as read. It is still available.',
    more: (n: number) => `Show ${n} more evidence item${n === 1 ? '' : 's'}`,
    evidence: 'Action record', evidenceAria: (s: string) => `View action record: ${s}`,
    detailsTitle: 'What happened & evidence', range: (a: number, b: number) => `Evidence range #${a}–#${b}`,
    priorGoal: 'Previous goal', currentGoal: 'Current goal', oldGoal: 'Old goal',
    before: 'Before leaving', during: 'While away', now: 'Just now',
    waitingBefore: 'Started before leaving', waitingDuring: 'Started while away', waitingNow: 'Started just now',
    waitingOngoing: 'Still waiting',
    empty: 'Nothing to show for this range.',
    hint: 'Opening these details does not mark them as read.',
  },
} as const

const isWaitingState = (s: ReturnItem['state']): boolean => s.startsWith('waiting-')

function awayText(ms: number | undefined, lang: ReturnLang): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 60_000) return ''
  const c = COPY[lang]
  const totalMin = Math.max(1, Math.round(ms / 60_000))
  if (totalMin < 60) return `${c.away} ${totalMin} ${c.minutes}`
  const h = Math.floor(totalMin / 60), m = totalMin % 60
  return lang === 'zh'
    ? `${c.away} ${h} ${c.hours}${m ? ` ${m} ${c.minutes}` : ''}`
    : `${c.away} ${h}${c.hours}${m ? ` ${m}${c.minutes}` : ''}`
}

function whenLabel(item: ReturnItem, lang: ReturnLang): string {
  const c = COPY[lang]
  if (item.when === 'ongoing') return c.waitingOngoing
  if (isWaitingState(item.state)) {
    if (item.when === 'before') return c.waitingBefore
    if (item.when === 'away') return c.waitingDuring
    return c.waitingNow
  }
  if (item.when === 'before') return c.before
  if (item.when === 'away') return c.during
  return c.now
}


type ReturnCardProps={
  brief: ReturnBrief
  journey: SessionJourney
  level?: SummaryLevel
  onEvidence?: (unitId: string, options?: EvidenceOpenOptions) => void
  onReturnCurrent?: (brief: ReturnBrief) => Promise<unknown> | unknown
  initialOpen?: boolean
  readingContext?: ReturnReadingContext
  snapshot?:SnapshotResponse
  readingVisible?:boolean
  t?:T
}
type Projection=ReturnType<typeof useStoryPreview>
export function ReturnBriefCard(props:ReturnCardProps){
 return storyReadingEnabled()&&props.snapshot&&props.t?<StoryReturnCard {...props} snapshot={props.snapshot} t={props.t}/>:<ReturnCardBody {...props}/>
}
function StoryReturnCard(props:ReturnCardProps&{snapshot:SnapshotResponse;t:T}){
 const {snapshot:s,brief:b}=props,cu=s.journey.catchUp
 const bound=s.journey===props.journey&&!!cu&&cu.fromSeq===b.fromSeq&&cu.toSeq===b.toSeq&&b.fromSeq>=0&&b.fromSeq<b.toSeq
 const story=useStoryPreview(s,bound&&props.readingVisible===true,b.lang)
 return <ReturnCardBody {...props} storyMode story={bound?story:undefined} readingContext={undefined}/>
}
function ReturnCardBody({brief, journey, level='medium', onEvidence,onReturnCurrent,initialOpen=false,readingContext,storyMode=false,story,snapshot,t}:ReturnCardProps&{storyMode?:boolean;story?:Projection}) {
  const lang: ReturnLang = brief.lang === 'en' ? 'en' : 'zh'
  const c = COPY[lang]
  const [open, setOpen] = React.useState(initialOpen)
  const [showAll, setShowAll] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [failed,setFailed]=React.useState(false)
  const activeRange=React.useRef<string>('');activeRange.current=JSON.stringify([journey.sessionId,brief.fromSeq,brief.toSeq])
  const idBase = React.useId().replace(/[^a-zA-Z0-9_-]/gu, '')
  const detailId = `dsv-rb-detail-${idBase}`
  const headingId = `dsv-rb-heading-${idBase}`
  const toggleRef = React.useRef<HTMLButtonElement | null>(null)
  const rootRef = React.useRef<HTMLElement | null>(null)
  useRemovedReadingFocus(rootRef,'[data-rb-reading]','[data-rb-toggle]')
  const rangeKey = JSON.stringify([journey.sessionId,brief.fromSeq,brief.toSeq])
  React.useEffect(() => {
    // A new displayed range is a new brief: collapse and re-enable the full
    // progressive list rather than leaking the old position into a new range.
    setOpen(initialOpen)
    setFailed(false)
    setShowAll(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    setBusy(false)
  }, [rangeKey])
  React.useEffect(() => { setShowAll(false) }, [level])

  const kicker = [c.kicker, awayText(brief.awayMs, lang)].filter(Boolean).join(' · ')
  const bodyText = brief.body.join(lang === 'zh' ? '' : ' ')

  const resolve=React.useMemo(()=>recapEvidenceResolver(journey),[journey])
  const primary=onEvidence&&brief.action?resolve(brief.action.ref,brief.action.toolCallId):null
  const ctx=readingContext?.sessionId===journey.sessionId&&readingContext.fromSeq===brief.fromSeq&&readingContext.toSeq===brief.toSeq?readingContext:undefined
  // Only current structured waits. Polling alone is not a new event.
  const pending=storyMode&&story?.turn&&journey.turnActive&&journey.turns.at(-1)===story.turn&&!story.turn.endRecorded?
    brief.waiting.find(w=>(w.kind==='subagent'||w.kind==='background')&&!w.needsUser&&w.goal==='new'&&w.when!=='before'&&w.when!=='ongoing'&&!!w.ref&&!!resolve(w.ref,w.toolCallId)):undefined
  const storyRows=(story?.reading.changes??[]).filter(l=>!brief.action||l.kind!=='blocker'||l.stateRef?.callId!==brief.action.toolCallId)
  const foldFacts=!!snapshot&&storyMode&&foldedStoryReading(storyRows,snapshot,level)
  const quietStory=storyMode&&!open&&!brief.needsUser&&!brief.action&&!pending&&!story?.reading.changes.length
  const reading=ctx?.reading
  const readingTarget=reading&&resolve({turnId:reading.turnId,turnIndex:reading.turnIndex,unitId:reading.unitId,callIds:reading.callIds})
  // Keep status, errors, user requests and the verified outcome intact. In a
  // routine recap, the actual task explanation deserves to precede tool labels.
  const readingFirst=brief.current.tone!=='warn'&&!brief.needsUser&&!brief.action&&!brief.outcome&&
    !brief.stages.some(stage=>stage.items.some(item=>['failed','partial','cancelled'].includes(item.state)))
  const narrative=level!=='extreme'&&!brief.outcome&&(ctx?.report||readingTarget&&reading)?<div className="dsv-rb-body" data-rb-reading="">
    {ctx?.report?<div data-rb-public-seq={ctx.report.seq}>
      <strong>{lang==='zh'?(ctx.report.earlier?'此前进展':'已知信息'):(ctx.report.earlier?'Earlier update':'Reported progress')}</strong>
      <p dir="auto" className="dsv-rb-extra">{ctx.report.text}</p>
    </div>:null}
    {readingTarget&&reading?<div data-rb-ai-unit={reading.unitId} data-rb-ai-covered-seq={reading.coveredSeq}>
      <strong>{lang==='zh'?'单项 AI 解读 · 供核对':'AI interpretation of one action · check against its record'}</strong>
      <p dir="auto" className="dsv-rb-extra">{reading.text}</p>
      {onEvidence?<button type="button" className="dsv-rb-link" onClick={()=>onEvidence(readingTarget.id,readingTarget.options)}>{lang==='zh'?'查看该项依据':'View this action record'}</button>:null}
    </div>:null}
  </div>:null


  const toggleDetails = () => {
    const scroller = rootRef.current?.closest<HTMLElement>('.dsv-scroll') ?? null
    const top = scroller?.scrollTop
    setOpen((v) => !v)
    if (open && scroller && typeof top === 'number') {
      // Collapsing shortens the stack above the viewport bottom; restore the
      // reader's scroll offset and keep focus on the toggle.
      requestAnimationFrame(() => {
        scroller.scrollTop = top
        toggleRef.current?.focus({ preventScroll: true })
      })
    }
  }
  // Escape closes only the topmost layer. Evidence drawer layers are handled
  // by the shared Escape stack (capture phase, outside this section), so this
  // card handler only runs while the expanded details are the top layer — no
  // matter whether focus is on the toggle, the detail content, the request
  // button or the back button. It always restores focus to the toggle opener.
  const closeDetails = () => {
    const scroller = rootRef.current?.closest<HTMLElement>('.dsv-scroll') ?? null
    const top = scroller?.scrollTop
    setOpen(false)
    if (scroller && typeof top === 'number') {
      requestAnimationFrame(() => { scroller.scrollTop = top; toggleRef.current?.focus({ preventScroll: true }) })
    } else {
      toggleRef.current?.focus({ preventScroll: true })
    }
  }

  const flat = brief.stages.flatMap((stage) => stage.items.map((item) => ({ stage, item })))
  const total = flat.length
  // Reading level changes only the disclosed detail depth, never the compact
  // default (one current state + at most two sentences) and never a model call.
  const initialBudget = level === 'extreme' ? 3 : level === 'high' ? 5 : level === 'medium' ? 8 : 16
  const showTags = level !== 'extreme'
  const showPrior = level === 'medium' || level === 'low'
  const showRange = level !== 'extreme'
  const showHint = level !== 'extreme'
  let remaining = showAll ? Number.POSITIVE_INFINITY : initialBudget
  const shownByStage: Array<{ stage: ReturnBrief['stages'][number]; groups: ReturnEvidenceGroup[] }> = []
  const grouped=React.useMemo(()=>open?groupedReturnStages(brief,journey):[],[open,brief,journey])
  for (const {stage,groups} of grouped) {
    const take: ReturnEvidenceGroup[] = []
    for (const group of groups) {
      if (remaining > 0) { take.push(group); remaining -= 1 }
    }
    if (take.length || stage.items.length === 0) shownByStage.push({ stage, groups: take })
  }
  const hiddenCount = total === 0 ? 0 : Math.max(0, total - shownByStage.reduce((n, s) => n + s.groups.reduce((m,g)=>m+g.items.length,0), 0))
  const renderItem=(item:ReturnItem,label?:string)=>{const target=onEvidence&&resolve(item.ref,item.toolCallId);return <li key={item.key} className={`dsv-rb-item is-${item.state}`} data-rb-item data-rb-item-state={item.state} data-rb-when={item.when}>
    <span className="dsv-rb-dot" aria-hidden="true" />
    <span className="dsv-rb-item-main">
      <span className="dsv-rb-item-text">{storyMode&&item.state==='unknown'&&target?(lang==='zh'?'操作已返回':'Action returned')+(item.seq?' · #'+item.seq:''):item.text}</span>
      {label?<span className="dsv-rb-extra" data-rb-item-description="" dir="auto">{lang==='zh'?'操作说明：':'Action description: '}{label}</span>:null}
      {showTags || item.goal === 'old' ? <span className="dsv-rb-item-tags">
        {showTags ? <span className="dsv-rb-tag" data-rb-when-tag>{whenLabel(item, lang)}</span> : null}
        {item.goal === 'old' ? <span className="dsv-rb-tag is-old" data-rb-old-goal>{c.oldGoal}</span> : null}
      </span> : null}
    </span>
    {target ? <button type="button" className="dsv-rb-evidence" data-rb-evidence aria-label={storyMode?c.evidence:c.evidenceAria(item.text)} onClick={() => onEvidence?.(target.id,target.options)}>{c.evidence}</button> : null}
  </li>}


  const back = async () => {
    if (busy) return
    setBusy(true)
    const owner=activeRange.current;setFailed(false)
    try { const ok=await onReturnCurrent?.(brief);if(ok===false&&activeRange.current===owner)setFailed(true) } catch {if(activeRange.current===owner)setFailed(true)} finally {if(activeRange.current===owner)setBusy(false)}
  }

  return <section ref={rootRef} className="dsv-rb" aria-label={quietStory?c.kicker:undefined} aria-labelledby={quietStory?undefined:headingId} data-r12-return="v2" data-r12-return-version={brief.version} data-rb-kind={brief.current.kind} data-rb-needs-user={brief.needsUser ? 'true' : 'false'} data-rb-from={brief.fromSeq} data-rb-to={brief.toSeq} data-rb-level={level} onKeyDown={(e) => {
    if (e.key === 'Escape' && open && !e.defaultPrevented) {
      e.preventDefault()
      e.stopPropagation()
      closeDetails()
    }
  }}>
    {!quietStory?<div className="dsv-rb-top">
      <span className="dsv-rb-kicker" id={headingId}>{kicker}</span>
      {!storyMode&&brief.goalNotice ? <span className="dsv-rb-goal" data-rb-goal-notice>{brief.goalNotice}</span> : null}
    </div>:null}
    {ctx?.goal?<p className="dsv-rb-extra" data-rb-task-goal=""><strong>{ctx.goal.excerpt?(lang==='zh'?(ctx.goal.before?'任务原文节选（未完整，离开前）：':'任务原文节选（未完整）：'):(ctx.goal.before?'Task excerpt (incomplete, before leaving): ':'Task excerpt (incomplete): ')):(lang==='zh'?(ctx.goal.before?'本轮目标（离开前）：':'本轮目标：'):(ctx.goal.before?'Turn goal (before leaving): ':'Turn goal: '))}</strong><span dir="auto">{ctx.goal.text}</span></p>:null}
    {readingFirst?narrative:null}
    {!storyMode||brief.needsUser||!!brief.action?<div className={`dsv-rb-status is-${brief.current.tone}`} data-rb-current={brief.current.kind}>
      <span className="dsv-rb-status-text">{brief.current.text}</span>
      {brief.action ? <button type="button" className="dsv-rb-request" data-rb-action data-rb-action-tool={brief.action.toolCallId} onClick={()=>{if(primary)onEvidence?.(primary.id,primary.options)}} disabled={!primary} title={!primary?(lang==='zh'?'无法定位这项请求，请到原对话核对。':'Cannot locate this request. Check the original conversation.'):undefined}>
        {brief.action.label}
      </button> : null}
    </div>:null}
    {brief.action&&onEvidence&&!primary?<p className="dsv-rb-extra" data-p027-unresolved-action="">{lang==='zh'?'无法定位对应记录，请到原对话核对这项请求。':'The matching record is unavailable. Check this request in the original conversation.'}</p>:null}
    {pending?<p className="dsv-rb-extra" data-rb-current-wait="">{pending.text}</p>:null}
    {storyMode&&snapshot&&t&&story?<StorySentences rows={storyRows} s={snapshot} level={level} lang={lang} t={t} onEvidence={onEvidence} view={foldFacts?'headline':'ordinary'}/>:null}
    {!storyMode&&brief.outcome?<CloseoutOutcomeBlock summary={brief.outcome} lang={lang}/>:null}
    {!storyMode && bodyText && !brief.outcome ? <p className="dsv-rb-body" data-rb-body>{bodyText}</p> : null}
    {!storyMode&&brief.waitingLine ? <p className="dsv-rb-extra" data-rb-waiting-extra>{brief.waitingLine}</p> : null}
    {readingFirst?null:narrative}
    <div className="dsv-rb-links">
      <button ref={toggleRef} type="button" className="dsv-rb-link is-strong" aria-expanded={open} aria-controls={detailId} data-rb-toggle onClick={toggleDetails}>
        {open ? c.hide : foldFacts?(lang==='zh'?'查看原话与经过':'View sources and events'):c.view}
      </button>
      <button type="button" className="dsv-rb-back" data-rb-back aria-busy={busy || undefined} disabled={busy||!onReturnCurrent} aria-describedby={quietStory?undefined:headingId+'-ack'} title={quietStory?c.ack:undefined} onClick={() => void back()}>
        {c.back}
      </button>
    </div>
    {!quietStory?<p id={headingId+'-ack'} className="dsv-rb-ack-note">{c.ack}</p>:null}
    {failed?<p className="dsv-rb-extra" role="status" data-p026-ack-failed="">{c.ackFailed}</p>:null}
    {open ? <div className="dsv-rb-details" id={detailId} data-rb-details>
      {foldFacts&&snapshot&&t?<StorySentences rows={storyRows} s={snapshot} level={level} lang={lang} t={t} onEvidence={onEvidence} view="evidence"/>:null}
      <div className="dsv-rb-details-head">
        <span className="dsv-rb-details-title">{c.detailsTitle}</span>
        {showRange ? <span className="dsv-rb-range">{c.range(brief.fromSeq, brief.toSeq)}</span> : null}
      </div>
      {!storyMode && showPrior && brief.goal.changed && brief.goal.priorText ? <p className="dsv-rb-prior" data-rb-prior-goal>
        {c.priorGoal}「{brief.goal.priorText}」 → {c.currentGoal}「{brief.goal.text ?? ''}」
      </p> : null}
      {shownByStage.map(({ stage, groups }) => <section key={stage.id} className={`dsv-rb-stage is-${stage.state}`} data-rb-stage={stage.id} data-rb-stage-state={stage.state}>
        <div className="dsv-rb-stage-head">
          <h3 className="dsv-rb-stage-title">{stage.title}</h3>
          <span className={`dsv-rb-pill is-${stage.state}`}>{stage.stateLabel}</span>
        </div>
        {groups.length ? <ul className="dsv-rb-items">
          {groups.map(g=>g.items.length===1?renderItem(g.items[0]!):<li key={g.items[0]!.key} data-rb-group={g.kind} data-rb-group-count={g.items.length}>
            <details>
              <summary className="dsv-rb-link">{storyMode?(lang==='zh'?'相关记录 · ':'Related records · ')+g.items.length:g.kind==='command-unknown'
                ?(lang==='zh'?`命令已返回 ×${g.items.length}，执行结果待核实`:`Command returned ×${g.items.length}; execution result unconfirmed`)
                :`${g.items[0]!.text} ×${g.items.length}`} <span className="dsv-muted">{lang==='zh'?'（展开逐条依据）':'(expand individual records)'}</span></summary>
              <ul className="dsv-rb-items">{g.items.map((item,i)=>renderItem(item,g.labels?.[i]))}</ul>
            </details>
          </li>)}
        </ul> : null}
      </section>)}
      {total === 0 ? <p className="dsv-rb-empty">{c.empty}</p> : null}
      {hiddenCount > 0 ? <button type="button" className="dsv-rb-link dsv-rb-more" data-rb-more onClick={() => setShowAll(true)}>{c.more(hiddenCount)}</button> : null}
      {showHint ? <p className="dsv-rb-hint">{c.hint}</p> : null}
    </div> : null}
  </section>
}
