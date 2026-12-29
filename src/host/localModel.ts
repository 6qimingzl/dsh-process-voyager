/** Host-only transport. Every destination is explicitly loopback; NO proxy,
 * redirects, authentication, server control, weight pull, fallback or unload. */
import http from 'node:http'
import https from 'node:https'
import { canonicalNativeSchema, hasNativeOllamaSchema, schemaMatchesWire, type NativeSchemaOptions } from './nativeSchema.ts'
import { redactSecrets } from '../core/redact.ts'
import type { SummaryModelSelection } from '../core/types.ts'
import type { LlmLike } from './llm.ts'
import {LocalControlRejection,isTemplateOffCandidate,plainDigest,requireControlledReceipt,safeOffCap,VERIFIED_OLLAMA_VERSION,VERIFIED_TEMPLATE_OFF} from './localControl.ts'
import {matchesQaModel,pinQaThinking,requireQaPlan,requireQaContext,QA_CONTEXT,requireQaReceipt,nativeQaChat,QaThinkingProblem,type QaThinking} from './localThinkingTrial.ts'
import {mergeModelMetadata,modelCapabilityKey,type ModelCapabilities,type ModelMeta,type ModelThinking} from '../core/modelCapabilities.ts'
export type ModelRouteOptions=NativeSchemaOptions&{qaThinking?:QaThinking;probeCapabilities?:boolean}
export type LocalSelection = Extract<SummaryModelSelection, {mode:'local'}>
type Dict = Record<string, any>
export const record = (v:unknown):v is Dict => !!v && typeof v === 'object' && !Array.isArray(v)
export function safeModelId(v:unknown):v is string {
  return typeof v === 'string' && v.trim()===v && /^[\p{L}\p{N}][\p{L}\p{N}_.:+/@-]{0,191}$/u.test(v)
    && !v.includes('://') && !v.includes('..') && redactSecrets(v) === v
}
export class ModelProblem extends Error {
  readonly state:string
  constructor(state:string) { super(MESSAGES[state] ?? MESSAGES.unavailable); this.state=state }
}
const MESSAGES:Record<string,string>={
  'hard-cap-required':'本机受控非推理模式需要安全的正整数输出硬上限；未发送请求。',
  'schema-input-mismatch':'所选结构与本次正式请求中的目标或篇幅不一致，未发送。',
  'schema-unsupported':'该接收端未确认支持 Ollama 原生约束。未生成、未改格式或切换模型。',
  'schema-invalid':'只支持过程领航员当前的有界输出结构；未发送自定义内容。',
  'schema-rejected':'本机服务拒绝本次原生结构化请求；未重试普通 JSON 或其他接收端。',
  'thinking-control-rejected':'本机服务拒绝显式关闭思考的请求（HTTP 400/422）；未重试、未改用其他模式。',
  unavailable:'概括模型当前不可用；保留事实，不会改用其他模型。',
  'invalid-selection':'模型设置无效；未发送请求。',
  'invalid-address':'仅支持 HTTP(S) 的 localhost、127.0.0.1 或 [::1]，不允许凭据、查询、片段或自定义路径。',
  'no-model':'请选择或填写一个有效的模型 ID。',
  'invalid-residency':'驻留时间必须为 1–1440 分钟；留空遵循服务默认值。',
  unreachable:'无法连接本机服务，请检查所填地址和服务状态。未启动服务或下载模型。',
  'access-denied':'服务拒绝访问，请通过 DSH 已配置模型复用宿主授权；本插件不接受密钥。',
  'model-missing':'所选模型不在当前可用目录中；请刷新或更换模型。',
  'cloud-model':'此 Ollama 模型标为远程模型；本机模式不会向它生成。',
  'no-models':'目录可达，尚无可用的本机模型。不会自动下载。',
  'no-catalog':'服务没有提供模型目录。可手填已知模型 ID，只有显式试生成才会验证生成能力。',
  'catalog-invalid':'模型目录响应无效或不完整。',
  'catalog-failed':'无法读取当前模型目录，本次未改用其他路由。',
  'catalog-timeout':'查询模型能力超时，本次未发送生成请求。',
  'provider-missing':'当前 DSH 没有注册所选供应商。',
  'unverified-model':'宿主无目录且无法核实该模型，已停止；不会用默认模型替代。',
  'rate-limited':'供应商报告限流（429），已停止本次请求。',
  'credential-unavailable':'DSH 拒绝此路由或凭据不可用。请在宿主中检查；本插件不会读取密钥。',
  'model-changed':'模型响应与所选路由不一致，已忽略结果。',
  redirect:'本机端点返回重定向；为保持目的地不变已停止。',
  'too-large':'本机端点响应超过安全大小上限。',
  'invalid-response':'本机端点未返回有效的模型响应。',
  'cold-timeout':'已安装但未加载的模型首次响应超时；可能仍在加载或繁忙。',
  'generation-timeout':'本机模型生成超时，未重试或改用云端。',
  'out-of-memory':'本机服务报告内存或显存不足。请手动选择更小的已装模型。',
  'context-limit':'模型报告输入超出上下文限制，未重试或改用云端。',
  'service-error':'本机模型服务返回错误，未重试或改用云端。',
  'input-too-large':'概括样本过长，保留事实。',
  cancelled:'已取消模型操作。',
}
export function problem(v:unknown,state='unavailable'):ModelProblem {
  return v instanceof ModelProblem ? v : new ModelProblem(state)
}
export function loopbackBase(protocol:'ollama'|'openai', input:unknown):string {
  if(typeof input !== 'string') throw new ModelProblem('invalid-address')
  // Validate literal spelling BEFORE URL normalization. Do not let parsing turn
  // alternative IP spellings, credentials, backslashes or dot segments into a permitted URL.
  const match=/^(https?):\/\/(localhost|127\.0\.0\.1|\[::1\])(?::([1-9][0-9]{0,4}))?(\/(?:v1\/?|api\/?)?)?$/i.exec(input)
  if(!match || match[3] && Number(match[3])>65535 || input.trim()!==input) throw new ModelProblem('invalid-address')
  const path=(match[4]??'/').toLowerCase().replace(/\/$/,'')
  if(path && path!==(protocol==='ollama'?'/api':'/v1')) throw new ModelProblem('invalid-address')
  const u=new URL(input)
  return u.origin+(protocol==='openai'?'/v1':'')
}
type CallKind='catalog'|'cold'|'generation'
type ApiPath='/api/version'|'/api/tags'|'/api/ps'|'/api/show'|'/api/chat'|'/models'|'/chat/completions'
function httpProblem(status:number,raw:string,kind:CallKind):ModelProblem {
  const snip=raw.slice(0,8192).toLowerCase()
  if(status>=300 && status<400) return new ModelProblem('redirect')
  if(status===401 || status===403) return new ModelProblem('access-denied')
  if(/out of memory|insufficient (?:system |video )?memory|requires more (?:system )?memory|unable to allocate|cuda.*memory/.test(snip)) return new ModelProblem('out-of-memory')
  if(/context length|context window|context.*exceed|prompt.*too long/.test(snip)) return new ModelProblem('context-limit')
  if(status===404 || status===405) return new ModelProblem(kind==='catalog'?'no-catalog':'model-missing')
  return new ModelProblem('service-error')
}
/** Entire request has one absolute deadline; a server cannot keep it alive by dribbling bytes.
 * `rejectControl` classifies HTTP 400/422 for a request that explicitly asked to turn thinking off
 * as a control rejection (never retried, never reclassified as a schema retry). */
