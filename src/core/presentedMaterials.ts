/**
 * FIX20: Native presentation receipts, not file edits or model claims.
 * Keep only ephemeral keyed hashes for deduplication in the current turn.
 * Never read opened files/descriptions, retain source paths, or project IDs.
 */
import type { ToolActivity } from './types.ts'
import { ownValue, publicBoundary, publicPart } from './publicReceiptScope.ts'
import { safePublicTarget } from './fileOutcome.ts'
import { isPrivateTargetPath } from './privateTarget.ts'

const MAX_BATCH = 128
const MAX_IDENTITIES = 4096
const MAX_PATH = 4096
export interface PresentationOwner {t:number;step:number;seq:number;tool:ToolActivity}
export interface AdmittedPresentation {count:number|undefined}
const ordinal=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0&&!Object.is(v,-0)
const identity=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256&&!/[\p{Cc}\p{Cf}\p{Cs}]/u.test(v)

function inScopePart(v:unknown,sid:string,turn:number,step:number):v is Record<string,unknown>{
  if(!publicPart(v))return false
  const field=(key:string,value:unknown)=>{
    const desc=Object.getOwnPropertyDescriptor(v,key)
    return desc?Object.hasOwn(desc,'value')&&desc.value===value:!(key in v)
  }
  return ['sessionId','rootSessionId','sourceSessionId','ownerSessionId','rootId'].every(k=>field(k,sid))&&
    field('turn',turn)&&field('turnId',sid+'#t'+turn)&&field('step',step)&&field('stepId','t'+turn+':s'+step)&&field('scope',undefined)
}

/** Canonical native absolute path identity only. Do not resolve filesystem
 * aliases or guess cwd. Preserve filename case and Unicode distinctions; an
 * identical basename in another directory is not the same receipt target.
 */
function materialIdentity(raw:unknown):string|undefined {
  if(typeof raw!=='string'||raw.length<2||raw.length>MAX_PATH||
    raw!==raw.trim()||/[\p{Cc}\p{Cf}\p{Cs}]/u.test(raw)||isPrivateTargetPath(raw))return
  const windows=/^[A-Za-z]:[\\/]/u.test(raw)
  if(!windows&&(!raw.startsWith('/')||raw.startsWith('//')||raw.includes('\\')))return
  const p=windows?raw[0].toLowerCase()+raw.slice(1).replace(/\\/gu,'/'):raw
  const tail=windows?p.slice(2):p
  if(!tail.startsWith('/')||tail.startsWith('//')||tail.endsWith('/')||
    tail.split('/').slice(1).some(v=>!v||v==='.'||v==='..'||windows&&(/[<>:"|?*]/u.test(v)||/[. ]$/u.test(v))))return
  // Existing privacy policy rejects absolute drive prose. Evaluate only the
  // rooted tail for public-target checks after the absolute privacy gate.
  if(!safePublicTarget(tail))return
  return p
}

type Crypto=typeof import('node:crypto')
export class PresentedMaterials {
  #keys?:Set<string>
  #key?:Uint8Array
  #crypto?:Crypto
  #exhausted=false

  reset():void{
    this.#key?.fill(0)
    this.#key=undefined
    this.#keys=undefined
    this.#crypto=undefined
    this.#exhausted=false
  }

  /** Ambiguous owner evidence invalidates the current turn count; a fresh turn can start again. */
  invalidate():void{this.reset();this.#exhausted=true}

  /** One trusted native envelope and a previously admitted live call. The
   * builder checks that the owner is still indexed by exact object identity,
   * and that the native turn/step is still open. Failed/late/foreign calls,
   * replacement events and ordinary tool results cannot authorize a receipt.
   */
  observe(event:unknown,sid:string,turn:number,owner:PresentationOwner|undefined,previousLatestSeq:number):AdmittedPresentation|undefined {
    try {
      if(ownValue(event,'type')!=='deliverables/presented'||!owner||!ordinal(turn)||!ordinal(owner.t)||
         owner.t!==turn||!ordinal(owner.step)||!ordinal(owner.seq)||!publicBoundary(event,sid,turn,owner.step))return
      const data=ownValue(event,'data'),seq=ownValue(event,'seq'),callID=ownValue(data,'callId'),tool=owner.tool
      if(!ordinal(seq)||seq<=previousLatestSeq||seq<=owner.seq||ownValue(data,'turn')!==turn||!identity(callID)||
        tool.toolName!=='present'||tool.toolCallId!==callID||tool.sessionId!==sid||tool.turnId!==sid+'#t'+turn||
        tool.stepId!=='t'+turn+':s'+owner.step||tool.seq!==owner.seq||tool.resultSeq!==undefined||tool.endedAt!==undefined||
        tool.isError===true)return
      const files=ownValue(data,'files')
      if(!Array.isArray(files)||Object.getPrototypeOf(files)!==Array.prototype||!files.length||files.length>MAX_BATCH)return
      // Prove every row's public metadata before reading even a path. Never
      // look at description (including an accessor). Mixed scopes fail closed.
      for(let i=0;i<files.length;i++){
        if(!inScopePart(Object.getOwnPropertyDescriptor(files,String(i))?.value,sid,turn,owner.step))return
      }
      if(this.#exhausted)return {count:undefined}
      const crypto=this.#crypto??(globalThis as any).process?.getBuiltinModule?.('node:crypto') as Crypto|undefined
      if(!crypto||typeof crypto.createHmac!=='function'||typeof crypto.randomBytes!=='function')return
      const key=this.#key??crypto.randomBytes(32)
      const batch=new Set<string>()
      for(let i=0;i<files.length;i++){
        const row=Object.getOwnPropertyDescriptor(files,String(i))?.value
        const path=materialIdentity(ownValue(row,'path'))
        if(!path){if(!this.#key)key.fill(0);return}
        batch.add(crypto.createHmac('sha256',key).update(path,'utf8').digest('hex'))
      }
      this.#key=key;this.#crypto=crypto
      const keys=this.#keys??new Set<string>()
      let additional=0
      for(const hash of batch)if(!keys.has(hash))additional++
      if(keys.size+additional>MAX_IDENTITIES){
        this.reset();this.#exhausted=true
        // No truncated number masquerading as the exact admitted count.
        return {count:undefined}
      }
      for(const hash of batch)keys.add(hash)
      this.#keys=keys
      return {count:keys.size}
    }catch{return undefined}
  }
}
