import {displayLevels} from '../../core/displayLevels.ts'
import * as React from 'react'
import type { PluginPreferences, SnapshotResponse, SummaryModelSelection, SummaryModelCatalog, SessionPreferencePatch } from '../../core/types.ts'
import { listSummaryModels, checkSummaryModel, trialSummaryModel, setOutputBudget, resumeSummaryRoute, type TrialModelStatus, type TrialMode, type PreparedPreferenceConfirmation } from '../api.ts'
import {accessDecision,hostReportWithoutScope} from './taskDecisions.ts'
import { copyText } from '../runtime.ts'
import { SettingsGroup, SettingsIcon, SettingsNotice, SettingsSafetyLink, useSettingsNavigation } from './SettingsGroup.tsx'
import { UsageDetails } from './UsageDetails.tsx'
import {ReadingAIPreferences,participationLabel,supportsParticipation,ConfirmationReceipt} from './ReadingAIPreferences.tsx'
import type { T } from './parts.tsx'
import { settingsLang, settingsText, summaryModelLabel, localizeHostMessage, type SettingsStringKey } from './settingsStrings.ts'
import {
  SUMMARY_MODES, SUMMARY_MODE_LABEL_KEYS, SUMMARY_MODE_DESC_KEYS, summaryModeOf, narrativeFromModelStatus,
  capabilityFromModelStatus, actualRouteOf, resolveCapability, describeNarrative, describeCapability,
  describeLastRun, selectionKey, capabilityTargetLabel, type SummaryMode, type SummaryModePatch,
  type NarrativeCapabilityView, type LocalCapabilityRecord,
} from '../summaryMode.ts'