function localJson(c:LocalSelection,path:ApiPath,payload:unknown,signal:AbortSignal|undefined,kind:CallKind,rejectControl=false):Promise<Dict> {
  const base=loopbackBase(c.protocol,c.baseUrl)
  if(c.protocol==='ollama' ? !path.startsWith('/api/') : path!=='/models' && path!=='/chat/completions') throw new ModelProblem('invalid-address')
  const url=new URL(base+path)
  const body=payload===undefined?undefined:Buffer.from(JSON.stringify(payload))
  if(body && body.length>192*1024) throw new ModelProblem('input-too-large')
  const secure=url.protocol==='https:'
  const wire=secure?https:http
  const hostname=url.hostname==='localhost'?'127.0.0.1':url.hostname.replace(/^\[|\]$/g,'')
  const cap=path==='/api/show'?2*1024*1024:1024*1024
  const waitMs=kind==='catalog'?4500:kind==='cold'?110000:68000
  return new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(new ModelProblem('cancelled'));return}
    // A fresh direct Agent intentionally does not inherit the process-wide
    // dispatcher/proxy. Pin localhost to a literal even if system DNS differs.
    const agent=secure?new https.Agent({keepAlive:false}):new http.Agent({keepAlive:false})
    let done=false,req:http.ClientRequest|undefined
    const onAbort=()=>stop(new ModelProblem('cancelled'))
    const timer=setTimeout(()=>stop(new ModelProblem(kind==='catalog'?'catalog-timeout':kind==='cold'?'cold-timeout':'generation-timeout')),waitMs)
    timer.unref?.()
    function stop(error?:ModelProblem,value?:Dict){
      if(done)return
      done=true; clearTimeout(timer);signal?.removeEventListener('abort',onAbort)
      if(error){req?.destroy();reject(error)} else resolve(value!)
      agent.destroy()
    }
    signal?.addEventListener('abort',onAbort,{once:true})
    try{
      req=wire.request({hostname,port:url.port || (secure?443:80),path:url.pathname,method:body?'POST':'GET',agent,
        ...(secure && url.hostname==='localhost'?{servername:'localhost'}:{}),
        headers:{Host:url.host,Accept:'application/json',...(body?{'Content-Type':'application/json','Content-Length':String(body.length)}:{})}},
      res=>{
        const status=res.statusCode??0
        if(status>=300 && status<400){res.destroy();stop(new ModelProblem('redirect'));return}
        let count=0;const chunks:Buffer[]=[]
        res.on('data',(chunk:Buffer)=>{count+=chunk.length;if(count>cap){stop(new ModelProblem('too-large'));res.destroy()}else chunks.push(chunk)})
        res.on('error',()=>stop(new ModelProblem('unreachable')))
        res.on('aborted',()=>stop(new ModelProblem('unreachable')))
        res.on('end',()=>{
          const raw=Buffer.concat(chunks).toString('utf8')
          if(status<200 || status>=300){
            if(rejectControl && (status===400||status===422)){stop(new ModelProblem('thinking-control-rejected'));return}
            const issue=httpProblem(status,raw,kind)
            const rejected=path==='/api/chat' && record(payload) && record(payload.format) && issue.state==='service-error' && (status===400 || status===422)
            stop(rejected?new ModelProblem('schema-rejected'):issue);return
          }
          let obj:unknown
          try {obj=JSON.parse(raw)} catch {stop(new ModelProblem('invalid-response'));return}
          if(!record(obj)){stop(new ModelProblem('invalid-response'));return}
          if(obj.error){stop(httpProblem(500,typeof obj.error==='string'?obj.error:raw,kind));return}
          stop(undefined,obj)
        })
      })
      req.on('error',()=>stop(new ModelProblem(signal?.aborted?'cancelled':'unreachable')))
      req.end(body)
    }catch{stop(new ModelProblem('unreachable'))}
  })
}
function key(id:string){return id.includes(':')?id:id+':latest'}
export interface LocalCatalogModel {provider:string;model:string;label:string;loaded?:boolean}
export interface LocalProbe {models:LocalCatalogModel[];remoteIds:Set<string>;installedDigests:Map<string,string>}
export async function localCatalog(c:LocalSelection,signal?:AbortSignal):Promise<LocalProbe>{
  const oll=c.protocol==='ollama'
  const raw=await localJson(c,oll?'/api/tags':'/models',undefined,signal,'catalog')
  const items=oll?raw.models:raw.data
  if(!Array.isArray(items) || items.length>4096) throw new ModelProblem('catalog-invalid')
  let loaded:Set<string>|undefined
  if(oll){
    try{
      const ps=await localJson(c,'/api/ps',undefined,signal,'catalog')
      if(Array.isArray(ps.models))loaded=new Set(ps.models.map((r:unknown)=>record(r)?r.name||r.model:undefined).filter(safeModelId).map(key))
    }catch(e){if(problem(e).state!=='no-catalog')throw e}
  }
  const seen=new Set<string>(),remoteIds=new Set<string>(),installedDigests=new Map<string,string>(),ambiguousDigests=new Set<string>(), models:LocalCatalogModel[]=[]
  for(const r of items){
    if(!record(r))continue
    const id=oll?r.name||r.model:r.id
    if(!safeModelId(id))continue
    if(oll && (r.remote_host || r.remote_model || /(?:-cloud|:cloud)$/i.test(id))){remoteIds.add(key(id));continue}
    const tag=key(id),digest=oll?plainDigest(r.digest):undefined
    if(oll){
      const previous=installedDigests.get(tag)
      if(!digest||(previous!==undefined&&previous!==digest)){ambiguousDigests.add(tag);installedDigests.delete(tag)}
      else if(!ambiguousDigests.has(tag))installedDigests.set(tag,digest)
    }
    if(seen.has(id))continue;seen.add(id)
    models.push({provider:'local-'+c.protocol,model:id,label:id,...(loaded?{loaded:loaded.has(key(id))}:{})})
  }
  return {models,remoteIds,installedDigests}
}
export type LocalThinkingControl='generic-off'|typeof VERIFIED_TEMPLATE_OFF
export interface LocalCapabilities {reasoning?:boolean;maxOutputTokens?:number;supportsOutputCap?:boolean;thinkingControl?:LocalThinkingControl}
export interface LocalChecked {
  loaded?:boolean;manual?:boolean;capabilities:LocalCapabilities;think?:boolean|string;nativeSchemaVersion?:string;controlDigest?:string;qaThinking?:QaThinking
  /** Full capability profile. `modelCapabilities` is an alias for route-level callers. */
  capabilityProfile?:ModelCapabilities;modelCapabilities?:ModelCapabilities;metadata?:ModelMeta;modelKey?:string
}
const isOffThink=(v:unknown):boolean=>v===false||v==='none'||v==='off'||v==='minimal'

