/** Metadata-only admission before looking at a command, a user message or a tool result.
 * rc.5 tools/batch publishes the raw call (no surfaceOp), then a tool-role append.
 * The tool-private `meta`, stream and unrecognized blocks are NEVER projected. */
import {privateProse,redactSecrets} from './redact.ts'
import {normalizePath,parseApplyPatchSuccessPaths} from './facts.ts'
import {safePublicTarget} from './fileOutcome.ts'
import {isPrivateTargetPath} from './privateTarget.ts'
import type {FinalReplyDigest} from './types.ts'

const obj=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null)
export const ownValue=(o:unknown,k:string):any=>obj(o)?Object.getOwnPropertyDescriptor(o,k)?.value:undefined
function field(o:Record<string,unknown>,k:string,allow:(v:unknown)=>boolean){const d=Object.getOwnPropertyDescriptor(o,k);return d?Object.hasOwn(d,'value')&&allow(d.value):!(k in o)}
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256&&!/[\p{Cc}\p{Cf}\p{Cs}]/u.test(v)
const ord=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0&&!Object.is(v,-0)
function safeLine(v:unknown):v is string{return typeof v==='string'&&v.length<=524288&&!/<\s*\/?\s*(?:think|analysis|reasoning)\b/iu.test(v)&&!privateProse(v)&&redactSecrets(v)===v}
export function publicPart(v:unknown):v is Record<string,any>{
 return obj(v)&&['hidden','private','modelOnly','model_only','modelFacingOnly','modelOnlyContent','internalOnly','inherited','partial','truncated','interrupted','redacted'].every(k=>field(v,k,x=>x===false||x===undefined))&&
 ['visibility','channel','audience','recipient','recipients','sourceVisibility'].every(k=>field(v,k,x=>x===undefined))
}
function scope(v:unknown,sid:string,t?:number,step?:number):boolean{
 return publicPart(v)&&['sessionId','rootSessionId','sourceSessionId','ownerSessionId','rootId'].every(k=>field(v,k,x=>x===sid))&&
 (t===undefined||field(v,'turn',x=>x===t)&&field(v,'turnId',x=>x===sid+'#t'+t))&&
 (step===undefined||field(v,'step',x=>x===step)&&field(v,'stepId',x=>x==='t'+t+':s'+step))&&field(v,'scope',x=>x===undefined)
}
export function publicBoundary(e:unknown,sid:string,t:unknown,step?:unknown):boolean{
 return ord(t)&&(step===undefined||ord(step))&&scope(e,sid,t,step as number|undefined)&&field(e as Record<string,unknown>,'surfaceOp',v=>v===undefined)&&
  scope(ownValue(e,'data'),sid,t,step as number|undefined)&&ord(ownValue(e,'seq'))&&ord(ownValue(e,'time'))
}
/** Return copied, allowlisted text data only after ALL blocks pass metadata checks. Never call an accessor. */
function blocks(holder:Record<string,any>,strictText:boolean,inScope:(v:unknown)=>boolean,allowUserImage=false){
 const source=ownValue(holder,'content');if(!Array.isArray(source)||source.length>512)return
 const safe:Record<string,any>[]=[];let chars=0
 for(let i=0;i<source.length;i++){const b=Object.getOwnPropertyDescriptor(source,String(i))?.value;if(!publicPart(b)||!inScope(b))return
  // Only user input may include a separate native image attachment. Keep the
  // independently public text; never access, copy, describe or interpret the image.
  const type=ownValue(b,'type')
  if(allowUserImage&&type==='image'){
   const attachment=Object.getOwnPropertyDescriptor(b,'attachment')
   if(!attachment||!Object.hasOwn(attachment,'value'))return
   continue
  }
  if(type!=='text')return;safe.push(b)}
 const result=[]
 for(const b of safe){const text=ownValue(b,'text'); if(typeof text!=='string'||(chars+=text.length)>524288||/<\s*\/?\s*(?:think|analysis|reasoning)\b/iu.test(text)||strictText&&!safeLine(text))return;result.push({type:'text',text})}
 return result
}
// A nested dsh-baton workspace adds a transport header before the actual
// user message. Drop only this complete header. The remainder still passes
// the ordinary public-input checks; never carry a path to the model.
function withoutFolderHeader(text:string){
 if(!text.startsWith('(Working folder for this task: '))return text
 const m=/^\(Working folder for this task: ([A-Za-z]:\\[^\r\n<>]{1,400}?)\. Run every command there: set each shell command's working directory to \1, or cd into it first\. "The current directory", "here" and relative paths below all mean \1; this session opened in ([A-Za-z]:\\[^\r\n<>]{1,400}?), a folder that contains it\.\)\r?\n\r?\n/u.exec(text)
 if(!m||!m[1].startsWith(m[2]+'\\')||/[\x00-\x1F]/u.test(m[1])||m[1].split('\\').some(p=>p==='..'||p==='.'))return text
 return text.slice(m[0].length)
}
export function publicUserInput(e:unknown,sid:string,t:number){
 if(!scope(e,sid,t)||ownValue(e,'type')!=='user/message'||ownValue(e,'surfaceOp')!=='append')return
 const d=ownValue(e,'data');if(!scope(d,sid,t)||ownValue(d,'role')!=='user'||!id(ownValue(d,'id')))return
 const s=ownValue(d,'source');if(!scope(s,sid,t)||ownValue(s,'kind')!=='user')return
 const raw=blocks(d,false,b=>scope(b,sid,t),true)
 if(!raw?.length)return
 const content=raw.map((b,i)=>({type:b.type,text:i===0?withoutFolderHeader(b.text):b.text}))
 if(content.some(b=>!safeLine(b.text)))return
 if(raw[0]?.text.startsWith('(Working folder for this task: ')&&
     (content[0].text===raw[0].text||!content[0].text.trim()||content.some(b=>/[A-Za-z]:[\\/]/u.test(b.text))))return
 return content?{role:'user',id:ownValue(d,'id'),source:{kind:'user'},content}:undefined
}
const MD_LINK=/!?\[([^\]\r\n]{1,240})\]\(\s*(<[^>\r\n]{1,500}>|[^)\r\n]{1,500})\s*\)/gu
// DSH also emits Markdown destinations like </D:/folder/file.md#L1>.
// Match only the link target. A bare path or private label still fails safeLine.
const LOCAL_DEST=/^(?:\/?[A-Za-z]:[\\/]|file:\/\/|\\\\[^\\/\s]+[\\/]|~[\\/]|\.{1,2}[\\/])/u
const LOCAL_AUTOLINK=/<((?:[A-Za-z]:[\\/]|file:\/\/\/?)[^<>\r\n]{1,400})>/gu
function baseName(p:string):string{
 const bits=p.replace(/\\/gu,'/').replace(/\/+$/u,'').split('/').filter(Boolean)
 return bits.at(-1)??''
}
/**
 * FIX14: a public final reply may link to a workspace file with its absolute
 * local path as the Markdown destination. Keep the human-facing link label
 * (normally just the file name) and drop the destination; never keep the raw
 * absolute path. Every other private-prose / secret / UNC / mailbox rule still
 * applies to the remaining text unchanged.
 */