const DEFAULT_MODEL: SummaryModelSelection = { mode: 'follow' }
const defaultLocal = (): SummaryModelSelection => ({ mode: 'local', protocol: 'ollama', baseUrl: 'http://127.0.0.1:11434', model: '' })
function errorText(e: unknown) { return e instanceof Error && e.message ? e.message : settingsText('error.generic') }
function isSelectionValid(s: SummaryModelSelection): boolean {
  if (s.mode === 'follow') return true
  if (s.mode === 'configured') return !!s.provider.trim() && !!s.model.trim()
  if (!s.model.trim() || !s.baseUrl.trim()) return false
  if (s.keepAliveMinutes !== undefined && (!Number.isSafeInteger(s.keepAliveMinutes) || s.keepAliveMinutes < 1 || s.keepAliveMinutes > 1440)) return false
  // Host validation is authoritative; do not send a non-loopback destination even to a probe.
  try {
    const u = new URL(s.baseUrl)
    return (u.protocol === 'http:' || u.protocol === 'https:') && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)
      && !u.username && !u.password && !u.search && !u.hash
  } catch { return false }
}
type ScopedPreferenceKey='semanticAudit'|'aiParticipation'|'summaryModel'|'summaryMode'|'generationLength'|'childSummaryMode'|'refreshIntervalSec'|'liveSummaryLevel'|'fishboneSummaryLevel'|'paused'|'factsOnly'
type SettingsSnapshot=Pick<SnapshotResponse,'preferences'>&Partial<Pick<SnapshotResponse,'modelStatus'|'usageReport'|'budgetAdmission'|'routePauses'|'routePause'|'preferenceScope'|'hostCapabilityWarning'|'canRememberRoute'|'participationDecision'>>
export function SummarySettings({ scope='session',sessionId,snapshot,busy,patch,refresh,t,usageExtras,advancedExtras,generationExtras,accessControls,overrideKeys,inherit,resetOverrides,profilePersisted,participationSupported,localPending=false,pendingTarget,readbackUnverified=false,prepareConfirmation }: {
  scope?:'session'|'profile'; profilePersisted?:PluginPreferences; sessionId:string; snapshot:SettingsSnapshot; busy:boolean
  participationSupported?:boolean;localPending?:boolean;pendingTarget?:PluginPreferences['aiParticipation'];readbackUnverified?:boolean;overrideKeys?:readonly string[]; inherit?:(key:ScopedPreferenceKey,confirmed?:boolean,prepared?:PreparedPreferenceConfirmation)=>Promise<void>; resetOverrides?:(prepared?:PreparedPreferenceConfirmation)=>Promise<void>
  patch: (p: Partial<PluginPreferences>,confirmed?:boolean,prepared?:PreparedPreferenceConfirmation) => Promise<void>
  prepareConfirmation?:(patch?:SessionPreferencePatch,reset?:boolean,reportUnknownRoute?:()=>void)=>Promise<PreparedPreferenceConfirmation|undefined>
  refresh: () => void
  t: T; usageExtras?: React.ReactNode; advancedExtras?:React.ReactNode; generationExtras?:React.ReactNode;accessControls?:React.ReactNode
}) {
  const nav=useSettingsNavigation()
  const isProfile=scope==='profile'
  const lang=settingsLang()
  const s=(key:SettingsStringKey,vars?:Record<string,string|number>)=>settingsText(key,vars)
  const host=(message:string|undefined|null)=>message?localizeHostMessage(message,lang):''
  const p = snapshot.preferences
  const supported=participationSupported??supportsParticipation(snapshot)
  const localPolicy=p.aiParticipation==='local-only'||localPending
  const sessionProbeBlocked=!isProfile&&(localPolicy||p.factsOnly||p.paused||!p.firstRunNoticeAck)
  const [resetConfirm,setResetConfirm]=React.useState(false)
  const [inheritModelConfirm,setInheritModelConfirm]=React.useState<PreparedPreferenceConfirmation>()
  const [routePrepared,setRoutePrepared]=React.useState<PreparedPreferenceConfirmation>()
  const [pinPrepared,setPinPrepared]=React.useState<PreparedPreferenceConfirmation>()
  const [resetPrepared,setResetPrepared]=React.useState<PreparedPreferenceConfirmation>()
  const [picked,setPicked]=React.useState(false)
  const overridden=(key:ScopedPreferenceKey)=>!!overrideKeys?.includes(key)
  const origin=(key:ScopedPreferenceKey)=>isProfile?'profile':overrideKeys?overridden(key)?'session':'profile':'unknown'
  const originLabel=(key:ScopedPreferenceKey)=>isProfile?s('origin.globalDefault'):origin(key)==='profile'?s('origin.inherited'):origin(key)==='session'?s('origin.session'):s('origin.unverified')
  const originMark=(key:ScopedPreferenceKey)=><span className="dsv-settings-source" data-dsv-setting-source={key} data-source={origin(key)}>{originLabel(key)}</span>
  const [scopeKey,setScopeKey]=React.useState<ScopedPreferenceKey>("summaryModel")
  // Ownership and persistence are different: a profile value can still be an unsaved draft.
  const fieldSource=(key:ScopedPreferenceKey)=>{
    const differs=isProfile&&!!profilePersisted&&(key==='summaryModel'?modelDraft:p[key]!==profilePersisted[key])
    return <small className="dsv-setting-origin" data-r121-origin={key} data-origin={origin(key)} data-draft={differs?'true':undefined}>{originLabel(key)}{differs?' · '+s('r121.unsaved'):''}</small>
  }
  const locked=(key:ScopedPreferenceKey)=>!isProfile&&(snapshot.preferenceScope?.lockedKeys as readonly string[]|undefined)?.includes(key)===true
  const levels=displayLevels
  const levelTitle=(level:typeof levels[number])=>s(({extreme:'r121.compact',high:'r121.concise',medium:'r121.standard',low:'r121.detailed'} as const)[level])
  const saved = p.summaryModel ?? DEFAULT_MODEL
  // The profile editor stages edits until its outer Save action. Its draft
  // is a selection, never evidence of what this profile has persisted.
  const persistedModel=isProfile&&profilePersisted?(profilePersisted.summaryModel??DEFAULT_MODEL):saved
  const savedKey = JSON.stringify(saved)
  const [draft, setDraft] = React.useState<SummaryModelSelection>(saved)
  const [catalog, setCatalog] = React.useState<SummaryModelCatalog | null>(null)
  const [query,setQuery]=React.useState('')
  const [providerFilter,setProviderFilter]=React.useState('')
  const [shown,setShown]=React.useState(15)
  React.useEffect(()=>setShown(15),[query,providerFilter,catalog])
  const [listError,setListError]=React.useState('')
  const modelSourceField=React.useRef<HTMLSelectElement|null>(null)
  const savedSummary=React.useRef<HTMLElement|null>(null)
  const applyFocus=React.useRef<{key:string;session:string;button:HTMLButtonElement}|null>(null)
  const search=React.useRef<HTMLInputElement|null>(null)
  const importCta=React.useRef<HTMLButtonElement|null>(null)
  const focusSearch=React.useRef(false)
  const [checks, setChecks] = React.useState<Partial<Record<'check'|'protocol'|'quality'|'capability', TrialModelStatus>>>({})
  const [sample, setSample] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [trialConfirm, setTrialConfirm] = React.useState<'protocol'|'quality'|'capability'|null>(null)
  const [trialAction, setTrialAction] = React.useState<TrialMode|'check'|'list'|'budget'|'resume'|null>(null)
  const [capabilityLocal, setCapabilityLocal] = React.useState<LocalCapabilityRecord | null>(null)
  const [capabilityError, setCapabilityError] = React.useState('')
  const [resumeConfirm, setResumeConfirm] = React.useState<'summary'|'child-selection'|'self-check'|null>(null)
  const [notice, setNotice] = React.useState('')
  const [budget, setBudget] = React.useState(String(snapshot.usageReport?.budget.outputLimit ?? ''))
  const requestRef = React.useRef<AbortController | null>(null)
  const genRef = React.useRef(0)
  // A closing animation must not extend a user's authorization for an
  // in-flight capability run. Abort at gesture time, not 120 ms later.
  React.useLayoutEffect(()=>{
    const owner=savedSummary.current?.closest('[data-dsv-settings-popover]')
    if(!owner)return
    const cancel=()=>{if(requestRef.current){genRef.current++;requestRef.current.abort();requestRef.current=null;setLoading(false);setTrialAction(null)}setTrialConfirm(null)}
    owner.addEventListener('dsv:settings-closing',cancel)
    return ()=>owner.removeEventListener('dsv:settings-closing',cancel)
  },[])
  const invalidate = React.useCallback(() => {
    genRef.current++
    requestRef.current?.abort()
    requestRef.current = null
    setLoading(false); setTrialAction(null)
    setCatalog(null); setListError(''); setChecks({}); setSample(null); setTrialConfirm(null); setResumeConfirm(null); setNotice('')
    setCapabilityError('')
  }, [])
  React.useEffect(() => {
    invalidate(); setPicked(false); setDraft(saved); setQuery(''); setProviderFilter(''); setResetConfirm(false);setRoutePrepared(undefined);setInheritModelConfirm(undefined);setPinPrepared(undefined);setResetPrepared(undefined)
  }, [sessionId, savedKey, invalidate])
  // Capability evidence from a manual trial belongs to the conversation it was
  // run in; switching conversations drops it. Changing the model draft keeps it
  // only to show "retest needed" (never as a live recommendation).
  React.useEffect(() => { setCapabilityLocal(null) }, [sessionId])
  React.useEffect(() => () => { genRef.current++; requestRef.current?.abort() }, [])
  React.useEffect(() => setBudget(String(snapshot.usageReport?.budget.outputLimit ?? '')), [sessionId, snapshot.usageReport?.budget.outputLimit])
  React.useEffect(()=>{
    const pending=applyFocus.current
    if(!pending||pending.key!==savedKey||pending.session!==sessionId||busy||(!isProfile&&!overridden('summaryModel')))return
    applyFocus.current=null
    if(typeof document!=='undefined' && (document.activeElement===document.body||document.activeElement===pending.button)){
      (modelSourceField.current??savedSummary.current)?.focus({preventScroll:true})
    }
  },[savedKey,sessionId,busy,isProfile,overrideKeys])
  const changeDraft = (next: SummaryModelSelection, keepCatalog = false) => {
    applyFocus.current=null
    setRoutePrepared(undefined)
    const oldCatalog = catalog
    invalidate(); setDraft(next)
    if (keepCatalog) setCatalog(oldCatalog)
  }
  // Directory/discovery is scoped to this editor. Searching or filtering never sends a request.
  const importCatalog=(fromPrimary:boolean)=>{
    // An existing configured selection remains selected when reading all available models. Nothing is saved here.
    const next:SummaryModelSelection=draft.mode==='configured'?draft:{mode:'configured',provider:'',model:''}
    focusSearch.current=fromPrimary
    changeDraft(next); setQuery(''); setProviderFilter('')
    void run('list',undefined,{mode:'configured',provider:'',model:''})
  }
  const changeMode = (mode: SummaryModelSelection['mode']) => {
    if (mode === draft.mode) return
    if(mode==='configured'){importCatalog(false);return}
    changeDraft(mode === 'follow' ? DEFAULT_MODEL : defaultLocal())
    setQuery('');setProviderFilter('')
  }
  React.useEffect(()=>{
    if(focusSearch.current && search.current && document.activeElement===importCta.current){
      search.current.focus({preventScroll:true});focusSearch.current=false
    }
  },[draft.mode,catalog,loading])
  const providerNames=new Map((catalog?.providerDetails??[]).map(p=>[p.id,p.label]))
  const terms=query.trim().normalize('NFKC').toLocaleLowerCase().split(/\s+/u).filter(Boolean)
  const matches=(catalog?.models??[]).filter(item=>{
    const words=[item.provider,item.model,item.label,item.auxiliary?s('catalog.auxiliary'):'',providerNames.get(item.provider)??''].join(' ').normalize('NFKC').toLocaleLowerCase()
    return (!providerFilter||item.provider===providerFilter)&&terms.every(v=>words.includes(v))
  })
  const valid = isSelectionValid(draft)
  const dirty = JSON.stringify(draft) !== savedKey
  const mayApply=dirty||(!isProfile&&picked&&!overridden('summaryModel'))
  const canList = draft.mode !== 'local' || isSelectionValid({ ...draft, model: draft.model || '_catalog_' })
  const run = async (what: 'list' | 'check' | 'protocol' | 'quality' | 'capability' | 'budget' | 'resume', resumeProtocol?: 'summary'|'child-selection'|'self-check',listSelection?:SummaryModelSelection) => {
    if(sessionProbeBlocked&&what!=='budget'){setNotice(s('r4.restrictedProbe'));return}
    if(isProfile && what!=='list'){setNotice(s('notice.sessionUsageInProfile'));return}
    const id = ++genRef.current
    requestRef.current?.abort()
    const controller = new AbortController()
    requestRef.current = controller
    setLoading(true); setTrialAction(what); setNotice(''); setTrialConfirm(null); setResumeConfirm(null)
    if (what === 'protocol' || what === 'quality' || what === 'capability') setSample(null)
    if (what === 'capability') setCapabilityError('')
    try {
      if (what === 'list') {
        setListError(''); const result = await listSummaryModels(isProfile?undefined:sessionId, listSelection ?? draft, controller.signal)
        if (genRef.current === id) { setCatalog(result) }
      } else if (what === 'check' || what === 'protocol' || what === 'quality' || what === 'capability') {
        const result = await (what === 'check'
          ? checkSummaryModel(sessionId, draft, controller.signal)
          : trialSummaryModel(sessionId, draft, controller.signal, what))
        if (genRef.current === id) {
          setChecks(previous => ({ ...previous, [what]: result }))
          if ('sample' in result && typeof result.sample === 'string') setSample(result.sample)
          if (what === 'capability') {
            const trialResult = result as TrialModelStatus
            const capability = trialResult.capability ?? trialResult.narrative?.capability
            if (capability) {
              setCapabilityLocal({ capability, selection: draft, savedAtTest: selectionKey(saved), state: result.state, receivedAt: Date.now() })
            } else {
              setCapabilityError(s('capability.noDetail'))
            }
          }
          if (what !== 'check') refresh()
        }
      } else if (what === 'resume') {
        if (!resumeProtocol || dirty || !(snapshot.routePauses ?? (snapshot.routePause ? [snapshot.routePause] : [])).some(v=>v.protocol===resumeProtocol && v.paused && v.canResume)) throw new Error(s('resume.needConfirm'))
        const result = await resumeSummaryRoute(sessionId, saved, resumeProtocol, controller.signal)
        if (genRef.current === id) { setNotice(result.ok ? s('resume.restored') : s('resume.notRestored')); refresh() }
      } else {
        const limit = budget.trim() === '' ? null : Number(budget)
        if (limit !== null && (!Number.isSafeInteger(limit) || limit <= 0)) throw new Error(s('budget.invalid'))
        const result = await setOutputBudget(sessionId, limit, controller.signal)
        if (!result.ok) throw new Error(s('budget.notSaved'))
        if (genRef.current === id) { setNotice(s('budget.saved')); refresh() }
      }
    } catch(e) {
      if (genRef.current === id && !controller.signal.aborted) {
        const message = errorText(e)
        // The capability panel owns its readable error state (with no-retry help);
        // keep the shared notice for the other actions only to avoid duplicate alerts.
        if(what==='list') setListError(message)
        else if(what==='capability') setCapabilityError(message)
        else setNotice(message)
      }
    } finally {
      if (genRef.current === id) { setLoading(false); setTrialAction(null); requestRef.current = null }
    }
  }
  const actual = snapshot.modelStatus
  const availability = !actual ? s('availability.unverified') : actual.state==='protocol-pass' ? s('availability.protocolPass')
    : actual.state==='quality-pass' ? s('availability.qualityPass')
    : actual.state==='quality-required' ? s('availability.qualityRequired')
    : actual.state==='quality-failed' ? s('availability.qualityFailed')
    : actual.state==='protocol-failed' ? s('availability.protocolFailed')
    : actual.ok ? s('availability.connectionOk') : s('availability.unavailable')
  const guard = snapshot.usageReport?.budget
  const pausedRoutes = (snapshot.routePauses ?? (snapshot.routePause ? [snapshot.routePause] : [])).filter(v=>v.paused)
 const qualityNotice = (snapshot.routePauses ?? (snapshot.routePause ? [snapshot.routePause] : [])).find(v=>v.protocol==='summary'&&!v.paused&&v.consecutive>=2)
  const reason = guard?.reason === 'storage-unavailable' ? s('budget.reasonStorage')
    : guard?.stopped ? s(guard.reason==='output-limit'?'budget.atOutputLimit':guard.reason==='unknown-request-limit'?'budget.atUnknownLimit':guard.reason==='interrupted-unsettled'?'budget.unsettled':'budget.reasonStopped') : snapshot.budgetAdmission?.state === 'no-room' || snapshot.budgetAdmission?.state === 'unknown-hard-cap' ? host(snapshot.budgetAdmission.message) : ''
  React.useEffect(()=>{if(localPolicy){genRef.current++;requestRef.current?.abort();requestRef.current=null;setSample(null);setChecks({});setCapabilityLocal(null);setTrialConfirm(null);setResumeConfirm(null);setLoading(false);setTrialAction(null)}},[localPolicy])
  const runBlocked = localPolicy || p.factsOnly || p.paused || !p.firstRunNoticeAck || guard?.stopped || !!reason
  const pending = snapshot.usageReport?.totals.pending ?? 0
  const routeNames = {'summary':s('route.summary'), 'child-selection':s('route.child-selection'), 'self-check':s('route.self-check')} as const
  const lengthText=({concise:s('length.concise'),balanced:s('length.balanced'),detailed:s('length.detailed')} as const)[p.generationLength??'balanced']
  const hold=localPolicy?(localPending?s('r4.pendingPolicy'):s('r4.localNoRequest')):p.factsOnly?s('gen.factsOnly'):!p.firstRunNoticeAck?s('gen.unconfirmed'):p.paused||pausedRoutes.some(v=>v.protocol==='summary')||guard?.stopped||reason?s('gen.paused'):''
  const generating=[hold,pending>0?s(pending===1?'gen.pendingOne':'gen.pending',{n:pending}):!hold?s('gen.none'):''].filter(Boolean).join(' · ')
  const shortAvailability=!actual?s('short.unverified'):actual.state==='protocol-pass'?s('short.protocolPass'):actual.state==='quality-pass'?s('short.qualityPass'):actual.state==='quality-required'?s('short.qualityRequired'):actual.state==='quality-failed'?s('short.qualityFailed'):actual.state==='protocol-failed'?s('short.protocolFailed'):actual.ok?s('short.connectionOk'):s('short.unverified')
  const providerOptions=Array.from(new Set([...(catalog?.providers??[]),...(catalog?.models??[]).map(m=>m.provider)]))
  const destination=actual?.destination
  const showDestination=destination&&destination!=='DSH:'+actual?.provider
  const savedOutlet=actual?.provider&&actual?.model?actual.provider+' / '+actual.model:actual?.model?actual.model:s('outlet.unverified')
  const selectedMode = summaryModeOf(p)
  const narrative = narrativeFromModelStatus(actual)
  const snapshotCapability = capabilityFromModelStatus(actual)
  const savedEvidence=resolveCapability({draft:saved,saved,actual:actualRouteOf(actual),snapshotCapability})
  const narration = describeNarrative({ preferenceMode:selectedMode,narrative,modelMessage:actual?.message,lang,currentCapability:savedEvidence?.capability??null,scopeLength:p.generationLength })
  const modeWord=narration.effective==='full'?s('mode.full'):narration.effective==='light'?s('mode.light'):s('mode.auto')
  // A preference is not a receipt from the running host. Older hosts may not
  // expose how the current request was actually handled.
  const briefMode=narration.source==='narrative'
    ? (narration.planScope?(s('r12.nextMethod')):(s('r12.hostReports')))+modeWord+(narration.autoReason==='auto-no-evidence'?(s('brief.untested')):'')
    :(s('brief.unknownMode'))
  const capabilityView = resolveCapability({ draft, saved, actual: actualRouteOf(actual), local: capabilityLocal, snapshotCapability })
  const capabilityDesc = capabilityView && !capabilityView.stale ? describeCapability(capabilityView.capability, lang, capabilityView.trialState) : null
  const reportedOnly=hostReportWithoutScope(narration,savedEvidence?.capability,p,!!savedEvidence?.stale)||narration.autoLightProof==='unverified'
  const routeCaution=s('r12.routeUnverified')
  const access=localPolicy?{code:'local-only',text:localPending?s('r4.pendingPolicy'):s('r4.localNoModel')}:accessDecision(p,!!reason||!!guard?.stopped||pausedRoutes.some(x=>x.protocol==='summary'),pending,lang)
  const lastRun = describeLastRun(narrative?.lastRun ?? null, lang)
  const capabilityBusy = loading && trialAction === 'capability'
  const pausedSummary = pausedRoutes.some(v => v.protocol === 'summary')
  const capabilityDisabled = !valid || busy || loading || runBlocked || (!dirty && pausedSummary)
  const changeSummaryMode = (next: SummaryMode) => {
    if (next === selectedMode || busy || loading) return
    void patch({ summaryMode: next } as SummaryModePatch)
  }
  const modelChoice=draft.mode==='local'?s('group.local'):draft.mode==='configured'?'DSH':s('group.follow')
  const modelDraft=dirty||(isProfile&&selectionKey(persistedModel)!==selectionKey(saved))
  const confirmRoute=(value:SummaryModelSelection,button:HTMLButtonElement,prepared?:PreparedPreferenceConfirmation)=>{if(prepared&&prepared.expiresAt<=Date.now()){setRoutePrepared(undefined);setNotice(s('r4.confirmationStale'));return}applyFocus.current={key:JSON.stringify(value),session:sessionId,button};setRoutePrepared(undefined);void patch({summaryModel:value},!!prepared,prepared)}
  const prepareRoute=async(value:SummaryModelSelection,button:HTMLButtonElement)=>{if(!isProfile&&supported&&p.aiParticipation==='full'){const prepared=await prepareConfirmation?.({summaryModel:value});if(prepared)setRoutePrepared(prepared);return}confirmRoute(value,button)}
  const applyCard=mayApply&&valid?<div data-dsv-model-draft="" className="dsv-settings-apply">
    <strong>{s('apply.pending',{model:summaryModelLabel(draft,lang)})}</strong>
    <div className="dsv-settings-note">{isProfile?s('apply.noteProfile'):s('apply.noteSession')}</div>{(p.aiParticipation==='full'||isProfile)?<p className="dsv-settings-note">{s('r4.routeCost')}</p>:null}
    <div className="dsv-settings-actions"><button type="button" className="dsv-btn is-primary" data-dsv-apply-model="" disabled={busy||loading} onClick={e=>void prepareRoute(draft,e.currentTarget)}>{isProfile?s('apply.confirmProfile'):s('apply.confirmSession')}</button>
      <button type="button" className="dsv-btn is-quiet" disabled={busy||loading} onClick={()=>{setPicked(false);changeDraft(saved)}}>{s('apply.undo')}</button></div>
    {routePrepared?<div className="dsv-settings-confirm" role="status" data-r4-route-confirm=""><ConfirmationReceipt prepared={routePrepared} lang={lang}/><button type="button" className="dsv-btn" data-r4-confirm-route="" disabled={busy||loading} onClick={e=>{const value=routePrepared.patch?.summaryModel;if(value&&JSON.stringify(value)===JSON.stringify(draft))confirmRoute(value,e.currentTarget,routePrepared);else{setRoutePrepared(undefined);setNotice(s('r4.confirmationStale'))}}}>{s('r4.confirm')}</button><button type="button" className="dsv-btn" onClick={()=>setRoutePrepared(undefined)}>{s('r4.cancel')}</button></div>:null}
    <details className="dsv-inline-details" data-dsv-apply-privacy=""><summary>{s('apply.privacy')}</summary><div className="dsv-settings-note">{s('apply.privacyBody')}</div></details>
  </div>:null
  return <div className="dsv-settings-main" data-dsv-ai-settings="" data-dsv-settings-main="" data-settings-scope={scope}>
    <section ref={savedSummary} tabIndex={-1} className="dsv-brief dsv-decision-summary" data-dsv-model-overview="" aria-label={t('settingsA.overview')}>
      {isProfile?<><div className="dsv-brief-line"><span>{s('r121.savedReceiver')}{s('punct.colon')}</span><strong data-dsv-saved-model="">{summaryModelLabel(persistedModel,lang)}</strong></div><div className="dsv-brief-secondary">{s('overview.profileNote')}</div></>:<>
        <div className="dsv-decision-title" data-r12-access-decision={access.code}>{access.text}</div>
        <div className="dsv-brief-line" data-dsv-actual-model=""><span>{s('overview.receiverPrefix')}</span><strong>{savedOutlet}{showDestination?' · '+destination:''}</strong></div>
        <details className="dsv-inline-details" open={reportedOnly||undefined}>
         <summary>{lang==='en'?'How summaries are processed':'查看模型处理方式'}</summary>
         <div className="dsv-brief-secondary" data-dsv-actual-facts="" data-dsv-narrative-source={narration.source}>
          <span data-dsv-effective-mode={narration.effective} data-dsv-effective-source={narration.source} data-dsv-auto-reason={narration.autoReason??''} data-dsv-level={narration.level??''}><b data-dsv-effective-mode-text="" data-r12-route-proof={reportedOnly?"reported-not-attested":"not-in-conflict"}>{reportedOnly?(s('r12.routeShort')):briefMode}</b></span>
          {pending>0&&access.code!=='active'?<span> · {generating}</span>:null}
        </div>
        </details>
        {(['factsOnly','paused'] as const).map(key=>locked(key)?<small key={key} className="dsv-settings-locked" data-r121-profile-lock={key}>{s(key==='factsOnly'?'r121.sessionLockFacts':'r121.sessionLockPause')}</small>:null)}
      </>}
    </section>
    {!isProfile&&reportedOnly?<p className="dsv-brief-warning" role="status" data-r12-route-caution="">{routeCaution}</p>:null}
    {!isProfile&&narration.degradedNote?<p className="dsv-brief-warning" data-dsv-degraded-note="" role="status">{narration.degradedNote}</p>:null}
    {!isProfile&&(reason||pausedRoutes.length>0||guard?.near)?<SettingsSafetyLink text={reason||(pausedRoutes.length?(s('brief.paused')):s('overview.near'))}/>:null}
    {!isProfile&&reason?<div className="dsv-settings-alert" role="alert" data-dsv-budget-stop="">{reason}</div>:null}
    {!isProfile&&actual?.state==='quality-required'?<div className="dsv-settings-note" role="status" data-dsv-quality-required="">{s('quality.requiredNote')}</div>:null}
    {!isProfile&&qualityNotice?<div className="dsv-settings-alert" role="status" aria-label={s('quality.warningAria')} data-summary-quality="" data-summary-recovery="" tabIndex={-1}>
      <strong>{s('quality.warningTitle')}</strong>
      <div>{s('quality.warningBody')}</div>
      <div className="dsv-settings-actions">{nav?<button type="button" className="dsv-source-action" data-dsv-quick-section="verification" onClick={e=>nav.open('verification',e.currentTarget)}>{s('brief.tests')}</button>:null}</div>
      <details className="dsv-inline-details"><summary>{s('quality.warningUsage')}</summary><p>{s('pause.usage',{measured:qualityNotice.measuredOutput,estimated:qualityNotice.estimatedOutput,unknown:qualityNotice.unknownOutputRequests})}</p></details>
    </div>:null}
    {!isProfile&&pausedRoutes.map(routePause=><div className="dsv-settings-alert" role="alert" aria-label={routePause.protocol==='summary'?s('brief.paused'):s('pause.heading',{route:routeNames[routePause.protocol]} )} key={routePause.protocol} data-dsv-route-pause="" data-summary-recovery={routePause.protocol==='summary'?'':undefined} tabIndex={-1}>
      {routePause.protocol==='summary'&&access.code==='paused'?null:<strong>{routePause.protocol==='summary'?s('brief.paused'):s('pause.heading',{route:routeNames[routePause.protocol]})}</strong>}
      <div>{routePause.reason==='storage-unavailable'?s('pause.storage'):routePause.reason==='cap-exceeded'?(s('r4.capExceeded')):routePause.controlCode?s('pause.control'):s(routePause.reason==='truncated'?'pause.truncated':'pause.rejected',{n:routePause.consecutive})}{s('punct.end')}</div>
      <div className="dsv-settings-actions">{!dirty&&routePause.canResume?(resumeConfirm===routePause.protocol?<><button type="button" className="dsv-btn" disabled={busy||loading} onClick={()=>void run('resume',routePause.protocol)}>{s('pause.confirmResume')}</button><button type="button" className="dsv-btn" onClick={()=>setResumeConfirm(null)}>{s('pause.cancel')}</button></>:<button type="button" className="dsv-btn" disabled={busy||loading} onClick={()=>setResumeConfirm(routePause.protocol)}>{s('pause.resume')}</button>):null}{nav?<button type="button" className="dsv-source-action" data-dsv-quick-section="verification" onClick={e=>nav.open('verification',e.currentTarget)}>{s('brief.tests')}</button>:null}</div>
      <details className="dsv-inline-details"><summary>{s('brief.usageBeforePause')}</summary><p>{s('pause.usage',{measured:routePause.measuredOutput,estimated:routePause.estimatedOutput,unknown:routePause.unknownOutputRequests})}</p></details>
    </div>)}
    {!isProfile&&guard&&(guard.near||guard.stopped)?<div className="dsv-brief-warning" role="status" data-dsv-budget-overview="">{s(guard.stopped?'usage.stopped':'overview.near')} · {s('overview.used',{spent:guard.spent.toLocaleString(),remaining:Math.max(0,(guard.outputLimit??0)-guard.spent).toLocaleString()})} {nav?<button type="button" className="dsv-source-action" data-dsv-quick-section="usage" onClick={e=>nav.open('usage',e.currentTarget)}>{s('brief.budget')}</button>:null}</div>:null}
    <h3 className="dsv-setting-tier" data-r12-setting-tier="everyday">{s('r12.everyday')}</h3>
    <SettingsGroup name="reading" title={s('r121.reading')} value={supported?participationLabel(p.aiParticipation,lang):s('r121.readingTag')}>
      {!isProfile&&nav&&!p.firstRunNoticeAck?<button type="button" className="dsv-source-action" onClick={()=>nav.open('permission')}>{lang==='en'?'AI is off · Review access':'AI 尚未授权 · 查看授权说明'}</button>:null}
      <p className="dsv-setting-intro">{s('r121.viewNote')}</p>
      <ReadingAIPreferences preferences={p} lang={lang} supported={supported} busy={busy||loading} scope={scope} bothDensities locked={snapshot.preferenceScope?.lockedKeys} overrides={overrideKeys} inherit={inherit} onChange={(value,confirmed,prepared)=>void patch(value,confirmed,prepared)} prepare={prepareConfirmation} localPending={localPending} pendingTarget={pendingTarget} readbackUnverified={readbackUnverified} draft={isProfile} canRememberRoute={snapshot.canRememberRoute} requiresRouteConfirmation={snapshot.participationDecision?.reason==='full-route-confirmation-required'} route={actual?.model} budget={guard?.outputLimit===null?(s('r4.noLimit')):guard?.outputLimit!==undefined?String(guard.outputLimit)+' token':undefined}/>
      {!supported&&(['liveSummaryLevel','fishboneSummaryLevel'] as const).map((k,i)=><label key={k} className="dsv-settings-field" data-r121-reading-field={k}>
        <span className="dsv-setting-field-head"><span>{s(i===0?'r121.live':'r121.path')}</span>{fieldSource(k)}</span>
        <select className="dsv-select" aria-label={s(i===0?'r121.live':'r121.path')} value={p[k]} disabled={busy||loading||locked(k)} onChange={e=>void patch({[k]:e.target.value as typeof levels[number]})}>
          {levels.map(lv=><option key={lv} value={lv}>{levelTitle(lv)}</option>)}
        </select></label>)}
      {!supported?<><label className="dsv-settings-field"><span className="dsv-setting-field-head"><span>{s('gen.lengthLabel')}</span>{fieldSource('generationLength')}</span><select className="dsv-select" aria-label={s('gen.lengthLabel')} value={p.generationLength??'balanced'} disabled={busy||loading} onChange={e=>void patch({generationLength:e.target.value as PluginPreferences['generationLength']})}>
        <option value="concise">{s('gen.lengthConcise')}</option><option value="balanced">{s('gen.lengthBalanced')}</option><option value="detailed">{s('gen.lengthDetailed')}</option></select></label>
      <p className="dsv-settings-note">{s('gen.lengthNote')}</p></>:null}
      <details className="dsv-inline-details dsv-processing" data-dsv-processing="">
       <summary>{lang==='en'?'Processing & refresh':'模型处理与刷新'} · {s(SUMMARY_MODE_LABEL_KEYS[selectedMode])} · {s('gen.seconds',{n:p.refreshIntervalSec})}</summary>
      <fieldset className="dsv-mode-group" data-dsv-summary-mode-group="">
        <legend>{s('mode.label')} {fieldSource('summaryMode')}</legend>
        <div className="dsv-mode-options">
          {SUMMARY_MODES.map(m=><label className="dsv-mode-option" key={m} data-dsv-summary-mode-option={m}>
            <input type="radio" aria-label={s(SUMMARY_MODE_LABEL_KEYS[m])} name={'dsv-summary-mode-'+scope} value={m} checked={selectedMode===m} disabled={busy||loading} data-dsv-summary-mode={m} aria-describedby={'dsv-summary-mode-note-'+scope} onChange={()=>changeSummaryMode(m)}/>
            <span className="dsv-mode-option-body">
              <span className="dsv-mode-option-title">{lang==='en'?({auto:'Auto',full:'Full',light:'Light'} as const)[m]:s(SUMMARY_MODE_LABEL_KEYS[m])}</span>
            </span>
          </label>)}
        </div>
        <p className="dsv-settings-note" id={'dsv-summary-mode-note-'+scope} data-dsv-summary-mode-note="">{s(SUMMARY_MODE_DESC_KEYS[selectedMode])}</p>
        <details className="dsv-inline-details" data-dsv-mode-info=""><summary>{s('brief.compare')}</summary>
          <dl>{SUMMARY_MODES.map(k=><div key={k}><dt>{s(SUMMARY_MODE_LABEL_KEYS[k])}</dt><dd>{s(SUMMARY_MODE_DESC_KEYS[k])}</dd></div>)}</dl>
          <p data-dsv-fact-boundary="">{s('mode.boundary')}</p><p>{s('mode.note')}</p>
        </details>
      </fieldset>
      <label className="dsv-settings-field"><span className="dsv-setting-field-head"><span>{s('gen.refreshLabel')}</span>{fieldSource('refreshIntervalSec')}</span><select aria-label={s('gen.refreshLabel')} className="dsv-select" value={p.refreshIntervalSec} disabled={busy||loading} onChange={e=>void patch({refreshIntervalSec:Number(e.target.value) as PluginPreferences['refreshIntervalSec']})}>
        {[10,20,30,60].map(n=><option key={n} value={n}>{s('gen.seconds',{n})}</option>)}</select></label>

      </details>
      {generationExtras}
    </SettingsGroup>
    {accessControls}
    <SettingsGroup name="model" title={t('settingsA.modelGroup')} value={modelDraft?s('r121.pendingDraft',{name:modelChoice}):modelChoice}>
      {isProfile?<p className="dsv-settings-note">{s('r4.globalMetadata')}</p>:sessionProbeBlocked?<p className="dsv-settings-note">{s('r4.sessionProbe')}</p>:null}
      <div className="dsv-setting-field-head dsv-setting-meta"><span>{s('r121.source')}</span>{fieldSource('summaryModel')}</div>
      <label className="dsv-settings-field">{s('field.summaryModel')}
        <select ref={modelSourceField} className="dsv-select" aria-label={s('field.summaryModel')} value={draft.mode} disabled={busy||loading} onChange={e=>changeMode(e.target.value as SummaryModelSelection['mode'])}>
          <option value="follow">{s('mode.follow')}</option><option value="configured">{s('mode.configured')}</option><option value="local">{s('mode.local')}</option>
        </select></label>
      {!isProfile?<p className="dsv-settings-note" data-dsv-saved-model="">{s('overview.receiverPrefix')}{savedOutlet}{showDestination?' · '+destination:''}</p>:null}
      <button type="button" ref={importCta} className="dsv-btn" data-dsv-import-dsh="" disabled={busy||loading||sessionProbeBlocked} onClick={()=>importCatalog(true)}><SettingsIcon name="import"/> {t('settingsA.import')}</button>

      {draft.mode==='configured'?<>
        <div className="dsv-settings-note">{s('note.configuredCatalog')}</div>
        <label className="dsv-settings-field dsv-model-search"><span>{t('settingsA.search')}</span><input ref={search} type="search" data-dsv-model-search="" aria-label={t('settingsA.search')} value={query} placeholder={t('settingsA.searchHint')} onChange={e=>setQuery(e.target.value)}/></label>
        {providerOptions.length>0?<label className="dsv-settings-field">{t('settingsA.provider')}<select className="dsv-select" aria-label={t('settingsA.provider')} data-dsv-provider-filter="" value={providerFilter} onChange={e=>setProviderFilter(e.target.value)}>
          <option value="">{t('settingsA.allProviders')}</option>
          {providerOptions.map(v=><option key={v} value={v}>{providerNames.get(v)&&providerNames.get(v)!==v?providerNames.get(v)+' · '+v:v}</option>)}
        </select></label>:null}
        {catalog?.source==='dsh'?<>
          <div className="dsv-model-count" aria-live="polite" data-dsv-catalog-count="">{catalog.models.length?s('catalog.count',{shown:matches.length,total:catalog.models.length}):host(catalog.message)||s('catalog.empty')}</div>
          {matches.length?<div data-dsv-model-results="" className="dsv-model-results" role="group" aria-label={t('settingsA.results')}>
            {matches.slice(0,shown).map(m=><button type="button" className="dsv-model-result" key={JSON.stringify([m.provider,m.model])} data-dsv-model-option="" data-provider={m.provider} data-model={m.model} aria-label={(m.auxiliary?s('catalog.auxiliary')+' · ':'')+m.provider+' / '+m.model} aria-pressed={draft.provider===m.provider&&draft.model===m.model} disabled={busy||loading} onClick={()=>{setPicked(true);changeDraft({mode:'configured',provider:m.provider,model:m.model},true)}}>
              <span className="dsv-model-result-words"><span className="dsv-model-result-name">{m.auxiliary?s('catalog.auxiliary')+' · ':''}{m.label||m.model}</span><span className="dsv-model-result-id">{m.provider}{m.label!==m.model?' / '+m.model:''}</span></span>
              <span className="dsv-model-choice" aria-hidden="true">{draft.provider===m.provider&&draft.model===m.model?'✓':''}</span>
            </button>)}
            {matches.length>shown?<button type="button" className="dsv-btn" onClick={()=>setShown(v=>v+25)}>{s('models.more',{n:matches.length-shown})}</button>:null}
          </div>:<div className="dsv-settings-note" data-dsv-model-empty="" role="status">
            {catalog.models.length?s('models.noMatch'):s('models.hint')}
            {catalog.models.length>0&&(query||providerFilter)?<button type="button" className="dsv-btn is-quiet" onClick={()=>{setQuery('');setProviderFilter('');search.current?.focus()}}>{s('models.clearFilters')}</button>:null}
          </div>}
          {applyCard}
          {catalog.providerDetails?.some(p=>p.state!=='listed')?<details className="dsv-inline-details"><summary>{s('providers.status')}</summary><div className="dsv-settings-note">{catalog.providerDetails.filter(p=>p.state!=='listed').map(p=><div key={p.id}>{p.label||p.id} · {p.state==='timed-out'?s('provider.timedOut'):p.state==='no-catalog'?s('provider.noCatalog'):p.state==='empty'?s('provider.empty'):p.state==='not-scanned'?s('provider.notScanned'):s('provider.unavailable')}</div>)}</div></details>:null}
          {catalog.models.length>0&&catalog.state!=='ready'&&catalog.message?<div role="status" className="dsv-settings-note">{host(catalog.message)}</div>:null}
        </>:null}
        {listError?<div role="alert" className="dsv-settings-alert">{host(listError)}</div>:null}
        <button type="button" className="dsv-btn dsv-settings-secondary" disabled={busy||loading||sessionProbeBlocked} onClick={()=>importCatalog(false)}>{catalog?s('catalog.readAgain'):s('catalog.read')}</button>
        <SettingsGroup name="manual" title={t('settingsA.manual')}>
          <label className="dsv-settings-field">{s('manual.providerLabel')}<input aria-label={s('manual.providerLabel')} value={draft.provider} disabled={busy||loading} onChange={e=>changeDraft({...draft,provider:e.target.value,model:''},true)}/></label>
          <label className="dsv-settings-field">{s('manual.modelLabel')}<input aria-label={s('manual.modelLabel')} value={draft.model} disabled={busy||loading} onChange={e=>changeDraft({...draft,model:e.target.value},true)}/></label>
        </SettingsGroup>
      </>:draft.mode==='local'?<>
        <label className="dsv-settings-field">{s('local.protocolLabel')}<select aria-label={s('local.protocolLabel')} className="dsv-select" value={draft.protocol} disabled={busy||loading} onChange={e=>changeDraft({...draft,protocol:e.target.value as 'ollama'|'openai',model:'',baseUrl:e.target.value==='ollama'?'http://127.0.0.1:11434':''})}>
          <option value="ollama">{s('protocol.ollama')}</option><option value="openai">{s('protocol.openai')}</option></select></label>
        <label className="dsv-settings-field">{s('local.serviceLabel')}<input aria-label={s('local.serviceAria')} value={draft.baseUrl} disabled={busy||loading} placeholder={s('local.placeholder')} onChange={e=>changeDraft({...draft,baseUrl:e.target.value})}/></label>
        <label className="dsv-settings-field">{s('local.modelLabel')}<input aria-label={s('local.modelAria')} value={draft.model} disabled={busy||loading} onChange={e=>changeDraft({...draft,model:e.target.value},true)}/></label>
        <button type="button" className="dsv-btn dsv-settings-secondary" disabled={!canList||busy||loading||sessionProbeBlocked} onClick={()=>void run('list')}>{s('local.refresh')}</button>
        {listError?<div role="alert" className="dsv-settings-alert">{host(listError)}</div>:null}
        {catalog?.source==='local'?<><div className="dsv-settings-note" role="status">{host(catalog.message)}</div>{catalog.models.length?<label className="dsv-settings-field">{s('local.discovered')}
          <select aria-label={s('local.discovered')} className="dsv-select" value={catalog.models.some(m=>m.model===draft.model)?draft.model:''} disabled={busy||loading} onChange={e=>{if(e.target.value)changeDraft({...draft,model:e.target.value},true)}}>
            <option value="">{s('local.chooseModel')}</option>{catalog.models.map(v=><option key={JSON.stringify([v.provider,v.model])} value={v.model}>{v.label}{v.loaded===undefined?'':v.loaded?s('local.loaded'):s('local.notLoaded')}</option>)}</select></label>:null}</>:null}
        <SettingsGroup name="manual" title={s('deploy.title')}>
          {draft.protocol==='ollama'?<label className="dsv-settings-field">{s('local.keepAliveLabel')}<input type="number" aria-label={s('local.keepAliveAria')} min={1} max={1440} value={draft.keepAliveMinutes??''} disabled={busy||loading} onChange={e=>changeDraft({...draft,keepAliveMinutes:e.target.value===''?undefined:Number(e.target.value)},true)}/></label>:null}
          <p className="dsv-settings-note">{s('local.keepAliveNote')}</p>
          <button type="button" className="dsv-btn" onClick={()=>{void copyText(draft.protocol==='ollama'?s('local.guideOllama'):s('local.guideOpenAI')).then(ok=>setNotice(ok?s('local.copied'):s('local.copyFailed')))}}>{s('local.copyGuide')}</button>
        </SettingsGroup>
      </>:<p className="dsv-settings-note">{s('follow.note')}</p>}
      {loading?<div role="status" className="dsv-settings-note">{s('loading')}</div>:null}
      {draft.mode!=='configured'||!catalog?applyCard:null}
    </SettingsGroup>

    <SettingsGroup name="child" title={s('brief.child')} value={s(p.childSummaryMode==='auto'?'r121.childAutoTag':'r121.childTag')}>
      <label className="dsv-settings-field"><span className="dsv-setting-field-head"><span>{s('gen.childLabel')}</span>{fieldSource('childSummaryMode')}</span><select className="dsv-select" aria-label={s('gen.childLabel')} value={p.childSummaryMode??'on-open'} disabled={busy||loading} onChange={e=>void patch({childSummaryMode:e.target.value as PluginPreferences['childSummaryMode']})}>
        <option value="on-open">{s('gen.childOnOpen')}</option><option value="auto">{s('gen.childAuto')}</option></select></label>
      <p className="dsv-settings-note">{s('gen.childNote')}</p>
    </SettingsGroup>
    {!isProfile?<h3 className="dsv-setting-tier" data-r12-setting-tier="verification">{s('r12.maintenance')}</h3>:null}
    {!isProfile?<SettingsGroup name="usage" title={t('settingsA.usage')} value={guard?(guard.stopped?s('usage.stopped'):guard.outputLimit===null?s('overview.noLimit'):s('usage.tokenValue',{n:guard.outputLimit.toLocaleString()})):undefined}>
      {snapshot.usageReport?<><label className="dsv-settings-field">{s('budget.fieldLabel')}<input aria-label={s('budget.fieldLabel')} type="number" inputMode="numeric" min={1} placeholder={s('budget.placeholder')} value={budget} disabled={busy||loading} onChange={e=>setBudget(e.target.value)}/></label>
        <div className="dsv-settings-actions"><button className="dsv-btn" type="button" onClick={()=>void run('budget')} disabled={busy||loading}>{s('budget.save')}</button><span className="dsv-settings-note">{snapshot.usageReport.budget.stopped?s('budget.noteStopped'):snapshot.usageReport.budget.near?s('budget.noteNear'):s('budget.noteClear')}</span></div>
        <details className="dsv-inline-details"><summary>{s('budget.scopeTitle')}</summary><div className="dsv-settings-note">{s('budget.scopeBody')}</div></details>
        <UsageDetails report={snapshot.usageReport}/></>:null}
      {usageExtras}
    </SettingsGroup>:null}
    {!isProfile?<SettingsGroup name="verification" title={t('settingsA.verify')} value={shortAvailability}>
      <div className="dsv-settings-subhead">{s('verify.heading',{model:summaryModelLabel(draft,lang)})}</div>
      <p className="dsv-settings-note">{s('verify.note')}</p>
      <div className="dsv-settings-actions">
        <button type="button" className="dsv-btn" data-dsv-check-connection="" disabled={!valid||busy||loading||sessionProbeBlocked} onClick={()=>void run('check')}>{s('verify.check')}</button><button type="button" className="dsv-btn is-primary" data-dsv-capability-test="" disabled={capabilityDisabled} onClick={()=>setTrialConfirm('capability')}>{s('capability.button')}</button>
      </div>
      <details className="dsv-inline-details dsv-f5-extra-tests"><summary>{s('f5.testMore')}</summary>
      <p>{s('f5.testHelp')}</p>
      <div className="dsv-settings-actions">
        <button type="button" className="dsv-btn" data-dsv-check-protocol="" disabled={!valid||busy||loading||runBlocked||(!dirty&&pausedRoutes.some(v=>v.protocol==='self-check'))} onClick={()=>setTrialConfirm('protocol')}>{s('verify.protocol')}</button>        <button type="button" className="dsv-btn" data-dsv-check-quality="" disabled={!valid||busy||loading||runBlocked||(!dirty&&pausedRoutes.some(v=>v.protocol==='summary'))} onClick={()=>setTrialConfirm('quality')}>{s('verify.quality')}</button>
      </div></details>

      {trialConfirm?<div className="dsv-settings-confirm" role="status" data-dsv-trial-confirm={trialConfirm}>
        {trialConfirm==='capability'?<><strong>{s('capability.confirmTitle')}</strong><div>{s('capability.confirmBody')}</div><div>{s('capability.confirmCost')}</div></>:<>{trialConfirm==='protocol'?s('verify.trialProtocol'):s('verify.trialQuality')}{s('verify.trialCost')}</>}
        <div className="dsv-settings-actions"><button type="button" className="dsv-btn is-primary" data-dsv-confirm-trial={trialConfirm} disabled={busy||loading||runBlocked} onClick={()=>void run(trialConfirm)}>{trialConfirm==='capability'?s('capability.confirmButton'):trialConfirm==='protocol'?s('verify.confirmProtocol'):s('verify.confirmQuality')}</button><button type="button" className="dsv-btn" onClick={()=>setTrialConfirm(null)}>{s('verify.cancel')}</button></div></div>:null}
      <div className="dsv-capability" data-dsv-capability-panel="" data-state={capabilityBusy?'testing':capabilityError?'error':capabilityView?(capabilityView.stale?'stale':'result'):'idle'} data-source={capabilityView?.from??''} role="region" aria-label={s('capability.heading')} aria-live="polite" aria-atomic="false">
        <div className="dsv-capability-head">
          <span className="dsv-capability-title" data-dsv-capability-title="">{s('capability.heading')}</span>
          <span className="dsv-capability-tag" data-dsv-capability-tag="">{capabilityBusy?s('capability.testingShort'):capabilityError?s('capability.errorTag'):capabilityView?(capabilityView.stale?s('capability.staleTitle'):s('capability.resultTag')):s('capability.initialTag')}</span>
          {capabilityView&&!capabilityError&&!capabilityBusy?<span className="dsv-capability-tag" data-dsv-capability-tested-on="">{s('capability.testedOn',{model:capabilityTargetLabel(capabilityView.capability,lang)})}</span>:null}
        </div>
        {capabilityBusy?<p className="dsv-capability-note" role="status" data-dsv-capability-loading="">{s('capability.testing')}</p>:null}
        {!capabilityBusy&&capabilityError?<div role="alert" className="dsv-settings-alert" data-dsv-capability-error="">{s('capability.error',{message:host(capabilityError)})}<div>{s('capability.errorHelp')}</div></div>:null}
        {!capabilityBusy&&!capabilityError&&capabilityView&&capabilityView.stale?<div className="dsv-capability-stale" data-dsv-capability-stale={capabilityView.staleReason??'route'}>
          <strong>{s('capability.staleTitle')}</strong>
          <div>{s(capabilityView.staleReason==='selection'?'capability.staleDraft':'capability.staleRoute')}</div>
          <div className="dsv-capability-note">{s('capability.staleNoReuse')}</div>
        </div>:null}
        {!capabilityBusy&&!capabilityError&&capabilityView&&!capabilityView.stale&&capabilityDesc?<>
          <p className="dsv-capability-tag-line" data-dsv-capability-preliminary="">{capabilityDesc.tag}</p>
          {capabilityDesc.summary?<p className="dsv-capability-summary" data-dsv-capability-summary="">{capabilityDesc.summary}</p>:null}
          {!capabilityDesc.verified?<div className="dsv-capability-note" role="status" data-dsv-capability-failed="">{s('capability.failedNote')}</div>:null}
          <dl className="dsv-capability-rows">
            {capabilityDesc.rows.map(row=><div key={row.key} className={'dsv-capability-row'+(row.key==='recommendation'?' is-recommendation':'')} data-dsv-capability-row={row.key} data-tone={row.tone} data-known={row.known?'true':'false'}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
          </dl>
          <p className="dsv-capability-note" data-dsv-capability-manual="">{s('capability.rec.manual')}</p>
          <p className="dsv-capability-note" data-dsv-capability-scope="">{s('capability.rec.note')}</p>
          <p className="dsv-capability-note" data-dsv-capability-boundary="">{s('capability.factBoundary')}</p>
          <details className="dsv-inline-details" data-dsv-capability-details="">
            <summary>{s('capability.section.detailsToggle')}</summary>
            <div className="dsv-capability-details">
              <dl className="dsv-capability-rows">
                {capabilityDesc.detailRows.map(row=><div className="dsv-capability-row" key={row.key} data-dsv-capability-detail={row.key}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
              </dl>
              {capabilityDesc.details.length?<ul className="dsv-capability-detail-list" data-dsv-capability-samples="">{capabilityDesc.details.map((line,i)=><li key={i}>{line}</li>)}</ul>:null}
            </div>
          </details>
        </>:null}
        {!capabilityBusy&&!capabilityError&&!capabilityView?<p className="dsv-capability-note" role="status" data-dsv-capability-empty="">{s('capability.idleBody')}</p>:null}
      </div>
      <details className="dsv-inline-details" data-dsv-run-detail=""><summary>{s('brief.detail')}</summary>
        <p className="dsv-settings-note">{s('f5.nextHelp')}</p>
        <div className="dsv-settings-note"><strong>{narration.modeText}</strong>{reportedOnly?<p data-dsv-mode-detail="">{routeCaution}</p>:narration.detail?<p data-dsv-mode-detail="">{narration.detail}</p>:null}
          <p data-dsv-thinking={narration.thinkingRaw} data-dsv-thinking-source={narration.thinkingSource}>{s('actual.thinkingPrefix')}{narration.thinking}</p>
          {narration.outputText?<p data-dsv-output-target="">{s('actual.outputPrefix')}{narration.outputText}</p>:null}
          <p data-dsv-last-run={lastRun.available?'recorded':'none'} data-dsv-last-run-adoption={lastRun.adoption??''} data-dsv-last-run-tokensource={lastRun.tokenSource??''}>{s('actual.lastRunPrefix')}<span data-dsv-last-run-text="">{lastRun.text}</span></p>
          {dirty?<p data-dsv-draft-pending="">{s('actual.draftPending')}</p>:null}
        </div>
      </details>
      <div className="dsv-settings-note" data-dsv-model-checks="">
        {checks.check?<div role="status">{s('check.connection',{status:checks.check.ok?s('check.connectionOk'):s('check.connectionNotReady'),message:host(checks.check.message)})}</div>:null}
        {checks.protocol?<div role="status">{s('check.protocol',{status:checks.protocol.state==='protocol-pass'?s('check.protocolOk'):s('check.protocolFailed'),message:host(checks.protocol.message)})}</div>:null}
        {checks.quality?<div role="status">{s('check.quality',{status:checks.quality.state==='quality-pass'?s('check.qualityOk'):s('check.qualityFailed'),message:host(checks.quality.message)})}{checks.quality.quality?<div>{s('check.detail',{structure:checks.quality.quality.structure==='valid'?s('check.structureValid'):s('check.structureInvalid'),facts:checks.quality.quality.facts==='pass'?s('check.factsPass'):checks.quality.quality.facts==='partial'?s('check.factsPartial'):checks.quality.quality.facts==='fail'?s('check.factsFail'):s('check.factsUnchecked'),useful:checks.quality.quality.useful?s('check.usefulYes'):s('check.usefulNo')})}</div>:null}</div>:null}
        {sample?<div>{sample}</div>:null}
      </div>
      {actual?<div className="dsv-settings-note">{s('check.savedReceiver',{availability})}</div>:null}
    </SettingsGroup>:null}
    {!isProfile?<SettingsGroup name="advanced" title={t('settingsA.advanced')}>
    {p.firstRunNoticeAck?<div className="dsv-settings-note dsv-sharing-note" data-dsv-sharing-note="">{s('brief.sharing')}</div>:null}
    {!isProfile&&overrideKeys?<details className="dsv-inline-details dsv-scope-tools"><summary>{s('brief.inheritance')}</summary>
      <label className="dsv-settings-field">{s('brief.setting')}<select className="dsv-select" value={scopeKey} onChange={e=>setScopeKey(e.target.value as ScopedPreferenceKey)}>
       {(['summaryModel','generationLength','summaryMode','childSummaryMode','refreshIntervalSec','liveSummaryLevel','fishboneSummaryLevel'] as const).map((key,i)=><option key={key} value={key}>{s((['field.summaryModel','gen.lengthLabel','mode.label','gen.childLabel','gen.refreshLabel','r121.live','r121.path'] as const)[i])}</option>)}
      </select></label>
      <div className="dsv-settings-actions">{originMark(scopeKey)}
       {overridden(scopeKey)&&inherit?<button type="button" className="dsv-btn" disabled={busy||loading} data-dsv-inherit={scopeKey} onClick={()=>{if(scopeKey==='summaryModel'&&p.aiParticipation==='full'&&supported){void prepareConfirmation?.({summaryModel:null}).then(v=>setInheritModelConfirm(v))}else void inherit(scopeKey)}}>{s('action.inherit')}</button>:
        <button type="button" className="dsv-btn" disabled={busy||loading} data-dsv-pin={scopeKey} onClick={()=>{if(scopeKey==='summaryModel'&&p.aiParticipation==='full'&&supported){void prepareConfirmation?.({summaryModel:saved}).then(v=>setPinPrepared(v));return}void patch({[scopeKey]:({summaryModel:saved,generationLength:p.generationLength??'balanced',summaryMode:selectedMode,childSummaryMode:p.childSummaryMode??'on-open',refreshIntervalSec:p.refreshIntervalSec,liveSummaryLevel:p.liveSummaryLevel,fishboneSummaryLevel:p.fishboneSummaryLevel} as Partial<PluginPreferences>)[scopeKey]})}}>{s('action.pin')}</button>}</div>
      {pinPrepared&&scopeKey==='summaryModel'?<div className="dsv-settings-confirm"><ConfirmationReceipt prepared={pinPrepared} lang={lang}/><button type="button" className="dsv-btn" onClick={()=>{const v=pinPrepared;setPinPrepared(undefined);if(v.expiresAt>Date.now()&&v.patch?.summaryModel)void patch({summaryModel:v.patch.summaryModel},true,v);else setNotice(s('r4.confirmationStale'))}}>{s('r4.confirm')}</button><button type="button" className="dsv-btn" onClick={()=>setPinPrepared(undefined)}>{s('r4.cancel')}</button></div>:null}
      {inheritModelConfirm&&scopeKey==='summaryModel'&&inherit?<div className="dsv-settings-confirm"><p>{s('r4.inheritRouteCost')}</p><ConfirmationReceipt prepared={inheritModelConfirm} lang={lang}/><button type="button" className="dsv-btn" onClick={()=>{const v=inheritModelConfirm;setInheritModelConfirm(undefined);if(v.expiresAt>Date.now())void inherit('summaryModel',true,v);else setNotice(s('r4.confirmationStale'))}}>{s('r4.confirm')}</button><button type="button" className="dsv-btn" onClick={()=>setInheritModelConfirm(undefined)}>{s('r4.cancel')}</button></div>:null}
    </details>:null}
    {!isProfile&&resetOverrides&&overrideKeys&&overrideKeys.length>0?<div className="dsv-settings-reset">{resetConfirm?<>
      <p>{s('reset.note',{n:overrideKeys.length})}</p><p>{s('r4.resetCost')}</p>{resetPrepared?<ConfirmationReceipt prepared={resetPrepared} lang={lang}/>:null}
      <div className="dsv-settings-actions"><button data-dsv-confirm-reset-session="" className="dsv-btn" type="button" disabled={busy||loading} onClick={()=>{setResetConfirm(false);const v=resetPrepared;setResetPrepared(undefined);if(!supported||v&&v.expiresAt>Date.now())void resetOverrides(v);else setNotice(s('r4.confirmationStale'))}}>{s('reset.confirm')}</button>
      <button type="button" className="dsv-btn is-quiet" onClick={()=>{setResetConfirm(false);setResetPrepared(undefined)}}>{s('reset.cancel')}</button></div>
    </>:<button type="button" className="dsv-source-action" data-dsv-reset-session="" disabled={busy||loading} onClick={()=>{if(supported){void prepareConfirmation?.(undefined,true).then(v=>{if(v){setResetPrepared(v);setResetConfirm(true)}})}else setResetConfirm(true)}}>{s('reset.button')}</button>}</div>:null}
    {advancedExtras}
    </SettingsGroup>:null}
    {notice?<SettingsNotice><div className="dsv-settings-notice" role="status">{host(notice)}</div></SettingsNotice>:null}
  </div>
}
