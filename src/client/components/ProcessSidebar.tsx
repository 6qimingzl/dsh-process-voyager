import {completionOutcomeSummary} from '../../core/liveView.ts'
import {BUILD_ID} from '../../core/buildIdentity.ts'
import CollaborationLanes from './CollaborationLanes.tsx'
import * as React from 'react'
import type { PluginPreferences, SnapshotResponse, SummaryLevel } from '../../core/types.ts'
import { SESSION_PREFERENCE_KEYS, type SessionPreferenceKey, type SessionPreferenceExpected,type SessionPreferencePatch } from '../../core/types.ts'
import { useSettingsLifetime } from './settingsLifetime.ts'
import { journeyMarkdown } from '../../core/markdown.ts'
import { activeFocusView, computeUnseen, isNearBottom, nextFollowOnScroll, planInitialScroll } from '../../core/liveView.ts'
import { ackCatchUp, clearCache, downloadDiagnostics, getClearPreview, postPanelLeave, ApiError, patchDefaultPreferences, patchCacheRetention, patchSessionPreferences, resetSessionPreferences, preparePreferenceConfirmation,type PreparedPreferenceConfirmation, requestReSummary, type ClearScope } from '../api.ts'
import {useCommandGrant} from '../commandGrant.ts'
import { useNow, useSnapshot } from '../hooks.ts'
import { copyText } from '../runtime.ts'
import { pushEscapeLayer } from '../escapeStack.ts'
import {
  anchorSpecForElement, captureAnchor, createAnchorCorrectionController, measureReadingAnchor, restoreReadingAnchor,
  type AnchorCorrectionController, type ReadingAnchor, type SavedScrollState,
} from '../scrollAnchor.ts'
import {
  canConfirmClear, clearDialogReducer, clearPreviewAffected, clearPreviewErrorText, clearResultDetail, clearResultMessage,
  classifyClearFailure, clearNoticeMessage, diagnosticsToastMessage, formatClearMessage, initialClearDialog,
  isClearConfirmDisabled, isCurrentClearResponse,
} from '../clearFlow.ts'
import { LiveTab } from './LiveTab.tsx'
import { SummarySettings } from './SummarySettings.tsx'
import { SettingsGroup, SettingsIcon, SettingsNavigator, animateSettingsSurface } from './SettingsGroup.tsx'
import {presentationFactsOnly} from './taskDecisions.ts'
import {pendingLocalSnapshot,r4CopyFactsGuard} from '../pendingLocalVisibility.ts'
import {InterpretationControls} from './InterpretationControls.tsx'
import {ReadingAIPreferences,participationLabel,supportsParticipation} from './ReadingAIPreferences.tsx'
import {interpretationControlState,aiControlText,stoppedBudgetText} from '../interpretationControls.ts'
import { ALL_TURNS, type TurnScope } from '../../core/turnScope.ts'
import { FishboneTab, type FishboneFilter } from './FishboneTab.tsx'
import {useMapModelHold} from './FishboneMeaning.tsx'
import { FishboneOverlay } from './FishboneOverlay.tsx'
import type {BriefRef} from '../../core/taskBrief.ts'
import {briefPathEntry} from '../briefPathRoute.ts'
import { EvidenceDrawer, type EvidenceOpenOptions } from './EvidenceDrawer.tsx'
import {evidenceOwnerLease,evidenceTargetActive,type EvidenceTargetScope} from '../evidenceOwnerScope.ts'
import { LevelSelector, CatchUpBanner, useToast, type T } from './parts.tsx'
import { settingsText, localizeHostMessage, settingsLang, type SettingsStringKey } from './settingsStrings.ts'
import { ReturnBriefCard } from './ReturnBriefCard.tsx'
import {storyReadingEnabled} from '../storyPreview.ts'
import { returnReadingContext } from '../returnReading.ts'
import { returnBriefForJourney, type ReturnBrief } from '../../core/returnBrief.ts'

type Tab = 'live' | 'fishbone'
type TabKey = 'live' | 'fishbone' | 'lanes'
const TAB_KEYS: readonly TabKey[] = ['live', 'fishbone', 'lanes']
const TAB_SPECS: readonly { key: TabKey; tabId: string; panelId: string; labelKey: string }[] = [
  { key: 'live', tabId: 'dsv-tab-live', panelId: 'dsv-tabpanel-live', labelKey: 'tab.live' },
  { key: 'fishbone', tabId: 'dsv-tab-fishbone', panelId: 'dsv-tabpanel-fishbone', labelKey: 'tab.fishbone' },
  { key: 'lanes', tabId: 'dsv-tab-lanes', panelId: 'dsv-tabpanel-lanes', labelKey: 'lanes.tab' },
]
const s = (key: SettingsStringKey, vars?: Record<string, string | number>) => settingsText(key, vars)
const hostText = (message: string | undefined | null) => message ? localizeHostMessage(message) : ''

function clearErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  const text = String(error ?? '')
  return text || 'unknown-error'
}

function isAbortLike(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as { name?: unknown; code?: unknown }
  return e.name === 'AbortError' || e.code === 'ABORT_ERR'
}

