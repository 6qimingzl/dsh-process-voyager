/** Read only the active host's public model registry; neither files, other profiles,
 * secret references, provider config, default routing guesses nor raw errors are accessed. */
import type { SummaryModelSelection, SummaryModelCatalog, SummaryModelProviderDetail } from '../core/types.ts'
import type { LlmLike } from './llm.ts'
import {redactSecrets} from '../core/redact.ts'
import {canonicalNativeSchema,type NativeSchemaOptions} from './nativeSchema.ts'
import { checkLocal, localCatalog, localLlm, loopbackBase, ModelProblem, problem, record, safeModelId } from './localModel.ts'
import {pinQaThinking,QaThinkingProblem} from './localThinkingTrial.ts'
import type { ModelRouteOptions,LocalCapabilities, LocalSelection } from './localModel.ts'
import {modelCapabilityKey,type ModelCapabilities,type ModelMeta} from '../core/modelCapabilities.ts'

export const TRIAL_SYSTEM='只根据下面虚构样本，用 JSON 回复 {"id":"sample","status":"等待确认"}；不要猜测完成状态，不调用工具。'
export const TRIAL_USER='合成样本 sample：提出了改动，正在等待人工确认，没有执行记录。'
type Current={provider?:string;model?:string}|null|undefined
export interface CatalogItem {provider:string;model:string;label:string;loaded?:boolean}
export type ModelList = SummaryModelCatalog
export interface ModelCheck {ok:boolean;state:string;message:string;provider?:string;model?:string;destination?:string;thinkingControl?:LocalCapabilities['thinkingControl'];modelCapabilities?:ModelCapabilities;capabilityProfile?:ModelCapabilities;metadata?:ModelMeta;modelKey?:string}
export interface ResolvedSummaryModel {
  source:SummaryModelSelection['mode'];provider:string;model:string;destination:string;llm:LlmLike;capabilities:LocalCapabilities;
  compact:boolean;timeoutMs?:number;loaded?:boolean;manual?:boolean;controlDigest?:string;qaThinkingConfirmed?:true;qaContextWindow?:8192
  /** Negotiated thinking effort for local routes (false = explicit off). */
  think?:boolean|string
  /** Runtime capability profile (declared/measured/conservative) + stable route key. */
  modelCapabilities?:ModelCapabilities;capabilityProfile?:ModelCapabilities;metadata?:ModelMeta;modelKey?:string
}
type Directory = LlmLike & {listModels?(provider:string):Promise<readonly unknown[]>|readonly unknown[]}
function id(v:unknown,empty:boolean):string {
  if(v==='' && empty)return ''
  if(!safeModelId(v))throw new ModelProblem('no-model')
  return v
}
export function normalizeSummaryModel(value:unknown,allowIncomplete=false):SummaryModelSelection{
  if(value===undefined)return {mode:'follow'}
  if(!record(value))throw new ModelProblem('invalid-selection')
  if(value.mode==='follow')return {mode:'follow'}
  if(value.mode==='configured')return {mode:'configured',provider:id(value.provider,allowIncomplete),model:id(value.model,allowIncomplete)}
  if(value.mode!=='local'||value.protocol!=='ollama' && value.protocol!=='openai') throw new ModelProblem('invalid-selection')
  const keep=value.keepAliveMinutes
  if(keep!==undefined && (value.protocol!=='ollama' || !Number.isInteger(keep) || keep<1 || keep>1440))throw new ModelProblem('invalid-residency')
  return {mode:'local',protocol:value.protocol,baseUrl:loopbackBase(value.protocol,value.baseUrl),model:id(value.model,allowIncomplete),...(keep===undefined?{}:{keepAliveMinutes:keep})}
}
function deadline<T>(fn:(s:AbortSignal)=>Promise<T>,signal?:AbortSignal,ms=6500):Promise<T>{
  return new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(new ModelProblem('cancelled'));return}
    const ac=new AbortController()
    const cancel=()=>end(false,new ModelProblem('cancelled'))
    const timer=setTimeout(()=>end(false,new ModelProblem('catalog-timeout')),ms)
    timer.unref?.()
    let ended=false
    function end(ok:boolean,v:unknown){if(ended)return;ended=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);if(ok)resolve(v as T);else{ac.abort();reject(v)}}
    signal?.addEventListener('abort',cancel,{once:true})
    Promise.resolve().then(()=>fn(ac.signal)).then(v=>end(true,v),e=>end(false,e))
  })
}
function label(raw:unknown,fallback:string):string {
  return typeof raw==='string' && raw.length<=96 && redactSecrets(raw)===raw && /^[\p{L}\p{N} _./():+@\[\]-]+$/u.test(raw) && !/(?:sk-|api[_-]?key|token|password|secret)/i.test(raw)?raw:fallback
}
function knownProvider(llm:Directory,p:string):void{
  if(!llm.listProviders)return
  let rows:unknown
  try{rows=llm.listProviders()}catch{throw new ModelProblem('catalog-failed')}
  if(!Array.isArray(rows)||!rows.some(r=>record(r)&&r.id===p))throw new ModelProblem('provider-missing')
}
function safeRows(rows:unknown,p:string):CatalogItem[]{
  if(!Array.isArray(rows) || rows.length>8192)throw new ModelProblem('catalog-invalid')
  const seen=new Set<string>(),out:CatalogItem[]=[]
  for(const r of rows){
    if(!record(r) || r.provider!==p || !safeModelId(r.id)||seen.has(r.id))continue
    seen.add(r.id);out.push({provider:p,model:r.id,label:label(r.name,r.id)})
  }
  return out
}
function dshException(e:unknown,defaultState:string):ModelProblem{
  if(e instanceof ModelProblem)return e
  const code=record(e) && typeof e.code==='string'?e.code:''
  if(record(e) && (e.status===429 || e.statusCode===429 || /RATE_LIMIT|^429$/.test(code)))return new ModelProblem('rate-limited')
  if(record(e) && (e.status===401 || e.status===403))return new ModelProblem('credential-unavailable')
  return new ModelProblem(/CREDENTIAL|UNAUTHORIZED|UNAUTHENTICATED|API_KEY|FORBIDDEN/i.test(code)?'credential-unavailable':defaultState)
}
/** A directory request has no model target, no credentials and no session payload.
 * Only the active registry can name a provider. Retain successful groups if
 * another provider is slow; the rc.2 listModels() signature has no AbortSignal.
 * No more than four adapter promises are outstanding for this inspection. */
