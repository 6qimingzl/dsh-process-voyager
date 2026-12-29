/**
 * Paid delivery consent is bound to the *active host profile*, not to a common model
 * name, ambient environment, or Voyager's legacy cache file. Only the digest leaves
 * this module. No DSH profile directories, configs, keys, or providers are read here.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import type { ChildSummaryMode, SummaryModelSelection } from '../core/types.ts'
import { normalizeSummaryModel } from './modelRoutes.ts'

export interface ScopedPaidPrefs {
  firstRunNoticeAck: boolean
  summaryModel: SummaryModelSelection
  childSummaryMode: ChildSummaryMode
  paused: boolean
  factsOnly: boolean
}
const defaults = ():ScopedPaidPrefs => ({
  firstRunNoticeAck:false, summaryModel:{mode:'follow'}, childSummaryMode:'on-open', paused:false, factsOnly:false,
})
const keyRE=/^[0-9a-f]{64}$/
const MAX_PREF_BYTES=8*1024, MAX_PROFILES=256
const dict=(v:unknown):v is Record<string, unknown> => v!==null && typeof v==='object' && !Array.isArray(v)
const own=(v:object,k:string)=>Object.prototype.hasOwnProperty.call(v,k)
const hasCode=(e:unknown,code:string)=>dict(e) && e.code===code
function absolute(v:unknown):string|undefined {
  if(typeof v!=='string'||!v||v.length>4096||v.trim()!==v||/[\x00-\x1f\x7f]/.test(v))return
  // Do not collapse case-sensitive directory names, probe realpath, or merge aliases.
  // Duplicate grants for aliases would be safer than sharing grants across profiles.
  const win=/^[A-Za-z]:[\\/]/.test(v)
  if(!win && (!v.startsWith('/')||v.startsWith('//')||v.includes('\\')))return
  const p=win?path.win32:path.posix, n=p.normalize(v)
  return n.length>p.parse(n).root.length?n.replace(/[\\/]$/,''):n
}
/** In rc.2 profile-boot registers these three fields through ctx.provide('profileContext', ...). */
export function trustedProfileKey(ctx:unknown):string|undefined {
  try{
    if(!dict(ctx)||typeof ctx.get!=='function')return
    const p:unknown=ctx.get('profileContext')
    if(!dict(p)||typeof p.name!=='string'||!p.name||p.name.length>192||p.name.trim()!==p.name||/[\x00-\x1f\x7f/\\]/.test(p.name))return
    const dir=absolute(p.dir), home=absolute(p.home)
    if(!dir||!home)return
    return createHash('sha256').update(JSON.stringify(['dsh-profile-v1',p.name,dir,home])).digest('hex')
  }catch{return}
}
export function profilePaidDir(dataDir:string,profileKey?:string):string|undefined {
  return typeof profileKey==='string'&&keyRE.test(profileKey)?path.join(dataDir,'paid-v1',profileKey):undefined
}
function patchPrefs(base:ScopedPaidPrefs,patch:unknown,complete=false):ScopedPaidPrefs {
  if(!dict(patch))throw Error('invalid-profile-preferences')
  const next:ScopedPaidPrefs={...base,summaryModel:{...base.summaryModel}}
  for(const k of ['firstRunNoticeAck','paused','factsOnly'] as const){
    if(!own(patch,k)&&!complete)continue
    if(typeof patch[k]!=='boolean')throw Error('invalid-profile-preferences')
    next[k]=patch[k]
  }
  if(complete||own(patch,'childSummaryMode')){
    if(patch.childSummaryMode!=='on-open'&&patch.childSummaryMode!=='auto')throw Error('invalid-profile-preferences')
    next.childSummaryMode=patch.childSummaryMode
  }
  if(complete||own(patch,'summaryModel')){
    if(!dict(patch.summaryModel))throw Error('invalid-profile-preferences')
    next.summaryModel=normalizeSummaryModel(patch.summaryModel)
  }
  return next
}
function existingDir(dir:string):boolean {
  try{const st=fs.lstatSync(dir);if(!st.isDirectory()||st.isSymbolicLink())throw Error('profile-prefs-unavailable');return true}
  catch(e){if(hasCode(e,'ENOENT'))return false;throw e}
}
function prepareDir(dir:string){
  const parent=path.dirname(dir)
  if(!existingDir(parent))fs.mkdirSync(parent,{recursive:true,mode:0o700})
  if(!existingDir(parent))throw Error('profile-prefs-unavailable')
  if(existingDir(dir))return
  // Count only plugin-owned namespace entries. Do not open other profiles or evict any.
  const it=fs.opendirSync(parent);let count=0
  try{while(it.readSync()!==null){if(++count>=MAX_PROFILES)throw Error('profile-scope-limit')}}finally{it.closeSync()}
  try{fs.mkdirSync(dir,{mode:0o700})}catch(e){if(!hasCode(e,'EEXIST'))throw e}
  if(!existingDir(dir))throw Error('profile-prefs-unavailable')
}
function readRecord(dir:string,key:string,editing=false):ScopedPaidPrefs {
  if(!existingDir(path.dirname(dir))||!existingDir(dir))return defaults()
  if(!editing&&fs.existsSync(path.join(dir,'.edit.lock')))throw Error('profile-preferences-pending')
  const file=path.join(dir,'prefs.json')
  let fd:number
  try{
    const st=fs.lstatSync(file)
    if(!st.isFile()||st.isSymbolicLink())throw Error('invalid-profile-file')
    fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0))
  }catch(e){if(hasCode(e,'ENOENT'))return defaults();throw e}
  try{
    const st=fs.fstatSync(fd)
    if(!st.isFile()||st.size<2||st.size>MAX_PREF_BYTES)throw Error('invalid-profile-file')
    const buf=Buffer.alloc(st.size+1);let used=0
    while(used<buf.length){const n=fs.readSync(fd,buf,used,buf.length-used,null);if(!n)break;used+=n}
    if(used!==st.size)throw Error('invalid-profile-file')
    const r:unknown=JSON.parse(buf.toString('utf8',0,used))
    if(!dict(r)||r.version!==1||r.scope!==key)throw Error('invalid-profile-file')
    return patchPrefs(defaults(),r.prefs,true)
  }finally{fs.closeSync(fd)}
}
export interface ProfilePaidPrefsStore {
  load():ScopedPaidPrefs
  apply(patch:Partial<ScopedPaidPrefs>):ScopedPaidPrefs
}
/**
 * Sync and narrow: callers can only apply the five consent-relevant fields. Other prefs
 * and legacy caches are never accessed here. Unknown/malformed identities never touch disk.
 * Concurrent processes in one profile serialize edits; different profiles use distinct files.
 */