export function ProcessSidebar({ sessionId, t }: { sessionId: string; t: T }) {
  const rootRef = React.useRef<HTMLDivElement | null>(null)
  const tabsRef = React.useRef<Record<TabKey, HTMLButtonElement | null>>({ live: null, fishbone: null, lanes: null })
  const [active, setActive] = React.useState(()=>typeof document==='undefined'||document.visibilityState!=='hidden')
  const [lanesOwner,setLanesOwner]=React.useState<string|null>(null)
  const laneActive=!!sessionId&&lanesOwner===sessionId
  // While a sensitive downgrade is unconfirmed, this window requests only passive
  // snapshots; it never renews its active generation invitation.
  const [localSafetyHolds,setLocalSafetyHolds]=React.useState<Record<string,'local-only'|'smart'|'full'>>({})
  const pendingTarget=localSafetyHolds[sessionId]
  const pendingLocal=!!pendingTarget
  const snap = useSnapshot(sessionId, !pendingLocal, 1200, active&&!laneActive,rootRef)
  React.useEffect(()=>{const d=snap.data,id=d?.journey.sessionId;if(id&&localSafetyHolds[id]&&supportsParticipation(d!)&&d!.preferences.aiParticipation===localSafetyHolds[id])setLocalSafetyHolds(old=>{const next={...old};delete next[id];return next})},[localSafetyHolds,snap.data])
  const now = useNow(500)
  const [tab, setTab] = React.useState<Tab>('live')
  const selectedTab: TabKey = laneActive ? 'lanes' : tab
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const [resummaryConfirm,setResummaryConfirm]=React.useState<string>()
  React.useEffect(()=>{setResummaryConfirm(undefined)},[sessionId,settingsOpen])
  const [briefChoice,setBriefChoice]=React.useState<{sessionId:string;turnId?:string}|null>(null)
  const briefTurnId=briefChoice?.sessionId===sessionId?briefChoice.turnId:undefined
  const chooseBriefTurn=(turnId?:string)=>setBriefChoice({sessionId,turnId})
  const [liveHistoryOpen,setLiveHistoryOpen]=React.useState(false),historyMode=React.useRef(false)
  const [initialSettingsPage,setInitialSettingsPage]=React.useState<string|undefined>(),settingsEntry=React.useRef<HTMLElement|null>(null)
  React.useEffect(()=>{historyMode.current=false;setLiveHistoryOpen(false);setInitialSettingsPage(undefined);settingsEntry.current=null},[sessionId])
  const actionTurn=briefTurnId??snap.data?.journey.turns.at(-1)?.turnId
  React.useLayoutEffect(()=>{historyMode.current=false;setLiveHistoryOpen(false)},[actionTurn])
  const changeHistory=(on:boolean)=>{historyMode.current=on;if(on){followRef.current=false;setFollowing(false)}setLiveHistoryOpen(on)}
  const [cacheDraft,setCacheDraft]=React.useState<PluginPreferences['cacheRetention']|null>(null)
  React.useEffect(()=>{setCacheDraft(null)},[sessionId,settingsOpen])
  // Evidence target can be a plain unit (LiveTab) or a precise failure jump
  // ({ unitId, toolCallId, evidenceRole, evidenceToolCallIds }) from the
  // error-review cards. LiveTab keeps its `(unitId: string) => void` contract.
  const evidenceLease=evidenceOwnerLease(snap.data,sessionId,now,active&&!laneActive)
  const evidenceLeaseRef=React.useRef(evidenceLease);evidenceLeaseRef.current=evidenceLease
  const evidenceEpoch=React.useRef(0)
  const [evidenceTarget, setEvidenceTarget] = React.useState<(EvidenceOpenOptions & EvidenceTargetScope) | null>(null)
  const visibleEvidenceTarget=evidenceTargetActive(evidenceTarget,sessionId,snap.data,evidenceLease)?evidenceTarget:null
  React.useLayoutEffect(()=>{
    if(evidenceTarget&&!visibleEvidenceTarget)setEvidenceTarget(old=>old===evidenceTarget?null:old)
  },[evidenceTarget,visibleEvidenceTarget])
  const openEvidence = React.useCallback((unitId: string, opts?: EvidenceOpenOptions) => {
    const ownerLease=evidenceLeaseRef.current
    if(opts?.coordinationNoticeSeq!==undefined&&!ownerLease)return
    setEvidenceTarget({ ...(opts ?? {}), unitId,sessionId,ownerLease,openEpoch:++evidenceEpoch.current })
  }, [sessionId])
  const [overlay, setOverlay] = React.useState<{selectedId?:string|null;pathRef?:BriefRef}|null>(null)
  const briefPathTrigger=React.useRef<HTMLElement|null>(null)
  const openBriefPath=(ref:BriefRef)=>{const entry=briefPathEntry(ref);if(!entry)return;briefPathTrigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;setOverlay(entry)}
  // Ephemeral per-session query; no model requests, server preferences, or localStorage writes.
  const [fishQueries,setFishQueries]=React.useState<Record<string,{filter:FishboneFilter;scope:TurnScope}>>({})
  const fishKey=sessionId??'', fishQuery=fishQueries[fishKey]??{filter:'all' as FishboneFilter,scope:ALL_TURNS}
  const fishFilter=fishQuery.filter, fishScope=fishQuery.scope
  const setFishFilter=(filter:FishboneFilter)=>setFishQueries(m=>{const q=m[fishKey]??{filter:'all',scope:ALL_TURNS};return q.filter===filter?m:{...m,[fishKey]:{...q,filter}}})
  const setFishScope=(scope:TurnScope)=>setFishQueries(m=>{const q=m[fishKey]??{filter:'all',scope:ALL_TURNS};return {...m,[fishKey]:{...q,scope}}})
  // One persisted fishbone density controls sidebar and panorama; no shadow setting.
  const pathLevel=snap.data?.journey.sessionId===sessionId?snap.data.preferences.fishboneSummaryLevel:undefined

  const [fishSelected, setFishSelected] = React.useState<string | null>(null)
  const [fishReturnNonce, setFishReturnNonce] = React.useState(0)
  // P022: acknowledgement is scoped to the exact session + displayed range.
  // A late response for session A can never hide session B's brief or mark a
  // newer range read.
  const [acked, setAcked] = React.useState<{ sessionId: string; seq: number } | null>(null)
  const lifetime=useSettingsLifetime(sessionId)
  const [readback,setReadback]=React.useState<{owner:typeof lifetime.owner;ticket:number}>()
  const awaitingReadback=!!readback&&readback.owner===lifetime.owner&&(snap.confirmedRefresh??-1)<readback.ticket
  const [readbackLate,setReadbackLate]=React.useState(false)
  React.useEffect(()=>{setReadbackLate(false);if(!awaitingReadback)return;const t=setTimeout(()=>setReadbackLate(true),5000);return()=>clearTimeout(t)},[readback,awaitingReadback])
  const readbackUnverified=awaitingReadback&&readbackLate
  const busy=lifetime.busy||(awaitingReadback&&!readbackLate)
  const refreshSaved=()=>{if(snap.refreshAndMark){const ticket=snap.refreshAndMark();setReadback({owner:lifetime.owner,ticket})}else snap.refresh()}
  const [toast, showToast] = useToast(lifetime.owner)
  const [clearDialog, dispatchClear] = React.useReducer(clearDialogReducer, initialClearDialog)
  const clearDialogRef = React.useRef(clearDialog)
  clearDialogRef.current = clearDialog
  const sessionIdRef = React.useRef(sessionId)
  sessionIdRef.current = sessionId
  const clearGenRef = React.useRef(0)
  const confirmTokenRef = React.useRef(0)
  const confirmLockRef = React.useRef(false)
  const previewAbortRef = React.useRef<AbortController | null>(null)
  const confirmAbortRef = React.useRef<AbortController | null>(null)
  const clearTriggerRef = React.useRef<HTMLElement | null>(null)
  const restoreFocusRef = React.useRef(false)
  const wasClearOpenRef = React.useRef(false)
  const clearCancelRef = React.useRef<HTMLButtonElement | null>(null)
  const clearDoneRef = React.useRef<HTMLButtonElement | null>(null)
  const clearRetryRef = React.useRef<HTMLButtonElement | null>(null)
  const clearDialogElRef = React.useRef<HTMLDivElement | null>(null)
  const prevClearPhaseRef = React.useRef<string | null>(null)
  const settingsToggleRef = React.useRef<HTMLButtonElement | null>(null)
  const settingsPopRef = React.useRef<HTMLElement | null>(null)
  const settingsGroupBack=React.useRef<(()=>boolean)|null>(null)
  const afterClearExit=React.useRef<(()=>boolean)|null>(null)
  const settingsMotion=React.useRef<Animation|null>(null),closingSettings=React.useRef(false)
  const restoreSettingsOwner=React.useRef<string|null>(null)
  const footerRef = React.useRef<HTMLDivElement | null>(null)
  const [settingsMaxH, setSettingsMaxH] = React.useState<{height:number;bottom?:number} | null>(null)
  const scrollRef = React.useRef<HTMLDivElement | null>(null)
  const stackRef = React.useRef<HTMLDivElement | null>(null)
  const followRef = React.useRef(true)
  const [following, setFollowing] = React.useState(true)
  const [unseen, setUnseen] = React.useState(0)
  const unseenRef = React.useRef(0)
  const [scrolledPastHead, setScrolledPastHead] = React.useState(false)
  const anchorUnitsRef = React.useRef(0)
  const dataRef = React.useRef<typeof snap.data>(undefined)
  /** C: per session+tab saved reading state: top/follow/anchor/baseline/unseen. */
  const scrollByKeyRef = React.useRef<Map<string, SavedScrollState>>(new Map())
  const disclosureAnchor=React.useRef<{button:HTMLElement;key:string;y:number}|null>(null)
  const desiredAnchorRef = React.useRef<ReadingAnchor | null>(null)
  const lastScrollHeightRef = React.useRef(0)
  const lastScrollTopRef = React.useRef(0)
  /** scrollTop of our last programmatic write (echo vs reader takeover). */
  const programmaticTopRef = React.useRef<number | null>(null)
  /** Set when a scroll event during an active token came with a layout change
   *  (native scroll anchoring / compact bar mount) rather than reader input. */
  const tokenLayoutAdjustRef = React.useRef(false)
  const capturedKeyRef = React.useRef('')
  /** Set by switchTab after it captured the current anchor, so the render-time
   *  key-change capture (needed for session switches) does not sample the same
   *  pre-commit tree twice. */
  const tabSwitchCapturedRef = React.useRef(false)
  const userInputSeqRef = React.useRef(0)
  const lastInputAtRef = React.useRef(0)
  const focusRestoreRef = React.useRef<{ key: string; at: number; saved: SavedScrollState } | null>(null)
  const focusGuardRef = React.useRef<{ key: string; at: number } | null>(null)
  const focusRafRef = React.useRef<number | null>(null)
  const [scrollDiag, setScrollDiag] = React.useState<{ key: string; relY: number; restoring: boolean }>({ key: '', relY: 0, restoring: false })
  const scrollDiagRef = React.useRef(scrollDiag)
  scrollDiagRef.current = scrollDiag
  const scrollKey = `${sessionId}:${tab}${tab==='live'&&!storyReadingEnabled()&&!liveHistoryOpen?':brief':''}`
  const scrollKeyRef = React.useRef(scrollKey)
  const tabRef = React.useRef(tab)
  const correctionRef = React.useRef<AnchorCorrectionController | null>(null)
  if (!correctionRef.current) {
    correctionRef.current = createAnchorCorrectionController({
      getContainer: () => settingsPopRef.current ? null : scrollRef.current,
      getKey: () => scrollKeyRef.current,
      isFollowing: () => followRef.current,
      getSaved: () => scrollByKeyRef.current.get(scrollKeyRef.current),
      setSaved: (next) => { scrollByKeyRef.current.set(scrollKeyRef.current, next) },
      getDesiredAnchor: () => desiredAnchorRef.current,
      setDesiredAnchor: (anchor) => { desiredAnchorRef.current = anchor },
      onRestoringChange: (restoring) => {
        if (!restoring) tokenLayoutAdjustRef.current = false
        setScrollDiag((prev) => (prev.restoring === restoring ? prev : { ...prev, restoring }))
      },
      onDiag: (info) => {
        setScrollDiag((prev) => (prev.key === info.key && prev.relY === info.relY ? prev : { ...prev, key: info.key, relY: info.relY }))
      },
    })
  }
  const countUnits = (d: SnapshotResponse | null | undefined): number => {
    if (!d) return 0
    return d.journey.turns.reduce((n, turn) => n + (turn.units?.length ?? 0), 0)
  }
  const applyUnseen = (n: number) => {
    const v = Math.max(0, Math.trunc(Number.isFinite(n) ? n : 0))
    if (unseenRef.current === v) return
    unseenRef.current = v
    setUnseen(v)
  }
  const updateDiag = (next: { key?: string; relY?: number; restoring?: boolean }) => {
    setScrollDiag((prev) => {
      const key = next.key !== undefined ? next.key : prev.key
      const relY = next.relY !== undefined ? next.relY : prev.relY
      const restoring = next.restoring !== undefined ? next.restoring : prev.restoring
      if (key === prev.key && relY === prev.relY && restoring === prev.restoring) return prev
      return { key, relY, restoring }
    })
  }
  const updateDiagFromMeasure = (el: HTMLElement, follow: boolean): ReadingAnchor | null => {
    const measured = measureReadingAnchor(el, { follow })
    if (measured) updateDiag({ key: measured.key, relY: Math.round(measured.relY * 100) / 100 })
    else updateDiag({ key: '', relY: 0 })
    return measured
  }
  /** Capture a session+tab's real DOM anchor into the saved map (no React state writes). */
  const captureRawInto = (key: string, el: HTMLDivElement, follow: boolean, d: SnapshotResponse | null | undefined): void => {
    const units = countUnits(d)
    const anchorUnits = follow ? units : anchorUnitsRef.current
    const unseenNow = follow ? 0 : unseenRef.current
    const prev = scrollByKeyRef.current.get(key)
    scrollByKeyRef.current.set(key, captureAnchor(el, { follow, anchorUnits, unseen: unseenNow, saved: prev }))
  }
  // Session/tab switch: during this render the DOM still shows the previous
  // key. Capture its REAL current anchor before commit swaps the content, then
  // point the "current key" refs at the new session+tab.
  if (!capturedKeyRef.current) capturedKeyRef.current = scrollKey
  if (capturedKeyRef.current !== scrollKey) {
    const prevKey = capturedKeyRef.current
    capturedKeyRef.current = scrollKey
    // Scroll/navigation input from the previous tab/session must not suppress
    // layout-adjustment detection after the new key is restored.
    lastInputAtRef.current = 0
    if (!tabSwitchCapturedRef.current) {
      const prevEl = scrollRef.current
      if (prevEl) captureRawInto(prevKey, prevEl, followRef.current, dataRef.current)
    }
    tabSwitchCapturedRef.current = false
  }
  dataRef.current = snap.data
  scrollKeyRef.current = scrollKey
  tabRef.current = tab
  React.useEffect(() => {
    setLanesOwner(null); setAcked(null); setEvidenceTarget(null); setOverlay(null); setSettingsOpen(false)
    // NOTE: unseen is NOT reset here — layout restore below recomputes it from
    // the saved per-key baseline (cross-page unread must survive session/tab
    // switches). Resetting it here would run after the layout effect and wipe it.
    setFishSelected(null)
    setFishReturnNonce(0)
    // Scroll/follow state is restored (or initialized) by the per-key layout
    // effect below once data for the new session is available. Resetting the
    // follow flag here would run AFTER that layout effect and overwrite the
    // saved "reader scrolled up" state, so it deliberately lives there.
  }, [sessionId])
  // Visibility controls the reader and on-demand generation. The host owns
  // the lifetime of a running AI-led turn independently of this panel.
  React.useEffect(() => {
    const el = rootRef.current
    if (!el) return
    let intersecting = true
    let tabVisible = typeof document === 'undefined' || document.visibilityState !== 'hidden'
    let lastActive = active
    const apply = () => {
      const next = intersecting && tabVisible
      if (next === lastActive) return
      lastActive = next
      setActive(next)
      if (!next) void postPanelLeave(sessionId).catch(() => { /* best effort */ })
    }
    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver((entries) => {
        const entry = entries[entries.length - 1]
        intersecting = !!entry?.isIntersecting && (entry?.intersectionRatio ?? 0) > 0
        apply()
      }, { threshold: [0, 0.05] })
      : undefined
    io?.observe(el)
    const onVis = () => { tabVisible = document.visibilityState !== 'hidden'; apply() }
    document.addEventListener('visibilitychange', onVis)
    apply()
    return () => {
      io?.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      void postPanelLeave(sessionId).catch(() => { /* best effort */ })
    }
  }, [sessionId])

  /* ---- B3: destructive cache clears always preview → explicit confirm → real result ---- */
  const startClearPreview = React.useCallback((generation: number, scope: ClearScope, targetSessionId: string) => {
    previewAbortRef.current?.abort()
    const controller = new AbortController()
    previewAbortRef.current = controller
    getClearPreview(scope, scope === 'session' ? targetSessionId : undefined, controller.signal).then((preview) => {
      if (controller.signal.aborted) return
      if (sessionIdRef.current !== targetSessionId) return
      dispatchClear({ type: 'preview-loaded', generation, sessionId: targetSessionId, preview })
    }).catch((error: unknown) => {
      if (controller.signal.aborted || isAbortLike(error)) return
      if (sessionIdRef.current !== targetSessionId) return
      dispatchClear({ type: 'preview-failed', generation, sessionId: targetSessionId, error: clearErrorMessage(error) })
    })
  }, [])

  const dismissClear = React.useCallback(() => {
    const st = clearDialogRef.current
    if (!st.open || st.phase === 'confirming') return
    afterClearExit.current=settingsGroupBack.current
    clearGenRef.current += 1
    confirmTokenRef.current += 1
    confirmLockRef.current = false
    previewAbortRef.current?.abort(); previewAbortRef.current = null
    confirmAbortRef.current?.abort(); confirmAbortRef.current = null
    restoreFocusRef.current = true
    dispatchClear({ type: 'dismiss', generation: clearGenRef.current })
  }, [])

  // Unmount: never let a late preview/clear response write into a disposed tree.
  React.useEffect(() => () => {
    clearGenRef.current += 1
    confirmTokenRef.current += 1
    confirmLockRef.current = false
    previewAbortRef.current?.abort(); previewAbortRef.current = null
    confirmAbortRef.current?.abort(); confirmAbortRef.current = null
  }, [])

  // Switching the bound session force-closes the dialog (even while busy), aborts
  // in-flight preview/clear requests and invalidates their late responses.
  React.useEffect(() => {
    const st = clearDialogRef.current
    if (!st.open) return
    clearGenRef.current += 1
    confirmTokenRef.current += 1
    confirmLockRef.current = false
    previewAbortRef.current?.abort(); previewAbortRef.current = null
    confirmAbortRef.current?.abort(); confirmAbortRef.current = null
    restoreFocusRef.current = false
    clearTriggerRef.current = null
    dispatchClear({ type: 'session-changed', generation: clearGenRef.current, sessionId })
  }, [sessionId])

  /* ---- D: settings popover — own Esc layer, focus entry/return, measured height ---- */
  const sizeSettings=React.useCallback(()=>{
    const panelH=rootRef.current?.clientHeight??0,footerH=footerRef.current?.clientHeight??0
    if(!panelH)return null
    // A short sidebar otherwise spends nearly half its height on the
    // background footer. Cover nonessential rows; don't reflow the chat.
    const compact=panelH<=490
    const keep=compact?Math.ceil(settingsToggleRef.current?.getBoundingClientRect().height??24)+12:0
    return {height:Math.max(100,Math.floor(panelH-(compact?keep+12:footerH+16))),bottom:compact?keep:undefined}
  },[])
  const closeSettings=React.useCallback(()=>{
    if(closingSettings.current||clearDialogRef.current.open)return
    const panel=settingsPopRef.current
    if(!panel){setSettingsOpen(false);return}
    const owner=sessionIdRef.current
    closingSettings.current=true;panel.dispatchEvent(new Event('dsv:settings-closing'))
    // Release focus only once, after React has removed the layer. Inert prevents
    // a second activation while the exit frame remains visibly in place.
    panel.inert=true;panel.dataset.phase='closing'
    const finish=()=>{
      if(!closingSettings.current||!panel.isConnected||settingsPopRef.current!==panel||sessionIdRef.current!==owner)return
      restoreSettingsOwner.current=document.activeElement?.closest('[data-dsv-tab],.dsv-overview-btn')?null:owner
      setSettingsOpen(false)
    }
    settingsMotion.current=animateSettingsSurface(panel,false,settingsMotion.current,finish)
  },[])
  const toggleSettings=()=>{
    if(settingsOpen&&!closingSettings.current&&settingsGroupBack.current){settingsEntry.current=null;settingsGroupBack.current();return}
    if(!settingsOpen){settingsEntry.current=null;setInitialSettingsPage(undefined);restoreSettingsOwner.current=null;setSettingsMaxH(sizeSettings());setSettingsOpen(true);return}
    const el=settingsPopRef.current
    if(closingSettings.current&&el){
      closingSettings.current=false;restoreSettingsOwner.current=null;el.inert=false
      el.dataset.phase='opening';el.focus({preventScroll:true})
      settingsMotion.current=animateSettingsSurface(el,true,settingsMotion.current,()=>{el.dataset.phase='open';settingsMotion.current=null})
    }else closeSettings()
  }
  // Settings is a non-modal layer below the clear modal: while the modal is
  // open it consumes Esc first (busy ignores it), then this layer closes the
  // settings popover and returns focus to the toggle. Never while a clear is busy.
  React.useEffect(() => {
    if (!settingsOpen) return
    return pushEscapeLayer(() => {
      if (clearDialogRef.current.open||closingSettings.current) return
      // The clear dialog is a separate danger flow. On return to its opener, the next Esc closes settings as before.
      // Navigating elsewhere replaces the active group callback and restores normal one-level behavior.
      const afterClear=afterClearExit.current!==null&&afterClearExit.current===settingsGroupBack.current
      afterClearExit.current=null
      if(!afterClear&&settingsGroupBack.current?.())return
      closeSettings()
    }, 'settings-popover')
  }, [settingsOpen, closeSettings])
  // Focus enters the popover on open so Tab reaches its buttons (incl. danger
  // clear + diagnostics); closing returns focus to the settings toggle.
  React.useLayoutEffect(()=>{
    if(!settingsOpen){
      if(restoreSettingsOwner.current===sessionId){const entry=settingsEntry.current?.isConnected?settingsEntry.current:settingsToggleRef.current;entry?.focus({preventScroll:true})}
      restoreSettingsOwner.current=null
      return
    }
    const el=settingsPopRef.current;if(!el)return
    correctionRef.current?.cancel();cancelFocusCorrection()
    closingSettings.current=false;el.inert=false;el.dataset.phase='opening';el.focus({preventScroll:true})
    if(settingsEntry.current?.hasAttribute('data-review-summary')){
      const alert=el.querySelector<HTMLElement>('[data-summary-recovery]')
      if(alert){
        const target=alert.querySelector<HTMLElement>('button:not(:disabled)')??alert
        target.focus({preventScroll:true})
        alert.scrollIntoView?.({block:'nearest',behavior:'instant'})
      }
    }
    settingsMotion.current=animateSettingsSurface(el,true,null,()=>{el.dataset.phase='open';settingsMotion.current=null},true)
    return ()=>{
      const a=settingsMotion.current
      if(a){a.onfinish=null;a.cancel()}
      settingsMotion.current=null;closingSettings.current=false
    }
  },[settingsOpen,sessionId])
  React.useEffect(()=>{
    if(!settingsOpen)return
    // Dismiss on a completed outside click, swallowing that one gesture so
    // clicking through an open settings layer never changes a preference or tab.
    const outside=(e:Event)=>!clearDialogRef.current.open
      &&!(closingSettings.current&&e.target instanceof Element&&e.target.closest('[data-dsv-tab],.dsv-overview-btn'))&&e.target instanceof Node
      &&!settingsPopRef.current?.contains(e.target)&&!settingsToggleRef.current?.contains(e.target)
    const down=(e:Event)=>{if(outside(e)){e.preventDefault();e.stopImmediatePropagation()}}
    const click=(e:Event)=>{if(outside(e)){e.preventDefault();e.stopImmediatePropagation();closeSettings()}}
    document.addEventListener('pointerdown',down,true);document.addEventListener('click',click,true)
    return ()=>{document.removeEventListener('pointerdown',down,true);document.removeEventListener('click',click,true)}
  },[settingsOpen,closeSettings])
  // Bound the popover by the real panel height (minus footer) so it scrolls
  // internally and never slips under the footer or panel edge on low windows.
  React.useLayoutEffect(() => {
    if (!settingsOpen) return
    const compute = () => setSettingsMaxH(sizeSettings())
    compute()
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('resize', compute)
    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined' && rootRef.current) {
      ro = new ResizeObserver(() => compute())
      ro.observe(rootRef.current)
    }
    return () => {
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener('resize', compute)
      ro?.disconnect()
    }
  }, [settingsOpen])

  // Esc is an exclusive layer: only the top layer consumes it; busy ignores it.
  React.useEffect(() => {
    if (!clearDialog.open || clearDialog.sessionId !== sessionId) return
    return pushEscapeLayer(() => { dismissClear() }, 'clear-dialog')
  }, [clearDialog.open, clearDialog.sessionId, sessionId, dismissClear])

  // Focus management: initial focus lands on Cancel; closing returns it to the trigger.
  React.useEffect(() => {
    const visible = clearDialog.open && clearDialog.sessionId === sessionId
    if (visible) {
      if (!wasClearOpenRef.current) {
        const cancel = clearCancelRef.current
        if (cancel && typeof cancel.focus === 'function') cancel.focus()
      }
    } else {
      if (wasClearOpenRef.current && restoreFocusRef.current) {
        const trigger = clearTriggerRef.current
        if (trigger && typeof trigger.focus === 'function') trigger.focus()
      }
      if (!clearDialog.open) { clearTriggerRef.current = null; restoreFocusRef.current = false }
    }
    wasClearOpenRef.current = visible
  }, [clearDialog.open, clearDialog.sessionId, sessionId])

  // Keep keyboard focus inside the dialog across phase changes: Done/Retry
  // replace Cancel; a 409 expanded/invalid or generic failure re-enables the
  // ready/loading actions, so a safe default (Cancel) takes focus instead of
  // dropping to <body> when busy buttons were disabled.
  React.useEffect(() => {
    if (!clearDialog.open || clearDialog.sessionId !== sessionId) { prevClearPhaseRef.current = null; return }
    const prev = prevClearPhaseRef.current
    prevClearPhaseRef.current = clearDialog.phase
    if (clearDialog.phase === 'done') {
      const el = clearDoneRef.current
      if (el && typeof el.focus === 'function') el.focus()
    } else if (clearDialog.phase === 'error') {
      const el = clearRetryRef.current
      if (el && typeof el.focus === 'function') el.focus()
    } else if (
      (clearDialog.phase === 'ready' && prev === 'confirming')
      || (clearDialog.phase === 'loading' && (prev === 'confirming' || prev === 'error'))
    ) {
      const el = clearCancelRef.current
      if (el && typeof el.focus === 'function') el.focus()
    }
  }, [clearDialog.phase, clearDialog.open, clearDialog.sessionId, sessionId])

  const openClear = (scope: ClearScope, trigger?: HTMLElement | null) => {
    if (clearDialogRef.current.open) return
    clearTriggerRef.current = trigger ?? null
    restoreFocusRef.current = true
    const generation = clearGenRef.current + 1
    clearGenRef.current = generation
    confirmTokenRef.current += 1
    confirmLockRef.current = false
    previewAbortRef.current?.abort(); previewAbortRef.current = null
    confirmAbortRef.current?.abort(); confirmAbortRef.current = null
    dispatchClear({ type: 'open', generation, scope, sessionId })
    startClearPreview(generation, scope, sessionId)
  }

  const retryClearPreview = () => {
    const st = clearDialogRef.current
    if (!st.open || st.phase !== 'error') return
    const generation = clearGenRef.current + 1
    clearGenRef.current = generation
    dispatchClear({ type: 'retry-preview', generation })
    startClearPreview(generation, st.scope, st.sessionId)
  }

  const onConfirmClear = async () => {
    const st = clearDialogRef.current
    if (!st.open || st.phase !== 'ready' || !st.preview || st.preview.empty === true || st.previewError) return
    if (!canConfirmClear(st)) return
    if (confirmLockRef.current) return
    const previewToken = st.previewToken
    if (typeof previewToken !== 'string' || previewToken === '') return
    const startSessionId = st.sessionId
    if (startSessionId !== sessionIdRef.current) return
    const generation = st.generation
    const scope = st.scope
    confirmLockRef.current = true
    const token = confirmTokenRef.current + 1
    confirmTokenRef.current = token
    const controller = new AbortController()
    confirmAbortRef.current = controller
    previewAbortRef.current?.abort(); previewAbortRef.current = null
    dispatchClear({ type: 'confirm-start', generation, sessionId: startSessionId })
    try {
      const result = await clearCache(scope, scope === 'session' ? startSessionId : undefined, previewToken, controller.signal)
      if (controller.signal.aborted || confirmTokenRef.current !== token) return
      if (sessionIdRef.current !== startSessionId) return
      if (!isCurrentClearResponse(clearDialogRef.current, generation, startSessionId)) return
      dispatchClear({ type: 'confirm-success', generation, sessionId: startSessionId, result })
      setEvidenceTarget(null)
      snap.refresh()
    } catch (error) {
      if (controller.signal.aborted || confirmTokenRef.current !== token || isAbortLike(error)) return
      if (sessionIdRef.current !== startSessionId) return
      if (!isCurrentClearResponse(clearDialogRef.current, generation, startSessionId)) return
      const failure = classifyClearFailure(error, scope, startSessionId)
      if (failure.kind === 'expanded' && failure.preview) {
        // 409 scope-expanded: host already consumed the old token; show the
        // fresh preview/token from the 409 body and require another explicit
        // confirm. Never auto-POST the new token, never mark success.
        dispatchClear({ type: 'scope-expanded', generation, sessionId: startSessionId, preview: failure.preview })
        return
      }
      if (failure.kind === 'invalid' || failure.kind === 'expanded') {
        // 409 clear-preview-invalid (or an expanded body without a usable
        // preview): the old token is dead. Drop it and issue exactly one fresh
        // GET; the user must confirm the refreshed preview explicitly.
        dispatchClear({ type: 'preview-invalid', generation, sessionId: startSessionId })
        startClearPreview(generation, scope, startSessionId)
        return
      }
      dispatchClear({ type: 'confirm-failure', generation, sessionId: startSessionId, error: failure.message })
    } finally {
      if (confirmTokenRef.current === token) {
        confirmLockRef.current = false
        if (confirmAbortRef.current === controller) confirmAbortRef.current = null
      }
    }
  }

  const data = snap.data
  const drawerModelHold=useMapModelHold(data)
  const heldSnapshot=React.useMemo(()=>{
    if(!data)return null
    if(snap.rendererLimited){
      const held=pendingLocalSnapshot(data)
      return {...held,preferences:{...held.preferences,factsOnly:true}}
    }
    return pendingLocal?pendingLocalSnapshot(data):null
  },[pendingLocal,snap.rendererLimited,data])
  const commandSurface=overlay?(overlay.pathRef?'temporary-path':'panorama'):visibleEvidenceTarget?'drawer':tab
  const commandGrant=useCommandGrant(sessionId,commandSurface,heldSnapshot??data,!!sessionId&&active&&!laneActive&&!pendingLocal&&!settingsOpen&&!clearDialog.open&&!snap.error&&!snap.loading&&commandSurface!=='temporary-path')
  const prefs = data?.preferences
  /* ---- C: scroll / follow semantics ------------------------------------
   * - First open of an active live turn follows the bottom (sticky compact
   *   status + active action visible) until the reader actually scrolls up.
   * - A reader who scrolled up keeps the position and follow=false across new
   *   events, level switches, tab round-trips and re-renders; new actions only
   *   surface as "↓ 查看最新 N 个步骤".
   * - "查看最新 / 回到底部" returns to the bottom and resumes following.
   * - Completed sessions stay at the top result card; a turn that just ended
   *   never yanks the reader to the bottom or to the top.
   * Decisions use the pure helpers in liveView (planInitialScroll,
   * nextFollowOnScroll, computeUnseen, isNearBottom).
   * -------------------------------------------------------------------- */
  const cancelFocusCorrection = () => {
    focusRestoreRef.current = null
    focusGuardRef.current = null
    if (focusRafRef.current !== null) {
      try { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(focusRafRef.current) } catch { /* ignore */ }
      focusRafRef.current = null
    }
  }
  const writeProgrammaticTop = (el: HTMLDivElement, value: number): number => {
    if(settingsPopRef.current)return el.scrollTop
    const max = Math.max(0, el.scrollHeight - el.clientHeight)
    const target = Math.max(0, Math.min(max, value))
    if (Math.abs(el.scrollTop - target) > 0.01) el.scrollTop = target
    programmaticTopRef.current = el.scrollTop
    lastScrollTopRef.current = el.scrollTop
    lastScrollHeightRef.current = el.scrollHeight
    return el.scrollTop
  }
  /** Following an active turn: pin to the real bottom and persist follow state. */
  const pinBottom = (opts: { ownerSession?: string } = {}): void => {
    if(settingsPopRef.current||!historyMode.current)return
    const el = scrollRef.current
    const d = dataRef.current
    if (!el || !d || tabRef.current !== 'live') return
    if (d.journey.sessionId !== sessionIdRef.current) return
    if (opts.ownerSession !== undefined && opts.ownerSession !== d.journey.sessionId) return
    if (!followRef.current) return
    if (d.journey.turnActive !== true || d.preferences.firstRunNoticeAck !== true) return
    if (correctionRef.current?.isActive()) correctionRef.current.cancel()
    el.scrollTop = el.scrollHeight
    programmaticTopRef.current = el.scrollTop
    lastScrollHeightRef.current = el.scrollHeight
    lastScrollTopRef.current = el.scrollTop
    const units = countUnits(d)
    anchorUnitsRef.current = units
    applyUnseen(0)
    desiredAnchorRef.current = null
    updateDiagFromMeasure(el, true)
    scrollByKeyRef.current.set(scrollKeyRef.current, { top: el.scrollTop, follow: true, anchorUnits: units, unseen: 0, savedAt: Date.now() })
    const pastHead = el.scrollTop > 140
    setScrolledPastHead((prev) => (prev === pastHead ? prev : pastHead))
  }
  /** Reader scroll/navigation input: cancel pending recovery immediately, never pull back. */
  const noteReaderInput = (cancelRecovery: boolean): void => {
    disclosureAnchor.current=null
    lastInputAtRef.current = Date.now()
    userInputSeqRef.current += 1
    if (!cancelRecovery) return
    programmaticTopRef.current = null
    correctionRef.current?.cancel()
    cancelFocusCorrection()
  }
  // A disclosure is an explicit reading position. Capture the trigger before
  // its default action, not the first row of the new (larger) content stack.
  const keepDisclosure=(root:HTMLDivElement)=>{
    const grip=disclosureAnchor.current
    if(!grip)return false
    if(grip.key!==scrollKeyRef.current||!root.contains(grip.button)){
      disclosureAnchor.current=null
      return false
    }
    const dy=grip.button.getBoundingClientRect().top-grip.y
    if(Math.abs(dy)>.5)root.scrollTop+=dy
    lastScrollHeightRef.current=root.scrollHeight
    lastScrollTopRef.current=root.scrollTop
    return true
  }
  const holdDisclosure=(ev:React.MouseEvent<HTMLDivElement>)=>{
    const root=ev.currentTarget,target=ev.target as HTMLElement
    const button=target.closest?.<HTMLElement>('summary,button[aria-expanded]')
    if(!button||!root.contains(button))return
    noteReaderInput(true)
    const key=scrollKeyRef.current
    disclosureAnchor.current={button,key,y:button.getBoundingClientRect().top}
    followRef.current=false;setFollowing(false)
    desiredAnchorRef.current=null
    requestAnimationFrame(()=>{if(keepDisclosure(root))captureRawInto(key,root,false,dataRef.current)})
  }
  // Cancel recovery on wheel/touch/pointer scroll intent and scroll keys; a
  // focus return (drawer close) re-pins the anchor once after focus settles,
  // unless the reader has supplied newer input.
  React.useEffect(() => {
    const el = scrollRef.current
    if (!el || typeof el.addEventListener !== 'function') return
    const onPointerInput = () => { noteReaderInput(true) }
    const onKeyDown = (ev: KeyboardEvent) => {
      if(settingsPopRef.current)return
      const key = ev.key
      const scrollKeyDown = key === 'ArrowUp' || key === 'ArrowDown' || key === 'PageUp' || key === 'PageDown' || key === ' ' || key === 'Spacebar' || key === 'Home' || key === 'End'
      const target = ev.target as Node | null
      const inside = !target || (typeof el.contains === 'function' && el.contains(target))
      if (scrollKeyDown) noteReaderInput(true)
      else if (inside) noteReaderInput(false)
    }
    const onFocusIn = (ev: FocusEvent) => {
      if (followRef.current) return
      const d = dataRef.current
      if (!d || tabRef.current !== 'live' || d.journey.sessionId !== sessionIdRef.current) return
      const target = ev.target as Node | null
      if (target && typeof el.contains === 'function' && !el.contains(target)) return
      if (Date.now() - lastInputAtRef.current < 80) return
      const key = scrollKeyRef.current
      const saved = scrollByKeyRef.current.get(key)
      const anchor = desiredAnchorRef.current ?? saved?.anchor
      if (!saved || saved.follow || !anchor) return
      if (focusRafRef.current !== null) {
        try { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(focusRafRef.current) } catch { /* ignore */ }
        focusRafRef.current = null
      }
      const snapshot: SavedScrollState = { ...saved, anchor: { ...anchor } }
      focusRestoreRef.current = { key, at: Date.now(), saved: snapshot }
      focusGuardRef.current = { key, at: Date.now() }
      if (typeof requestAnimationFrame !== 'function') { focusRestoreRef.current = null; return }
      focusRafRef.current = requestAnimationFrame(() => {
        focusRafRef.current = null
        const pending = focusRestoreRef.current
        focusRestoreRef.current = null
        if (!pending || pending.key !== scrollKeyRef.current || tabRef.current !== 'live') return
        if (followRef.current || lastInputAtRef.current > pending.at) return
        correctionRef.current?.correctWith(pending.saved, pending.saved.anchor!)
      })
    }
    const keyTarget: EventTarget = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : el
    el.addEventListener('wheel', onPointerInput, { passive: true })
    el.addEventListener('touchstart', onPointerInput, { passive: true })
    el.addEventListener('pointerdown', onPointerInput, { passive: true })
    el.addEventListener('focusin', onFocusIn as EventListener)
    keyTarget.addEventListener('keydown', onKeyDown as EventListener)
    return () => {
      el.removeEventListener('wheel', onPointerInput)
      el.removeEventListener('touchstart', onPointerInput)
      el.removeEventListener('pointerdown', onPointerInput)
      el.removeEventListener('focusin', onFocusIn as EventListener)
      keyTarget.removeEventListener('keydown', onKeyDown as EventListener)
    }
  }, [!!snap.data, tab, sessionId])

  // Restore / initialize saved reading state per session+tab key.
  //  - first open of active live → follow bottom (gate respected);
  //  - saved manual (follow=false) → anchor restore (same real anchor relY),
  //    falling back to saved.top when no anchor/target exists;
  //  - saved follow → bottom; completed first open → top, never auto-pin;
  //  - unseen is recomputed from the saved anchorUnits baseline (never reset
  //    to 0 just because the tab/session was revisited).
  React.useLayoutEffect(() => {
    const el = scrollRef.current
    const d = dataRef.current
    if (!el || !d || d.journey.sessionId !== sessionId) return
    const key = scrollKey
    const saved = scrollByKeyRef.current.get(key)
    const live = tab === 'live'
    const active = live && d.journey.turnActive === true
    const plan = planInitialScroll({
      isLive: live,
      liveActive: active,
      hasSaved: saved !== undefined,
      savedFollow: saved?.follow,
      savedTop: saved?.top,
      canAutoScroll: d.preferences.firstRunNoticeAck === true && historyMode.current,
    })
    correctionRef.current?.cancel()
    cancelFocusCorrection()
    programmaticTopRef.current = null
    const topBefore = el.scrollTop
    let heldAnchor: ReadingAnchor | null = null
    let actualHeldRelY: number | null = null
    let usedAnchorRestore = false

    if (plan.scrollToBottom) {
      el.scrollTop = el.scrollHeight
      desiredAnchorRef.current = null
    } else if (saved && !plan.following) {
      if (saved.anchor) {
        const res = restoreReadingAnchor(el, saved, { tolerance: 1, verifyTolerance: 0.75 })
        if (res.mode === 'anchor' && res.target && res.anchor) {
          const actual = anchorSpecForElement(el, res.target, { follow: false })
          actualHeldRelY = actual ? actual.relY : res.anchor.relY
          heldAnchor = actual ? { ...actual, relY: res.anchor.relY } : res.anchor
          desiredAnchorRef.current = heldAnchor
          usedAnchorRestore = true
        } else {
          // Target vanished / no anchors: restore already fell back to saved.top.
          heldAnchor = saved.anchor
          desiredAnchorRef.current = saved.anchor
        }
      } else {
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
        const desired = Math.max(0, Math.min(maxScroll, Number(saved.top) || 0))
        if (Math.abs(desired - el.scrollTop) > 0.5) el.scrollTop = desired
        desiredAnchorRef.current = null
      }
    } else {
      el.scrollTop = plan.top
      desiredAnchorRef.current = null
    }

    // Active live: follow unless the reader had explicitly scrolled up.
    // Completed session / fishbone: following only reflects being at bottom
    // (a static view is never auto-followed).
    const nextFollow = active ? plan.following : isNearBottom(el)
    followRef.current = nextFollow
    setFollowing((prev) => (prev === nextFollow ? prev : nextFollow))
    const units = countUnits(d)
    let nextAnchorUnits: number
    let nextUnseen: number
    if (nextFollow) {
      nextAnchorUnits = units
      nextUnseen = 0
    } else if (saved && saved.follow !== true) {
      nextAnchorUnits = Number.isFinite(saved.anchorUnits) ? Math.max(0, Math.trunc(saved.anchorUnits)) : units
      nextUnseen = computeUnseen(nextAnchorUnits, units, false)
    } else {
      nextAnchorUnits = units
      nextUnseen = 0
    }
    anchorUnitsRef.current = nextAnchorUnits
    applyUnseen(nextUnseen)
    // Keep the live compact-bar state across a fishbone detour: returning to
    // a saved top > 140 then renders `.dsv-compact-status` in the VERY FIRST
    // commit, so the restore measures the real sticky bar instead of first
    // placing the anchor without it and having the bar mount shift it later.
    if (live) {
      const pastHead = el.scrollTop > 140
      setScrolledPastHead((prev) => (prev === pastHead ? prev : pastHead))
    }
    lastScrollHeightRef.current = el.scrollHeight
    lastScrollTopRef.current = el.scrollTop
    if (Math.abs(el.scrollTop - topBefore) > 0.01 || plan.scrollToBottom) programmaticTopRef.current = el.scrollTop

    if (nextFollow) {
      desiredAnchorRef.current = null
      updateDiagFromMeasure(el, true)
      scrollByKeyRef.current.set(key, { top: el.scrollTop, follow: true, anchorUnits: units, unseen: 0, savedAt: Date.now() })
    } else {
      if (heldAnchor) {
        updateDiag({ key: heldAnchor.key, relY: Math.round((actualHeldRelY ?? heldAnchor.relY) * 100) / 100 })
      } else {
        const measured = measureReadingAnchor(el, { follow: false })
        if (measured) {
          heldAnchor = measured
          desiredAnchorRef.current = measured
          updateDiag({ key: measured.key, relY: Math.round(measured.relY * 100) / 100 })
        } else updateDiag({ key: '', relY: 0 })
      }
      scrollByKeyRef.current.set(key, {
        top: el.scrollTop, follow: false, anchor: heldAnchor ?? undefined,
        anchorUnits: nextAnchorUnits, unseen: nextUnseen, savedAt: Date.now(),
      })
      if (usedAnchorRestore && heldAnchor && live) {
        tokenLayoutAdjustRef.current = false
        correctionRef.current?.start(heldAnchor)
      }
    }
  }, [scrollKey, tab, sessionId, data?.journey.sessionId, !!snap.data])

  // While following an active turn, pin the bottom after every snapshot commit
  // (new action / new seq / level switch) and once more after paint so late
  // layout (fonts, wrapped rows) cannot leave the reader above the newest row.
  // A user input between commit and the rAF pin cancels the late pin.
  React.useLayoutEffect(() => {
    if (tab !== 'live' || !data || data.journey.sessionId !== sessionId) return
    if (data.journey.turnActive !== true || data.preferences.firstRunNoticeAck !== true) return
    if (!followRef.current) return
    const el = scrollRef.current
    if (!el) return
    const ownerSession = data.journey.sessionId
    pinBottom({ ownerSession })
    const seq = userInputSeqRef.current
    const raf = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(() => {
          if (userInputSeqRef.current !== seq) return
          pinBottom({ ownerSession })
        })
      : 0
    return () => { if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf) }
  }, [tab, sessionId, data])

  // Height changes from expand/collapse, pagination, level/width changes:
  //  - following active reader → pinned to the bottom;
  //  - manual reader → keep the REAL reading anchor at saved.relY (anchor
  //    correction; no-op when relY is unchanged, e.g. content added below);
  //  - following inactive/completed → never auto-pin, only record height.
  // ResizeObserver watches the content stack (its block size changes when
  // cards grow/shrink; the scroll container's own box does not).
  React.useEffect(() => {
    const target = stackRef.current
    if (!target || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      if(settingsPopRef.current)return
      const el = scrollRef.current
      const d = dataRef.current
      if (!el || !d || tabRef.current !== 'live') return
      if (d.journey.sessionId !== sessionIdRef.current) return
      if (keepDisclosure(el)) return
      if (followRef.current) {
        const activeNow = d.journey.turnActive === true && d.preferences.firstRunNoticeAck === true
        if (activeNow) pinBottom({ ownerSession: d.journey.sessionId })
        else lastScrollHeightRef.current = el.scrollHeight
        return
      }
      correctionRef.current?.onLayout()
    })
    ro.observe(target)
    return () => { try { ro.disconnect() } catch { /* ignore */ } }
  }, [!!snap.data])

  // Unseen actions while the reader is away from the bottom. Persist the
  // current unseen count + baseline so a tab/session round-trip keeps unread.
  React.useEffect(() => {
    if (tab !== 'live' || !data || data.journey.sessionId !== sessionId) return
    const key = `${data.journey.sessionId}:live`
    if (followRef.current) { applyUnseen(0); return }
    const next = computeUnseen(anchorUnitsRef.current, countUnits(data), false)
    applyUnseen(next)
    const saved = scrollByKeyRef.current.get(key)
    if (saved && !saved.follow) {
      scrollByKeyRef.current.set(key, { ...saved, anchorUnits: anchorUnitsRef.current, unseen: next, savedAt: Date.now() })
    }
  }, [tab, following, data, sessionId])

  const onScroll = React.useCallback(() => {
    if(settingsPopRef.current)return
    const el = scrollRef.current
    if (!el) return
    const d = dataRef.current
    // Session switches reuse this component until the next snapshot arrives.
    // A scroll/clamp event from the previous session's DOM must never be saved
    // under the new session's key (that overwrote the restored position with
    // bottom/follow=true on return).
    if (!d || d.journey.sessionId !== sessionId || d.journey.sessionId !== sessionIdRef.current) return
    if (tabRef.current !== tab) return
    const key = `${d.journey.sessionId}:${tab}`
    if (key !== scrollKeyRef.current) return
    const top = el.scrollTop
    if(disclosureAnchor.current&&Math.abs(top-lastScrollTopRef.current)<1&&keepDisclosure(el))return
    disclosureAnchor.current=null
    const prevHeight = lastScrollHeightRef.current
    const prevTop = lastScrollTopRef.current
    const heightChanged = prevHeight !== el.scrollHeight
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
    const expected = programmaticTopRef.current

    // Echo of our own programmatic write (restore / correction / bottom pin):
    // never treat it as a reader scroll, never change follow/saved/unseen.
    if (expected !== null && Math.abs(top - expected) <= 2) {
      programmaticTopRef.current = null
      lastScrollHeightRef.current = el.scrollHeight
      lastScrollTopRef.current = top
      const measured = measureReadingAnchor(el, { follow: followRef.current })
      if (measured) updateDiag({ key: measured.key, relY: Math.round(measured.relY * 100) / 100 })
      return
    }
    // Browser clamp after content shrank is not a reader takeover; let the
    // correction token / RO re-evaluate against the real anchor.
    if (expected !== null && top < expected - 2 && Math.abs(top - maxScroll) <= 2 && (heightChanged || el.scrollHeight < prevHeight)) {
      programmaticTopRef.current = top
      lastScrollHeightRef.current = el.scrollHeight
      lastScrollTopRef.current = top
      return
    }
    // Focus return (drawer/overlay close) may scroll a focused element into
    // view. That is not a reader scroll either: keep the pre-focus follow/anchor
    // and let the one-shot focus correction rAF re-pin the real anchor.
    const tokenActive = correctionRef.current?.isActive() === true
    const recentInput = lastInputAtRef.current > 0 && Date.now() - lastInputAtRef.current < 150
    // A scroll event that comes with a layout height change and NO reader
    // input is browser-driven scroll anchoring / the compact sticky bar
    // mounting after restore (or a focus auto-scroll). It is NOT a reader
    // takeover: keep the saved anchor relY/follow/unseen and re-evaluate
    // against the real anchor rect + current usableTop right now. While a
    // recovery token is active any real user input has already cancelled it
    // before its scroll event, so layout scroll events during a token are
    // always handled here instead of cancelling the token or overwriting the
    // saved anchor. The old behavior treated one such event as the reader
    // scrolling and saved the sticky-shifted relY (-29.22 instead of 9.78).
    if ((tokenActive && (heightChanged || tokenLayoutAdjustRef.current)) || (!followRef.current && !recentInput && heightChanged)) {
      if (tokenActive && heightChanged) tokenLayoutAdjustRef.current = true
      lastScrollHeightRef.current = el.scrollHeight
      lastScrollTopRef.current = top
      const measured = measureReadingAnchor(el, { follow: false })
      if (measured) updateDiag({ key: measured.key, relY: Math.round(measured.relY * 100) / 100 })
      correctionRef.current?.onLayout()
      return
    }
    const guard = focusGuardRef.current
    if (guard && guard.key === key && lastInputAtRef.current <= guard.at) {
      if (Date.now() - guard.at < 250) {
        lastScrollHeightRef.current = el.scrollHeight
        lastScrollTopRef.current = top
        return
      }
      focusGuardRef.current = null
    }
    // A real scrollTop deviation from our programmed target (>2px) means the
    // reader took over: cancel the recovery token immediately and never pull back.
    if (expected !== null || correctionRef.current?.isActive()) {
      programmaticTopRef.current = null
      correctionRef.current?.cancel()
      cancelFocusCorrection()
    }

    const atBottom = isNearBottom(el)
    lastScrollHeightRef.current = el.scrollHeight
    // On fishbone leave the last live compact-bar state intact so returning
    // to a saved top > 140 renders the sticky bar in the first commit.
    if (tab === 'live') setScrolledPastHead(top > 140)
    const activeLive = tab === 'live' && d.journey.turnActive === true && d.preferences.firstRunNoticeAck === true
    const units = countUnits(d)
    if (heightChanged) {
      // Layout-driven scroll adjustment while following: stay pinned.
      if (followRef.current && activeLive) {
        if (!atBottom) writeProgrammaticTop(el, el.scrollHeight)
        else {
          lastScrollTopRef.current = top
          lastScrollHeightRef.current = el.scrollHeight
        }
        anchorUnitsRef.current = units
        applyUnseen(0)
        updateDiagFromMeasure(el, true)
        scrollByKeyRef.current.set(key, { top: el.scrollTop, follow: true, anchorUnits: units, unseen: 0, savedAt: Date.now() })
        return
      }
      // A content shrink can clamp scrollTop to the new bottom. That is not the
      // reader returning to the bottom: keep follow=false and unseen intact.
      if (!followRef.current && atBottom && el.scrollHeight < prevHeight) {
        const nextUnseen = computeUnseen(anchorUnitsRef.current, units, false)
        const measured = measureReadingAnchor(el, { follow: false })
        if (measured) {
          desiredAnchorRef.current = measured
          updateDiag({ key: measured.key, relY: Math.round(measured.relY * 100) / 100 })
        }
        applyUnseen(nextUnseen)
        lastScrollTopRef.current = top
        lastScrollHeightRef.current = el.scrollHeight
        scrollByKeyRef.current.set(key, {
          top: el.scrollTop, follow: false, anchor: measured ?? desiredAnchorRef.current ?? undefined,
          anchorUnits: anchorUnitsRef.current, unseen: nextUnseen, savedAt: Date.now(),
        })
        return
      }
    }
    // Reader scroll (or a non-layout bottom reach): update follow/anchor/unseen.
    const next = nextFollowOnScroll({
      atBottom, following: followRef.current, anchorUnits: anchorUnitsRef.current, currentUnits: units,
      scrolledUp: top < prevTop,
    })
    followRef.current = next.following
    anchorUnitsRef.current = next.anchorUnits
    lastScrollTopRef.current = top
    setFollowing((prev) => (prev === next.following ? prev : next.following))
    applyUnseen(next.unseen)
    if (next.following) {
      desiredAnchorRef.current = null
      updateDiagFromMeasure(el, true)
      scrollByKeyRef.current.set(key, { top, follow: true, anchorUnits: next.anchorUnits, unseen: 0, savedAt: Date.now() })
    } else {
      const measured = measureReadingAnchor(el, { follow: false })
      if (measured) {
        desiredAnchorRef.current = measured
        updateDiag({ key: measured.key, relY: Math.round(measured.relY * 100) / 100 })
      } else {
        desiredAnchorRef.current = null
        updateDiag({ key: '', relY: 0 })
      }
      scrollByKeyRef.current.set(key, {
        top, follow: false, anchor: measured ?? undefined,
        anchorUnits: next.anchorUnits, unseen: next.unseen, savedAt: Date.now(),
      })
    }
  }, [sessionId, tab])
  const switchTab = (next: Tab) => {
    setLanesOwner(null)
    if (next === tab) return
    const el = scrollRef.current
    // Capture the CURRENT real anchor right before leaving (not the last
    // onScroll sample): layout may have changed since the last scroll event.
    if (el) captureRawInto(scrollKeyRef.current, el, followRef.current, dataRef.current)
    tabSwitchCapturedRef.current = true
    lastInputAtRef.current = 0
    correctionRef.current?.cancel()
    cancelFocusCorrection()
    programmaticTopRef.current = null
    setTab(next)
  }
  const backToBottom = () => {
    const d = dataRef.current
    if (!d || d.journey.sessionId !== sessionId) return
    correctionRef.current?.cancel()
    cancelFocusCorrection()
    programmaticTopRef.current = null
    disclosureAnchor.current=null
    followRef.current = true
    setFollowing((prev) => (prev ? prev : true))
    applyUnseen(0)
    const units = countUnits(d)
    anchorUnitsRef.current = units
    desiredAnchorRef.current = null
    const el = scrollRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
      programmaticTopRef.current = el.scrollTop
      lastScrollHeightRef.current = el.scrollHeight
      lastScrollTopRef.current = el.scrollTop
      setScrolledPastHead(el.scrollTop > 140 && tab === 'live')
      updateDiagFromMeasure(el, true)
      scrollByKeyRef.current.set(`${sessionId}:${tab}`, { top: el.scrollTop, follow: true, anchorUnits: units, unseen: 0, savedAt: Date.now() })
    }
  }
  const reportedBuild=(data as (SnapshotResponse&{hostBuildId?:string})|undefined)?.hostBuildId
  const prefWarning = data && (data as SnapshotResponse & {hostCapabilityWarning?:string}).hostCapabilityWarning
  const hostPrefReadonly=!!prefWarning||!!data?.preferenceScope?.readOnly
  const prefReadonly=hostPrefReadonly||readbackUnverified
  const actionFailure=(error:unknown)=>{
    const code=error instanceof ApiError?error.code:undefined
    if(code==='participation-confirmation-stale')return s('r4.confirmationStale')
    if(code==='participation-route-unknown')return s('r5.followRouteUnknown')
    if(code==='settings-readback-pending')return s('r5.readbackPending')
    if(code==='preferences-conflict'||code==='preferences-read-required')return t('settingsB.changed')
    if(code==='profile-writer-busy')return t('settingsB.writer')
    if(code==='host-interface-unavailable')return t('settingsB.host')
    return t('action.failed')
  }
  // The UI clicked in this visit supplies its own last rendered baseline. Never
  // infer raw overrides from effective values (notably the two profile safety locks).
  const readExpected=(keys:readonly SessionPreferenceKey[]):SessionPreferenceExpected=>{
    if(!data||data.journey.sessionId!==sessionId||!lifetime.current())throw new Error('stale-editor')
    if(awaitingReadback)throw new ApiError('',409,'settings-readback-pending')
    if(prefReadonly)throw new ApiError('',409,prefWarning?'host-interface-unavailable':'profile-writer-busy')
    const known=data.preferenceScope?.expected
    if(!known||!keys.every(k=>Object.hasOwn(known,k)))throw new ApiError('',409,'preferences-read-required')
    return Object.fromEntries(keys.map(k=>[k,known[k]]))
  }
  const preferenceFailure=(error:unknown)=>{showToast(actionFailure(error));snap.refresh()}
  const savePreference=async(p:Partial<PluginPreferences>,opts:{silent?:boolean;confirmed?:boolean;prepared?:PreparedPreferenceConfirmation}={}):Promise<boolean>=>{
    if(awaitingReadback)return false
    const downgrade=!!p.aiParticipation&&(p.aiParticipation==='local-only'||(p.aiParticipation==='smart'&&data?.preferences.aiParticipation==='full')||pendingLocal)
    // Abort the current active poll synchronously before leaving the owner lease.
    // A failed write cannot renew this window's old full/smart generation invitation.
    if(downgrade){snap.suspend();setLocalSafetyHolds(old=>({...old,[sessionId]:p.aiParticipation!}))}
    const op=lifetime.begin()
    try{
      if(downgrade){try{await postPanelLeave(sessionId,AbortSignal.timeout(1500))}catch{/* Best effort; host state still unconfirmed. No active polls during hold. */}}
      if(!op.current())return false
      if(!op.current()||!data||data.journey.sessionId!==sessionId)return false
      const {firstRunNoticeAck,...local}=p, keys=Object.keys(local) as SessionPreferenceKey[]
      if(keys.length){await patchSessionPreferences(sessionId,local,(opts.prepared?.expected as SessionPreferenceExpected|undefined)??readExpected(keys),op.signal,opts.confirmed===true,opts.prepared?.confirmationScope);if(!op.current())return false}
      if(firstRunNoticeAck!==undefined){
        if(prefReadonly)throw new ApiError('',409,prefWarning?'host-interface-unavailable':'profile-writer-busy')
        // firstRunNoticeAck and cacheRetention are profile-only: the scoped
        // snapshot exposes the exact profile values we showed, never an override.
        await patchDefaultPreferences({firstRunNoticeAck},{firstRunNoticeAck:data.preferences.firstRunNoticeAck},op.signal)
      }
      if(!op.current())return false
      refreshSaved();return true
    }catch(error){if(op.current()){if(!opts.silent)preferenceFailure(error);else snap.refresh()}return false}
    finally{op.finish()}
  }
  const patch=async(p:Partial<PluginPreferences>,opts:{silent?:boolean;confirmed?:boolean;prepared?:PreparedPreferenceConfirmation}={})=>{await savePreference(p,opts)}
  const prepareSession=async(patch?:SessionPreferencePatch,reset=false,reportUnknownRoute?:()=>void)=>{
    const op=lifetime.begin()
    try{if(!op.current())return;const keys=reset?SESSION_PREFERENCE_KEYS:Object.keys(patch??{}) as SessionPreferenceKey[];const prepared=await preparePreferenceConfirmation({scope:'session',sessionId,...(reset?{reset:true as const}:{patch}),expected:readExpected(keys)},op.signal);if(op.current())return prepared}catch(error){if(op.current()){if(reportUnknownRoute&&error instanceof ApiError&&error.code==='participation-route-unknown')reportUnknownRoute();else preferenceFailure(error)}}finally{op.finish()}
  }
  const restoreScope=async(key?:SessionPreferenceKey,confirmed=false,prepared?:PreparedPreferenceConfirmation)=>{
    if(awaitingReadback)return
    const op=lifetime.begin()
    try{if(!op.current())return
      if(key)await patchSessionPreferences(sessionId,{[key]:null},(prepared?.expected as SessionPreferenceExpected|undefined)??readExpected([key]),op.signal,confirmed,prepared?.confirmationScope)
      else await resetSessionPreferences(sessionId,(prepared?.expected as SessionPreferenceExpected|undefined)??readExpected(SESSION_PREFERENCE_KEYS),op.signal,prepared?.confirmationScope)
      if(op.current())refreshSaved()
    }catch(error){if(op.current())preferenceFailure(error)}finally{op.finish()}
  }
  const changeCachePolicy=async()=>{
    if(!cacheDraft||!data||data.journey.sessionId!==sessionId)return
    const op=lifetime.begin()
    try{if(!op.current())return
      if(prefReadonly)throw new ApiError('',409,prefWarning?'host-interface-unavailable':'profile-writer-busy')
      await patchCacheRetention(cacheDraft,data.preferences.cacheRetention,op.signal)
      if(op.current()){setCacheDraft(null);snap.refresh()}
    }catch(error){if(op.current())preferenceFailure(error)}finally{op.finish()}
  }
  const setPathLevel=(v:SummaryLevel)=>{if(!prefReadonly)void patch({fishboneSummaryLevel:v})}
  const onLevel = (level: SummaryLevel) => {
    if (!prefs) return
    void patch(tab === 'live' ? { liveSummaryLevel: level } : { fishboneSummaryLevel: level })
  }
  const onAck = async (toSeq?: number): Promise<boolean> => {
    const sid = sessionIdRef.current
    const cu = snap.data?.journey.catchUp
    if (!cu) return false
    const target = typeof toSeq === 'number' && Number.isSafeInteger(toSeq) && toSeq > 0 ? Math.min(toSeq, cu.toSeq) : cu.toSeq
    const op = lifetime.begin(false)
    try {
      if (!op.current()) return false
      await ackCatchUp(sid, target, op.signal)
      // The response belongs to the session and displayed range requested; a
      // switch A→B or newer unread range must not be swallowed by a stale ack.
      if (!op.current() || sessionIdRef.current !== sid) return false
      setAcked({ sessionId: sid, seq: target })
      snap.refresh()
      return true
    } catch {
      // Ack failure never marks the range read: keep the card visible.
      if (op.current() && sessionIdRef.current === sid) showToast(t('action.failed'))
      return false
    } finally {
      op.finish()
    }
  }
  const locateCurrentAfterReturn = React.useCallback((brief: ReturnBrief, sid: string, attempts = 16, openedHistory = false) => {
    if (typeof document === 'undefined') return
    if (sessionIdRef.current !== sid) return
    const root = stackRef.current ?? scrollRef.current ?? document.body
    const visible = (el: HTMLElement | null | undefined): el is HTMLElement => !!el && el.getClientRects().length > 0
    let target: HTMLElement | null = null
    // 1. A real request that needs the user is the current object.
    if (brief.needsUser || brief.action) {
      target = root.querySelector<HTMLElement>('[data-r12-intervention="required"], [data-r12-intervention="last-known"]')
      if (!visible(target)) target = null
    }
    if(!target&&storyReadingEnabled()){
      const card=root.querySelector<HTMLElement>('[data-r12-task-brief]')
      if(visible(card))target=card
      else if(attempts>0){requestAnimationFrame(()=>locateCurrentAfterReturn(brief,sid,attempts-1,true));return}
    }
    // 2. With turn records open, the exact current unit is the object.
    if (!target && brief.currentUnitId) {
      const unitEls = Array.from(root.querySelectorAll<HTMLElement>('[data-unit-id]'))
        .filter((el) => el.getAttribute('data-unit-id') === brief.currentUnitId)
      target = unitEls.find(visible) ?? null
    }
    // 3. The compact live overview always carries the current/waiting entry
    //    (`data-r12-current`, tagged with its unit). Prefer that over any
    //    unrelated old failure button when the detailed unit is not laid out.
    if (!target && !brief.needsUser && !brief.action) {
      const currents = Array.from(root.querySelectorAll<HTMLElement>('[data-r12-current]')).filter(visible)
      target = currents.find((el) => !!brief.currentUnitId && el.getAttribute('data-r12-current-unit') === brief.currentUnitId) ?? currents[0] ?? null
    }
    if (!target) {
      target = root.querySelector<HTMLElement>('[data-r12-live-now], [data-focus-mode]')
      if (!visible(target)) target = null
    }
    if (!target) {
      // No laid-out current/waiting object (e.g. full detailed view with history
      // closed): open the turn records once and retry on the real current unit.
      const card = root.querySelector<HTMLElement>('[data-r12-return="v2"]')
      if (attempts > 10) {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => locateCurrentAfterReturn(brief, sid, attempts - 1, openedHistory))
        return
      }
      if (visible(card)) {
        // Ack failed / another range still pending and the brief is still the
        // visible current surface: focus a real control of that card.
        const control = card.querySelector<HTMLElement>('[data-rb-back]:not([disabled]), [data-rb-toggle]')
        if (control) { control.focus({ preventScroll: true }); return }
      }
      if (!storyReadingEnabled() && brief.currentUnitId && !openedHistory && !(liveHistoryOpen || historyMode.current)) {
        changeHistory(true)
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => locateCurrentAfterReturn(brief, sid, attempts - 1, true))
        return
      }
      target = root.querySelector<HTMLElement>('[data-r12-task-brief]')
      if (!visible(target)) target = null
    }
    if (!target) {
      if (attempts > 0) requestAnimationFrame(() => locateCurrentAfterReturn(brief, sid, attempts - 1, openedHistory))
      return
    }
    target.scrollIntoView({ block: 'center', inline: 'nearest' })
    const focusable = target.matches('button, [href], input, select, textarea, [tabindex]')
      ? target
      : target.querySelector<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
    const el = focusable ?? target
    if (!focusable && !el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1')
    el.focus({ preventScroll: true })
    // Layout/anchor correction after the brief is removed or history changes
    // can move the target off-screen a frame later; re-center it once only if
    // it is still connected to the same session and actually out of view.
    setTimeout(() => {
      if (sessionIdRef.current !== sid || !target!.isConnected) return
      const r = target!.getBoundingClientRect()
      const vh = typeof window !== 'undefined' && Number.isFinite(window.innerHeight) ? window.innerHeight : 860
      if (r.bottom <= 0 || r.top >= vh) target!.scrollIntoView({ block: 'center', inline: 'nearest' })
    }, 160)
  }, [])
  const onReturnCurrent = async (brief: ReturnBrief): Promise<boolean> => {
    const sid = sessionIdRef.current
    if (tabRef.current !== 'live') switchTab('live')
    // For a current user request, "Back to current progress" is also an exit
    // from the history view: leaving it open pushes the current action
    // off-screen after the brief disappears. A plain waiting object can stay
    // in the open turn records and be focused there (`[data-unit-id]`).
    const historyWasOpen = liveHistoryOpen || historyMode.current
    if(!storyReadingEnabled() && historyWasOpen && (brief.needsUser || brief.action)) changeHistory(false)
    // Acknowledge only the displayed range; locate the current action/request
    // after the brief is replaced by the normal live view (regardless of ack
    // success, which only controls whether the card is marked read).
    const ok = await onAck(brief.toSeq)
    if (!ok) {
      // Ack failed (or belongs to a stale session): keep the brief visible and
      // put focus on its own real control; never relocate to an old failure.
      if (sessionIdRef.current === sid) requestAnimationFrame(() => {
        const card = stackRef.current?.querySelector<HTMLElement>('[data-r12-return="v2"]')
        const control = card?.querySelector<HTMLElement>('[data-rb-toggle], [data-rb-back]:not([disabled])')
        control?.focus({ preventScroll: true })
      })
      return ok
    }
    if(storyReadingEnabled()&&sessionIdRef.current===sid){changeHistory(false);chooseBriefTurn(undefined)}
    requestAnimationFrame(() => requestAnimationFrame(() => locateCurrentAfterReturn(brief, sid)))
    return ok
  }
  const onCopyJourney = async () => {
    if (!data) return
    const startSessionId = sessionIdRef.current, visitCurrent=lifetime.current
    // Same gating as the UI/copy buttons: facts-only never copies AI prose and
    // paused/stale never promises an automatic update (B2). Only a literal
    // `true` from copyText counts as copied.
    const text = journeyMarkdown(data.journey, { factsOnly: pendingLocal||drawerModelHold||presentationFactsOnly(data.preferences)||r4CopyFactsGuard(data,Date.now()), paused: data.preferences.paused })
    let ok = false
    try { ok = (await copyText(text)) === true } catch { ok = false }
    if (sessionIdRef.current !== startSessionId || !visitCurrent()) return
    showToast(ok ? t('copied') : t('copyFailed'))
  }
  const onReSummary = async () => {
    if (!prefs || !data || data.journey.sessionId!==sessionId) return
    const hold=pendingLocal?'localOnlyDetail':interpretationControlState(data).manualHold
    if(hold){showToast(aiControlText(hold,settingsLang()));return}
    const op=lifetime.begin()
    try{
      if(!op.current())return
      const r=await requestReSummary(sessionId,op.signal);if(!op.current())return
      showToast(r.accepted?t('resummary.accepted'):t('action.failed'));snap.refresh()
    }catch(error){if(op.current()){
      showToast(error instanceof ApiError&&error.code==='summary-budget-stopped'?aiControlText(stoppedBudgetText(error.body && typeof error.body==='object' && 'budgetReason' in error.body ? error.body.budgetReason : undefined),settingsLang()):actionFailure(error));snap.refresh()
    }}finally{op.finish()}
  }
  const onDiagnostics=async()=>{
    const op=lifetime.begin()
    try{if(!op.current())return;const result=await downloadDiagnostics(op.signal,settingsPopRef.current);if(op.current())showToast(diagnosticsToastMessage(result,t))}
    catch{if(op.current())showToast(t('action.failed'))}finally{op.finish()}
  }

  if (!data || data.journey.sessionId !== sessionId) {
    return <div className="dsv-scope dsv-panel" data-dsv-client-build={BUILD_ID} ref={rootRef}>
      {snap.error
        ? <div style={{ padding: 14 }}><div className="dsv-errorbox" data-dsv-host-interface-warning={snap.hostMismatch?'':undefined}><div className="dsv-strong">{snap.hostMismatch?(settingsLang()==='en'?'Reload needed':'需要重新打开 DSH'):t('error.title')}</div><div className="dsv-muted" style={{ margin: '4px 0 8px' }}>{snap.error}</div><button type="button" className="dsv-btn" onClick={snap.refresh}>{t('retry')}</button></div></div>
        : <div className="dsv-loading"><span className="dsv-spinner" aria-hidden="true" />{t('loading')}</div>}
    </div>
  }

  const p = data.preferences
  // The ledger, copy, timeline and navigation share the same consent boundary as the task card.
  const displayFactsOnly=pendingLocal||!!snap.rendererLimited||presentationFactsOnly(p)
  const displaySnapshot=heldSnapshot??(displayFactsOnly&&!p.factsOnly?{...data,preferences:{...p,factsOnly:true}}:data)
  // P022: return brief is computed once from the displayed snapshot, the real
  // catchUp.fromSeq/awayMs/toSeq and the current authorization state. It is
  // never derived from lastSeenSeq (host advances that on return).
  const returnLang = settingsLang()
  const backBottomLabel=unseen>0?s(unseen===1?'footer.viewNewOne':'footer.viewNewMany',{n:unseen}):s('footer.backBottom')
  const controlView=interpretationControlState(data,prefReadonly||!data.preferenceScope?.expected)
  const supported=supportsParticipation(data)
  const policyLabel=pendingLocal?(returnLang==='en'?'Held (unconfirmed)':'本窗已停用（待确认）'):supported?(controlView.status==='ready'?participationLabel(p.aiParticipation,returnLang):aiControlText(controlView.status,returnLang)):undefined
  const budget=data.usageReport?.budget
  const auditReason=data.participationDecision?.reason
  const reasonCopy:Record<string,[string,string]>={'local-only':['本地整理','Local only'],'budget-stopped':['用量已受限','Usage held'],'gate-closed':['权限或状态未满足','Access or state did not qualify'],'already-covered-locally':['本地说明已覆盖','Local explanation already covers this'],'smart-routine-read':['常规读取由本地整理','Routine reads handled locally'],'smart-local-facts-sufficient':['本地事实足够','Local facts sufficient'],'smart-local-wait':['等待可由本地说明','Waiting explained locally'],'no-new-evidence':['没有新依据','No new evidence'],'unchanged-generation-evidence':['依据未改变','Evidence unchanged'],'stage-already-attempted':['此阶段已尝试','Stage already attempted'],'await-stage-boundary':['等待阶段进展','Awaiting stage progress'],'full-material-stage':['有实质阶段进展','Material stage progress'],'full-closeout':['阶段收尾','Stage closeout'],'full-route-confirmation-required':['已选 AI 主导，当前模型尚未确认，不派发','Full selected; current route unconfirmed, no dispatch'],'full-goal-change':['目标转折','Goal change'],'smart-goal-transition':['目标转折需解释','Goal transition may need explanation'],'smart-branch-gap':['分支结果有解释缺口','Branch results may need explanation'],'smart-late-failure':['迟到失败需复核','Late failure needs review'],'smart-complex-failure':['复杂失败需复核','Complex failure needs review'],'smart-public-explanation-gap':['修改后的验证结果值得说明','Review after edits']}
  const policyDecision=auditReason&&reasonCopy[auditReason]?.[returnLang==='en'?1:0]
  const resummaryKey=JSON.stringify([sessionId,p.summaryModel,p.aiParticipation,p.generationLength,data.journey.latestSeq])
  const budgetText=budget?.outputLimit===null?s('r4.noLimit'):budget?.outputLimit!==undefined?s('r4.budgetCurrent',{limit:budget.outputLimit,spent:budget.spent}):undefined
  const returnCu = displaySnapshot.journey.catchUp
  const returnAckSeq = acked?.sessionId === sessionId ? acked.seq : undefined
  const returnOpen = !!returnCu && returnAckSeq !== returnCu.toSeq
  const returnResult = returnOpen
    ? returnBriefForJourney(displaySnapshot.journey, returnCu!.fromSeq, {
      awayMs: returnCu!.awayMs,
      now: Math.max(now, displaySnapshot.serverNow),
      authorized: !displaySnapshot.hostCapabilityWarning && displaySnapshot.panelActive !== false,
      toSeq: returnCu!.toSeq,
      lang: returnLang,
      children: displaySnapshot.children,
    })
    : null
  // A catch-up cursor can stop before the final reply arrives. Keep the
  // acknowledgement boundary unchanged and show the current outcome separately.
  const awayBrief = returnResult?.status === 'ok' ? returnResult.brief : null
  const latest=displaySnapshot.journey.turns.at(-1)
  const finalNow=awayBrief&&!awayBrief.needsUser&&!awayBrief.action&&latest?.finalAnswer?.present&&
    latest.endRecorded&&!displaySnapshot.journey.turnActive&&!displaySnapshot.journey.pendingConfirmation&&
    displaySnapshot.panelActive&&!displaySnapshot.hostCapabilityWarning&&!p.factsOnly&&!p.paused&&p.firstRunNoticeAck
    ?completionOutcomeSummary(latest,{fallbackStatus:displaySnapshot.journey.activeStatus}):undefined
  const returnBrief=awayBrief&&finalNow?{...awayBrief,outcome:finalNow,current:{...awayBrief.current,
    text:returnLang==='en'?'Final reply received':'已收到最终答复'}}:awayBrief
  const showCatchFallback = returnOpen && returnResult?.status === 'unknown-position'
  // A request owns its action button, not the entire current task story.
  const suppressLiveBrief = !!returnBrief&&!storyReadingEnabled()
  const summaryNotice=p.firstRunNoticeAck&&!p.factsOnly&&!p.paused&&p.aiParticipation!=='local-only'
    ?(data.routePauses??(data.routePause?[data.routePause]:[])).find(r=>r.protocol==='summary'&&(r.paused||r.consecutive>=2)):undefined
  const stoppedSummary=summaryNotice?.paused?summaryNotice:undefined
  const journey = data.journey
  const liveNow = Math.max(now, data.serverNow)
  const activeTurn = journey.turns[journey.turns.length - 1]
  const activeDisplayUnit = activeTurn
    ? (journey.activeUnitId ? activeTurn.units.find((u) => u.unitId === journey.activeUnitId) : undefined) ?? activeTurn.units[activeTurn.units.length - 1]
    : undefined
  const compactFocus = !storyReadingEnabled()&&tab==='live'&&liveHistoryOpen&&scrolledPastHead&&journey.turnActive ? activeFocusView(journey, activeDisplayUnit, { now: liveNow, factsOnly: displayFactsOnly, paused: p.paused }) : null
  const level = tab === 'live' ? p.liveSummaryLevel : p.fishboneSummaryLevel
  const returnReadingVisible=!!returnBrief&&(tab==='live'?(!briefTurnId||briefTurnId===latest?.turnId):storyReadingEnabled()&&tab==='fishbone')&&active&&!laneActive&&
    !pendingLocal&&!settingsOpen&&!clearDialog.open&&!overlay&&!visibleEvidenceTarget&&!snap.error&&!snap.loading&&
    typeof document!=='undefined'&&document.visibilityState!=='hidden'
  const returnContext=returnBrief&&returnReadingVisible&&!drawerModelHold&&!storyReadingEnabled()?returnReadingContext(displaySnapshot,returnBrief,level,Date.now()):undefined
  const usage = journey.usage
  const totalTokens = usage.inputTokens + usage.outputTokens
  const clearVisible = clearDialog.open && clearDialog.sessionId === sessionId
  const clearBusy = clearDialog.phase === 'confirming'
  const clearScopeLabel = clearDialog.scope === 'all' ? t('clear.scope.all') : t('clear.scope.session')
  const clearTitle = clearDialog.scope === 'all' ? t('clear.dialog.titleAll') : t('clear.dialog.titleSession')
  const clearConfirmLabel = clearDialog.scope === 'all' ? t('clear.confirm.all') : t('clear.confirm.session')
  const clearPreview = clearDialog.preview
  const clearPreviewAffectedCount = clearPreviewAffected(clearPreview)
  const clearRuntimeCount = clearPreview ? Math.max(0, Math.trunc(Number(clearPreview.runtimeSessions) || 0)) : 0
  const clearStoredCount = clearPreview ? Math.max(0, Math.trunc(Number(clearPreview.storedSessions) || 0)) : 0
  const clearConfirmDisabled = isClearConfirmDisabled(clearDialog)
  const clearResultText = clearDialog.result ? clearResultMessage(clearDialog.result, clearPreview, t) : ''
  const clearResultDetailText = clearDialog.result ? clearResultDetail(clearDialog.result, clearPreview, t) : ''
  const clearConfirmErrorText = clearDialog.confirmError
    ? formatClearMessage(t('clear.failed'), { error: clearDialog.confirmError === 'invalid-result' ? t('clear.preview.invalid') : clearDialog.confirmError })
    : ''
  const clearNoticeText = clearNoticeMessage(clearDialog, t)
  const clearPreviewError = clearPreviewErrorText(clearDialog.previewError, t, clearDialog.previewSource === 'refreshed')
  // D copy de-dup: the server's willDelete already covers deletion + retention
  // (+ cost on current hosts). When shown, the local long text is replaced by
  // the section title only; the dedicated cost line appears only if the server
  // note does not already mention cost. Never render the same long text twice.
  const clearServerNote = typeof clearPreview?.willDelete === 'string' ? localizeHostMessage(clearPreview.willDelete.trim(),returnLang) : ''
  const clearServerMentionsCost = /(费用|计费|收费|成本|cost|fee|billing|charge)/i.test(clearServerNote)
  // An empty preview sets mayResumeCost=false; the generic host note may still
  // mention a possible fee. Prefer the local text + cost.none in that case so
  // the dialog never says "may cost" and "will not cost" at the same time.
  const clearUseServerNote = clearServerNote.length > 0 && clearServerNote !== t('clear.willDelete')
    && !(clearServerMentionsCost && clearPreview?.mayResumeCost === false)
  const clearServerCoversCost = clearUseServerNote && clearServerMentionsCost
  const clearShowCost = !!clearPreview && !clearServerCoversCost
  // Keep keyboard focus inside the modal while it is open; Esc stays on the shared stack.
  const onClearDialogKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return
    const root = clearDialogElRef.current
    if (!root || typeof root.querySelectorAll !== 'function') return
    const nodes = Array.from(root.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
    if (nodes.length === 0) { e.preventDefault(); return }
    const first = nodes[0]
    const last = nodes[nodes.length - 1]
    const active = typeof document !== 'undefined' ? document.activeElement as HTMLElement | null : null
    const inside = !!active && typeof root.contains === 'function' && root.contains(active)
    if (e.shiftKey) {
      if (!inside || active === first) { e.preventDefault(); last.focus() }
    } else if (!inside || active === last) {
      e.preventDefault(); first.focus()
    }
  }
  // Tabs follow the WAI-ARIA tabs pattern: one tab stop (roving tabindex),
  // automatic activation with Arrow/Home/End while keeping focus on the newly
  // selected tab, Enter/Space activation, and disabled tabs skipped. The
  // handler is scoped to the tablist buttons only so inputs, panels and the
  // settings dialog keep their own keyboard behavior.
  const activateTab = (key: TabKey) => {
    if (key === 'lanes') {
      setSettingsOpen(false); setEvidenceTarget(null); setOverlay(null); setLanesOwner(sessionId)
      return
    }
    switchTab(key)
  }
  const tabDisabled = (btn: HTMLButtonElement | null | undefined): boolean => {
    if (!btn) return true
    if (btn.disabled === true || btn.hidden === true) return true
    return typeof btn.getAttribute === 'function' && btn.getAttribute('aria-disabled') === 'true'
  }
  const onTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const key = e.key
    if (key !== 'ArrowRight' && key !== 'ArrowLeft' && key !== 'Home' && key !== 'End' && key !== 'Enter' && key !== ' ' && key !== 'Spacebar') return
    const enabled = TAB_KEYS.filter(k => !tabDisabled(tabsRef.current[k]))
    if (enabled.length === 0) return
    const focused = TAB_KEYS.find(k => tabsRef.current[k] === e.currentTarget) ?? selectedTab
    if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
      e.preventDefault()
      activateTab(focused)
      return
    }
    let next: TabKey
    if (key === 'Home') next = enabled[0]
    else if (key === 'End') next = enabled[enabled.length - 1]
    else {
      const step = key === 'ArrowRight' ? 1 : -1
      const at = enabled.indexOf(focused)
      next = enabled[(at + step + enabled.length) % enabled.length]
    }
    e.preventDefault()
    activateTab(next)
    tabsRef.current[next]?.focus?.()
  }
  return <div className="dsv-scope dsv-panel" data-dsv-client-build={BUILD_ID} ref={rootRef}>
    <div className="dsv-topbar">
      <div className="dsv-topline">
        <div className="dsv-tabs" data-current={selectedTab} role="tablist" aria-label={t('lanes.tabs')}>
          {TAB_SPECS.map(spec => {
            const selected = selectedTab === spec.key
            return <button key={spec.key} type="button" role="tab" id={spec.tabId} aria-controls={spec.panelId}
              aria-selected={selected} tabIndex={selected ? 0 : -1} data-dsv-tab={spec.key}
              {...(spec.key === 'lanes' ? { 'data-dsv-lanes-open': '' } : {})}
              ref={el => { tabsRef.current[spec.key] = el }}
              className={`dsv-tab ${selected ? 'is-active' : ''}`}
              onClick={() => activateTab(spec.key)} onKeyDown={onTabKeyDown}>{t(spec.labelKey)}</button>
          })}
        </div>
        <span className="dsv-spacer" />
        <small className="dsv-muted" title={BUILD_ID} style={{fontSize:11,flexShrink:0}}>R1.12.2</small>
        <button type="button" hidden={laneActive} className="dsv-btn is-quiet dsv-overview-btn"  onClick={() => setOverlay({ selectedId: fishSelected })} title={aiControlText('overview',returnLang)}>{t('tab.overview')} ↗</button>
      </div>
      <div hidden={laneActive||(tab==='live'&&!liveHistoryOpen&&!storyReadingEnabled())} style={laneActive||(tab==='live'&&!liveHistoryOpen&&!storyReadingEnabled())?{display:'none'}:undefined} className="dsv-topline2 dsv-levels-row">
        <LevelSelector level={level} onChange={onLevel} t={t} textOnly={tab === 'fishbone'} />
      </div>
      {readbackUnverified?<div className="dsv-settings-alert" role="status" data-r5-readback-pending="">{s('r5.readbackPending')} <button type="button" className="dsv-copybtn" onClick={snap.refresh}>{t('retry')}</button></div>:null}
      {hostPrefReadonly?<div className="dsv-settings-alert" role="status" data-dsv-host-interface-warning="">{t(prefWarning?'settingsB.host':'settingsB.writer')}</div>:null}
      {snap.rendererLimited?<div className="dsv-meta-line" role="status" data-dsv-renderer-facts="">{returnLang==='en'?'Only facts are shown in this window. No new AI reading is requested.':'当前窗口暂时只显示事实，不会请求新的 AI 解读。'}</div>:null}
        {snap.error ? <div className="dsv-meta-line"><span style={{ color: 'var(--dsw-alias-state-warn-primary)' }}>{t('error.unreachablePrefix')} {snap.error}</span><button type="button" className="dsv-copybtn" onClick={snap.refresh}>{t('retry')}</button></div> : null}
    </div>
    {laneActive?<CollaborationLanes key={sessionId} active={active} sessionId={sessionId} ticket={data.readOnlyLaneTicket} t={t}/>
      :<div role="tabpanel" id="dsv-tabpanel-lanes" aria-labelledby="dsv-tab-lanes" tabIndex={0} hidden data-dsv-tabpanel-placeholder="lanes" />}
    <div className="dsv-lane-main" hidden={laneActive} inert={laneActive||undefined}
      role="tabpanel" id={tab === 'live' ? 'dsv-tabpanel-live' : 'dsv-tabpanel-fishbone'}
      aria-labelledby={tab === 'live' ? 'dsv-tab-live' : 'dsv-tab-fishbone'} tabIndex={0} data-dsv-tabpanel={tab}>
    <div className="dsv-scroll" ref={scrollRef} onScroll={onScroll} onClickCapture={holdDisclosure}
      data-scroll-follow={following ? 'true' : 'false'}
      data-scroll-anchor-key={scrollDiag.key}
      data-scroll-anchor-rel-y={String(scrollDiag.relY)}
      data-scroll-restoring={scrollDiag.restoring ? 'true' : 'false'}>
      <div className="dsv-stack" ref={stackRef}>
        {tab === 'live' && liveHistoryOpen && scrolledPastHead && compactFocus ? <div className="dsv-compact-status" role="status" aria-label={aiControlText('progress',returnLang)}
          data-focus-mode={compactFocus.mode} data-ai-context={compactFocus.aiContext ? 'true' : 'false'}
          data-stale={compactFocus.stale ? 'true' : 'false'}
          title={compactFocus.aiContext ? `${compactFocus.aiContext.label} · ${aiControlText('context',returnLang)}: ${compactFocus.aiContext.headline}${compactFocus.aiContext.detail ? ` · ${compactFocus.aiContext.detail}` : ''}` : undefined}>
          <span className={`dsv-dot ${compactFocus.pendingNow ? '' : 'is-live'}`} aria-hidden="true" />
          <span className="dsv-compact-headline">{compactFocus.waitLabel ?? compactFocus.headline}</span>
          {compactFocus.turnElapsedLabel ? <span className="dsv-compact-time">{compactFocus.turnElapsedLabel}</span> : null}
          {compactFocus.stale ? <span className="dsv-compact-stale">{aiControlText('earlier',returnLang)}</span> : null}
        </div> : null}
        {/* R12: reading existing facts is not consent. Full scope and approval live inside an intentional settings page. */}
        {returnBrief
          ? <ReturnBriefCard brief={returnBrief} snapshot={displaySnapshot} t={t} readingVisible={returnReadingVisible} journey={displaySnapshot.journey} level={level} readingContext={returnContext} onEvidence={openEvidence} onReturnCurrent={onReturnCurrent} />
          : showCatchFallback
            ? <CatchUpBanner snapshot={displaySnapshot} t={t} onAck={() => void onAck()} ackedSeq={returnAckSeq} />
            : null}

        {tab === 'live'
          ? <LiveTab readingVisible={active&&!laneActive&&(!storyReadingEnabled()||!settingsOpen&&!clearDialog.open&&!overlay&&!visibleEvidenceTarget&&!snap.error&&!snap.loading&&!pendingLocal)} commandGrant={commandSurface==='live'?commandGrant:undefined} onBriefLevel={prefReadonly||storyReadingEnabled()?undefined:onLevel} key={sessionId} snapshot={displaySnapshot} t={t} now={Math.max(now, data.serverNow)} showToast={showToast} onEvidence={openEvidence} historyOpen={liveHistoryOpen} onHistoryChange={changeHistory} onPath={openBriefPath} selectedTurnId={briefTurnId} onChooseTurn={chooseBriefTurn} suppressBrief={suppressLiveBrief} returnOwner={returnReadingVisible&&returnBrief?{from:returnBrief.fromSeq,to:returnBrief.toSeq,actionId:returnBrief.action?.toolCallId}:undefined}
              onOpenOverlay={() => setOverlay({ selectedId: undefined })} onCopyJourney={onCopyJourney} />
          : <FishboneTab commandGrant={commandSurface==='fishbone'?commandGrant:undefined} pathLevel={pathLevel} onPathLevelChange={setPathLevel} turnScope={fishScope} onTurnScopeChange={setFishScope} snapshot={displaySnapshot} t={t} onEvidence={openEvidence}
              filter={fishFilter} onFilterChange={setFishFilter}
              selectedId={fishSelected} onSelect={setFishSelected}
              scrollToSelectedNonce={fishReturnNonce}
              onOpenOverlay={(selectedId) => setOverlay({ selectedId: selectedId ?? fishSelected })} />}
      </div>
    </div>
    {tab !== 'live' ? <div role="tabpanel" id="dsv-tabpanel-live" aria-labelledby="dsv-tab-live" tabIndex={0} hidden data-dsv-tabpanel-placeholder="live" /> : null}
    {tab !== 'fishbone' ? <div role="tabpanel" id="dsv-tabpanel-fishbone" aria-labelledby="dsv-tab-fishbone" tabIndex={0} hidden data-dsv-tabpanel-placeholder="fishbone" /> : null}
    <div className="dsv-footer-wrap">
      {summaryNotice&&(!storyReadingEnabled()||stoppedSummary)?<div className="dsv-permission-ribbon" hidden={settingsOpen||!!overlay||!!visibleEvidenceTarget||clearVisible} data-summary-interrupted={stoppedSummary?'':undefined} data-summary-quality-notice={stoppedSummary?undefined:''}>
        <span>{s(stoppedSummary?'pause.routeProtected':'quality.warningFooter')}</span>
        <button type="button" data-review-summary="" className="dsv-task-inline-link" aria-haspopup="dialog"
          onClick={e=>{settingsEntry.current=e.currentTarget;setInitialSettingsPage(undefined);restoreSettingsOwner.current=null;setSettingsMaxH(sizeSettings());setSettingsOpen(true)}}>
          {s(stoppedSummary?.canResume&&!prefReadonly?'pause.reviewResume':'pause.reviewReason')}
        </button></div>:null}
      {!p.firstRunNoticeAck&&!p.factsOnly?<div className="dsv-permission-ribbon" data-r12-consent-ribbon="" hidden={settingsOpen} inert={settingsOpen?true:undefined}><span>{aiControlText('permissionRibbon',returnLang)}</span><button type="button" className="dsv-task-inline-link" data-r12-open-permission="" aria-haspopup="dialog" onClick={e=>{settingsEntry.current=e.currentTarget;setInitialSettingsPage('permission');restoreSettingsOwner.current=null;setSettingsMaxH(sizeSettings());setSettingsOpen(true)}}>{aiControlText('about',returnLang)}</button></div>:null}
      {settingsOpen ? <section className="dsv-popover" role="dialog" aria-label={t('toolbar.settings')} aria-hidden={clearVisible || undefined}
        tabIndex={-1} data-dsv-settings-popover="" ref={settingsPopRef}
        style={settingsMaxH !== null ? { maxHeight: settingsMaxH.height+'px',height: Math.min(572,settingsMaxH.height)+'px',bottom:settingsMaxH.bottom } : undefined}>
        <div className="dsv-settings-head">
          <h2 className="dsv-pop-title">{t('settingsA.sessionTitle')}</h2>
          <span className="dsv-header-scope" data-dsv-scope-description=""
            data-dsv-setting-source={data.preferenceScope?.overrideKeys.length===0?'summaryModel':undefined} data-source={data.preferenceScope?.overrideKeys.length===0?'profile':undefined}
            title={s('settings.scopeTitle')}>{data.preferenceScope ? data.preferenceScope.overrideKeys.length?t('nav.scopeChanged').replace('{n}',String(data.preferenceScope.overrideKeys.length)):t('nav.scopeInherited'):t('nav.scopeUnknown')}</span>
          <button type="button" className="dsv-settings-close" aria-label={t('settingsA.close')} data-dsv-settings-close="" onClick={closeSettings}><SettingsIcon name="close"/></button>
        </div>
        <SettingsNavigator key={sessionId} initialPage={initialSettingsPage} backOnEscape={settingsGroupBack}>
        <SummarySettings key={sessionId} scope="session" sessionId={sessionId} snapshot={data} busy={busy||prefReadonly} patch={(value,confirmed,prepared)=>patch(value,{confirmed,prepared})} prepareConfirmation={prepareSession} refresh={snap.refresh} t={t} participationSupported={supported} localPending={pendingLocal} pendingTarget={pendingTarget} readbackUnverified={readbackUnverified}
          overrideKeys={data.preferenceScope?.overrideKeys} inherit={(key,confirmed,prepared)=>restoreScope(key,confirmed,prepared)} resetOverrides={prepared=>restoreScope(undefined,true,prepared)}
          accessControls={<SettingsGroup name="permission" title={s('r12.permission')} value={p.factsOnly?(s('r12.sessionFacts')):p.firstRunNoticeAck?(s('r12.profileGranted')):(s('r12.notGranted'))}><section aria-label={t("gate.title")} className="dsv-settings-permission" data-dsv-gate-help=""><strong>{p.firstRunNoticeAck?(s('r12.globalGranted')):(s('r12.noBeforeGrant'))}</strong><p>{p.summaryModel&&p.summaryModel.mode!=="follow"?s("gate.scopedBody"):t("gate.body")}</p><p>{t("settingsA.firstScope")}</p><div className="dsv-settings-actions">{!p.firstRunNoticeAck?<button type="button" className="dsv-btn is-primary" disabled={busy||prefReadonly} onClick={()=>void patch({firstRunNoticeAck:true})}>{t("settingsA.ackGlobal")}</button>:null}{!p.factsOnly?<button type="button" className="dsv-btn" disabled={busy||prefReadonly||data.preferenceScope?.lockedKeys?.includes("factsOnly")} onClick={()=>void patch({factsOnly:true})}>{t("gate.facts")}</button>:p.firstRunNoticeAck?<button type="button" className="dsv-btn" disabled={busy||prefReadonly||data.preferenceScope?.lockedKeys?.includes("factsOnly")} onClick={()=>void patch({factsOnly:false})}>{s('r12.allowSession')}</button>:<p>{s("settings.factsOnlyHelp")}</p>}</div></section></SettingsGroup>}
          generationExtras={<><button type="button" className="dsv-btn" data-r12-resummary="" disabled={busy||pendingLocal||!!controlView.manualHold||journey.summaryInFlight} aria-describedby={controlView.manualHold?'dsv-manual-hold':undefined} onClick={()=>setResummaryConfirm(resummaryKey)}>{journey.summaryInFlight?s('footer.summarizing'):t('resummary')}</button>{resummaryConfirm===resummaryKey&&!controlView.manualHold&&!pendingLocal?<div className="dsv-settings-confirm"><p>{s('r4.manualCost')}</p><button type="button" className="dsv-btn" disabled={busy||journey.summaryInFlight} onClick={()=>{setResummaryConfirm(undefined);void onReSummary()}}>{s('r4.confirmManual')}</button><button type="button" className="dsv-btn" onClick={()=>setResummaryConfirm(undefined)}>{s('r4.cancel')}</button></div>:null}{controlView.manualHold?<p className="dsv-settings-note" id="dsv-manual-hold">{aiControlText(controlView.manualHold,returnLang)}</p>:null}</>}
          usageExtras={<>
            {!data.usageReport?<><span className="dsv-pop-scope">{s('usage.scopeSession')}</span><div className="dsv-pop-muted">{usage.callCount===0&&usage.failedCount===0?t('usage.none'):<>{s('usage.legacySummary',{calls:usage.callCount,failed:usage.failedCount>0?s('usage.legacyFailed',{n:usage.failedCount}):'',source:usage.tokenSource==='actual'?s('usage.sourceActual'):s('usage.approx'),total:totalTokens,input:usage.inputTokens,output:usage.outputTokens})}</>}</div></>:null}
            <div className="dsv-settings-note">{t('cache.hit')}{s('punct.colon')}{usage.cacheHitCount}</div>
          </>}
          advancedExtras={<>
          <div className="dsv-settings-note">{s('cache.globalPolicy')}<strong>{t('cache.'+p.cacheRetention)}</strong>{s('cache.notOverride')}</div>
          {data.preferenceScope?.legacyCachePreserved?<p className="dsv-settings-note" data-dsv-legacy-cache-preserved="">{t('settingsB.legacyPreserved')}</p>:null}
          <details className="dsv-inline-details" data-dsv-cache-governance=""><summary>{s('cache.changeSeparately')}</summary>
            <p className="dsv-settings-note">{s('cache.scopeNote')}</p>
            <div className="dsv-radio" role="group" aria-label={t('cache.strategy')}>{(['follow_session','ttl_count','memory_only'] as const).map(mode=><button key={mode} className={(cacheDraft??p.cacheRetention)===mode?'is-on':''} type="button" aria-pressed={(cacheDraft??p.cacheRetention)===mode} disabled={busy} onClick={()=>setCacheDraft(mode)}>{t('cache.'+mode)}</button>)}</div>
            {cacheDraft&&cacheDraft!==p.cacheRetention?<div className="dsv-settings-confirm"><div>{s('cache.confirmChange',{mode:t('cache.'+cacheDraft)})}</div><div className="dsv-settings-actions"><button type="button" className="dsv-btn" disabled={busy||prefReadonly} onClick={()=>void changeCachePolicy()}>{s('cache.confirmChangeButton')}</button><button className="dsv-btn is-quiet" type="button" onClick={()=>setCacheDraft(null)}>{s('cache.cancel')}</button></div></div>:null}
          </details>
          <details className="dsv-inline-details"><summary>{t('thresholds.title')}</summary><div className="dsv-settings-note">{t('thresholds.body')}</div></details>
          <button type="button" className="dsv-btn" data-dsv-settings-action="diagnostics" disabled={busy} onClick={()=>void onDiagnostics()}>{t('diagnostics')}</button>
          <section aria-label={s('build.heading')} className="dsv-build-check" data-dsv-build-check="">
            <strong>{s('build.heading')}</strong>
            <p>{s('build.client')}: <code>{BUILD_ID}</code></p>
            <p>{s('build.host')}: <code>{reportedBuild??s('build.unknown')}</code></p>
            <p role="status" data-dsv-build-match={reportedBuild?(reportedBuild===BUILD_ID?'match':'mismatch'):'unknown'}>{s(!reportedBuild?'build.unconfirmed':reportedBuild===BUILD_ID?'build.same':'build.different')}</p>
          </section>
          <div className="dsv-pop-danger">
            <div className="dsv-pop-line"><span className="dsv-strong dsv-danger-label">{s('cache.clearTitle')}</span></div>
            <button type="button" className="dsv-btn" data-dsv-settings-action="clear-session" disabled={busy} onClick={e=>openClear('session',e.currentTarget)}>{t('clear.session')}</button>
            <button type="button" className="dsv-btn is-danger" data-dsv-settings-action="clear-all" disabled={busy} onClick={e=>openClear('all',e.currentTarget)}>{t('clear.all')}</button>
          </div>
          {journey.summaryError?<div className="dsv-settings-note">{s('settings.recentError',{message:hostText(journey.summaryError)})}{usage.lastError&&usage.lastError!==journey.summaryError?s('punct.parens',{text:hostText(usage.lastError)}):''}</div>:null}
          </>}/>
        </SettingsNavigator>
      </section> : null}
      <div className="dsv-footer" ref={footerRef}>
        <div className="dsv-footer-row dsv-footer-secondary dsv-task-toolbar" aria-label={s('r12.actions')}>
          <button type="button" className="dsv-btn is-quiet is-subtle" title={t('copyJourney')} aria-label={t('copyJourney')} onClick={()=>void onCopyJourney()}>{returnLang==='en'?'Copy':t('copyJourney')}</button>
          <InterpretationControls key={sessionId} lang={returnLang} busy={busy} obscured={settingsOpen||clearVisible||!!overlay||!!visibleEvidenceTarget}
            readingLabel={stoppedSummary?aiControlText('route',returnLang):!supported||pendingLocal?policyLabel??s('thinking.unconfirmed'):
              controlView.status==='closed'||controlView.status==='paused'?'AI '+aiControlText(controlView.status,returnLang):participationLabel(p.aiParticipation,returnLang)+' · '+s(`f5.${p.generationLength??'balanced'}`)}
            view={controlView} onRead={snap.refresh} policyLabel={stoppedSummary?aiControlText('route',returnLang):policyLabel} preferencePanel={<ReadingAIPreferences preferences={p} lang={returnLang} supported={supported} busy={busy||prefReadonly} view={tab} locked={data.preferenceScope?.lockedKeys} overrides={data.preferenceScope?.overrideKeys} inherit={(key,confirmed,prepared)=>void restoreScope(key,confirmed,prepared)} onChange={(value,confirmed,prepared)=>void patch(value,{confirmed,prepared})} prepare={prepareSession} budget={budgetText} route={data.modelStatus?.provider&&data.modelStatus?.model?data.modelStatus.provider+' / '+data.modelStatus.model:data.modelStatus?.model} localPending={pendingLocal} pendingTarget={pendingTarget} readbackUnverified={readbackUnverified} decision={policyDecision} canRememberRoute={data.canRememberRoute} requiresRouteConfirmation={auditReason==='full-route-confirmation-required'}/>}
            onWrite={(field,value)=>savePreference({[field]:value})}
            onSettings={(page,entry)=>{settingsEntry.current=entry;setInitialSettingsPage(page==='index'?undefined:page);restoreSettingsOwner.current=null;setSettingsMaxH(sizeSettings());setSettingsOpen(true)}}/>
          <span className="dsv-spacer" />
          {tab === 'live' && liveHistoryOpen && !following ? <button type="button" className="dsv-btn is-ghost dsv-back-bottom" title={backBottomLabel} aria-label={backBottomLabel} onClick={backToBottom}><span className="dsv-history-label-long">{backBottomLabel}</span><span className="dsv-history-label-short" aria-hidden="true" data-short={unseen>0?'↓ '+unseen:'↓'}/></button> : null}
          <button type="button" ref={settingsToggleRef} data-dsv-settings-toggle="" className={`dsv-btn is-ghost dsv-settings-toggle ${settingsOpen ? 'is-on' : ''}`} aria-expanded={settingsOpen} aria-haspopup="dialog" onClick={toggleSettings} title={t('settings')} aria-label={t('settings')}><span className="dsv-settings-word">{t('settings')}</span><span className="dsv-settings-symbol" aria-hidden="true">⚙</span> <span className="dsv-settings-caret" aria-hidden="true">{settingsOpen ? '▴' : '▾'}</span></button>
        </div>
      </div>
      {toast ? <div className="dsv-toast" role="status">{toast}</div> : null}
    </div>
    {visibleEvidenceTarget ? <EvidenceDrawer key={visibleEvidenceTarget.openEpoch} ownerLease={visibleEvidenceTarget.ownerLease} noticeSnapshot={data} commandGrant={commandSurface==='drawer'?commandGrant:undefined} commandScope={visibleEvidenceTarget.commandScope} sessionId={sessionId} unitId={visibleEvidenceTarget.unitId} mode="drawer" t={t} factsOnly={displayFactsOnly||drawerModelHold||r4CopyFactsGuard(data,Math.max(now,data.serverNow))}
      focusToolCallId={visibleEvidenceTarget.toolCallId} focusRole={visibleEvidenceTarget.evidenceRole} focusCoordinationNoticeSeq={visibleEvidenceTarget.coordinationNoticeSeq}
      evidenceToolCallIds={visibleEvidenceTarget.evidenceToolCallIds}
      onClose={() => setEvidenceTarget(null)} /> : null}
    {overlay ? <FishboneOverlay evidenceOwnerVisible={active&&!laneActive} commandGrant={commandSurface==='panorama'?commandGrant:undefined} pathLevel={pathLevel} onPathLevelChange={setPathLevel} turnScope={fishScope} onTurnScopeChange={setFishScope} pathRef={overlay.pathRef} snapshot={displaySnapshot} t={t} initialSelectedId={overlay.selectedId ?? null}
      filter={fishFilter} onFilterChange={setFishFilter}
      selectedId={fishSelected} onSelect={setFishSelected}
      onClose={() => {const wasBrief=!!overlay.pathRef;setOverlay(null);if(wasBrief){const trigger=briefPathTrigger.current;briefPathTrigger.current=null;requestAnimationFrame(()=>{if(trigger?.isConnected)trigger.focus({preventScroll:true})})}else setFishReturnNonce(n=>n+1)}}
      onLevelChange={(lv) => void patch({ fishboneSummaryLevel: lv })} /> : null}
    {clearVisible ? <div className="dsv-clear-backdrop" data-dsv-clear-backdrop="" data-phase={clearDialog.phase}>
      <div className="dsv-clear-dialog" role="dialog" aria-modal="true" aria-labelledby="dsv-clear-title" aria-describedby="dsv-clear-desc" data-phase={clearDialog.phase} data-dsv-clear-dialog="" data-scope={clearDialog.scope} data-notice={clearDialog.notice ?? undefined} data-reconfirm={clearDialog.reconfirm ? 'true' : 'false'} data-preview-source={clearDialog.previewSource ?? undefined} data-preview-refresh-count={clearDialog.previewRefreshCount} ref={clearDialogElRef} onKeyDown={onClearDialogKeyDown}>
        <div className="dsv-clear-head">
          <div className="dsv-clear-title" id="dsv-clear-title">{clearTitle}</div>
          <button type="button" className="dsv-btn dsv-iconbtn dsv-clear-close" data-dsv-clear-action="close" aria-label={t('clear.close')} title={t('clear.close')} disabled={clearBusy || undefined} onClick={() => dismissClear()}>×</button>
        </div>
        <div className="dsv-clear-body" id="dsv-clear-desc">
          {clearDialog.phase === 'done' && clearDialog.result ? <>
            <div className="dsv-clear-result" data-dsv-clear="result" role="status">
              <div className="dsv-clear-result-title">{t('clear.result.title')}</div>
              <div className="dsv-clear-result-text">{clearResultText}</div>
              {clearResultDetailText ? <div className="dsv-clear-result-detail">{clearResultDetailText}</div> : null}
              <div className="dsv-clear-result-scope">{t('clear.scope.label')}：{clearScopeLabel}</div>
            </div>
          </> : <>
            <div className="dsv-clear-scope-row" data-dsv-clear="scope">
              <div className="dsv-clear-scope-line"><span className="dsv-clear-scope-label">{t('clear.scope.label')}</span><span className="dsv-clear-scope-value">{clearScopeLabel}</span></div>
              <div className="dsv-clear-scope-detail">{clearDialog.scope === 'all' ? t('clear.scope.allDetail') : t('clear.scope.sessionDetail')}</div>
            </div>
            {clearNoticeText ? <div className={`dsv-clear-notice is-${clearDialog.notice ?? 'info'}`} data-dsv-clear="notice" data-notice={clearDialog.notice ?? undefined} role="status">{clearNoticeText}</div> : null}
            {clearDialog.phase === 'loading' ? <div className="dsv-clear-loading" data-dsv-clear="loading" role="status">
              <span className="dsv-spinner" aria-hidden="true" />{t('clear.preview.loading')}
            </div> : null}
            {clearDialog.phase === 'error' ? <div className="dsv-clear-error" data-dsv-clear="error" role="alert">{clearPreviewError}</div> : null}
            {clearDialog.phase === 'ready' && clearPreview ? <>
              <div className="dsv-clear-counts" data-dsv-clear="affected">
                <div className="dsv-clear-affected">{formatClearMessage(t('clear.affected'), { n: clearPreviewAffectedCount })}</div>
                <div className="dsv-clear-breakdown">{formatClearMessage(t('clear.breakdown'), { runtime: clearRuntimeCount, stored: clearStoredCount })}</div>
              </div>
              {clearPreview.empty === true ? <div className="dsv-clear-empty" data-dsv-clear="empty">{t('clear.empty')}</div> : null}
            </> : null}
            <div className="dsv-clear-delete" data-dsv-clear="delete">
              <div className="dsv-clear-section-label">{t('clear.willDelete.title')}</div>
              {clearUseServerNote
                ? <div className="dsv-clear-delete-server" data-dsv-clear="server-note">{clearServerNote}</div>
                : <div className="dsv-clear-delete-text" data-dsv-clear="local-note">{t('clear.willDelete')}</div>}
            </div>
            {clearShowCost && clearPreview ? <div className={`dsv-clear-cost ${clearPreview.mayResumeCost ? 'is-warn' : ''}`} data-dsv-clear="cost">
              {clearPreview.mayResumeCost ? t('clear.cost.maybe') : t('clear.cost.none')}
            </div> : null}
            <div className="dsv-clear-irreversible" data-dsv-clear="irreversible">{t('clear.irreversible')}</div>
            {clearConfirmErrorText ? <div className="dsv-clear-error" data-dsv-clear="error" role="alert">{clearConfirmErrorText}</div> : null}
          </>}
        </div>
        <div className="dsv-clear-actions">
          {clearDialog.phase === 'done' ? <button type="button" className="dsv-btn is-primary dsv-clear-done" data-dsv-clear-action="done" ref={clearDoneRef} onClick={() => dismissClear()}>{t('clear.done')}</button> : <>
            {clearDialog.phase === 'error' ? <button type="button" className="dsv-btn dsv-clear-retry" data-dsv-clear-action="retry" ref={clearRetryRef} onClick={() => retryClearPreview()}>{t('clear.preview.retry')}</button> : null}
            <button type="button" className="dsv-btn dsv-clear-cancel" data-dsv-clear-action="cancel" ref={clearCancelRef} disabled={clearBusy || undefined} onClick={() => dismissClear()}>{t('clear.cancel')}</button>
            <button type="button" className="dsv-btn is-danger dsv-clear-confirm" data-dsv-clear-action="confirm" data-scope={clearDialog.scope} data-reconfirm={clearDialog.reconfirm ? 'true' : 'false'} disabled={clearBusy || clearConfirmDisabled || undefined} aria-busy={clearBusy || undefined} onClick={() => void onConfirmClear()}>{clearBusy ? t('clear.busy') : clearConfirmLabel}</button>
          </>}
        </div>
      </div>
    </div> : null}
    </div>
  </div>
}