async function registeredDirectory(d:Directory|null|undefined,signal?:AbortSignal,providerFilter?:unknown):Promise<ModelList>{
  const source='dsh' as const
  if(signal?.aborted)throw new ModelProblem('cancelled')
  if(!d?.listProviders)return {source,providers:[],models:[],providerDetails:[],state:'no-catalog',message:'当前 DSH 未开放供应商目录。请在 DSH 设置 → 模型核对配置后重新获取；未调用模型。'}
  const raw=d.listProviders()
  if(!Array.isArray(raw))throw new ModelProblem('catalog-invalid')
  const hasFilter=providerFilter!==undefined
  if(hasFilter && !safeModelId(providerFilter))throw new ModelProblem('provider-missing')
  const details=new Map<string,SummaryModelProviderDetail>(), groups=new Map<string,CatalogItem[]>()
  // Practical display bounds. A legal targeted request can still select a
  // later registered provider without accepting or probing an invented ID.
  const providerLimit=512, maxModels=16384, maxPerProvider=8192
  let limited=false
  for(const item of raw){
    if(!record(item)||!safeModelId(item.id)||details.has(item.id))continue
    if(details.size>=providerLimit && !(hasFilter && item.id===providerFilter)){limited=true;continue}
    details.set(item.id,{id:item.id,label:label(item.name,item.id),count:0,state:'not-scanned'})
  }
  const providers=[...details.keys()]
  if(hasFilter && !details.has(providerFilter as string))throw new ModelProblem('provider-missing')
  if(!providers.length)return {source,providers,models:[],providerDetails:[],state:'no-providers',message:'当前 DSH 没有已注册的模型供应商。请先在 DSH 设置 → 模型中配置，再重新获取。未调用模型。'}
  const targets=hasFilter?[providerFilter as string]:providers
  if(!d.listModels){
    for(const p of targets)details.get(p)!.state='no-catalog'
    return {source,providers,models:[],providerDetails:[...details.values()],state:'no-catalog',message:'已读到供应商，但这个宿主未开放模型目录。可在 DSH 设置 → 模型核对，或在高级选项里输入已知 ID。未调用模型。'}
  }
  const active=new Set<string>()
  try{
    await deadline(async sig=>{
      let next=0
      await Promise.all(Array.from({length:Math.min(4,targets.length)},async()=>{
        while(next<targets.length&&!sig.aborted){
          const p=targets[next++],detail=details.get(p)!
          active.add(p)
          try{
            const rawRows=await d.listModels!(p)
            if(sig.aborted)return
            if(!Array.isArray(rawRows))throw new ModelProblem('catalog-invalid')
            if(rawRows.length>maxPerProvider)limited=true
            const m=safeRows(rawRows.length>maxPerProvider?rawRows.slice(0,maxPerProvider):rawRows,p)
            if(rawRows.length && !m.length)throw new ModelProblem('catalog-invalid')
            groups.set(p,m);detail.state=m.length?'listed':'empty'
          }catch{if(!sig.aborted)detail.state='unavailable'}
          finally{if(!sig.aborted)active.delete(p)}
        }
      }))
    },signal,6500)
  }catch(e){
    if(!(e instanceof ModelProblem) || e.state!=='catalog-timeout')throw e
    for(const p of active)details.get(p)!.state='timed-out'
  }
  if(signal?.aborted)throw new ModelProblem('cancelled')
  const models:CatalogItem[]=[]
  for(const p of targets){
    const rows=groups.get(p)??[],n=Math.min(rows.length,maxModels-models.length)
    if(n<rows.length)limited=true
    for(let i=0;i<n;i++)models.push(rows[i])
    details.get(p)!.count=n
  }
  const unready=targets.some(p=>!['listed','empty'].includes(details.get(p)!.state))
  const state=unready||limited?'partial':models.length?'listed':'no-models'
  const message=state==='listed'?'已取得当前 DSH 注册目录，可搜索并选择模型。未生成，也未核验账户额度。'
    :state==='no-models'?'这些供应商已注册，但当前没有公开可选模型。请在 DSH 设置 → 模型确认账户及模型配置，再重新获取；未调用模型。'
    :limited?'目录超过单次展示上限，已保留可读取的结果。可按供应商单独获取；未调用模型。'
    :'部分供应商没有及时返回有效目录，已保留其余结果。可按供应商单独重试；未调用模型。'
  return {source,providers,providerDetails:[...details.values()],models,state,message}
}

