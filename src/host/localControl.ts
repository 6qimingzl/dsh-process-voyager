/** Narrow, source-audited compatibility. This file neither reads user configuration nor calls a model.
 * Detection is based on the effective public GGUF template and engine version, never the model's name.
 * References (Ollama v0.40.17, commit 23b94a2daf2cd1fbf6b4dcfbfd3efbaca424b7bf):
 * server/images.go:379–398; server/model_thinking.go:63–102; server/routes.go:3221–3245;
 * llm/llama_server.go:2370–2415. No private template, reasoning, prompt, credential or path is returned.
 */
import {createHash} from 'node:crypto'
export const VERIFIED_TEMPLATE_OFF='verified-template-off' as const
export const VERIFIED_OLLAMA_VERSION='0.40.17'
const TEMPLATE_SHA='273d8e0e683b885071fb17e08d71e5f2a5ddfb5309756181681de4f5a1822d80'
export const VERIFIED_OFF_CAP_LIMIT=8192
export type LocalControlCode='off-thinking-observed'|'off-usage-unknown'|'off-cap-exceeded'|'off-truncated'|'off-invalid-receipt'|'on-usage-unknown'|'on-cap-exceeded'|'on-truncated'|'on-control-unverified'|'on-invalid-output'
export type KnownNativeFinish='stop'|'length'|'max_tokens'
const status:Record<LocalControlCode,string>={
  'on-usage-unknown':'本机试验未实报完整总用量，已拒收并停止。',
  'on-cap-exceeded':'本机思考试验的实报总量超过共同上限，已拒收并停止。',
  'on-truncated':'本机思考试验用尽共同上限，最终内容未采纳，已停止。',
  'on-control-unverified':'本机试验未证实受控的独立思考与完成状态，未保留回应。',
  'on-invalid-output':'本机试验未返回合规且独立的最终可见结果，已拒收。',
  'off-thinking-observed':'已发出的本机请求未遵守显式非推理控制，已拒收并停止；不保留推理原文。',
  'off-usage-unknown':'本机响应未给出可核对的完整计数；本次未采纳，缺失字段仍为未知。',
  'off-cap-exceeded':'本机实报输出超过硬上限，本次未采纳并停止；原始消耗仍计入。',
  'off-truncated':'本机返回达到输出上限的截断响应；本次未采纳并停止。',
  'off-invalid-receipt':'本机返回不符合本次受控请求的接收端或完成约定；已拒收并停止。',
}
/** Only throw AFTER a real HTTP response; preserve its native counters first.
 * No body, hidden output, URL, mutable server error or raw reasoning is retained. */
export class LocalControlRejection extends Error {
  readonly state:LocalControlCode
  readonly code:LocalControlCode
  readonly nativeFinishKind?:KnownNativeFinish
  readonly finishKind:'control-rejected'|'max-tokens'
  constructor(code:LocalControlCode,nativeFinishKind?:KnownNativeFinish){
    super(status[code]);this.name='LocalControlRejection';this.code=code;this.state=code
    this.nativeFinishKind=nativeFinishKind
    this.finishKind=(nativeFinishKind==='length'||nativeFinishKind==='max_tokens'||code==='off-truncated'||code==='on-truncated')?'max-tokens':'control-rejected'
  }
}
type Dict=Record<string,any>
const obj=(v:unknown):v is Dict=>v!==null && typeof v==='object' && !Array.isArray(v)
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
export function safeOffCap(v:unknown):v is number{return count(v)&&v>0&&v<=VERIFIED_OFF_CAP_LIMIT}
export function plainDigest(v:unknown):string|undefined{return typeof v==='string'&&/^(?:sha256:)?[a-f0-9]{64}$/.test(v)?v.replace(/^sha256:/,''):undefined}
/** Internal, never an HTTP parameter. A canonical installed fingerprint must exist.
 * Do not confuse named/required reasoning, a similarly named model or a published
 * contradictory `thinking` declaration with this specific missing-metadata contract. */
export function isTemplateOffCandidate(show:unknown,installedDigest:unknown):boolean {
  if(!plainDigest(installedDigest)||!obj(show)||show.remote_host||show.remote_model||show.thinking!==undefined
    ||show.renderer||show.parser||show.template_source!=='gguf_chat_template'
    ||!Array.isArray(show.capabilities)||!show.capabilities.includes('completion')||!show.capabilities.includes('thinking')
    ||!obj(show.details)||show.details.format!=='gguf'||show.details.family!=='qwen35'||!obj(show.model_info)||show.model_info['general.architecture']!=='qwen35'
    ||typeof show.template!=='string'||show.template.length<1||show.template.length>65536)return false
  return createHash('sha256').update(show.template,'utf8').digest('hex')===TEMPLATE_SHA
}
const canonical=(id:string)=>id.includes(':')?id:id+':latest'
export function requireControlledReceipt(r:Dict,model:string,cap:number):void {
  const finish:KnownNativeFinish|undefined=r.done_reason==='stop'||r.done_reason==='length'||r.done_reason==='max_tokens'?r.done_reason:undefined
  const reject=(c:LocalControlCode):never=>{throw new LocalControlRejection(c,finish)}
  if(!safeOffCap(cap)||r.done!==true||!finish||typeof r.model!=='string'||canonical(r.model)!==canonical(model)||r.remote_host||r.remote_model||!obj(r.message)||r.message.role!=='assistant'||typeof r.message.content!=='string'||(r.message.tool_calls!==undefined&&(!Array.isArray(r.message.tool_calls)||r.message.tool_calls.length)))reject('off-invalid-receipt')
  const thinking=r.message.thinking
  if(thinking!==undefined&&typeof thinking!=='string')reject('off-invalid-receipt')
  // Keep no hidden field or visible payload (including reasoning markers) on any failure.
  if((typeof thinking==='string'&&thinking.length>0)||/<\s*\/?\s*(?:think|thinking|reasoning|analysis)(?:\s[^>]*)?>/i.test(r.message.content))reject('off-thinking-observed')
  if(!count(r.eval_count)||!count(r.prompt_eval_count)||(r.eval_count===0&&r.message.content.trim()))reject('off-usage-unknown')
  if(r.eval_count>cap)reject('off-cap-exceeded')
  if(finish!=='stop')reject('off-truncated')
  if(!r.message.content.trim())reject('off-invalid-receipt')
}
