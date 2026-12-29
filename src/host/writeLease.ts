/** A kernel-backed, local profile writer lease. No age heuristic or stale lock-file removal.
 * A crash/closed process automatically relinquishes SQLite's RESERVED byte-range lock. */
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
import {profilePaidDir} from './profileScope.ts'
type Db={exec:(sql:string)=>void;close:()=>void}
const BUSY='同一档案正在另一宿主写入。当前只读，不会发起概括；关闭另一宿主后重新打开插件。'
function regularDir(d:string){if(!fs.existsSync(d))fs.mkdirSync(d,{recursive:true,mode:0o700});const s=fs.lstatSync(d);if(!s.isDirectory()||s.isSymbolicLink())throw Error('invalid-directory')}
function sourceStamp(f:string){try{const s=fs.lstatSync(f,{bigint:true});if(!s.isFile()||s.isSymbolicLink())throw Error('invalid-file');return [s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':')}catch(e:any){if(e?.code==='ENOENT')return 'absent';throw e}}
export class ProfileWriteLease{
 private db?:Db;private ended=false;private pending=0;private closing=false
 reason?:string;readonly dir?:string;directoryTrusted=false
 constructor(base:string,key:string|undefined){
  this.dir=profilePaidDir(base,key)
  if(!this.dir){this.reason='未确认宿主档案；仅在当前进程显示事实，不读取或写入其它档案。';return}
  let opened:Db|undefined
  try{regularDir(base);regularDir(path.dirname(this.dir));regularDir(this.dir)
    const f=path.join(this.dir,'writer-112.sqlite')
    if(fs.existsSync(f)){const st=fs.lstatSync(f);if(!st.isFile()||st.isSymbolicLink())throw Error('invalid-lock')}
    this.directoryTrusted=true
    // require is intentional: embedded runtimes without node:sqlite still load facts and never charge.
    const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite') as {DatabaseSync:new(p:string)=>Db}
    opened=new DatabaseSync(f);opened.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE');this.db=opened;opened=undefined
   }catch(e:any){try{opened?.close()}catch{};this.reason=String(e?.message??'').includes('locked')?BUSY:'无法取得当前档案的安全写入锁；仅显示事实，未调用模型。'}
 }
 get held(){return !!this.db&&!this.ended}
 get admitting(){return this.held&&!this.closing}
 get canSettle(){return this.held}
 holdDispatch(){if(!this.admitting)throw Error(this.reason??BUSY);this.pending++}
 settled(){if(this.pending>0)this.pending--;if(this.closing&&!this.pending)this.release()}
 dispose(){this.closing=true;if(!this.pending)this.release()}
 private release(){if(this.ended)return;this.ended=true;const db=this.db;this.db=undefined
  if(db){try{db.exec('ROLLBACK')}catch{};try{db.close()}catch{}}}
}
/** Legacy D3CD omitted a writer lease. Keep its *profile-identified* numeric accounts on disk.
 * Copy existing valid-size bytes to a new versioned namespace using exclusive creation. The legacy
 * writer cannot overwrite R11.2 receipts. Any new change on the old side makes new admissions fail
 * closed (cooperative exclusion requires all concurrent versions to participate). */
export class LegacyAccountFence {
 readonly dir:string;private readonly manifest:string;private readonly old:Record<string,string>=Object.create(null)
 private snapshots?:Record<string,string>;private invalid=false;readonly persistent:boolean
 constructor(base:string, dir:string|undefined,lease:ProfileWriteLease){
  this.dir=dir?path.join(dir,'guard-112'):'';this.persistent=!!dir;this.manifest=path.join(this.dir,'legacy-account-stamps.json')
  if(!dir)return
  // Do not read unowned summary caches. Unknown historical budget accounts cannot be attributed.
  this.old['unscoped-usage']=path.join(base,'usage-v2.json')
  this.old['meter']=path.join(dir,'usage-v2.json');this.old['routes']=path.join(dir,'route-quality-v1.json');this.old['consent']=path.join(dir,'prefs.json');this.old['scopes']=path.join(dir,'conversation-settings-v1.json')
  try{
   if(fs.existsSync(this.dir)){const stat=fs.lstatSync(this.dir);if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('invalid-guard-directory')}
   if(fs.existsSync(this.manifest)){const st=fs.lstatSync(this.manifest);if(!st.isFile()||st.isSymbolicLink()||st.size>8192)throw Error();const m=JSON.parse(fs.readFileSync(this.manifest,'utf8'));if(m?.v!==1||!m.stamps||Object.keys(this.old).some(k=>typeof m.stamps[k]!=='string'))throw Error();this.snapshots=m.stamps;return}
   if(!lease.admitting)return
   regularDir(this.dir)
   const v:Record<string,string>=Object.create(null);for(const [k,f] of Object.entries(this.old))v[k]=sourceStamp(f)
   // An unidentified old account might contain a budget or an unsettled request. Do not
   // open it to find out: only file existence is considered, no session IDs/contents are read.
   if(v['unscoped-usage']!=='absent')throw Error('unattributed-legacy-budget')
   for(const [k,n] of [['meter','usage-v2.json'],['routes','route-quality-v1.json']] as const){const to=path.join(this.dir,n)
     if(fs.existsSync(to))throw Error('incomplete-migration') // never overwrite prior partial work
     if(v[k]==='absent')continue;const from=this.old[k];if(fs.lstatSync(from).size>(k==='meter'?64*1024*1024:131072))throw Error();fs.copyFileSync(from,to,fs.constants.COPYFILE_EXCL)}
   if(Object.entries(this.old).some(([k,f])=>sourceStamp(f)!==v[k]))throw Error('legacy-updated')
   const fd=fs.openSync(this.manifest,'wx',0o600);try{fs.writeFileSync(fd,JSON.stringify({v:1,stamps:v}));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}this.snapshots=v
  }catch{this.invalid=true}
 }
 consistent(){if(!this.persistent)return false;if(this.invalid||!this.snapshots)return false
   try{return Object.entries(this.old).every(([k,f])=>this.snapshots![k]===sourceStamp(f))}catch{return false}}
}
