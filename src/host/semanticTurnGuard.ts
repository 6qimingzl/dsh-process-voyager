import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
type Floor={turn:number;seq:number}
const none:Floor={turn:-1,seq:0}
const valid=(n:number)=>Number.isSafeInteger(n)&&n>=0
/** Separate from summaries and usage. One monotone numeric guard per verified
 * session/profile. It records neither receipts/credentials nor request content.
 * The existing profile writer serializes compare + replacement across processes. */
export class SemanticTurnGuard{
 private readonly dir:string|undefined;private readonly writable:()=>boolean
 constructor(dir:string|undefined,writable:()=>boolean){this.dir=dir;this.writable=writable}
 private location(sid:string){if(!this.dir||!this.writable()||typeof sid!=='string'||!sid.length||sid.length>256)return
  const p=this.dir,st=fs.lstatSync(p);if(!st.isDirectory()||st.isSymbolicLink())throw Error()
  return path.join(p,'semantic-once-turn-v1-'+createHash('sha256').update(sid,'utf8').digest('hex')+'.json')}
 read(sid:string):Floor|undefined{
  try{const p=this.location(sid);if(!p)return
   let st:fs.Stats;try{st=fs.lstatSync(p)}catch(e:any){if(e?.code==='ENOENT')return none;throw e}
   if(!st.isFile()||st.isSymbolicLink()||st.size<2||st.size>96)return
   const fd=fs.openSync(p,'r');try{const s=fs.fstatSync(fd);if(s.dev!==st.dev||s.ino!==st.ino||s.size!==st.size)return
    const v=JSON.parse(fs.readFileSync(fd,'utf8'));if(Object.keys(v).sort().join(',')==='seq,turn'&&valid(v.turn)&&valid(v.seq))return {turn:v.turn,seq:v.seq}
   }finally{fs.closeSync(fd)}
  }catch{/* Missing, unsafe or unreadable state never permits a trial. */}
 }
 commit(sid:string,turn:number,seq:number,first:boolean):boolean{
  if(!valid(turn)||!valid(seq))return false
  let tmp:string|undefined
  try{const p=this.location(sid),old=this.read(sid);if(!p||!old||(first?old.turn>=turn:old.turn!==turn))return false
   if(!first&&old.seq>=seq)return true
   tmp=p+'.'+randomUUID()+'.tmp';const fd=fs.openSync(tmp,'wx',0o600)
   try{fs.writeFileSync(fd,JSON.stringify({turn,seq}),'utf8');fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
   fs.renameSync(tmp,p);tmp=undefined
   if(process.platform!=='win32'){const d=fs.openSync(path.dirname(p),'r');try{fs.fsyncSync(d)}finally{fs.closeSync(d)}}
   return true
  }catch{return false}finally{if(tmp)try{fs.unlinkSync(tmp)}catch{}}
 }
}