export async function listSummaryModels(llm:LlmLike|null|undefined,selection?:SummaryModelSelection,signal?:AbortSignal,providerFilter?:unknown):Promise<ModelList>{
  const source:'dsh'|'local'=record(selection)&&selection.mode==='local'?'local':'dsh'
  let destination:string|undefined
  try{
    // Draft provider/model text is not part of a registry read. A stale ID or
    // an initial blank settings form must not prevent importing the directory.
    const s=normalizeSummaryModel(record(selection)&&selection.mode==='configured'?{mode:'configured',provider:'',model:''}:record(selection)&&selection.mode==='local'?{mode:'local',protocol:selection.protocol,baseUrl:selection.baseUrl,model:''}:selection,true)
    if(s.mode==='local'){
      if(providerFilter!==undefined)throw new ModelProblem('invalid-selection')
      destination=s.baseUrl
      const {models}=await localCatalog(s,signal)
      return {source,models,providers:['local-'+s.protocol],state:models.length?'listed':'no-models',message:models.length?'已读取本机模型目录，未发送提示词。':'服务可达，但暂无可用本机模型，未自动下载。',destination}
    }
    return await registeredDirectory(llm,signal,providerFilter)
  }catch(e){const x=dshException(e,'catalog-failed');return {source,models:[],providers:[],state:x.state,message:x.message,...(destination?{destination}:{})}}
}
/** The UI may expose last errors. Never relay provider body, auth details, raw
 * adapter error text, native tool calls or reasoning parts through this boundary. */
