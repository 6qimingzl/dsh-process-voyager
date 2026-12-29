import * as React from 'react'
import * as ReactDOM from 'react-dom'
import {hideLegacyCommandArgs} from '../commandScope.ts'
import {CommandDisclosure,type CommandScope,type CommandGrant} from './CommandDisclosure.tsx'
import {settingsLang} from './settingsStrings.ts'
import type { EvidenceResponse,SnapshotResponse } from '../../core/types.ts'
import {evidenceOwnerLease,evidenceNoticeProof,hasNoticeProof,retainEvidenceNoticeProof,projectEvidenceResponse} from '../evidenceOwnerScope.ts'
import {coordinationNotices,noticeText} from '../../core/coordination.ts'
import { recoveryReceipt } from '../recoveryReceipt.ts'
import {focusFitsReceipt,receiptFocusLabel,reviewEvidenceErrorItems as evidenceErrorItems,isReviewEvidenceTool as isErrorTool,orderReviewEvidenceTools as orderEvidenceTools,type ReviewEvidenceItem as EvidenceErrorItem} from '../evidenceReceipt.ts'
import { formatSummaryOrigin } from '../provenance.ts'
import { getEvidence } from '../api.ts'
import { safeNarrative, safeNarrativeList } from '../../core/displayNarrative.ts'
import {
  evidenceSectionOrder, firstLine,
  pushEscapeLayer, fillTemplate, type EvidenceSectionKey,
} from '../escapeStack.ts'
import { JumpButton,clock, roleClass, roleLabel, toolGlyph, type T } from './parts.tsx'

export type EvidenceFocusRole = 'error' | 'success' | 'receipt'

/** Richer evidence-open request used by error-review cards (optional). */
export interface EvidenceOpenOptions {
  toolCallId?: string
  coordinationNoticeSeq?: number
  /** Exact active tool-call reference only. This opaque tuple is not authorization. */
  commandScope?: CommandScope
  evidenceRole?: EvidenceFocusRole
  /** Failed + success tool ids for this failure (drawer marks related rows). */
  evidenceToolCallIds?: string[]
}

function ErrorSummary({ items, t, focusToolCallId }: { items: EvidenceErrorItem[]; t: T; focusToolCallId?: string }) {
  if (items.length === 0) return null
  // Prioritise the failed tool that was requested (or the failed tool related
  // to a recovery-evidence jump) without dropping the others.
  const reviewHeading=items.some(i=>i.operationFailure)?t('evidence.reviewSummary'):t('evidence.errorSummary')
  const ordered = focusToolCallId
    ? [...items].sort((a, b) => (a.toolCallId === focusToolCallId ? -1 : b.toolCallId === focusToolCallId ? 1 : 0))
    : items
  return <section className="dsv-evidence-section dsv-error-summary" role="alert" aria-label={reviewHeading}>
    <div className="dsv-evidence-label">
      <span className="dsv-ledger-error-label">{reviewHeading}</span>
      <span className="dsv-muted">· {items.length}</span>
    </div>
    {ordered.map((item) => <div className={`dsv-error-item ${item.toolCallId === focusToolCallId ? 'is-error-focus' : ''}`} key={item.toolCallId}
      data-error-tool={item.toolName} data-tool-call-id={item.toolCallId}
      data-error-focus={item.toolCallId === focusToolCallId ? 'true' : 'false'}>
      <div className="dsv-error-head">
        <span className="dsv-tool-icon" aria-hidden="true">!</span>
        <span className="dsv-strong">{item.actionLabelZh || item.toolName}</span>
        <span className="dsv-muted">{item.toolName}</span>
        {item.errorCode ? <span className="dsv-badge is-error">{item.errorCode}</span> : null}
      </div>
      <div className="dsv-error-msg">{item.operationFailure?t(item.operationFailure==='job-failed'?'evidence.backgroundFailedReceipt':item.operationFailure==='test-failed'?'evidence.failedTestReceipt':'evidence.nonzeroReceipt'):item.message}</div>
      {item.target ? <div className="dsv-tool-sub"><span className="dsv-strong">{t('evidence.failedTarget')}：</span>{item.target}</div> : null}
    </div>)}
  </section>
}