/** OpenAI-compatible endpoints declare no schema/thinking contract: conservative only. */
function openaiChecked(c:LocalSelection,manual:boolean,loaded?:boolean):LocalChecked {
  const modelKey=modelCapabilityKey({protocol:'openai',baseUrl:c.baseUrl,model:c.model})
  const metadata:ModelMeta={protocol:'openai',modelKey}
  const capabilityProfile:ModelCapabilities={protocol:'openai',modelKey,jsonMode:true,nativeSchema:false,thinking:'unknown',supportsOutputCap:false,stream:true,source:'conservative',sources:{jsonMode:'conservative',nativeSchema:'conservative',thinking:'conservative',outputCap:'conservative'}}
  return {...(loaded!==undefined?{loaded}:{}),...(manual?{manual:true}:{}),capabilities:{},capabilityProfile,modelCapabilities:capabilityProfile,metadata,modelKey}
}
function ollamaState(meta:ModelMeta,caps:LocalCapabilities):ModelThinking {
  if(caps.thinkingControl===VERIFIED_TEMPLATE_OFF)return 'verified-off'
  if(caps.thinkingControl==='generic-off')return 'requested-off'
  if(meta.thinkingSupported===false)return 'not-supported'
  return 'unknown'
}
/** Build the safe capability profile from declared metadata + probe results. The
 * model name participates only in the identity hash, never in a capability claim. */