export function createProfilePaidPrefs(dataDir:string,profileKey?:string):ProfilePaidPrefsStore {
  const dir=profilePaidDir(dataDir,profileKey)
  let volatile=defaults()
  return {
    load(){
      if(!dir||!profileKey)return structuredClone(volatile)
      try{return readRecord(dir,profileKey)}
      catch{return {...defaults(),paused:true}} // corrupt or inaccessible: no dispatch and no silent cloud fallback
    },
    apply(patch){
      if(!dir||!profileKey){volatile=patchPrefs(volatile,patch);return structuredClone(volatile)}
      let lock:number|undefined, temp:string|undefined
      const locked=path.join(dir,'.edit.lock'), file=path.join(dir,'prefs.json')
      try{
        prepareDir(dir)
        // Refuse rather than overwrite another live writer; never clear another process's lock.
        lock=fs.openSync(locked,'wx',0o600)
        const next=patchPrefs(readRecord(dir,profileKey,true),patch)
        const out=JSON.stringify({version:1,scope:profileKey,prefs:next})
        if(Buffer.byteLength(out)>MAX_PREF_BYTES)throw Error('profile-prefs-limit')
        temp=path.join(dir,'.prefs-'+randomUUID()+'.tmp')
        const fd=fs.openSync(temp,'wx',0o600)
        try{fs.writeFileSync(fd,out,'utf8');fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
        fs.renameSync(temp,file);temp=undefined
        return next
      } catch { throw Error('profile-preferences-not-saved') }
      finally {
        if(temp){try{fs.unlinkSync(temp)}catch{/* Only the temporary file created for this edit. */}}
        if(lock!==undefined){try{fs.closeSync(lock)}finally{try{fs.unlinkSync(locked)}catch{/* do not remove unrelated files */}}}
      }
    },
  }
}
