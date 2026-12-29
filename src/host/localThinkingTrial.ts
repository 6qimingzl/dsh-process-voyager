/** Only explicit validation harnesses can supply this object. Not a user preference, route
 * fallback, or public HTTP field. Native options.num_predict is the combined hard limit;
 * visibleReserve is the planning allowance, NOT an independently enforceable allocation. */
import http from 'node:http'
import https from 'node:https'
import {createHash} from 'node:crypto'
import {StringDecoder} from 'node:string_decoder'
import {plainDigest,LocalControlRejection,type KnownNativeFinish,VERIFIED_OLLAMA_VERSION} from './localControl.ts'
export interface QaThinking {kind:'pinned-native-qa';digest:string;totalCap:1536;visibleReserve:389}
// https://huggingface.co/Qwen/Qwen3.5-4B/blob/851bf6e806efd8d0a36b00ddf55e13ccb7b8cd0a/chat_template.jinja
// Exact bytes: 7756, git blob a585dec894e63da457d9440ec6aa7caa16d20860. Not the 2B template.
export const QWEN4B_NATIVE_TEMPLATE_SHA='a4aee8afcf2e0711942cf848899be66016f8d14a889ff9ede07bca099c28f715'
export const QA_CONTEXT=8192
export interface QaTrialMetrics{contextWindow?:8192;firstFrameMs?:number;firstVisibleMs?:number;loadNs?:number;promptEvalNs?:number;evalNs?:number;totalNs?:number;residentBytes?:number;vramBytes?:number}
export const nativeQaMode='verified-native-thinking-qa' as const
const obj=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const num=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
const key=(s:string)=>s.includes(':')?s:s+':latest'
const hiddenMarkup=/<\s*\/?\s*(?:think|thinking|analysis|reasoning)(?:\s[^>]*)?>|<\|(?:analysis|thinking|reasoning|channel)\|>/i
/** This error is pre-dispatch or an interrupted stream with NO confirmed terminal response.
 * No content or counts inferred; consumers must stop, not resubmit. */
export class QaThinkingProblem extends Error{
 readonly state:string
 constructor(state:'qa-thinking-unsupported'|'qa-control-mismatch'|'qa-loop-aborted'|'qa-stream-invalid'|'qa-stream-incomplete'|'qa-stream-timeout'|'qa-stream-cancelled'){
  super(state);this.name='QaThinkingProblem';this.state=state
 }
}
export function pinQaThinking(input:unknown):QaThinking{
 if(!obj(input)||Object.keys(input).sort().join(',')!=='digest,kind,totalCap,visibleReserve'||input.kind!=='pinned-native-qa'||!plainDigest(input.digest)||input.digest!==plainDigest(input.digest)||input.totalCap!==1536||input.visibleReserve!==389)throw new QaThinkingProblem('qa-thinking-unsupported')
 return Object.freeze({kind:'pinned-native-qa',digest:input.digest,totalCap:1536,visibleReserve:389})
}
export function matchesQaModel(show:unknown,installed:unknown,q:QaThinking):boolean{
 if(!obj(show)||plainDigest(installed)!==q.digest||!obj(show.model_info))return false
 const n=show.model_info['general.parameter_count']
 if(!num(n)||n<3_500_000_000||n>5_000_000_000)return false
 if(show.thinking!==undefined&&(!obj(show.thinking)||!Array.isArray(show.thinking.values)||!show.thinking.values.includes(true)))return false
 // Match the audited GGUF template and actual architecture/parameter count; no tag heuristics.
 return !show.remote_host&&!show.remote_model&&!show.renderer&&!show.parser&&show.template_source==='gguf_chat_template'&&
  Array.isArray(show.capabilities)&&show.capabilities.includes('completion')&&show.capabilities.includes('thinking')&&
  show.details?.format==='gguf'&&show.details.family==='qwen35'&&show.model_info['general.architecture']==='qwen35'&&
  typeof show.template==='string'&&show.template.length>0&&show.template.length<=65536&&createHash('sha256').update(show.template,'utf8').digest('hex')===QWEN4B_NATIVE_TEMPLATE_SHA
}
export function requireQaPlan(state:{nativeSchemaVersion?:string;think?:unknown;controlDigest?:string;qaThinking?:QaThinking},q:QaThinking,budget:unknown,schema:unknown){
 if(!schema||state.nativeSchemaVersion!==VERIFIED_OLLAMA_VERSION||state.think!==true||state.controlDigest!==q.digest||
    state.qaThinking?.digest!==q.digest||budget!==q.totalCap)throw new QaThinkingProblem('qa-control-mismatch')
}
export function requireQaContext(system:string,user:string,schema:Record<string,unknown>){
 // Conservative upper bound for this audited byte-fallback BPE, one system + one user only.
 // Account for the full schema even though native grammar is normally not part of the text.
 // 512 additional tokens protect fixed template/framing. No clipping of facts, prompts, or target IDs.
 if(Buffer.byteLength(system)+Buffer.byteLength(user)+Buffer.byteLength(JSON.stringify(schema))+512+1536>QA_CONTEXT)throw new QaThinkingProblem('qa-control-mismatch')
}
type Bag=Record<string,any>
const native=(v:unknown):KnownNativeFinish|undefined=>v==='stop'||v==='length'||v==='max_tokens'?v:undefined
/** Private opaque fragment digests are bounded and transient. No hidden string is accumulated,
 * written to a report, supplied to another model, or made available to the caller. */
