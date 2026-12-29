import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {undoUndispatched,createLedger, closeInterrupted, usageReport, recordDispatch,recordTerminal,recordCoalesced,type LedgerState,type LegacyUsage,type UsageMeta,type UsageReceipt,type UsageOutcome} from '../core/usageLedger.ts'
import type {PluginStorage} from './storage.ts'
import {profilePaidDir} from './profileScope.ts'
const MAX_ROOTS=128
/** Separate numeric account from AI cache; language/model/coverage changes cannot reset the root budget. */
export class UsageStore {
  readonly store:PluginStorage; readonly file:string; readonly roots=new Map<string,LedgerState>(); broken=false; historyMayBeTruncated=false
  private lateGuards=new Map<string,{state:LedgerState;id:string}>()
  private readonly anonymousScope:boolean
  private observedTag?:string
  private readonly guard?:{dir?:string;admit:()=>boolean;settle:()=>boolean}
  constructor(store:PluginStorage,scope?:string|null,guard?:{dir?:string;admit:()=>boolean;settle:()=>boolean}){this.guard=guard;
    this.store=store;const dir=scope?profilePaidDir(store.dataDir,scope):undefined
    this.anonymousScope=scope!==undefined&&!dir
    this.file=path.join(guard?.dir??dir??store.dataDir,'usage-v2.json')
    if(this.anonymousScope)return
    this.reload(true)
  }
  private reload(repair:boolean){
    try{
      if(!fs.existsSync(this.file))return
      const st=fs.lstatSync(this.file,{bigint:true});if(!st.isFile()||st.isSymbolicLink()||st.size>67108864n)throw Error('invalid-meter-file')
      const observed=[st.dev,st.ino,st.mtimeNs,st.ctimeNs,st.size].join(':');if(!repair&&observed===this.observedTag)return
      const raw=JSON.parse(fs.readFileSync(this.file,'utf8'))
      if(raw?.version!==2||!Array.isArray(raw.roots))throw Error('invalid-meter')
      this.historyMayBeTruncated=raw.truncated===true
      let hadOpen=false;this.roots.clear()
      for(const [id,v] of raw.roots){
        if(typeof id!=='string'||v?.v!==2||!Number.isFinite(v?.totals?.sent)||!(v.outputLimit===null||Number.isSafeInteger(v.outputLimit))||!v.totals.unknown||!v.byKind)throw Error('invalid-meter')
        if(v.stageThrough!==undefined){
          if(!v.stageThrough||typeof v.stageThrough!=='object'||Array.isArray(v.stageThrough)||Object.keys(v.stageThrough).length>128)throw Error('invalid-stage-meter')
          for(const [key,row] of Object.entries(v.stageThrough) as [string,any][])if(!/^[a-f0-9]{64}$/.test(key)||!row||!Number.isSafeInteger(row.through)||row.through<0||row.fingerprint!==undefined&&!/^[a-f0-9]{8,64}$/.test(row.fingerprint))throw Error('invalid-stage-meter')
        }
        if(v.active&&repair&&(!this.guard||this.guard.admit())){closeInterrupted(v);v.unresolvedDispatch=true;hadOpen=true}this.roots.set(id,v)
      }
      this.observedTag=observed;if(hadOpen)this.save()
    } catch {this.broken=true}
  }
  get(root:string,legacy?:LegacyUsage):LedgerState{
    if(this.guard&&!this.guard.admit()&&!this.anonymousScope&&!this.guard.settle())this.reload(false)
    const old=this.roots.get(root);if(old)return old
    const s=createLedger(legacy)
    return s
  }
  private edit(root:string,legacy?:LegacyUsage){
    const s=this.get(root,legacy)
    if(!this.roots.has(root)){
      if(this.roots.size>=MAX_ROOTS){ const free=[...this.roots].find(([,v])=>v.outputLimit===null&&!v.active&&!v.unresolvedDispatch); if(free){this.roots.delete(free[0]);this.historyMayBeTruncated=true}else throw Error('usage-root-limit') }
      this.roots.set(root,s)
    }
    return s
  }
  private guardOnly(s:LedgerState){ const b=usageReport(s).budget,v=createLedger();v.outputLimit=s.outputLimit;v.guardSpent=b.spent;v.guardUnknown=b.unknownRequests+(s.active?1:0);if(s.stageThrough)v.stageThrough=structuredClone(s.stageThrough);if(s.unresolvedDispatch||s.active)v.unresolvedDispatch=true;return v }
  private save(){
    if(this.broken||this.guard&&!this.guard.settle())throw Error('usage-storage-unavailable')
    if(this.anonymousScope)return
    const onlyGuards=this.store.preferences.cacheRetention==='memory_only'
    const roots=[...this.roots].filter(([,s])=>!onlyGuards||s.outputLimit!==null||s.active||s.unresolvedDispatch).map(([k,s])=>[k,onlyGuards?this.guardOnly(s):s])
    try{
      fs.mkdirSync(path.dirname(this.file),{recursive:true})
      const tmp=this.file+'.'+randomUUID()+'.tmp'
      // A provider cannot be opened until this pending reservation has been durably written.
      const fd=fs.openSync(tmp,'wx',0o600);try{try{fs.writeFileSync(fd,JSON.stringify({version:2,roots,truncated:this.historyMayBeTruncated}),'utf8');fs.fsyncSync(fd)}finally{fs.closeSync(fd)}fs.renameSync(tmp,this.file)}finally{try{fs.unlinkSync(tmp)}catch{}}
      if(process.platform!=='win32'){const d=fs.openSync(path.dirname(this.file),'r');try{fs.fsyncSync(d)}finally{fs.closeSync(d)}}
    }catch{throw Error('usage-storage-unavailable')}
  }
  setLimit(root:string,n:unknown,legacy?:LegacyUsage){if(this.guard&&!this.guard.admit())throw Error('未取得档案写入授权，预算未更改');if(this.anonymousScope&&n!==null)throw Error('未确认宿主配置身份，无法保持续用的预算保护；未保存，请在原配置下设置预算');if(n!==null && (!Number.isSafeInteger(n)||Number(n)<1||Number(n)>1e9))throw Error('invalid-output-limit')
    const s=this.edit(root,legacy);const prev=s.outputLimit;s.outputLimit=n as number|null
    try{this.save()}catch(e){s.outputLimit=prev;throw e}return usageReport(s)}
  dispatch(root:string,meta:UsageMeta,legacy?:LegacyUsage){
    if(this.guard&&!this.guard.admit())throw Error('档案只读，未调用模型')
    if(this.broken)throw Error('usage-storage-unavailable')
    const s=this.edit(root,legacy);const id=randomUUID()
    recordDispatch(s,id,meta)
    try{this.save()}catch(e){
      // No provider invocation took place. Reverse only this reservation.
      undoUndispatched(s,id);this.broken=true;throw e
    }
    return {id,root,s}
  }
  /** Roll back ONLY a reservation rejected synchronously before the wire adapter. */
  undispatched(t:{id:string;root:string;s:LedgerState}){
    if(this.roots.get(t.root)!==t.s||t.s.active?.id!==t.id)return false
    undoUndispatched(t.s,t.id);try{this.save()}catch{this.broken=true};return true
  }
  finish(t:{id:string;root:string;s:LedgerState},outcome:UsageOutcome,r:UsageReceipt){
    if(this.roots.get(t.root)!==t.s){
      // A clear removed prose and breakdowns. Only the still-existing budget guard may
      // settle a formerly pending request. Never recreate a root, a cache, or per-turn state.
      const g=this.lateGuards.get(t.id)
      if(!g || this.roots.get(t.root)!==g.state || !recordTerminal(t.s,t.id,outcome,r))return false
      this.lateGuards.delete(t.id)
      const measured=r.usage?.outputTokens, estimated=r.visibleChars&&r.visibleChars>0?Math.ceil(r.visibleChars/3.5):0
      // This still-live holder received the real terminal callback. Clear only its
      // in-flight hold even if the provider did not report a number; keep the unknown
      // in guardUnknown. A genuinely unreceived receipt after a crash has no such callback.
      if(!t.s.unresolvedDispatch)delete g.state.unresolvedDispatch
      if(r.usage?.reasoningIncludedInOutput===false&&typeof r.usage.reasoningTokens==='number'&&Number.isSafeInteger(r.usage.reasoningTokens)&&r.usage.reasoningTokens>=0)g.state.guardSpent+=r.usage.reasoningTokens
      if(typeof measured==='number'&&Number.isSafeInteger(measured)&&measured>=0){g.state.guardSpent+=measured;g.state.guardUnknown=Math.max(0,g.state.guardUnknown-1)}
      else g.state.guardSpent+=estimated
      try{this.save()}catch{this.broken=true};return true
    }
    if(!recordTerminal(t.s,t.id,outcome,r))return false
    try{this.save()}catch{this.broken=true}return true
  }
  coalesced(root:string,meta:UsageMeta,legacy?:LegacyUsage){if(this.broken||this.guard&&!this.guard.admit())return;const s=this.edit(root,legacy);recordCoalesced(s,meta);try{this.save()}catch{this.broken=true}}
  clear(ids:Iterable<string>){
    if(this.guard&&!this.guard.admit())return
    let changed=false;for(const id of ids){const s=this.roots.get(id);if(!s)continue
      if(s.outputLimit!==null||s.active||s.unresolvedDispatch){
        const guard=this.guardOnly(s);this.roots.set(id,guard)
        // Double clear: move only pre-existing numeric pending guards to the successor.
        for(const g of this.lateGuards.values())if(g.state===s)g.state=guard
        if(s.active)this.lateGuards.set(s.active.id,{state:guard,id:s.active.id})
      }else{this.roots.delete(id);for(const [k,g] of this.lateGuards)if(g.state===s)this.lateGuards.delete(k)}
      changed=true}
    if(changed)try{this.save()}catch{this.broken=true}
  }
  changeRetention(){if(this.guard&&!this.guard.admit())return;if(this.roots.size||fs.existsSync(this.file))try{this.save()}catch{this.broken=true}}
}
