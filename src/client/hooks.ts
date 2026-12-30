import * as React from 'react'
import type { SnapshotResponse } from '../core/types.ts'
import { getSnapshot } from './api.ts'
import { settingsLang } from './components/settingsStrings.ts'
import { GLOBAL_EN } from './globalSettingsLocale.ts'
import {readingRendererLimited} from './useLiveReadingGrant.ts'

export interface SnapshotState {
  data: SnapshotResponse | null
  error: string | null
  hostMismatch?: boolean
  rendererLimited?: boolean
  loading: boolean
  receivedAt: number
  refresh: () => void
  /** Refresh ticket becomes confirmed only when a new authoritative snapshot renders. */
  refreshAndMark?: () => number
  confirmedRefresh?: number
  /** Stop this window’s current poll immediately, before React commits a passive lease. */
  suspend: () => void
}

export function useSnapshot(sessionId: string | undefined, panelOpen: boolean, intervalMs: number, enabled = true, panelRoot?: {current:HTMLElement|null}): SnapshotState {
  const [state, setState] = React.useState<Omit<SnapshotState,'refresh'|'suspend'|'refreshAndMark'>>({ data: null, error: null, loading: true, receivedAt: 0 })
  const [nonce, setNonce] = React.useState(0)
  const nextRefresh=React.useRef(0)
  const display=React.useRef<AbortController|undefined>(undefined)
  const reads=React.useRef(new Map<SnapshotResponse,AbortController>())
  // Retire the old signal only when its replacement has committed. Expiry,
  // hiding, failed refresh and owner loss remain independent stop conditions.
  React.useLayoutEffect(()=>{
    const next=state.data?reads.current.get(state.data):undefined
    if(state.data&&next)reads.current.delete(state.data)
    if(!next)return
    const previous=display.current
    display.current=next
    if(previous&&previous!==next)queueMicrotask(()=>previous.abort())
  },[state.data])
  const stopRef=React.useRef<()=>void>(()=>{})
  const sid = sessionId ?? ''
  // Do not renew an activation/generation invitation if the actual renderer
  // cannot synchronously remove protected text. Retain the modern passive facts reader.
  const rendererLimited=panelOpen&&readingRendererLimited()
  const requestPanelOpen=panelOpen&&!rendererLimited
  // Session/visibility/active-read authority ends at commit, not at the next
  // passive cleanup or network response. Never renew a proof on this path.
  React.useLayoutEffect(()=>()=>stopRef.current(),[sid,requestPanelOpen,enabled])
  React.useEffect(() => {
    if (!sid) { setState({ data: null, error: null, loading: false, receivedAt: 0 }); return }
    if (!enabled) return
    let cancelled = false
    let controller: AbortController | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    setState((prev) => prev.data?.journey.sessionId === sid
      ? { ...prev, loading: false }
      : { data: null, error: null, loading: true, receivedAt: 0 })
    let competition=false,lastIntent=-Infinity,intentInFlight=false
    const poll = async (intent=false) => {
      if (cancelled) return
      const read = new AbortController()
      // Do not allow a stalled capabilities or snapshot GET to own the
      // polling loop forever. The display lease still expires independently.
      const started=performance.now()
      const timeout=setTimeout(()=>read.abort(),5000)
      controller = read
      intentInFlight=intent
      try {
        const data = await getSnapshot(sid, requestPanelOpen, read.signal,intent)
        if (cancelled||controller!==read||read.signal.aborted) return
        if(data.journey?.sessionId!==sid)throw Object.assign(new Error('snapshot-scope-lost'),{code:'snapshot-scope-lost'})
        for(const pending of reads.current.values())pending.abort()
        reads.current.clear()
        reads.current.set(data,read)
        competition=data.competingPanel===true
        setState({ data, error: null, loading: false, receivedAt: Date.now(), confirmedRefresh:nonce })
      } catch (e) {
        if (cancelled||controller!==read) return
        read.abort();display.current?.abort();display.current=undefined
        for(const pending of reads.current.values())pending.abort()
        reads.current.clear()
        const message = e instanceof Error ? e.message : '请求失败'
        const err=e as {code?:unknown;status?:unknown;body?:{buildMismatch?:unknown;hostBuildId?:unknown}}|null
        const hostMismatch=err?.code==='host-interface-unavailable',lostOwner=err?.code==='snapshot-scope-lost'||err?.status===401||err?.status===403||err?.status===404||err?.status===410
        // Old-host and owner changes are authority changes, not transient failures.
        // Never retain old AI prose/children just because the last read succeeded.
        if(hostMismatch||lostOwner){
          const en=settingsLang()==='en'
          const unavailable=err?.status===404||err?.status===410
          const version=hostMismatch&&err?.body?.buildMismatch===true
          const error=hostMismatch?(en?(version?(err?.body?.hostBuildId?
            'The plugin UI and the running DSH host are different builds. Finish your current task, then fully quit and reopen DSH normally.':
            'The running DSH host did not report a verifiable build. Finish your current task, then fully quit and reopen DSH normally.'):GLOBAL_EN['settingsB.host']):message):unavailable?
            (en?'This task is unavailable. Checking again…':'暂时找不到这个任务，正在重新读取。'):
            (en?'This window can no longer read this task. The earlier content is hidden.':'当前窗口无法读取这段任务，先前的内容已收起。')
          setState({data:null,error,loading:false,receivedAt:0,hostMismatch})
        }
        else if(err?.code==='history-unavailable')setState({data:null,error:settingsLang()==='en'?'History is temporarily unavailable. Retrying…':'暂时读不到历史记录，正在重试…',loading:false,receivedAt:0})
        else setState((prev) => ({ ...prev, error: message, loading: prev.data === null }))
      } finally {
        clearTimeout(timeout)
      }
      if (cancelled||controller!==read) return
      controller=undefined
      intentInFlight=false
      const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
      // Schedule from request start. Response time should not be added to
      // the renewal interval of an already running display lease.
      const cadence=hidden?Math.max(intervalMs,5000):intervalMs
      timer=setTimeout(poll,Math.max(0,cadence-(performance.now()-started)))
    }
    // An actual interaction can supersede this window's pending ordinary GET.
    // Never queue a gesture, interrupt an intent read, or replay a user action.
    const gesture=(event:Event)=>{
      if(cancelled||intentInFlight||!competition||!event.isTrusted||document.visibilityState==='hidden')return
      const target=event.target as Element|null
      if(!panelRoot?.current||!target||!panelRoot.current.contains(target)||performance.now()-lastIntent<1000)return
      if(event.type==='keydown'&&(!['Enter',' '].includes((event as KeyboardEvent).key)||(event as KeyboardEvent).repeat))return
      lastIntent=performance.now()
      if(timer)clearTimeout(timer)
      controller?.abort()
      void poll(true)
    }
    const scope=requestPanelOpen&&panelRoot&&typeof document!=='undefined'&&typeof document.addEventListener==='function'?document:undefined
    // A click in a newly focused window is not a repeated click within the
    // old focus interval. Neither focus edge may read or renew anything.
    const frame=scope?.defaultView
    let leftWindow=false
    const blur=(e:Event)=>{if(e.isTrusted&&e.target===frame)leftWindow=true}
    const refocus=(e:Event)=>{
      if(!e.isTrusted||e.target!==frame||!leftWindow)return
      leftWindow=false
      if(!cancelled&&!intentInFlight&&competition)lastIntent=-Infinity
    }
    frame?.addEventListener?.('blur',blur)
    frame?.addEventListener?.('focus',refocus)
    scope?.addEventListener('pointerdown',gesture,true)
    scope?.addEventListener('keydown',gesture,true)
    const stop=()=>{cancelled=true;controller?.abort();if(timer)clearTimeout(timer)
      display.current?.abort();display.current=undefined
      for(const pending of reads.current.values())pending.abort()
      reads.current.clear()
      frame?.removeEventListener?.('blur',blur)
      frame?.removeEventListener?.('focus',refocus)
      scope?.removeEventListener('pointerdown',gesture,true)
      scope?.removeEventListener('keydown',gesture,true)
    }
    stopRef.current=stop
    void poll()
    return ()=>{stop();if(stopRef.current===stop)stopRef.current=()=>{}}
  }, [sid, requestPanelOpen, intervalMs, nonce, enabled,panelRoot])
  const refreshAndMark=React.useCallback(()=>{stopRef.current();const ticket=++nextRefresh.current;setNonce(ticket);return ticket},[])
  const refresh=React.useCallback(()=>{setNonce(++nextRefresh.current)},[])
  const suspend=React.useCallback(()=>stopRef.current(),[])
  // Do not let even the first render of a new session observe the old feed.
  const scoped=state.data&&state.data.journey.sessionId!==sid
    ? {data:null,error:null,loading:!!sid&&enabled,receivedAt:0}:state
  return { ...scoped, rendererLimited, refresh, refreshAndMark, suspend }
}

export function useNow(intervalMs = 500): number {
  const [now, setNow] = React.useState(Date.now())
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}