class RepeatGuard{
 private ring:number[]=[];private nonspace=0
 add(s:string):boolean{
  const val=s.trim();if(!val)return false
  const h=createHash('sha256').update(val).digest().readUInt32BE(0);this.ring.push(h);this.nonspace+=Buffer.byteLength(val)
  if(this.ring.length>96)this.ring.shift()
  if(this.nonspace<100)return false
  const a=this.ring
  for(let len=1;len<=10;len++){const n=Math.max(24,6*len);if(a.length<n)continue;let same=true;for(let i=a.length-n+len;i<a.length;i++)if(a[i]!==a[i-len]){same=false;break}if(same)return true}
  return false
 }
}
/** An asynchronous content parser for native Ollama stream frames. A physical response can
 * complete with a rejection, preserving only the ACTUAL terminal counters and native finish. */
class Collector{
 private readonly hidden=new RepeatGuard();private readonly shown=new RepeatGuard()
 private content='';private observed=false;private sawVisible=false;private ended=false;private invalid=false
 private tail:Bag={};private readonly start=performance.now();private first?:number;private firstVisible?:number
 private readonly model:string
 constructor(model:string){this.model=model}
 line(s:string){
  if(!s.trim())return
  if(s.length>65536)throw new QaThinkingProblem('qa-stream-invalid')
  let r:unknown;try{r=JSON.parse(s)}catch{throw new QaThinkingProblem('qa-stream-invalid')}
  if(!obj(r))throw new QaThinkingProblem('qa-stream-invalid')
  if(this.first===undefined)this.first=Math.max(0,Math.round(performance.now()-this.start))
  if(this.ended){this.invalid=true;return}
  if(typeof r.done!=='boolean')throw new QaThinkingProblem('qa-stream-invalid')
  const bad=typeof r.model!=='string'||key(r.model)!==key(this.model)||!!r.remote_host||!!r.remote_model||!!r.error||!obj(r.message)||r.message.role!=='assistant'||r.message.reasoning!==undefined||r.message.reasoning_content!==undefined||r.reasoning!==undefined||r.thinking!==undefined||
    (r.message.images!==undefined&&(!Array.isArray(r.message.images)||r.message.images.length!==0))||
    (r.message.tool_calls!==undefined&&(!Array.isArray(r.message.tool_calls)||r.message.tool_calls.length!==0))||
    (r.message.thinking!==undefined&&typeof r.message.thinking!=='string')||(r.message.content!==undefined&&typeof r.message.content!=='string')
  if(bad&&!r.done)throw new QaThinkingProblem('qa-stream-invalid')
  if(bad)this.invalid=true
  if(!bad){
   const h=r.message.thinking as string|undefined,v=r.message.content as string|undefined
   if(h?.length){
    if(this.sawVisible){if(!r.done)throw new QaThinkingProblem('qa-stream-invalid');this.invalid=true}
    if(h.trim())this.observed=true
    if(this.hidden.add(h)){if(!r.done)throw new QaThinkingProblem('qa-loop-aborted');this.invalid=true}
   }
   if(v?.length){if(this.firstVisible===undefined)this.firstVisible=Math.max(0,Math.round(performance.now()-this.start));this.sawVisible=true;if(this.shown.add(v)){if(!r.done)throw new QaThinkingProblem('qa-loop-aborted');this.invalid=true}
    this.content+=v
    if(this.content.length>32000)throw new QaThinkingProblem('qa-stream-invalid')
   }
  }
  if(r.done){this.ended=true;this.tail={model:r.model,done:true,done_reason:r.done_reason,prompt_eval_count:r.prompt_eval_count,eval_count:r.eval_count,prompt_eval_cached_count:r.prompt_eval_cached_count,
    qaMetrics:{firstFrameMs:this.first,firstVisibleMs:this.firstVisible,...(num(r.load_duration)?{loadNs:r.load_duration}:{}),...(num(r.prompt_eval_duration)?{promptEvalNs:r.prompt_eval_duration}:{}),...(num(r.eval_duration)?{evalNs:r.eval_duration}:{}),...(num(r.total_duration)?{totalNs:r.total_duration}:{})}}}
 }
 finish():Bag{
  if(!this.ended)throw new QaThinkingProblem('qa-stream-incomplete')
  return {...this.tail,qaMalformed:this.invalid,qaThinkingObserved:this.observed,message:{role:'assistant',content:this.content}}
 }
}
/** Only the exact ordinary anonymous QA form (recognized Structured Outputs properties) is disclosed.
 * Unknown, unexpected reasoning-shaped JSON fields are not “visible summaries”. */