function ollamaProfile(c:LocalSelection,meta:ModelMeta,data:Dict|undefined,digest:string|undefined,version:string|undefined,caps:LocalCapabilities):ModelCapabilities {
  const modelKey=modelCapabilityKey({protocol:'ollama',baseUrl:c.baseUrl,model:c.model,digest,contextWindow:meta.contextWindow})
  meta.modelKey=modelKey
  const declared=!!data && Array.isArray(data.capabilities) && data.capabilities.includes('completion')
  const allowed=Array.isArray(data?.thinking?.values)?data!.thinking.values.filter((v:unknown)=>typeof v==='boolean'||typeof v==='string').slice(0,16):[]
  const nativeSchema=declared && caps.supportsOutputCap===true && version!==undefined && hasNativeOllamaSchema(version)
  return {
    protocol:'ollama',modelKey,
    ...(meta.family?{family:meta.family}:{}),
    architecture:meta.architecture??'unknown',
    ...(meta.parameterSize?{parameterSize:meta.parameterSize}:{}),
    ...(meta.parameterCountBillions!==undefined?{parameterCountBillions:meta.parameterCountBillions}:{}),
    ...(meta.quantization?{quantization:meta.quantization}:{}),
    ...(meta.contextWindow!==undefined?{contextWindow:meta.contextWindow}:{}),
    jsonMode:declared,
    nativeSchema,
    thinking:ollamaState(meta,caps),
    supportsOutputCap:caps.supportsOutputCap===true,
    stream:true,
    source:declared?'declared':'conservative',
    sources:{jsonMode:declared?'declared':'conservative',nativeSchema:nativeSchema?'probed':'conservative',thinking:caps.thinkingControl?'declared':'conservative',outputCap:declared?'declared':'conservative',...(meta.architecture&&meta.architecture!=='unknown'?{architecture:'declared' as const}:{})},
    declaredRaw:{...(meta.capabilities?{capabilities:meta.capabilities}:{}),...(meta.family?{family:meta.family}:{}),...(meta.parameterSize?{parameterSize:meta.parameterSize}:{}),...(meta.quantization?{quantization:meta.quantization}:{}),...(meta.contextWindow!==undefined?{contextWindow:meta.contextWindow}:{}),...(allowed.length?{thinkingValues:allowed}:{})},
  }
}
export async function checkLocal(c:LocalSelection,signal?:AbortSignal,probeNativeSchema=false,qaThinking?:QaThinking,capabilityProbe=false):Promise<LocalChecked>{
  const qa=qaThinking===undefined?undefined:pinQaThinking(qaThinking)
  if(qa&&(c.protocol!=='ollama'||!probeNativeSchema))throw new QaThinkingProblem('qa-thinking-unsupported')
  if(probeNativeSchema && c.protocol!=='ollama')throw new ModelProblem('schema-unsupported')
  if(!safeModelId(c.model))throw new ModelProblem('no-model')
  if(c.protocol==='ollama' && /(?:-cloud|:cloud)$/i.test(c.model))throw new ModelProblem('cloud-model')
  let found:LocalProbe
  try{found=await localCatalog(c,signal)}catch(e){
    // Some OpenAI-compatible servers only implement completions. A hand-entered ID
    // is not marked verified just because the endpoint returned a 404.
    if(c.protocol==='openai' && problem(e).state==='no-catalog')return openaiChecked(c,true)
    throw e
  }
  if(found.remoteIds.has(key(c.model)))throw new ModelProblem('cloud-model')
  const item=found.models.find(i=>c.protocol==='ollama'?key(i.model)===key(c.model):i.model===c.model)
  if(!item)throw new ModelProblem(found.models.length?'model-missing':'no-models')
  if(c.protocol!=='ollama')return openaiChecked(c,false,item.loaded)
  const digest=found.installedDigests.get(key(c.model))
  let data:Dict|undefined,meta:ModelMeta=mergeModelMetadata(undefined,{protocol:'ollama',...(digest?{digest}:{})})
  let caps:LocalCapabilities={};let think:boolean|string|undefined;let templateCandidate=false;let qaCandidate=false;let version:string|undefined
  try{
    // Metadata only; never persist or pass through model templates, paths, parameters, etc.
    data=await localJson(c,'/api/show',{model:c.model,verbose:false},signal,'catalog')
    if(data.remote_model || data.remote_host)throw new ModelProblem('cloud-model')
    meta=mergeModelMetadata(data,{protocol:'ollama',...(digest?{digest}:{})})
  }catch(e){if(problem(e).state!=='no-catalog')throw e;data=undefined}
  if(data && Array.isArray(data.capabilities) && data.capabilities.includes('completion')){
    templateCandidate=isTemplateOffCandidate(data,digest)
    qaCandidate=!!qa&&matchesQaModel(data,digest,qa)
    const thinking=meta.thinkingSupported===true
    caps={reasoning:thinking,supportsOutputCap:true}
    const allowed=data.thinking?.values
    if(thinking && Array.isArray(allowed) && allowed.length>0){
      // Negotiate only advertised effort values. Off-like values activate the
      // generic controlled path; `low` keeps the legacy best-effort request.
      for(const effort of [false,'none','off','minimal','low'] as const)if(allowed.includes(effort)){think=effort;break}
      if(isOffThink(think))caps={reasoning:false,supportsOutputCap:true,thinkingControl:'generic-off'}
    } else if(thinking && (probeNativeSchema||capabilityProbe)){
      // Declared thinking without values: opt-in generic strategy. Send think:false
      // and verify a real receipt; default calls stay conservative (legacy tests).
      think=false;caps={reasoning:false,supportsOutputCap:true,thinkingControl:'generic-off'}
    }
  }
  // The version probe is opt-in (native schema request, audited template candidate,
  // or capability probe). A capability probe never fails because the version is
  // missing; only an explicit native-schema request requires a supported version.
  const wantsVersion=probeNativeSchema||templateCandidate||(capabilityProbe && caps.supportsOutputCap===true)
  if(wantsVersion){
    if((probeNativeSchema||templateCandidate) && caps.supportsOutputCap!==true)throw new ModelProblem('schema-unsupported')
    try{const info=await localJson(c,'/api/version',undefined,signal,'catalog');if(hasNativeOllamaSchema(info.version))version=info.version}
    catch(e){if((probeNativeSchema||templateCandidate) && problem(e).state!=='no-catalog')throw e}
    if(probeNativeSchema && version===undefined)throw new ModelProblem('schema-unsupported')
  }
  // The exact template exception stays pinned to one audited native implementation.
  if(templateCandidate && version===VERIFIED_OLLAMA_VERSION){think=false;caps={...caps,reasoning:false,thinkingControl:VERIFIED_TEMPLATE_OFF}}
  if(qa){
    if(!qaCandidate||version!==VERIFIED_OLLAMA_VERSION)throw new QaThinkingProblem('qa-thinking-unsupported')
    const qaProfile=ollamaProfile(c,meta,data,digest,version,{reasoning:true,supportsOutputCap:true})
    return {loaded:item.loaded,capabilities:{reasoning:true,supportsOutputCap:true},think:true,nativeSchemaVersion:version,controlDigest:qa.digest,qaThinking:qa,capabilityProfile:qaProfile,modelCapabilities:qaProfile,metadata:meta,modelKey:qaProfile.modelKey}
  }
  const profile=ollamaProfile(c,meta,data,digest,version,caps)
  return {loaded:item.loaded,capabilities:caps,think,...(version?{nativeSchemaVersion:version}:{}),
    ...(caps.thinkingControl===VERIFIED_TEMPLATE_OFF?{controlDigest:digest}:{}),capabilityProfile:profile,modelCapabilities:profile,metadata:meta,modelKey:profile.modelKey}
}
function count(n:unknown):n is number{return typeof n==='number' && Number.isSafeInteger(n) && n>=0}
export function localWireUsage(protocol:LocalSelection['protocol'],data:Dict):Dict|undefined{
  const raw=protocol==='ollama'?data:(record(data.usage)?data.usage:{})
  const values=protocol==='ollama'?{inputTokens:raw.prompt_eval_count,outputTokens:raw.eval_count,cacheReadTokens:raw.prompt_eval_cached_count}:
    {inputTokens:raw.prompt_tokens,outputTokens:raw.completion_tokens,totalTokens:raw.total_tokens,
     reasoningTokens:raw.completion_tokens_details?.reasoning_tokens,cacheReadTokens:raw.prompt_tokens_details?.cached_tokens}
  const out:Dict={}
  for(const [k,v] of Object.entries(values)) if(count(v))out[k]=v
  if(protocol==='openai' && count(out.reasoningTokens) && count(out.outputTokens) && out.reasoningTokens<=out.outputTokens)out.reasoningIncludedInOutput=true
  return Object.keys(out).length?out:undefined
}
export function localLlm(c:LocalSelection,state:LocalChecked,options:ModelRouteOptions={}):LlmLike{
  const qa=options.qaThinking===undefined?undefined:pinQaThinking(options.qaThinking)
  if(!!qa!==!!state.qaThinking)throw new QaThinkingProblem('qa-control-mismatch')
  const schema=options.nativeSchema===undefined?undefined:canonicalNativeSchema(options.nativeSchema)
  if(options.nativeSchema!==undefined && !schema)throw new ModelProblem('schema-invalid')
  if(schema && (c.protocol!=='ollama'||!hasNativeOllamaSchema(state.nativeSchemaVersion)))throw new ModelProblem('schema-unsupported')
  const thinkingControl=state.capabilities.thinkingControl
  const templateControlled=thinkingControl===VERIFIED_TEMPLATE_OFF
  const genericControlled=thinkingControl==='generic-off'
  const controlled=templateControlled||genericControlled
  const offThink=isOffThink(state.think)
  const validateInput=({system,user,maxOutputTokens,rawMaxOutputTokens}:{system:string;user:string;maxOutputTokens?:number;rawMaxOutputTokens?:unknown})=>{
    if(qa){if(c.protocol!=='ollama')throw new QaThinkingProblem('qa-control-mismatch');requireQaPlan(state,qa,maxOutputTokens,schema);requireQaContext(system,user,schema!)}
    // Legacy exact-template contract: always needs an explicit bounded hard cap.
    if(templateControlled && (c.protocol!=='ollama'||state.think!==false||!safeOffCap(maxOutputTokens)))throw new ModelProblem('hard-cap-required')
    // Generic contract: activated whenever the caller supplies a hard cap (the
    // production manager always does). Without maxTokens the legacy pass-through
    // (think:false requested, no receipt contract) is preserved for compatibility.
    if(genericControlled && rawMaxOutputTokens!==undefined && (c.protocol!=='ollama'||!offThink||!safeOffCap(maxOutputTokens)))throw new ModelProblem('hard-cap-required')
    if(schema && !schemaMatchesWire(schema,user))throw new ModelProblem('schema-input-mismatch')
  }
  return {...(schema||controlled?{validateInput}:{}),async *stream(opts:Record<string,unknown>){
    const messages=opts.messages
    if(opts.model!==c.model || opts.provider!=='local-'+c.protocol)throw new ModelProblem('model-changed')
    if(!Array.isArray(messages) || messages.length!==1 || messages[0]?.role!=='user' || !Array.isArray(messages[0]?.content) || messages[0].content.length!==1 || messages[0].content[0]?.type!=='text' || typeof messages[0].content[0].text!=='string' || typeof opts.system!=='string' || opts.tools) throw new ModelProblem('invalid-selection')
    const user=messages[0].content[0].text as string
    if(user.length>48000 || opts.system.length>12000) throw new ModelProblem('input-too-large')
    const n=count(opts.maxTokens) && opts.maxTokens>0 ? opts.maxTokens:undefined
    if(schema||controlled)validateInput({system:opts.system,user,maxOutputTokens:n,rawMaxOutputTokens:opts.maxTokens})
    // Both local protocols share exactly the same redacted message envelope. Validate the
    // actual wire after redaction too: a schema or QA contract must never certify
    // a different set of target IDs/content than the provider receives.
    const wireSystem=redactSecrets(opts.system),wireUser=redactSecrets(user)
    if((schema||controlled)&&(wireSystem!==opts.system||wireUser!==user))validateInput({system:wireSystem,user:wireUser,maxOutputTokens:n,rawMaxOutputTokens:opts.maxTokens})
    const body:Dict={model:c.model,stream:false,messages:[{role:'system',content:wireSystem},{role:'user',content:wireUser}]}
    if(c.protocol==='ollama'){
      body.format=schema??'json';body.options={temperature:0.2,...(n?{num_predict:n}:{})}
      // Pin the real runtime window for measured lightweight requests; the
      // maximum advertised by /api/show is not the server's active context.
      if(options.probeCapabilities===true){let payload:any;try{payload=JSON.parse(wireUser)}catch{}
        if(payload?.narrativeMode==='light')body.options.num_ctx=Math.min(4096,state.metadata?.contextWindow??4096)
      }
      // `think:false` is only sent for a controlled off route (generic or audited
      // template). Other models keep the legacy negotiated value / omission.
      if(state.think===false){if(controlled)body.think=false}
      else if(state.think!==undefined)body.think=state.think
      if(c.keepAliveMinutes!==undefined)body.keep_alive=c.keepAliveMinutes+'m'
    }else {body.temperature=0.2;if(n)body.max_tokens=n}
    if(qa){body.stream=true;body.options.num_ctx=QA_CONTEXT}
    const rejectControl=genericControlled && offThink
    const result=qa?await nativeQaChat(loopbackBase(c.protocol,c.baseUrl),body,c.model,opts.signal as AbortSignal|undefined):await localJson(c,c.protocol==='ollama'?'/api/chat':'/chat/completions',body,opts.signal as AbortSignal|undefined,state.loaded===false?'cold':'generation',rejectControl)
    const usage=localWireUsage(c.protocol,result)
    if(usage)yield {type:'usage',usage:qa&&count(usage.outputTokens)?{...usage,reasoningIncludedInOutput:true}:usage}
    if(qa){
      // Receipt came from the stream; retain only known metrics. Verify the actual resident model
      // and context AFTER generation too; a mutable tag/changed context must not pass through.
      const metrics={...result.qaMetrics}
      let disposition=false
      try {
        const ps=await localJson(c,'/api/ps',undefined,opts.signal as AbortSignal|undefined,'catalog')
        const same=Array.isArray(ps.models)?ps.models.filter((row:unknown)=>record(row)&&safeModelId(row.name??row.model)&&key(row.name??row.model)===key(c.model)):[]
        const v=same.length===1?same[0]:undefined
        if(record(v)&&!v.remote_host&&!v.remote_model&&plainDigest(v.digest)===qa.digest&&v.context_length===QA_CONTEXT){disposition=true;metrics.contextWindow=QA_CONTEXT;if(count(v.size))metrics.residentBytes=v.size;if(count(v.size_vram))metrics.vramBytes=v.size_vram}
      }catch{/* no guessed context/residency; keep accounting and reject */}
      yield {type:'qa-metrics',metrics}
      requireQaReceipt(result,qa.totalCap,schema!)
      if(!disposition)throw new LocalControlRejection('on-control-unverified',result.done_reason==='stop'?'stop':undefined)
    }
    // Strict compatibility applies to the audited template contract, and to the
    // generic off contract whenever a hard cap was supplied. Prefer accounting
    // before rejection; never emit visible or hidden text on rejection.
    if(templateControlled)requireControlledReceipt(result,c.model,n!)
    else if(genericControlled && safeOffCap(n))requireControlledReceipt(result,c.model,n!)
    if(c.protocol==='ollama' && (result.remote_model || result.remote_host))throw new ModelProblem('cloud-model')
    if(typeof result.model==='string' && (c.protocol==='ollama'?key(result.model)!==key(c.model):result.model!==c.model))throw new ModelProblem('model-changed')
    const choice=c.protocol==='openai'?result.choices?.[0]:undefined
    const text=c.protocol==='ollama'?result.message?.content:choice?.message?.content
    const finish=c.protocol==='ollama'?result.done_reason:choice?.finish_reason
    if(c.protocol==='ollama' && result.done!==true || c.protocol==='openai' && (!record(choice)||!record(choice.message)))throw new ModelProblem('invalid-response')
    if(typeof text==='string')yield {type:'text-delta',text}
    const rawFinish=finish==='stop'||finish==='length'||finish==='max_tokens'?{nativeFinishKind:finish}:{}
    if(finish==='length'||finish==='max_tokens')yield {type:'finish',...rawFinish,reason:{kind:'max-tokens'}}
    else if(!finish && c.protocol==='ollama' || finish==='stop')yield {type:'finish',...rawFinish,...(qa?{qaThinkingObserved:true}:{}),reason:{kind:'stop'}}
    else yield {type:'finish',reason:{kind:'error',failure:{code:'local-generation-incomplete'}}}
  }}
}
