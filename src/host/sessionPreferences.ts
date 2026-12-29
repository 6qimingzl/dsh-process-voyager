import {displayLevel} from '../core/displayLevels.ts'
import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {DEFAULT_PREFERENCES,SESSION_PREFERENCE_KEYS,type PluginPreferences,type SessionPreferenceKey,type SessionPreferenceOverrides,type SessionPreferenceView,type SessionPreferenceExpected} from '../core/types.ts'
import {profilePaidDir} from './profileScope.ts'
import {normalizeSummaryModel} from './modelRoutes.ts'
const all=[...SESSION_PREFERENCE_KEYS,'firstRunNoticeAck','cacheRetention'] as const
const scopeKeys=new Set<string>(SESSION_PREFERENCE_KEYS)
type Key=typeof all[number]
type Marks=Partial<Record<SessionPreferenceKey,number>>
type Row={values:SessionPreferenceOverrides;after:number;fullRoutes?:string[]}
type Doc={version:1;profile:string;defaults:Partial<PluginPreferences>;marks:Marks;rows:Record<string,Row>;fullRoutes?:string[]}
const record=(v:unknown):v is Record<string,any>=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const own=(o:object,k:string)=>Object.hasOwn(o,k)
const canonical=(s:string)=>createHash('sha256').update('voyager-session-settings-v1\0'+s).digest('hex')
const int=(x:unknown)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0
const MAX_BYTES=2*1024*1024, MAX_ROWS=2048
export const settingSame=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
export function meaningfulPreference(k:SessionPreferenceKey,v:PluginPreferences):unknown{
 return k==='semanticAudit'?v[k]??true:k==='summaryModel'?v[k]??{mode:'follow'}:k==='aiParticipation'?v[k]??'smart':k==='generationLength'?v[k]??'balanced':k==='childSummaryMode'?v[k]??'on-open':k==='summaryMode'?v[k]??'auto':v[k]
}
export function checkedPreferencePatch(p:unknown,scope:'profile'|'session',allowNull=false):Record<string,any>{
 if(!record(p))throw Error('偏好格式无效')
 const out:Record<string,any>=Object.create(null)
 for(const [key,v] of Object.entries(p)){
   if(!(scope==='session'?scopeKeys.has(key):(all as readonly string[]).includes(key)))throw Error('该项不能在此范围修改')
   if(allowNull&&v===null){out[key]=null;continue}
   let value:any=v
   if(key==='summaryModel'){if(!record(v))throw Error('概括模型无效');value=normalizeSummaryModel(v)}
   else if(key==='liveSummaryLevel'||key==='fishboneSummaryLevel'){
     value=displayLevel(v)
     if(!value)throw Error('偏好值无效')
   }
   else if(key==='aiParticipation'?!['local-only','smart','full'].includes(v):key==='generationLength'?!['concise','balanced','detailed'].includes(v):key==='childSummaryMode'?!['on-open','auto'].includes(v):key==='summaryMode'?!['auto','full','light'].includes(v):key==='refreshIntervalSec'?![10,20,30,60].includes(v):key==='cacheRetention'?!['follow_session','ttl_count','memory_only'].includes(v):typeof v!=='boolean')throw Error('偏好值无效')
   out[key]=value
 }
 return out
}
function checkedFullRoutes(v:unknown):string[]|undefined{
 if(v===undefined)return
 if(!Array.isArray(v)||v.length>256||v.some(x=>typeof x!=='string'||!/^[a-f0-9]{64}$/.test(x)))throw Error('全权路线确认记录无效')
 return [...new Set(v as string[])].sort()
}
function normalizeDoc(raw:unknown,profile:string):Doc{
 if(!record(raw)||raw.version!==1||raw.profile!==profile||!record(raw.defaults)||!record(raw.rows)||!record(raw.marks)||Object.keys(raw.rows).length>MAX_ROWS)throw Error('偏好存储范围不匹配')
 const defaults=checkedPreferencePatch(raw.defaults,'profile'),rows:Doc['rows']=Object.create(null),marks:Marks={}
 for(const [k,t] of Object.entries(raw.marks)){if(!scopeKeys.has(k)||!int(t))throw Error('偏好时间无效');(marks as any)[k]=t}
 for(const [k,v] of Object.entries(raw.rows)){if(!/^[a-f0-9]{64}$/.test(k)||!record(v)||!int(v.after))throw Error('会话偏好无效');rows[k]={values:checkedPreferencePatch(v.values,'session'),after:v.after,...(v.fullRoutes!==undefined?{fullRoutes:checkedFullRoutes(v.fullRoutes)}:{})}}
 return {version:1,profile,defaults,marks,rows,...(raw.fullRoutes!==undefined?{fullRoutes:checkedFullRoutes(raw.fullRoutes)}:{})}
}
function fresh(profile:string):Doc {return {version:1,profile,defaults:{},marks:{},rows:Object.create(null)}}
const schedKeys:SessionPreferenceKey[]=['summaryModel','aiParticipation','generationLength','summaryMode','childSummaryMode','refreshIntervalSec','factsOnly','paused']
export class PreferenceConflict extends Error{
 readonly code:'preferences-conflict'|'preferences-read-required'
 constructor(needsRead=false){super(needsRead?'请使用当前插件设置，重新读取并确认后再保存；未覆盖已存设置。':'设置已由另一窗口修改。请重新读取、核对后保存；未覆盖。');this.code=needsRead?'preferences-read-required':'preferences-conflict'}
}
const norm=(k:string,v:unknown)=>v??(k==='semanticAudit'?true:k==='summaryModel'?{mode:'follow'}:k==='aiParticipation'?'smart':k==='generationLength'?'balanced':k==='childSummaryMode'?'on-open':k==='summaryMode'?'auto':null)
const tighten=(k:string,v:unknown)=>(k==='paused'||k==='factsOnly')&&v===true||k==='firstRunNoticeAck'&&v===false||k==='childSummaryMode'&&v==='on-open'||k==='aiParticipation'&&v==='local-only'
export function requiresFullConfirmation(before:PluginPreferences,after:PluginPreferences):boolean{
 return (after.aiParticipation??'smart')==='full'&&((before.aiParticipation??'smart')!=='full'||!settingSame(meaningfulPreference('summaryModel',before),meaningfulPreference('summaryModel',after)))
}
function expectedView(defaults:PluginPreferences,row:SessionPreferenceOverrides,effective:PluginPreferences):SessionPreferenceExpected{
 return Object.fromEntries(SESSION_PREFERENCE_KEYS.map(k=>[k,{override:own(row,k)?row[k]:null,effective:norm(k,effective[k])}]))
}
function compare(d:Doc,legacy:PluginPreferences,keys:string[],patch:Record<string,any>,expected:unknown,sid?:string){
 const v=compose(d,legacy,sid), requested=expected!==undefined
 if(requested&&(!record(expected)||Object.keys(expected).length!==keys.length||keys.some(k=>!own(expected,k))))throw new PreferenceConflict(true)
 for(const k of keys){
  const effective=norm(k,(v.prefs as any)[k]), target=patch[k]
  if(requested){
   const e=(expected as Record<string,any>)[k]
   if(sid){if(!record(e)||!own(e,'override')||!own(e,'effective')||Object.keys(e).length!==2)throw new PreferenceConflict(true)
     if(!settingSame(e.override,own(v.overrides,k)?(v.overrides as any)[k]:null)||!settingSame(norm(k,e.effective),effective))throw new PreferenceConflict()}
   else if(!settingSame(norm(k,e),effective))throw new PreferenceConflict()
  }else{
   // Legacy unconditional writes are only idempotent, stricter, or initial values that never had an override.
   // No old UI can silently replace an already-configured destination or clear a newer override.
   const same=sid?settingSame(own(v.overrides,k)?(v.overrides as any)[k]:null,target):settingSame(effective,norm(k,target))
   if(same||tighten(k,target))continue
   // New participation grants require the current CAS read. Legacy clients may only tighten or repeat.
   if(k==='aiParticipation')throw new PreferenceConflict(true)
   const legacyValue=norm(k,(legacy as any)[k]),virgin=settingSame(legacyValue,norm(k,(DEFAULT_PREFERENCES as any)[k]))
   if(!virgin||own(d.defaults,k)||own(d.marks,k)||sid&&(own(v.overrides,k)||d.rows[canonical(sid)]?.after))throw new PreferenceConflict(true)
  }
 }
}
function compose(d:Doc,legacy:PluginPreferences,id?:string){
 const defaults:PluginPreferences={...legacy,aiParticipation:legacy.aiParticipation??'smart',generationLength:legacy.generationLength??'balanced',...d.defaults,cacheRetention:legacy.cacheRetention}
 const row=id?d.rows[canonical(id)]:undefined,overrides=row?.values??{}
 const prefs:PluginPreferences={...defaults,...overrides}
 // A conversation may make privacy/cost controls stricter, but it is never a grant to bypass a profile-wide stop.
 prefs.factsOnly=defaults.factsOnly||prefs.factsOnly;prefs.paused=defaults.paused||prefs.paused
 let cutoff=row?.after??0;for(const k of schedKeys)if(!own(overrides,k)||(k==='factsOnly'||k==='paused')&&overrides[k]!==true)cutoff=Math.max(cutoff,d.marks[k]??0)
 return {defaults,overrides,prefs,cutoff}
}
/** This digest is internal CAS material, not an authorization token or a grant.
 * Hash only the settings that can widen or alter interpretation/payment scope.
 * Per-row policy cutoff and profile marks make intervening scope revisions invalidate a prior confirmation.
 * The manager binds the actual route/budget and authentic peer in its opaque wire token. */