function matchesShape(s:unknown,v:unknown):boolean{
 if(!obj(s))return false
 if(s.type==='object'){if(!obj(v)||!obj(s.properties))return false;return Object.keys(v).every(k=>Object.hasOwn(s.properties,k)&&matchesShape(s.properties[k],v[k]))&&(!Array.isArray(s.required)||s.required.every((k:string)=>Object.hasOwn(v,k)))}
 if(s.type==='array')return Array.isArray(v)&&v.length<=16&&v.every(x=>matchesShape(s.items,x))
 if(s.type==='string')return typeof v==='string'&&!hiddenMarkup.test(v)
 if(s.type==='boolean')return typeof v==='boolean'
 return false
}
export function requireQaReceipt(r:Bag,totalCap:number,schema:Bag):void{
 const fin=native(r.done_reason);const reject=(c:'on-usage-unknown'|'on-cap-exceeded'|'on-truncated'|'on-control-unverified'|'on-invalid-output'):never=>{throw new LocalControlRejection(c,fin)}
 if(!num(r.prompt_eval_count)||!num(r.eval_count)||r.eval_count<1)reject('on-usage-unknown')
 if(r.prompt_eval_count+totalCap>QA_CONTEXT||r.eval_count>totalCap)reject('on-cap-exceeded')
 if(fin==='length'||fin==='max_tokens')reject('on-truncated')
 if(r.qaMalformed||r.done!==true||fin!=='stop'||r.qaThinkingObserved!==true)reject('on-control-unverified')
 const text=r.message?.content
 if(typeof text!=='string'||!text.trim()||hiddenMarkup.test(text))reject('on-invalid-output')
 let a:unknown;try{a=JSON.parse(text)}catch{reject('on-invalid-output')}
 if(!matchesShape(schema,a))reject('on-invalid-output')
}
export function nativeQaChat(origin:string,body:Bag,model:string,signal:AbortSignal|undefined):Promise<Bag>{
 const u=new URL(origin)
 if(!['http:','https:'].includes(u.protocol)||!['localhost','127.0.0.1','[::1]'].includes(u.hostname)||u.username||u.password||u.pathname!=='/'||u.search||u.hash||body.model!==model||body.think!==true||body.stream!==true||body.options?.num_predict!==1536||body.options?.num_ctx!==QA_CONTEXT||body.options?.temperature!==0.2||!obj(body.format))throw new QaThinkingProblem('qa-control-mismatch')
 if(signal?.aborted)return Promise.reject(new QaThinkingProblem('qa-stream-cancelled'))
 const wire=u.protocol==='https:'?https:http,agent=u.protocol==='https:'?new https.Agent({keepAlive:false}):new http.Agent({keepAlive:false})
 const input=Buffer.from(JSON.stringify(body))
 if(input.length>24_000){agent.destroy();throw new QaThinkingProblem('qa-control-mismatch')}
 return new Promise((resolve,reject)=>{
  let req:http.ClientRequest|undefined,res:http.IncomingMessage|undefined,closed=false,pending='',bytes=0
  const lines=new Collector(model),dec=new StringDecoder('utf8')
  const fail=(code:'qa-stream-invalid'|'qa-stream-timeout'|'qa-stream-cancelled'|'qa-stream-incomplete')=>complete(new QaThinkingProblem(code))
  function complete(err?:unknown,ok?:Bag){
   if(closed)return;closed=true;clearTimeout(timer);signal?.removeEventListener('abort',abort)
   pending='';if(err){res?.destroy();req?.destroy();reject(err)}else resolve(ok!);agent.destroy()
  }
  const abort=()=>fail('qa-stream-cancelled'),timer=setTimeout(()=>fail('qa-stream-timeout'),105000);timer.unref?.();signal?.addEventListener('abort',abort,{once:true})
  try{
   req=wire.request({hostname:u.hostname==='localhost'?'127.0.0.1':u.hostname.replace(/^\[|\]$/g,''),port:u.port||(u.protocol==='https:'?443:80),path:'/api/chat',method:'POST',agent,...(u.protocol==='https:'&&u.hostname==='localhost'?{servername:'localhost'}:{}),headers:{Host:u.host,'content-type':'application/json',accept:'application/x-ndjson','content-length':String(input.length)}},r=>{
    res=r;const type=r.headers['content-type']?.split(';')[0]?.trim().toLowerCase()
    if(r.statusCode!==200||type!=='application/x-ndjson'){fail('qa-stream-invalid');return}
    r.on('data',(chunk:Buffer)=>{if(closed)return;try{bytes+=chunk.length;if(bytes>1024*1024)throw new QaThinkingProblem('qa-stream-invalid');pending+=dec.write(chunk);let i;while((i=pending.indexOf('\n'))!==-1){const line=pending.slice(0,i);pending=pending.slice(i+1);lines.line(line)}if(pending.length>65536)throw new QaThinkingProblem('qa-stream-invalid')}catch(e){complete(e)}})
    r.on('aborted',()=>fail('qa-stream-incomplete'));r.on('error',()=>fail('qa-stream-incomplete'))
    r.on('end',()=>{if(closed)return;try{pending+=dec.end();if(pending.trim())lines.line(pending);complete(undefined,lines.finish())}catch(e){complete(e)}})
   })
   req.on('error',()=>fail('qa-stream-incomplete'));req.end(input)
  }catch{fail('qa-stream-invalid')}
 })
}