export function EvidenceDrawer({ sessionId, unitId, mode = 'drawer', factsOnly = false, t, onClose, onChatJump, focusToolCallId, focusRole, evidenceToolCallIds,focusCoordinationNoticeSeq,commandScope,commandGrant,ownerLease,noticeSnapshot }: {
  sessionId: string; unitId: string; mode?: 'drawer' | 'sheet'; t: T; onClose: () => void
  /** Optional direct-jump target: exact failed/success tool call id. */
  factsOnly?: boolean
  focusToolCallId?: string
  focusCoordinationNoticeSeq?: number
  onChatJump?:()=>void
  ownerLease?:string
  noticeSnapshot?:SnapshotResponse|null
  commandGrant?: CommandGrant
  commandScope?: CommandScope
  focusRole?: EvidenceFocusRole
  /** Related failed + success tool ids for this failure (marks evidence rows). */
  evidenceToolCallIds?: string[]
}) {
  const requestKey=JSON.stringify([sessionId,unitId,ownerLease??'',focusToolCallId??'',focusCoordinationNoticeSeq??null])
  const currentLease=evidenceOwnerLease(noticeSnapshot,sessionId,Date.now())
  const scopeLost=ownerLease!==undefined&&ownerLease!==currentLease
  const currentProof=React.useMemo(()=>evidenceNoticeProof(noticeSnapshot,sessionId,unitId,scopeLost?undefined:ownerLease,Date.now()),[noticeSnapshot,sessionId,unitId,ownerLease,scopeLost])
  const gate=React.useRef({requestKey,proof:currentProof,hideAI:false,protectedViewLost:false})
  const sameOpen=gate.current.requestKey===requestKey
  const proof=sameOpen?retainEvidenceNoticeProof(gate.current.proof,currentProof):currentProof
  const focusLost=!hasNoticeProof(proof,focusToolCallId,focusCoordinationNoticeSeq)
  const protectedViewLost=scopeLost||focusLost||sameOpen&&gate.current.protectedViewLost
  // The permission and proof of an open request can shrink, never expand.
  // In particular a delayed GET cannot revive content after a downgrade or
  // after an identity conflict was observed and later reauthorized.
  const hideAI=factsOnly||protectedViewLost||(!ownerLease&&noticeSnapshot?.preferences.aiParticipation!==undefined)||sameOpen&&gate.current.hideAI
  gate.current={requestKey,proof,hideAI,protectedViewLost}
  const [state, setState] = React.useState<{ key:string;loading: boolean; data?: EvidenceResponse; error?: string }>({ key:requestKey,loading: true })
  const onCloseRef = React.useRef(onClose)
  onCloseRef.current = onClose
  const closeBtnRef = React.useRef<HTMLButtonElement | null>(null)
  const focusedToolRef = React.useRef<HTMLElement | null>(null)
  const setFocusedTool = React.useCallback((el: HTMLElement | null) => { focusedToolRef.current = el }, [])

  React.useLayoutEffect(()=>{
    if(protectedViewLost){
      setState({key:requestKey,loading:false})
      onCloseRef.current()
    }
  },[protectedViewLost,requestKey])
  React.useEffect(() => {
    if(protectedViewLost)return
    const ctrl = new AbortController()
    setState({ key:requestKey,loading: true })
    getEvidence(sessionId, unitId, ctrl.signal).then((response) => {
      const g=gate.current
      if(ctrl.signal.aborted||g.requestKey!==requestKey||g.protectedViewLost)return
      const data=projectEvidenceResponse(response,sessionId,unitId,g.proof,g.hideAI)
      if(data)setState({key:requestKey,loading:false,data})
      else setState({key:requestKey,loading:false,error:t('errorReview.evidenceMissing')})
    }).catch((e) => {
      if (!ctrl.signal.aborted&&gate.current.requestKey===requestKey&&!gate.current.protectedViewLost)
        setState({key:requestKey, loading: false, error: e instanceof Error ? e.message : String(e) })
    })
    return () => ctrl.abort()
  }, [sessionId,unitId,requestKey,protectedViewLost])

  // One shared Escape stack: the drawer registers a layer on mount and only
  // consumes Escape while it is the top layer. Mount records the trigger
  // element; unmount restores focus to it. No private document listeners.
  React.useEffect(() => {
    const active = typeof document !== 'undefined' ? document.activeElement : null
    const opener = active instanceof HTMLElement && active !== document.body ? active : null
    const dispose = pushEscapeLayer(() => { onCloseRef.current() }, 'evidence-drawer')
    // Move focus into the dialog (close button) so keyboard users land inside.
    try { closeBtnRef.current?.focus({ preventScroll: true }) } catch { closeBtnRef.current?.focus() }
    return () => {
      dispose()
      if (opener && opener.isConnected) {
        try { opener.focus({ preventScroll: true }) } catch { try { opener.focus() } catch { /* ignore */ } }
      }
    }
  }, [])

  // Mask in the render that observes revocation, before any layout/paint.
  // Also replace the stored projection, so a later grant/facts-only change
  // cannot resurrect a notice or AI result from the previous request.
  const data=React.useMemo(()=>protectedViewLost||state.key!==requestKey?undefined:
    projectEvidenceResponse(state.data,sessionId,unitId,proof,hideAI),[protectedViewLost,state.key,requestKey,state.data,sessionId,unitId,proof,hideAI])
  React.useLayoutEffect(()=>{
    if(state.data&&state.data!==data)setState(old=>old===state?{...old,data}:old)
  },[data,state])
  const role = data?.role ?? 'unclassified'
  // Old caches: never show a leaky/filler AI title or a bare `未分类` chip as
  // the evidence headline. Fall back to the deterministic fact title.
  const title = safeNarrative(data?.ai?.extremeTitle) || data?.factTitle || t('evidence.title')
  const showRole = !hideAI && role !== 'unclassified'
  // The header AI badge only claims AI when at least one display-safe AI field exists.
  const aiUsableForHeader = !!data?.ai && (
    !!safeNarrative(data.ai.highSummary) || !!safeNarrative(data.ai.mediumSummary)
    || safeNarrativeList(data.ai.lowPoints).length > 0 || !!safeNarrative(data.ai.roleReason))
  // Legacy command JSON is neither an original command nor safe source material.
  // Strip it before shared error/target fallback code can put it in a label.
  const tools=React.useMemo(()=>(data?.tools??[]).map(x=>hideLegacyCommandArgs(x)?{...x,argumentsBrief:undefined}:x),[data?.tools])
  const errorItems = React.useMemo(() => evidenceErrorItems(tools), [tools])
  const hasErrors = errorItems.length > 0
  const orderedTools = React.useMemo(() => orderEvidenceTools(tools), [tools])
  const focusIds = React.useMemo(() => new Set((evidenceToolCallIds ?? []).filter((id): id is string => typeof id === 'string' && id.length > 0)), [evidenceToolCallIds])
  const focusRequested = focusToolCallId !== undefined || focusRole !== undefined || focusIds.size > 0
  /** The single tool row that receives focus (exact id, or the role's first match). */
  const resolvedFocusToolId = React.useMemo(() => {
    if (!data) return undefined
    const all = data.tools ?? []
    if (focusCoordinationNoticeSeq!==undefined) return undefined
    if (focusToolCallId) {
      // Never silently jump to a different tool when the requested one is gone.
      const exact=all.filter(tool=>tool.toolCallId===focusToolCallId)
      return exact.length===1&&focusFitsReceipt(exact[0]!,focusRole)?exact[0]!.toolCallId:undefined
    }
    if (focusRole === 'receipt') return undefined // never substitute a neighbour for a missing exact retry
    if (focusRole === 'error') return evidenceErrorItems(all)[0]?.toolCallId
    if (focusRole === 'success') {
      // Missing exact relation is unknown. An arbitrary, merely non-error sibling is not recovery evidence.
      return all.find((tool) => focusIds.has(tool.toolCallId) && focusFitsReceipt(tool,'success'))?.toolCallId
    }
    if (focusIds.size > 0) {
      const preferred = all.find((tool) => focusIds.has(tool.toolCallId) && !isErrorTool(tool))
        ?? all.find((tool) => focusIds.has(tool.toolCallId))
      if (preferred) return preferred.toolCallId
    }
    return undefined
  }, [data, focusToolCallId, focusRole, focusIds,focusCoordinationNoticeSeq])
  /** Error summary row to put first: the failed tool, or the failure related to the recovery jump. */
  const focusErrorId = React.useMemo(() => {
    if (!errorItems.length) return undefined
    if (focusRole === 'success') {
      if (focusToolCallId && errorItems.some((item) => item.toolCallId === focusToolCallId)) return focusToolCallId
      return errorItems.find((item) => focusIds.has(item.toolCallId))?.toolCallId
    }
    if (resolvedFocusToolId && errorItems.some((item) => item.toolCallId === resolvedFocusToolId)) return resolvedFocusToolId
    return undefined
  }, [errorItems, focusRole, focusToolCallId, focusIds, resolvedFocusToolId])

  // After the evidence arrives, scroll the focused tool into view. Guarded so
  // jsdom / test shims without scrollIntoView never throw.
  React.useEffect(() => {
    if (!data || !resolvedFocusToolId) return
    const el = focusedToolRef.current
    if (el && typeof el.scrollIntoView === 'function') {
      try { el.scrollIntoView({ block: 'center' }) } catch { /* ignore */ }
    }
  }, [data, resolvedFocusToolId])

  const focusNotice=focusCoordinationNoticeSeq===undefined?undefined:
    (()=>{const matches=tools.filter(t=>t.toolCallId===focusToolCallId);return matches.length===1?coordinationNotices(matches[0]).find(n=>n.seq===focusCoordinationNoticeSeq):undefined})()
  const noticeFocusRef=React.useRef<HTMLDivElement|null>(null)
  React.useEffect(()=>{if(focusNotice)noticeFocusRef.current?.scrollIntoView?.({block:'center'})},[focusNotice])
  // Navigation is not a verdict. An independent receipt badge carries the actual state.
  const focusedTool=resolvedFocusToolId?tools.find(tool=>tool.toolCallId===resolvedFocusToolId):undefined
  const exactFocusLabel=focusedTool?t(receiptFocusLabel(focusedTool,focusRole)):undefined
  const renderSection = (key: EvidenceSectionKey) => {
    if (!data) return null
    if (key === 'errors') return <ErrorSummary key={key} items={errorItems} t={t} focusToolCallId={focusErrorId} />
    if (key === 'ai') {
      const ai = data.ai
      const aiHigh = ai ? safeNarrative(ai.highSummary) : ''
      const aiMedium = ai ? safeNarrative(ai.mediumSummary) : ''
      const aiPoints = ai ? safeNarrativeList(ai.lowPoints) : []
      const aiReason = ai ? safeNarrative(ai.roleReason) : ''
      const covered = ai?.coveredSeq !== undefined && Number.isFinite(ai.coveredSeq) ? ai.coveredSeq : undefined
      const coveredText = covered === undefined ? ''
        : covered > 0 ? fillTemplate(t('evidence.covered'), { n: covered }) : t('evidence.coveredZero')
      const aiUsable = !!(aiHigh || aiMedium || aiPoints.length || aiReason)
      return <section className="dsv-evidence-section dsv-evidence-ai" key={key}>
        {data.ai && aiUsable ? <>
          <div className="dsv-evidence-label">{t('aiTag')} <span className="dsv-muted">· {coveredText ? `${coveredText} · ` : ''}{clock(data.ai.generatedAt)}</span></div>
          <details className="dsv-summary-origin"><summary>{t('origin.summary')}</summary><span>{formatSummaryOrigin(data.ai, t)}</span></details>
          {aiHigh ? <p style={{ margin: '0 0 6px', fontSize: 12.5, lineHeight: 1.65 }}>{aiHigh}</p> : null}
          {aiMedium && aiMedium !== aiHigh ? <p style={{ margin: '0 0 6px', fontSize: 12, lineHeight: 1.65, color: 'var(--dsw-alias-label-primary)', opacity: .86 }}>{aiMedium}</p> : null}
          {aiPoints.length > 0 ? <ul className="dsv-lowpoints">{aiPoints.map((p, i) => <li key={i}>{p}</li>)}</ul> : null}
          {aiReason ? <div className="dsv-reason">角色依据：{aiReason}</div> : null}
        </> : <div className="dsv-note">{t('factTag')} · {data.factTitle}</div>}
      </section>
    }
    if (key === 'tools') {
      const focusLabel = resolvedFocusToolId
        ? exactFocusLabel
        : undefined
      return <section className="dsv-evidence-section dsv-evidence-tools" key={key}>
        <div className="dsv-evidence-label">{t('evidence.toolsTitle')} <span className="dsv-muted">· {tools.length}</span>
          {focusLabel ? <span className="dsv-evidence-focus-flag" data-evidence-focus-flag="true"> · {focusLabel}</span> : null}
        </div>
        {orderedTools.length === 0 ? <div className="dsv-note">{t('evidence.noTools')}</div> : orderedTools.map((tool) => {
          const failed = isErrorTool(tool)
          const receipt = failed ? 'error' : tool.closedWithoutResult ? 'missing' : tool.endedAt === undefined || tool.isBackground ? 'pending' : 'received'
          const focused = tool.toolCallId === resolvedFocusToolId
          const en=settingsLang()==='en'
          const address=data.turnIndex&&tool.seq?{turn:data.turnIndex,step:tool.step,seq:tool.seq,callId:tool.toolCallId}:undefined
          const scope=commandScope?.sessionId===sessionId&&commandScope?.unitId===unitId&&commandScope.callId===tool.toolCallId?commandScope:undefined
          const related = focusIds.has(tool.toolCallId)
          const evidenceRole: EvidenceFocusRole | undefined = failed?'error':focused?(focusRole==='success'&&focusFitsReceipt(tool,'success')?'success':'receipt'):recoveryReceipt(tool)?'success':undefined
          return <div className={`dsv-tool ${failed ? 'is-error' : ''} ${focused ? 'is-evidence-focus' : ''} ${related && !focused ? 'is-evidence-related' : ''}`}
            key={tool.toolCallId} data-tool-receipt={receipt} data-tool-call-id={tool.toolCallId} data-tool-error={failed ? 'true' : 'false'} data-operation-failure={tool.operationFailure??undefined}
            data-evidence-focus={focused ? 'true' : undefined}
            role={focused?'group':undefined} aria-label={focused?exactFocusLabel:undefined}
            data-evidence-role={focused || related ? evidenceRole : undefined}
            data-evidence-related={related || focused ? 'true' : 'false'}
            ref={focused ? setFocusedTool : undefined}>
            <span className="dsv-tool-icon" aria-hidden="true">{failed ? '!' : toolGlyph(tool.intentCategory)}</span>
            <div className="dsv-tool-main">
              <div className="dsv-tool-title">
                {tool.commandLabel||tool.actionLabelZh}{tool.seq?<small className="dsv-muted"> #{tool.seq}</small>:null}
                <span className={'dsv-receipt-label is-'+receipt}>{failed ? (tool.operationFailure&&tool.isError!==true&&!tool.errorCode?t('evidence.operationFailure'):t('evidence.error')+(tool.errorCode?' '+tool.errorCode:'')) : receipt==='missing'?(en?'No result recorded':'未记录结果'):t(receipt==='pending'?'nav.noReceipt':'nav.received')}</span>
              </div>
              <div className="dsv-tool-sub">{tool.toolName}{tool.targetSummary ? ` · ${tool.targetSummary}` : ''}{Number.isFinite(tool.startedAt) && tool.endedAt!==undefined && Number.isFinite(tool.endedAt) && tool.endedAt>=tool.startedAt ? ` · ${Math.round((tool.endedAt - tool.startedAt) / 1000)}s` : ''}</div>
              {tool.errorMessage ? <div className="dsv-tool-sub dsv-ledger-error-label">{firstLine(tool.errorMessage)}</div> : null}
              {coordinationNotices(tool).map(n=>{
               const exact=tool.toolCallId===focusToolCallId&&n.seq===focusCoordinationNoticeSeq&&n===focusNotice
               return <div key={n.seq} ref={exact?noticeFocusRef:undefined} data-coordination-notice-seq={n.seq} data-coordination-notice-focus={exact?'true':undefined} className={exact?'dsv-tool-sub is-evidence-focus':'dsv-tool-sub'} role={exact?'group':undefined} aria-label={exact?settingsLang()==='zh'?'成员结束通知':'Member end notice':undefined}>
                 <span className="dsv-strong">{noticeText(n,settingsLang()==='zh'?'成员':'Member',settingsLang()!=='zh')}</span> · #{n.seq}
                 <div>{settingsLang()==='zh'?'来源：主会话中的子任务结束通知':'Source: public member end notice, not the launch receipt or independently verified result.'}</div>
               </div>
              })}
              <details className="dsv-evidence-tool-detail" open={failed || focused || undefined}>
                <summary className="dsv-copybtn" style={{paddingLeft:0}}>{en?'Parameters and result summary':'参数与结果摘要'}</summary>
                {!hideLegacyCommandArgs(tool)&&tool.argumentsBrief?<div className="dsv-note"><strong>{t('evidence.args')} </strong>{tool.argumentsBrief}</div>:null}
                {tool.resultBrief?<div className="dsv-note"><strong>{t('evidence.result')} </strong>{tool.resultBrief}</div>:null}
                {hideLegacyCommandArgs(tool)&&scope?<CommandDisclosure lang={settingsLang()} grant={commandGrant} scope={scope}/>:null}
              </details>
              {address?<JumpButton sessionId={sessionId} {...address} quiet t={t}
                label={(en?'Locate in chat #':'在对话中定位 #')+address.seq+(en?' · Turn ':' · 第 ')+address.turn+(en?'':' 轮')+(address.step?(en?' · Step ':' · 第 ')+address.step+(en?'':' 步'):'')}
                onResult={ok=>{if(ok)(onChatJump??onClose)()}}/>:null}
            </div>
          </div>
        })}
      </section>
    }
    if (key === 'history') {
      if (!data.roleHistory || data.roleHistory.length === 0) return null
      return <section className="dsv-evidence-section dsv-evidence-history" key={key}>
        <div className="dsv-evidence-label">{t('evidence.roleHistory')}</div>
        {data.roleHistory.map((h, i) => <div className="dsv-history-item" key={i}>
          <div><span className="dsv-muted">{roleLabel(t, h.previousRole)} → </span><span className="dsv-strong">{roleLabel(t, h.newRole)}</span><span className="dsv-muted"> · {clock(h.revisedAt)} · seq #{h.evidenceSeq}</span></div>
          {safeNarrative(h.reason) ? <div className="dsv-muted">{safeNarrative(h.reason)}</div> : null}
        </div>)}
      </section>
    }
    // Legacy section key is retained upstream for API compatibility only.
    return null
  }

  if(protectedViewLost||state.key!==requestKey)return null
  return ReactDOM.createPortal(
    <div className="dsv-evidence-root dsv-scope">
      <div className="dsv-evidence-backdrop" onClick={onClose} />
      <aside className={`dsv-evidence ${mode === 'sheet' ? 'is-sheet' : ''}`} role="dialog" aria-modal="true" aria-label={`${t('evidence.title')}：${title}`} data-evidence-mode={mode}
        data-focus-tool-call-id={focusToolCallId ?? ''} data-focus-role={focusRole ?? ''} data-evidence-focus-resolved={resolvedFocusToolId ?? ''}>
        <header className="dsv-evidence-head">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="dsv-card-top" style={{ marginBottom: 3 }}>
              <span className="dsv-kicker">{t('evidence.title')}</span>
              {showRole ? <span className={`dsv-role ${roleClass(role)}`}>{roleLabel(t, role)}</span> : null}
              {data?.ai && aiUsableForHeader ? <span className="dsv-badge is-ai">{t('aiTag')} · {clock(data.ai.generatedAt)}</span> : null}
            </div>
            <div className="dsv-title">{title}</div>
          </div>
          <button ref={closeBtnRef} type="button" className="dsv-btn is-quiet dsv-evidence-close" aria-label={t('evidence.close')} title={t('evidence.close')} onClick={onClose}>
            {t('evidence.close')} <span aria-hidden="true">×</span>
          </button>
        </header>
        <div className="dsv-evidence-body dsv-evidence-scroll">
          {state.loading ? <div className="dsv-loading"><span className="dsv-spinner" aria-hidden="true" />加载依据…</div> : null}
          {state.error ? <div className="dsv-errorbox"><div className="dsv-strong">{t('error.title')}</div><div className="dsv-muted">{state.error}</div></div> : null}
          {data ? <>
            {focusRequested && !resolvedFocusToolId && !focusNotice ? <div className="dsv-evidence-focus-missing" role="status" data-focus-missing={focusToolCallId ?? focusRole ?? 'true'}>
              {t('errorReview.evidenceMissing')}
            </div> : null}
            {evidenceSectionOrder(hasErrors).filter(key=>key!=='reasoning').map(renderSection)}
            {data.ai&&aiUsableForHeader?<div className="dsv-note" style={{ marginTop: 14 }}>{t('evidence.stale')}</div>:null}
          </> : null}
        </div>
      </aside>
    </div>,
    document.body,
  )
}