export function stripLocalPathLinks(text:string):string{
 if(typeof text!=='string')return ''
 let out=text.replace(MD_LINK,(whole:string,_label:string,dest:string)=>{
  const d=dest.replace(/^<|>$/gu,'').trim()
  return (LOCAL_DEST.test(d)||/^\/(?:Users|home)\/[^/]+\//u.test(d))?whole.slice(whole.indexOf('[')+1,whole.indexOf('](')):whole
 })
 out=out.replace(LOCAL_AUTOLINK,(whole:string,raw:string)=>{
  const name=baseName(raw)
  return name&&safeLine(name)?name:whole
 })
 return out
}
/** Public final-reply text or undefined: path-link destinations are stripped,
 * every other private-content rule of `safeLine` remains fully enforced. */
export function publicReplyText(text:unknown):string|undefined{
 if(typeof text!=='string')return
 const clean=stripLocalPathLinks(text)
 return safeLine(clean)?clean:undefined
}
export const FINAL_REPLY_DIGEST_MAX=1600
const REPLY_NEGATION=/(?:未|没有|没(?:有|能|法|被)?|无法|不能|不可|不得|不应|不再|尚未|暂未|缺(?:乏|少)?|不足|超出|超过|超预算|超时|落选|淘汰|禁入|禁止|取消|失败|风险|限制|仅限|只在|唯一|不含|不包含|除外|不构成|无(?:合规|可行|法|保障|障碍|效)|暂缓|不推荐|不保证|勿|无需|不需要|\b(?:not|never|no|cannot|can't|without|except|limit|missing|fail(?:ed|ure)?|exceed(?:ed)?)\b)/iu
/**
 * Keep whole public sentences in source order. Reserve room for the latest
 * decision before filling the introduction, and make gaps explicit. Fences,
 * quoted examples and table rows must never become free-standing claims.
 */
export function publicReplyDigest(text:string,max=FINAL_REPLY_DIGEST_MAX):FinalReplyDigest{
 const normalized=typeof text==='string'?text.replace(/\r\n?/gu,'\n').replace(/[ \t]+$/gmu,'').trim():''
 const totalChars=Array.from(normalized).length
 const cap=Math.max(200,Math.min(Number.isFinite(max)?Math.floor(max):FINAL_REPLY_DIGEST_MAX,4000))
 if(!normalized||totalChars<=cap)return {text:normalized,totalChars,truncated:false,omittedChars:0}
 type Chunk={start:number;end:number;length:number;section:number;kind:'correction'|'result'|'limit'|'ordinary'}
 const chunks:Chunk[]=[]
 let fence='',offset=0,section=-1
 const rows=normalized.split('\n')
 for(let rowNo=0;rowNo<rows.length;rowNo++){
  const row=rows[rowNo]!
  const begin=offset;offset+=row.length+1
  const trimmed=row.trim()
  if(!trimmed)continue
  const mark=/^(`{3,}|~{3,})/u.exec(trimmed)?.[1]
  if(fence){
    if(mark&&mark[0]===fence[0]&&mark.length>=fence.length&&trimmed===mark)fence=''
    continue
  }
  if(mark){fence=mark;continue}
  if(trimmed.startsWith('>')||/^ {4}/u.test(row))continue
  // Tables are indivisible: keep headings, labels and row alignment or
  // omit them together. Never expose a separated cell as a conclusion.
  if(/^\|.*\|$/u.test(trimmed)){
   while(rowNo+1<rows.length&&/^\|.*\|$/u.test(rows[rowNo+1]!.trim()))offset+=rows[++rowNo]!.length+1
   const table=normalized.slice(begin,offset-1)
   const kind=/(?:结果|结论|推荐|判定|建议|verdict|decision)/iu.test(trimmed)?'result':'ordinary'
   chunks.push({start:begin,end:offset-1,length:Array.from(table).length,section,kind})
   continue
  }
  const heading=/^#{1,6}\s+/u.test(trimmed)
  if(heading)section=chunks.length
  for(const m of row.matchAll(/[^。！？!?]+[。！？!?]*/gu)){
   const value=m[0],start=begin+m.index!,end=start+value.length
   const cue=value.trim().replace(/^(?:#{1,6}\s+|[-*+]\s+|\*\*)/u,'')
   const kind=/^(?:更正|修正|更新后|最终确认)[：:]/u.test(cue)?'correction':
     /^(?:结论|最终结论|结果|最终结果|决定|小计|合计|推荐|改选|建议|最终采用|最终选择|最终确认|最终决定|确认范围|已确认范围|final result|conclusion)/iu.test(cue)?'result':
     REPLY_NEGATION.test(cue)?'limit':'ordinary'
   chunks.push({start,end,length:Array.from(value).length,section,kind})
  }
 }
 const keep=new Set<number>()
 let room=cap-2
 // Charge the full gap cost for every fragment, even if adjacent.
 const include=(i:number)=>{
  const c=chunks[i]
  if(!c||keep.has(i))return
  const header=c.section>=0&&c.section!==i&&!keep.has(c.section)?chunks[c.section]:undefined
  const cost=c.length+3+(header?header.length+3:0)
  if(cost>room)return
  if(header)keep.add(c.section)
  keep.add(i);room-=cost
 }
 let lastCorrection=-1,lastVerdict=-1
 for(let i=chunks.length-1;i>=0;i--){
  const kind=chunks[i].kind
  if(kind==='correction'&&lastCorrection<0)lastCorrection=i
  if(kind==='result'&&lastVerdict<0)lastVerdict=i
 }
 // If a named final section exists, preserve it as a single contiguous
 // passage. A passage must not lose its heading to a gap marker.
 const finalSection=chunks.reduce((best,c,i)=>c.section===i&&
   /^#{1,6}\s+(?:[一二三四五六七八九十0-9]+[、.．]\s*)?(?:最终结论|最终决定|最终结果|最终建议|最后结论|final (?:decision|conclusion|recommendation))/iu.test(normalized.slice(c.start,c.end).trim())?i:best,-1)
 if(finalSection>=0){
  for(let i=finalSection;i<chunks.length&&chunks[i].section===finalSection;i++){
   if(chunks[i].kind==='ordinary')chunks[i].kind='result'
  }
 }
 const lead=lastCorrection>finalSection?lastCorrection:finalSection>=0?finalSection:lastVerdict
 if(lead>=0){
  include(lead)
  if(lead===finalSection){
   for(let i=lead+1;i<chunks.length&&chunks[i].section===lead&&i<=lead+4;i++){
    include(i)
    if(!keep.has(i))break
   }
  }
  if(chunks[lead+1]?.section===chunks[lead].section&&chunks[lead+1]?.kind==='limit')include(lead+1)
 }
 // A plan at the end must remain explicitly a plan. Include the heading
 // with its obligations before filling the remaining space with older logs.
 if(finalSection>=0){
  const actions=chunks.findIndex((c,i)=>i>finalSection&&c.section===i&&
    /^#{1,6}\s+(?:[一二三四五六七八九十0-9]+[、.．]\s*)?(?:待办|下一步|后续计划|待确认事项|next steps?|todo)/iu.test(normalized.slice(c.start,c.end).trim()))
  if(actions>=0)for(let i=actions+1;i<chunks.length&&i<=actions+3&&chunks[i].section===actions;i++)include(i)
 }
 const missingCorrection=lead>=0&&(!keep.has(lead)||lead===finalSection&&
   chunks[lead+1]?.section===lead&&!keep.has(lead+1))
 if(!missingCorrection){
  include(0)
  for(let i=chunks.length-1;i>=0&&room>0;i--){
   if(chunks[i].kind==='limit'){include(i);if(room<cap*0.68)break}
  }
  for(let i=0;i<chunks.length&&room>0;i++)include(i)
 }
 const ordered=Array.from(keep).sort((a,b)=>a-b)
 let out='',through=0,kept=0
 for(const i of ordered){
  const c=chunks[i]
  const gap=normalized.slice(through,c.start)
  if(gap){if(gap.length<=2&&!gap.trim()){out+=gap;kept+=gap.length}else out+='\n…\n'}
  out+=normalized.slice(c.start,c.end);kept+=c.length;through=c.end
 }
 if(through<normalized.length)out+='\n…'
 out=out.trim()
 const omitted=Math.max(0,totalChars-kept)
 const inconclusive=missingCorrection||!ordered.length
 if(inconclusive)return {text:'…',totalChars,truncated:true,omittedChars:totalChars}
 return {text:out,totalChars,truncated:true,omittedChars:omitted}
}
/** Detached human-facing subset of a canonical model append. Never walk stream,
 * tool arguments, image data, reasoning bodies or arbitrary nested metadata. */
const admittedToolLinks=new WeakMap<object,{call:string;name:string}>()
export const linkedPublicCall=(block:object)=>admittedToolLinks.get(block)
export function publicAssistant(e:unknown,sid?:string){
 const pass=(v:unknown,t?:number,step?:number)=>sid===undefined?publicPart(v):scope(v,sid,t,step)
 if(!pass(e)||ownValue(e,'type')!=='assistant/message'||ownValue(e,'surfaceOp')!=='append')return
 const d=ownValue(e,'data');if(!pass(d))return
 const t=ownValue(d,'turn'),step=ownValue(d,'step');if(!ord(t)||!ord(step)||!pass(e,t,step)||!pass(d,t,step))return
 const m=ownValue(d,'message');if(!pass(m,t,step)||ownValue(m,'role')!=='assistant'||!id(ownValue(m,'id')))return
 const s=ownValue(m,'source');if(!pass(s,t,step)||ownValue(s,'kind')!=='model')return
 const content=ownValue(m,'content');if(!Array.isArray(content)||content.length>512)return
 // A model append can contain a separate reasoning block. Ignore that type, but
 // never present a fraction of one declared incomplete visible statement as final.
 const admitted:Record<string,any>[]=[]
 for(let i=0;i<content.length;i++){
  const b=Object.getOwnPropertyDescriptor(content,String(i))?.value
  if(!obj(b))return
  const type=ownValue(b,'type');if(type!=='text'&&type!=='tool-call')continue
  if(!['partial','truncated','interrupted','inherited'].every(k=>field(b,k,x=>x===false||x===undefined)))return
  if(pass(b,t,step))admitted.push(b)
 }
 const projected=[];let chars=0
 for(const b of admitted){
  const type=ownValue(b,'type')
  if(type==='text'){const text=ownValue(b,'text');const clean=publicReplyText(text);if(clean!==undefined&&(chars+=clean.length)<=524288)projected.push({type:'text',text:clean})}
  else if(type==='tool-call'){
   const block={type:'tool-call'}
   const call=ownValue(b,'id'),name=ownValue(b,'name')
   if(id(call)&&id(name))admittedToolLinks.set(block,{call,name})
   projected.push(block)
  }
 }
 if(!projected.length)return
 return {turn:t,step,message:{role:'assistant',id:ownValue(m,'id'),source:{kind:'model'},content:projected}}
}
export function publicToolCall(e:unknown,sid:string,t:number,step:number){
 if(!publicBoundary(e,sid,t,step)||ownValue(e,'type')!=='tool/call')return
 const d=ownValue(e,'data');if(ownValue(d,'turn')!==t||ownValue(d,'step')!==step)return
 const c=ownValue(d,'callId'),name=ownValue(d,'name');if(!id(c)||!id(name))return
 // Event-level explicit retry links are public call identity (A9-7), never prose.
 const retry:Record<string,string>={}
 for(const k of ['retryOf','retryOfToolCallId','retriedFrom','retryOfCallId','originalToolCallId']){
  const v=ownValue(d,k);if(v===undefined)continue
  if(!id(v))return
  retry[k]=v
 }
 // Identity and duplicate rejection happen in the reducer before reading arguments.
 return {id:c,name,data:d,retry}
}
export function resultMetadata(e:unknown,sid:string){
 if(!scope(e,sid)||ownValue(e,'type')!=='tool/result'||ownValue(e,'surfaceOp')!=='append')return
 const d=ownValue(e,'data');if(!scope(d,sid))return
 const turn=ownValue(d,'turn'),step=ownValue(d,'step');if(!ord(turn)||!ord(step)||!scope(e,sid,turn,step)||!scope(d,sid,turn,step))return
 const m=ownValue(d,'message');if(!scope(m,sid,turn,step)||ownValue(m,'role')!=='tool'||!id(ownValue(m,'id')))return
 const s=ownValue(m,'source'),c=ownValue(m,'toolCallId');if(!scope(s,sid,turn,step)||ownValue(s,'kind')!=='tool'||!id(c)||ownValue(s,'callId')!==c||!field(d,'callId',x=>x===c))return
 return {id:c,turn,step,m,d,sid}
}
/** Credential/private path families never become a confirmed edit target. */
function secretLikeTarget(raw:string):boolean{
 if(isPrivateTargetPath(raw))return true
 const p=raw.replace(/\\/gu,'/'),base=(p.split('/').pop()??'').toLowerCase(),segs=p.toLowerCase().split('/')
 if(segs.some(s=>s==='.ssh'||s==='.aws'||s==='.gnupg'||s==='.env'))return true
 if(/^\.env(?:\..*)?$/iu.test(base))return true
 if(/^(?:id_rsa|id_ed25519|id_ecdsa|id_dsa|credentials?|secrets?)(?:\..*)?$/iu.test(base))return true
 return /\.(?:pem|key|pfx|p12|keystore)$/iu.test(base)
}
/** A per-file addon is only detail corroboration for an explicit native edit
 * receipt (or an independently proven failure); an unknown addon alone stays
 * unknown (B012 / independent source oracle). Prose is inspected transiently
 * only for the receipt marker and is never retained or copied. */
function editAddonCorroborated(m:unknown,sid:string,turn:number,step:number,failureProven:boolean):boolean{
 if(failureProven)return true
 const raw=publicRawText(m,sid,turn,step)
 if(!raw)return false
 return /(?:^|\n)\s*(?:Success\.\s+)?Updated\b|Success\.\s+(?:Edited|Wrote|Saved|Modified)\b/iu.test(raw.slice(0,1024))
}
/** Explicit per-file edit evidence is public only in its minimal, owned shape:
 * `{files:[{path, ok?, status?}]}`. Never copy other data/message fields. */
function projectEditResult(raw:unknown,sid:string,turn:number,step:number){
 if(!obj(raw)||!publicPart(raw)||!scope(raw,sid,turn,step))return
 for(const k of Object.getOwnPropertyNames(raw))if(k!=='files')return
 const files=ownValue(raw,'files');if(!Array.isArray(files)||files.length>512)return
 const projected:Record<string,unknown>[]=[]
 for(let i=0;i<files.length;i++){
  const entry=Object.getOwnPropertyDescriptor(files,String(i))?.value
  if(!obj(entry)||!publicPart(entry)||!scope(entry,sid,turn,step))return
  for(const k of Object.getOwnPropertyNames(entry))if(k!=='path'&&k!=='ok'&&k!=='status')return
  const path=ownValue(entry,'path');if(typeof path!=='string'||path.length===0||path.length>512||/[\p{Cc}\p{Cf}\p{Cs}]/u.test(path))return
  if(secretLikeTarget(path))return
  if(!safeLine(path))return
  if(!field(entry,'ok',v=>typeof v==='boolean'))return
  if(!field(entry,'status',v=>typeof v==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(v)))return
  const ok=ownValue(entry,'ok'),status=ownValue(entry,'status')
  projected.push({path,...(ok===undefined?{}:{ok}),...(status===undefined?{}:{status})})
 }
 return {files:projected}
}
/** Optional owner context for deriving bounded structured facts from a
 * source-trusted receipt whose prose cannot be admitted. Never copies prose.
 * `toolName`/`toolCallId` etc. come from the reducer's own registered call. */
export interface ToolReceiptOwner {
  toolName?: string
  intentCategory?: string
  isStructuredFileEdit?: boolean
  editedPaths?: readonly string[]
  targetPath?: string
}
/** Read only structurally public, scoped text blocks without admitting any of
 * the prose. Returns undefined on any hidden/private/malformed block or a
 * reasoning tag, so derivation never consumes non-public text. */
function publicRawText(holder:unknown,sid:string,turn:number,step:number):string|undefined{
 const source=ownValue(holder,'content');if(!Array.isArray(source)||source.length>512)return
 let text='',chars=0
 for(let i=0;i<source.length;i++){
  const b=Object.getOwnPropertyDescriptor(source,String(i))?.value
  if(!publicPart(b)||!scope(b,sid,turn,step)||ownValue(b,'type')!=='text')return
  const t=ownValue(b,'text');if(typeof t!=='string')return
  if((chars+=t.length)>524288)return
  if(/<\s*\/?\s*(?:think|analysis|reasoning)\b/iu.test(t))return
  text+=t
 }
 return text
}
// The native 'Created file' envelope may correspond to an absolute request.
// Only use its already-owned target, never an arbitrary result-only pathname.
function createdInWorkspace(target:string,result:string,cwd?:string){
 if(!cwd||!target||!result)return false
 const exact=result.replace(/\\/gu,'/').replace(/^[A-Z]/u,c=>c.toLowerCase())
 const root=cwd.replace(/\\/gu,'/').replace(/\/$/u,'').replace(/^[A-Z]/u,c=>c.toLowerCase())+'/'
 const relative=target.startsWith(root)?target.slice(root.length):target
 return !!relative&&fromWorkspace(relative,cwd)===exact
}
function fromWorkspace(relative:string,cwd?:string){
 if(!cwd||!relative||relative.length>512||cwd.length>1024||!safePublicTarget(relative)||secretLikeTarget(relative))return
 const base=cwd.replace(/\\/gu,'/').replace(/\/$/u,'')
 if(!/^[A-Za-z]:\//u.test(base)||!safePublicTarget(base.slice(2))||secretLikeTarget(base))return
 const path=relative.replace(/\\/gu,'/')
 const segments=[...base.slice(3).split('/'),...path.split('/')]
 if(segments.some(v=>!v||v!==v.trim()||v.endsWith('.')||/[:*?"<>|\p{Cc}\p{Cf}]/u.test(v)))return
 return normalizePath(base+'/'+path)
}
/** An explicit apply_patch success list confirms only targets the call already
 * requested (already held as call identity). The list is used transiently; the
 * prose is never retained, and a result-only path can never be admitted.
 * Derivation is limited to a receipt whose ONLY non-public content is those
 * listed paths: after removing the list lines the rest must pass `safeLine`.
 * Any other secret/private prose keeps the whole receipt unknown. */
function confirmedRequestedFromPatch(rawText:string,owner:ToolReceiptOwner,cwd?:string){
 const name=String(owner.toolName??'').toLowerCase()
 if(name!=='apply_patch'&&name!=='ops_apply_patch')return
 const requested=(owner.editedPaths?.length?owner.editedPaths:owner.targetPath?[owner.targetPath]:[])
  .filter((p):p is string=>typeof p==='string'&&p.length>0&&!secretLikeTarget(p)).map(normalizePath).filter(Boolean)
 if(!requested.length)return
 const parsed=parseApplyPatchSuccessPaths(rawText);if(!parsed||!parsed.length)return
 const marker=/(?:Success\.\s+Updated the following files:|Updated the following files:)\s*(?:\r?\n|$)/i.exec(rawText)
 if(!marker)return
 const rest=rawText.slice(marker.index+marker[0].length),lines=rest.split(/\r?\n/),kept:string[]=[],listed:string[]=[]
 let inList=false
 for(const line of lines){
  const m=/^\s*([AMD])\s+(.+?)\s*$/.exec(line)
  if(m){inList=true;listed.push(normalizePath(m[2]));continue}
  if(!inList&&!line.trim()){kept.push(line);continue}
  inList=false;kept.push(line)
 }
 if(!listed.length)return
 // Anything besides the listed path lines must itself be public-safe. Thus a
 // receipt carrying credentials/private prose elsewhere is never promoted to a
 // success fact, even when a success list is also present.
 const remainder=rawText.slice(0,marker.index)+marker[0]+kept.join('\n')
 if(!safeLine(remainder))return
 const listedSet=new Set(listed.filter(Boolean))
 // A credential-like target anywhere in the list fails closed. Ordinary extra
 // result-only paths are simply never admitted (only requested targets are
 // confirmed, so no result-only path can enter the snapshot).
 if([...listedSet].some(l=>secretLikeTarget(l)))return
 const confirmed=[...new Set(requested.filter(p=>listedSet.has(p)||!!cwd&&listedSet.has(fromWorkspace(p,cwd)??'')))]
 if(!confirmed.length)return
 return {files:confirmed.map(path=>({path,ok:true as const}))}
}
/** Location tokens only (never line contents); a withheld receipt never yields
 * `noMatch`, so unavailable prose is never presented as "no results". Mirrors
 * the local searchReceipt whitelist, adds an explicit relative-only and
 * credential-line refusal, and ignores any other line content. */
function derivedSearchLocations(rawText:string,owner:ToolReceiptOwner):string[]|undefined{
 const name=String(owner.toolName??'')
 if(!/^(?:grep|rg|ripgrep)$/i.test(name))return
 const lines=rawText.slice(0,32_768).split(/\r?\n/u),locations:string[]=[]
 for(const line of lines){
  if(/[\p{Cc}\p{Cf}]/u.test(line))continue
  const hit=/^((?:[\p{L}\p{N}_.-]+[\\/])*[\p{L}\p{N}_.-]+\.[\p{L}\p{N}]{1,12}):(\d{1,7}):(.*)$/u.exec(line)
  if(!hit||+hit[2]===0)continue
  const p=hit[1].replace(/\\/gu,'/')
  // Strictly relative: no drive letter, UNC or root; no dot segments; bounded.
  if(p.length>140||/^[A-Za-z]:/.test(p)||p.startsWith('/')||p.split('/').some(x=>x==='.'||x==='..'||!x))continue
  if(!safePublicTarget(p))continue
  const content=hit[3]??''
  // Refuse locations whose line content carries credential material.
  if(/Bearer\s+\S|BEGIN [A-Z ]*PRIVATE KEY|(?:token|secret|password|passwd|api[_-]?key)\s*[:=]\s*\S/iu.test(content)||redactSecrets(content)!==content)continue
  const where=p+':'+hit[2];if(!locations.includes(where))locations.push(where)
  if(locations.length>=8)break
 }
 return locations.length?locations:undefined
}
// A native tool may have returned without any publishable prose. Validate
// ownership and visibility before retaining just that fact. Never copy bytes,
// attachment identifiers, provider metadata or command output from this path.
function arrivalOnly(m:unknown,sid:string,turn:number,step:number,owner:ToolReceiptOwner):boolean{
 if(owner.isStructuredFileEdit||owner.intentCategory==='edit')return false
 const name=owner.toolName??''
 if(['pwsh','bash','ops_bash','shell','exec','load_workspace_dependencies','present'].includes(name)){
  const text=publicRawText(m,sid,turn,step)
  return !!text&&privateProse(text)&&!/<\s*\/?\s*(?:think|analysis|reasoning)\b/iu.test(text)
 }
 if(name!=='read_image'||owner.intentCategory!=='read'||!owner.targetPath)return false
 const parts=ownValue(m,'content')
 if(!Array.isArray(parts)||parts.length!==2)return false
 const a=Object.getOwnPropertyDescriptor(parts,'0')?.value,b=Object.getOwnPropertyDescriptor(parts,'1')?.value
 if(!scope(a,sid,turn,step)||!scope(b,sid,turn,step)||ownValue(a,'type')!=='text'||ownValue(b,'type')!=='image')return false
 const h=ownValue(a,'text'),image=ownValue(b,'attachment')
 if(typeof h!=='string'||h.length>8192||!scope(image,sid,turn,step)||!id(ownValue(image,'attachmentId')))return false
 const match=/^<path>([^<>\r\n]+)<\/path>\r?\n<type>image<\/type>\r?\n<content>\r?\n(image\/[a-z0-9.+-]+) image, (\d+)x(\d+) px, (\d+) bytes\r?\n<\/content>\s*$/iu.exec(h)
 return !!match&&normalizePath(match[1]!)===owner.targetPath&&match[2]===ownValue(image,'mediaType')&&
  ['width','height','bytes'].every((k,i)=>Number(match[i+3])>0&&Number(match[i+3])===ownValue(image,k))
}

export function projectToolResult(e:unknown,found:NonNullable<ReturnType<typeof resultMetadata>>,seq:number,owner?:ToolReceiptOwner,cwd?:string){
 const {d,m,id:c,turn,step,sid}=found
 const links=ownValue(e,'sourceEventSeqs');if(!field(e as Record<string,unknown>,'sourceEventSeqs',v=>v===undefined||Array.isArray(v)&&v.length===1&&Object.getOwnPropertyDescriptor(v,'0')?.value===seq))return
 const raw=ownValue(d,'error'),flag=ownValue(m,'isError');if(flag!==undefined&&typeof flag!=='boolean')return
 let error:Record<string,string>|undefined
 // An optional error envelope cannot contradict its parent receipt.
 // Reject before reading the reason or message, leaving the call unsettled.
 if(!field(d,'error',x=>x===undefined||scope(x,sid,turn,step)&&
   field(x as Record<string,unknown>,'callId',v=>v===c)&&
   field(x as Record<string,unknown>,'toolCallId',v=>v===c)))return
 if(raw!==undefined){
  if(!publicPart(raw))return
  error={}
  for(const k of ['name','code','reason']){
   const v=ownValue(raw,k);if(v===undefined)continue
   // Malformed field shapes still reject the whole receipt. A non-empty string
   // that fails the public line gate still proves failure structurally, but its
   // prose is dropped and never enters the projection, snapshot or model input.
   if(typeof v!=='string')return
   if(safeLine(v))error[k]=v
  }
 }
 // A structured error is authoritative over a missing/false optional flag (R10),
 // while a malformed flag is still rejected above and an empty envelope stays unknown.
 // A non-empty string field proves failure even when that string is withheld.
 const errorSaysFailed=raw!==undefined&&['code','name','reason'].some(k=>typeof ownValue(raw,k)==='string'&&ownValue(raw,k).trim()!=='')
 const receiptFlag=errorSaysFailed?true:flag
 // Per-file addons (data.editResult / legacy message.editResult) are accepted
 // only under the owned allowlist AND as corroboration of an explicit native
 // edit receipt or a proven failure. An unknown addon alone is ignored (B012).
 const addonCorroborated=editAddonCorroborated(m,sid,turn,step,receiptFlag===true)
 const dataEdit=ownValue(d,'editResult'),messageEdit=ownValue(m,'editResult')
  let editResult:ReturnType<typeof projectEditResult>
 if(dataEdit!==undefined){const projected=projectEditResult(dataEdit,sid,turn,step);if(!projected)return;if(addonCorroborated)editResult=projected}
 if(messageEdit!==undefined){const projected=projectEditResult(messageEdit,sid,turn,step);if(!projected)return;if(addonCorroborated&&!editResult)editResult=projected}
 // Arrival and payload have separate authority. The native event link,
 // tool identity and public envelope establish delivery even if the body
 // contains private paths, oversized text or unrenderable attachments.
 const receiptOnly=()=> {
  if(!links||!owner||raw!==undefined||flag!==false||ownValue(d,'editResult')!==undefined||ownValue(m,'editResult')!==undefined)return
  return {type:'tool/result',seq:ownValue(e,'seq'),time:ownValue(e,'time'),surfaceOp:'append',sourceEventSeqs:[seq],
    data:{turn,step,statusOnly:true,arrivalOnly:true,message:{id:ownValue(m,'id'),role:'tool',source:{kind:'tool',callId:c},toolCallId:c,content:[]}}}
 }
 let content=blocks(m,true,b=>scope(b,sid,turn,step))
 // Relative targets can only be resolved against the registered session
 // directory, with a single explicit native link to this exact call.
 const base=links!==undefined&&messageEdit===undefined&&dataEdit===undefined?cwd:undefined
 let statusOnly=false
 let searchLocations:string[]|undefined
 if(!content){
  // The result prose cannot be admitted. Keep only independently established
  // structured facts; never clip, redact or copy the rejected prose itself.
  const rawText=owner&&owner.isStructuredFileEdit===true||owner&&/^(?:grep|rg|ripgrep)$/i.test(String(owner.toolName??''))
   ?publicRawText(m,sid,turn,step):undefined
  if(receiptFlag===true){
   // Explicit failure (flag or owned structured envelope): settle as failed with
   // no result text. A safe structured error summary may survive above.
   content=[]
  }else if(flag===false&&raw===undefined&&owner&&dataEdit===undefined&&messageEdit===undefined&&arrivalOnly(m,sid,turn,step,owner)){
   statusOnly=true;content=[]
  }else if(flag===false&&raw===undefined&&owner?.toolName==='read'&&owner.intentCategory==='read'&&
    !owner.isStructuredFileEdit&&owner.targetPath&&!secretLikeTarget(owner.targetPath)){
   // Native Windows read receipts wrap even ordinary file contents in an
   // absolute path. Only retain the explicit status of a matching public call.
   // No path from the result, file text, or private meta enters the projection.
   const text=publicRawText(m,sid,turn,step)
   const header=text&&/^<path>([A-Za-z]:[\\/][^<>\r\n]+)<\/path>\r?\n<type>file<\/type>\r?\n<content>\r?\n/u.exec(text)
   const resolved=fromWorkspace(owner.targetPath,base)
   if(!header||header[1]!.replace(/\\/gu,'/').replace(/^[A-Z]/u,c=>c.toLowerCase())!==(resolved??owner.targetPath)||
     !safePublicTarget(resolved?owner.targetPath:owner.targetPath.slice(2))||/(?:^|\/)\.{1,2}(?:\/|$)/u.test(owner.targetPath))return receiptOnly()
   content=[]
  }else if(flag===false&&raw===undefined&&owner&&rawText!==undefined){
   if(owner.isStructuredFileEdit===true){
    if(!editResult){
     const created=owner.toolName==='write'&&owner.targetPath&&base&&
       /^<path>([A-Za-z]:[\\/][^<>\r\n]+)<\/path>\r?\n<type>file<\/type>\r?\n<content>\r?\nCreated file\r?\n<\/content>\s*$/u.exec(rawText)
     const derived=created&&owner.targetPath&&createdInWorkspace(owner.targetPath,created[1]!,base)?
       {files:[{path:owner.targetPath,ok:true as const}]}:confirmedRequestedFromPatch(rawText,owner,base)
     if(derived)editResult=derived
     // Any structured file edit whose body cannot be admitted and whose
     // explicit success list cannot be matched to the already-requested paths
     // must stay unknown. Never let a blank receipt fall through to the
     // generic "requested paths -> success" fallback.
     else return receiptOnly()
    }
    content=[]
   }else{
    const derived=derivedSearchLocations(rawText,owner)
    if(!derived)return receiptOnly()
    searchLocations=derived;content=[]
   }
  }else return receiptOnly()
 }
 const message={id:ownValue(m,'id'),role:'tool',source:{kind:'tool',callId:c},toolCallId:c,...(receiptFlag===undefined?{}:{isError:receiptFlag}),content};
 return {type:'tool/result',seq:ownValue(e,'seq'),time:ownValue(e,'time'),surfaceOp:'append',...(links===undefined?{}:{sourceEventSeqs:[seq]}),data:{turn,step,message,...(statusOnly?{statusOnly:true}:{}),...(error?{error}:{}),...(editResult?{editResult}:{}),...(searchLocations?{searchLocations}:{})}}
}