function boundDsh(d:Directory,p:string,m:string,exact:Record<string,any>|undefined):LlmLike {
  return {
    async resolveModelInfo(provider,model){if(provider!==p || model!==m)throw new ModelProblem('model-changed');return {reasoning:exact?.reasoning}},
    async *stream(options){
      if(options.provider!==p || options.model!==m || options.tools)throw new ModelProblem('model-changed')
      try{
        for await(const chunk of d.stream(options)){
          if(!record(chunk))continue
          if(chunk.type==='finish' && chunk.reason?.kind==='error'){
            const e=dshException(chunk.reason?.failure,'unavailable')
            yield {type:'finish',reason:{kind:'error',failure:{code:e.state,message:e.message}}}
          }else if(chunk.type==='text-delta'||chunk.type==='usage'||chunk.type==='finish'||chunk.type==='block-end' && chunk.block?.type==='text')yield chunk
        }
      }catch(e){
        if((options.signal as AbortSignal|undefined)?.aborted)throw new ModelProblem('cancelled')
        throw dshException(e,'unavailable')
      }
    },
  }
}
async function dshRoute(d:Directory|undefined,s:Exclude<SummaryModelSelection,LocalSelection>,current:Current,signal?:AbortSignal):Promise<ResolvedSummaryModel>{
  if(!d || typeof d.stream!=='function')throw new ModelProblem('unavailable')
  const p=id(s.mode==='configured'?s.provider:current?.provider,false),m=id(s.mode==='configured'?s.model:current?.model,false)
  return deadline(async sig=>{
    let exact:Record<string,any>|undefined,listed=false
    try{
      if(s.mode==='configured'){
        knownProvider(d,p)
        if(d.listModels){
          const models=safeRows(await d.listModels(p),p)
          if(sig.aborted)throw new ModelProblem('cancelled')
          if(models.length){if(!models.some(x=>x.model===m))throw new ModelProblem('model-missing');listed=true}
        }
      }
      if(d.resolveModelInfo){
        exact=await d.resolveModelInfo(p,m,sig)
        if(s.mode==='configured' && (!exact || exact.id!==m || exact.provider!==p))throw new ModelProblem('unverified-model')
        if(exact?.id!==undefined && exact.id!==m || exact?.provider!==undefined && exact.provider!==p)throw new ModelProblem('model-changed')
      }
    }catch(e){throw dshException(e,'unavailable')}
    // The base DSH adapter echoes an arbitrary input id/name, even when no
    // such model is callable. Do not interpret that echo as confirmation.
    if(s.mode==='configured' && !listed && (!exact || !(exact.context?.contextWindow>0 || exact.defaultMaxTokens>0 || exact.reasoning?.efforts?.length>0 || Array.isArray(exact.inputModalities) && exact.inputModalities.includes('text'))))throw new ModelProblem('unverified-model')
    const efforts=Array.isArray(exact?.reasoning?.efforts)?exact.reasoning.efforts:[]
    const noThink=efforts.some((e:unknown)=>record(e)&&(e.id==='off'||e.id==='none'))
    const caps:LocalCapabilities={supportsOutputCap:true}
    if(efforts.length)caps.reasoning=!noThink
    if(Number.isSafeInteger(exact?.defaultMaxTokens) && exact!.defaultMaxTokens>0)caps.maxOutputTokens=exact!.defaultMaxTokens
    if(sig.aborted)throw new ModelProblem('cancelled')
    // DSH routes expose no JSON/schema control; reasoning is only what the host
    // declared via efforts. Bind a declared immutable revision when available; do not invent one.
    const contextWindow=Number.isSafeInteger(exact?.context?.contextWindow)&&exact!.context.contextWindow>0?exact!.context.contextWindow as number:undefined
    const revision=typeof exact?.digest==='string' && /^(?:sha256:)?[a-f0-9]{64}$/i.test(exact.digest) ? exact.digest.replace(/^sha256:/i,'').toLowerCase() : undefined
    const modelKey=modelCapabilityKey({protocol:'dsh',provider:p,model:m,...(revision?{digest:revision}:{}),...(contextWindow!==undefined?{contextWindow}:{})})
    const thinking:ModelCapabilities['thinking']=efforts.length?(noThink?'requested-off':'unknown'):'unknown'
    const modelCapabilities:ModelCapabilities={protocol:'dsh',modelKey,...(contextWindow!==undefined?{contextWindow}:{}),jsonMode:false,nativeSchema:false,thinking,supportsOutputCap:true,stream:true,
      source:efforts.length?'declared':'conservative',sources:{jsonMode:'conservative',nativeSchema:'conservative',thinking:efforts.length?'declared':'conservative',outputCap:'declared'}}
    const metadata:ModelMeta={protocol:'dsh',modelKey,...(contextWindow!==undefined?{contextWindow}:{}),...(revision?{digest:revision}:{})}
    return {source:s.mode,provider:p,model:m,destination:'DSH:'+p,llm:boundDsh(d,p,m,exact),capabilities:caps,compact:false,modelCapabilities,capabilityProfile:modelCapabilities,metadata,modelKey}
  },signal)
}
export async function resolveSummaryModel(llm:LlmLike|null|undefined,selection:SummaryModelSelection|undefined,current:Current,signal?:AbortSignal,options:ModelRouteOptions={}):Promise<ResolvedSummaryModel>{
  const s=normalizeSummaryModel(selection)
  let pinned:ModelRouteOptions={}
  if(options.nativeSchema!==undefined){
    if(s.mode!=='local'||s.protocol!=='ollama')throw new ModelProblem('schema-unsupported')
    const nativeSchema=canonicalNativeSchema(options.nativeSchema)
    if(!nativeSchema)throw new ModelProblem('schema-invalid')
    pinned={nativeSchema}
  }
  if(options.qaThinking!==undefined){
    if(s.mode!=='local'||s.protocol!=='ollama'||!pinned.nativeSchema)throw new QaThinkingProblem('qa-thinking-unsupported')
    pinned={...pinned,qaThinking:pinQaThinking(options.qaThinking)}
  }
  // Explicit opt-in only: generic thinking control for declared-thinking models
  // without values (+ native-schema/version probing). Default calls stay strict.
  if(options.probeCapabilities===true)pinned={...pinned,probeCapabilities:true}
  if(s.mode!=='local')return dshRoute(llm??undefined,s,current,signal)
  const probeSchema=pinned.nativeSchema!==undefined
  const info=await checkLocal(s,signal,probeSchema,pinned.qaThinking,probeSchema||pinned.probeCapabilities===true)
  if(signal?.aborted)throw new ModelProblem('cancelled')
  const modelCapabilities=info.capabilityProfile??info.modelCapabilities
  const modelKey=modelCapabilities?.modelKey??info.modelKey
  return {source:'local',provider:'local-'+s.protocol,model:s.model,destination:s.baseUrl,llm:localLlm({...s},info,pinned),capabilities:info.capabilities,
    compact:true,...(info.qaThinking?{qaThinkingConfirmed:true as const,qaContextWindow:8192 as const}:{}),timeoutMs:info.qaThinking?110000:info.loaded===false?115000:72000,loaded:info.loaded,manual:info.manual,...(info.think!==undefined?{think:info.think}:{}),...(info.controlDigest?{controlDigest:info.controlDigest}:{}),
    ...(modelCapabilities?{modelCapabilities,capabilityProfile:modelCapabilities}:{}),...(info.metadata?{metadata:info.metadata}:{}),...(modelKey?{modelKey}:{})}
}
export async function checkSummaryModel(llm:LlmLike|null|undefined,selection:SummaryModelSelection|undefined,current:Current,signal?:AbortSignal):Promise<ModelCheck>{
  let dest:string|undefined
  try{
    const s=normalizeSummaryModel(selection)
    if(s.mode==='local')dest=s.baseUrl
    // Capability checks opt into generic thinking/native-schema probing. A version
    // probe failure only makes nativeSchema conservative; it never blocks the check.
    const r=await resolveSummaryModel(llm,s,current,signal,{probeCapabilities:true})
    const state=r.manual?'manual-unverified':r.loaded===false?'installed-not-loaded':r.loaded===true?'loaded':'catalog-verified'
    const off=r.capabilities.thinkingControl
    const offMessage=off==='verified-template-off'?'已核对本机版本和特定模板；生成时将显式请求关闭推理、设置并核对硬上限。尚未试生成。'
      :off==='generic-off'?'模型声明支持思考；生成时将显式请求关闭思考（think:false），逐次核对真实回执与硬上限。尚未试生成。':''
    const profile=r.modelCapabilities??r.capabilityProfile
    return {ok:!r.manual,state,...(off?{thinkingControl:off}:{}),...(profile?{modelCapabilities:profile,capabilityProfile:r.capabilityProfile??profile}:{}),...(r.metadata?{metadata:r.metadata}:{}),...(r.modelKey?{modelKey:r.modelKey}:{}),message:off?offMessage:r.manual?'服务可达但无模型目录，手填 ID 尚未验证。可显式试生成。':r.loaded===false?'模型已安装、尚未加载，未预热。首次试生成可能较慢。':
      r.loaded===true?'已检测到模型加载；未发送生成请求。':'路由已解析，未试生成；此项检查不保证凭据有效。',provider:r.provider,model:r.model,destination:r.destination}
  }catch(e){const x=problem(e);return {ok:false,state:x.state,message:x.message,...(dest?{destination:dest}:{})}}
}