function confirmationWitness(d:Doc,legacy:PluginPreferences,id?:string):string{
 const relevant=(p:PluginPreferences)=>[
  meaningfulPreference('aiParticipation',p),meaningfulPreference('summaryModel',p),
  p.firstRunNoticeAck,p.factsOnly,p.paused,meaningfulPreference('childSummaryMode',p),
 ]
 const m=compose(d,legacy,id)
 const marks=Object.entries(d.marks).sort(([a],[b])=>a.localeCompare(b))
 const row=id?d.rows[canonical(id)]:undefined
 const rows=id?undefined:Object.entries(d.rows).sort(([a],[b])=>a.localeCompare(b)).map(([key,r])=>[
  key,r.after,r.fullRoutes??[],Object.fromEntries(Object.entries(r.values).filter(([k])=>['aiParticipation','summaryModel','factsOnly','paused','childSummaryMode'].includes(k)).sort(([a],[b])=>a.localeCompare(b)))
 ])
 return createHash('sha256').update(JSON.stringify(['p028-r4-confirmation-witness-v1',d.profile,id?canonical(id):'profile',relevant(m.defaults),relevant(m.prefs),marks,row?.after??0,d.fullRoutes??[],row?.fullRoutes??[],rows])).digest('hex')
}
function confirmedWitnessMatches(d:Doc,legacy:PluginPreferences,id:string|undefined,confirmed:boolean,expected?:string){
 return confirmed&&typeof expected==='string'&&/^[a-f0-9]{64}$/.test(expected)&&confirmationWitness(d,legacy,id)===expected
}
function checkedDir(s:string){try{const v=fs.lstatSync(s);if(!v.isDirectory()||v.isSymbolicLink())throw Error();return true}catch(e:any){if(e?.code==='ENOENT')return false;throw Error('偏好目录不可用')}}
export class ConversationPreferences{
 readonly key?:string;readonly dir?:string;private volatile:Doc;private cached?:{tag:string;doc:Doc}
 private readonly writer?:()=>boolean
  constructor(dataDir:string,scope?:string,writer?:()=>boolean){this.writer=writer;this.key=scope;this.dir=profilePaidDir(dataDir,scope);this.volatile=fresh(scope??'volatile')}
 private read():Doc{
  if(!this.dir||!this.key)return this.volatile
  if(!checkedDir(path.dirname(this.dir))||!checkedDir(this.dir))return fresh(this.key)
  const upgraded=path.join(this.dir,'conversation-settings-112.json'),file=fs.existsSync(upgraded)?upgraded:path.join(this.dir,'conversation-settings-v1.json')
  let st:fs.BigIntStats;try{st=fs.lstatSync(file,{bigint:true})}catch(e:any){if(e?.code==='ENOENT')return fresh(this.key);throw e}
  if(!st.isFile()||st.isSymbolicLink()||st.size<2n||st.size>BigInt(MAX_BYTES))throw Error('偏好存储不可用')
  const tag=[st.ino,st.size,st.mtimeNs,st.ctimeNs].join(':');if(this.cached?.tag===tag)return this.cached.doc
  const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0));try{
   const checked=fs.fstatSync(fd,{bigint:true});if(!checked.isFile()||checked.size!==st.size||checked.ino!==st.ino||checked.mtimeNs!==st.mtimeNs)throw Error('偏好正在更新')
   const b=Buffer.alloc(Number(checked.size)+1);if(fs.readSync(fd,b,0,b.length,0)!==Number(checked.size))throw Error('偏好长度不符')
   const doc=normalizeDoc(JSON.parse(b.subarray(0,Number(checked.size)).toString('utf8')),this.key);this.cached={tag,doc};return doc
  }finally{fs.closeSync(fd)}
 }
 private edit(fn:(d:Doc)=>void){
  if(this.writer&&!this.writer())throw Error('档案写入未获准')
  if(!this.dir||!this.key){const next=structuredClone(this.volatile);fn(next);this.volatile=next;return}
  const dir=this.dir,parent=path.dirname(dir);if(!checkedDir(parent))fs.mkdirSync(parent,{recursive:true,mode:0o700});if(!checkedDir(parent))throw Error('偏好目录不可用')
  if(!checkedDir(dir)){if(fs.readdirSync(parent).length>=256)throw Error('设置档案数已达上限');try{fs.mkdirSync(dir,{mode:0o700})}catch(e:any){if(e?.code!=='EEXIST')throw e}}
  if(!checkedDir(dir))throw Error('偏好目录不可用')
  let lock:number|undefined,temp:string|undefined;const lockName=path.join(dir,'.scopes.lock')
  try{if(!this.writer)lock=fs.openSync(lockName,'wx',0o600);const d=structuredClone(this.read());fn(d);const raw=Buffer.from(JSON.stringify(d));if(raw.length>MAX_BYTES)throw Error('设置容量已达上限')
   temp=path.join(dir,'scopes-'+randomUUID()+'.tmp');const out=fs.openSync(temp,'wx',0o600);try{fs.writeFileSync(out,raw);fs.fsyncSync(out)}finally{fs.closeSync(out)}
   fs.renameSync(temp,path.join(dir,'conversation-settings-112.json'));temp=undefined;this.cached=undefined
  }finally{if(temp)try{fs.unlinkSync(temp)}catch{};if(lock!==undefined){fs.closeSync(lock);try{fs.unlinkSync(lockName)}catch{}}}
 }
 view(legacy:PluginPreferences,id?:string,strict=false){try{return compose(this.read(),legacy,id)}catch(e){if(strict)throw e;return compose(fresh(this.key??'volatile'),{...DEFAULT_PREFERENCES,paused:true,firstRunNoticeAck:false,factsOnly:true,aiParticipation:'local-only'},id)}}
 confirmationWitness(legacy:PluginPreferences,id?:string):string{return confirmationWitness(this.read(),legacy,id)}
 /** A confirmed route fingerprint is only a scope constraint, never payment consent.
  * A missing/corrupt approval cannot authorize full participation after a route change.
  * Explicit session policy/route uses its session guard; pure inheritance uses profile guards. */
 fullRouteApprovals(legacy:PluginPreferences,id?:string):readonly string[]{
  try{
   const d=this.read(),m=compose(d,legacy,id)
   if(m.prefs.aiParticipation!=='full'||!m.prefs.firstRunNoticeAck)return []
   const row=id?d.rows[canonical(id)]:undefined
   const explicit=!!row&&(own(row.values,'aiParticipation')||own(row.values,'summaryModel'))
   return [...(explicit?row?.fullRoutes??[]:d.fullRoutes??[])]
  }catch{return []}
 }
 /** Pure prospective view used only by the owner's short-lived confirmation request.
  * Validate CAS against current stored values before deriving an intended route.
  * Never write, reserve budget, change an override, or grant authorization here. */
 previewDefaults(legacy:PluginPreferences,raw:unknown,expected?:unknown){
  const d=structuredClone(this.read()),p=checkedPreferencePatch(raw,'profile')
  compare(d,legacy,Object.keys(p),p,expected)
  const before=compose(d,legacy).prefs,witness=confirmationWitness(d,legacy)
  for(const [k,v] of Object.entries(p))if(k!=='cacheRetention')(d.defaults as any)[k]=v
  const after=compose(d,legacy).prefs
  return {before,after,witness}
 }
 previewSession(legacy:PluginPreferences,sid:string,raw:unknown,reset=false,expected?:unknown){
  const d=structuredClone(this.read()),patch=reset?{}:checkedPreferencePatch(raw,'session',true)
  const cols=reset?[...SESSION_PREFERENCE_KEYS]:Object.keys(patch)
  const cmp=reset?Object.fromEntries(cols.map(k=>[k,null])):patch
  compare(d,legacy,cols,cmp,expected,sid)
  const key=canonical(sid),before=compose(d,legacy,sid).prefs,witness=confirmationWitness(d,legacy,sid),old=d.rows[key]
  const values:SessionPreferenceOverrides=reset?{}:{...old?.values}
  if(!reset)for(const [k,v] of Object.entries(patch)){if(v===null)delete (values as any)[k];else (values as any)[k]=v}
  d.rows[key]={values,after:old?.after??0}
  const after=compose(d,legacy,sid).prefs
  return {before,after,witness}
 }
 detail(legacy:PluginPreferences,id:string):SessionPreferenceView{const {defaults,overrides,prefs}=this.view(legacy,id,true);return {scope:'session',sessionId:id,expected:expectedView(defaults,overrides,prefs),preferences:structuredClone(prefs),defaults:structuredClone(defaults),overrides:structuredClone(overrides),overrideKeys:SESSION_PREFERENCE_KEYS.filter(k=>own(overrides,k)),inheritedKeys:SESSION_PREFERENCE_KEYS.filter(k=>!own(overrides,k))}}
 setDefaults(legacy:PluginPreferences,raw:unknown,now:number,expected?:unknown,confirmed=false,expectedWitness?:string,confirmedRoutes?:readonly string[]){const p=checkedPreferencePatch(raw,'profile');if(!Object.keys(p).length)return
  this.edit(d=>{compare(d,legacy,Object.keys(p),p,expected);const priorDoc=structuredClone(d),before=compose(d,legacy).prefs;for(const [k,v] of Object.entries(p))if(k!=='cacheRetention')(d.defaults as any)[k]=v
   const after=compose(d,legacy).prefs;
   // Global route changes may expand an explicitly-full session that inherits the route.
   const fullInheritsRoute=own(p,'summaryModel')&&Object.values(d.rows).some(r=>r.values.aiParticipation==='full'&&!own(r.values,'summaryModel'))
   const validGrant=confirmedRoutes!==undefined&&confirmedWitnessMatches(priorDoc,legacy,undefined,confirmed,expectedWitness)
   if((requiresFullConfirmation(before,after)||fullInheritsRoute&&!settingSame(meaningfulPreference('summaryModel',before),meaningfulPreference('summaryModel',after)))&&!validGrant)throw new PreferenceConflict(true)
   if(after.aiParticipation==='full'&&validGrant)d.fullRoutes=checkedFullRoutes(confirmedRoutes)
   else if(after.aiParticipation!=='full')delete d.fullRoutes
   if(before.firstRunNoticeAck&&!after.firstRunNoticeAck){delete d.fullRoutes;for(const r of Object.values(d.rows))delete r.fullRoutes}
   for(const k of schedKeys)if(!settingSame(meaningfulPreference(k,before),meaningfulPreference(k,after)))d.marks[k]=now})
 }
 setSession(legacy:PluginPreferences,sid:string,raw:unknown,now:number,reset=false,expected?:unknown,confirmed=false,expectedWitness?:string,confirmedRoutes?:readonly string[],remember=false){const patch=reset?{}:checkedPreferencePatch(raw,'session',true)
  this.edit(d=>{const cols=reset?[...SESSION_PREFERENCE_KEYS]:Object.keys(patch);const cmp=reset?Object.fromEntries(cols.map(k=>[k,null])):patch;compare(d,legacy,cols,cmp,expected,sid);const priorDoc=structuredClone(d),key=canonical(sid),before=compose(d,legacy,sid).prefs,old=d.rows[key],values:SessionPreferenceOverrides=reset?{}:{...old?.values}
   if(!reset)for(const [k,v] of Object.entries(patch)){if(v===null)delete (values as any)[k];else (values as any)[k]=v}
   if(!old&&!Object.keys(values).length)return;if(!old&&Object.keys(d.rows).length>=MAX_ROWS)throw Error('会话覆盖数已达上限，未保存')
   const row:Row=d.rows[key]={values,after:old?.after??0,...(old?.fullRoutes?{fullRoutes:[...old.fullRoutes]}:{})};const after=compose(d,legacy,sid).prefs
   const validGrant=confirmedRoutes!==undefined&&confirmedWitnessMatches(priorDoc,legacy,sid,confirmed,expectedWitness)
   if(requiresFullConfirmation(before,after)&&!validGrant)throw new PreferenceConflict(true)
   if(remember){
    const defaults=compose(priorDoc,legacy).prefs
    if(!validGrant||confirmedRoutes.length!==1||patch.aiParticipation!=='full'||defaults.aiParticipation!=='full'||!after.firstRunNoticeAck||
      (defaults.summaryModel?.mode??'follow')!=='follow'||own(values,'summaryModel'))throw new PreferenceConflict(true)
    d.fullRoutes=checkedFullRoutes([...new Set([...(d.fullRoutes??[]),...confirmedRoutes])])
    // This chat now follows the same policy as future inheriting chats.
    delete values.aiParticipation
   }
   if(after.aiParticipation==='full'&&validGrant&&(own(values,'aiParticipation')||own(values,'summaryModel')))row.fullRoutes=checkedFullRoutes(confirmedRoutes)
   else if(after.aiParticipation!=='full'||!own(values,'aiParticipation')&&!own(values,'summaryModel'))delete row.fullRoutes
   if(schedKeys.some(k=>!settingSame(meaningfulPreference(k,before),meaningfulPreference(k,after))))row.after=now
   if(!Object.keys(values).length&&!row.after)delete d.rows[key]})
 }
}
