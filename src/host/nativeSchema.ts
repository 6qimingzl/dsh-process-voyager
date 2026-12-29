/** Only a host-built experiment may request native constrained decoding. The shape
 * must equal a production response contract, not a general-purpose schema, document or prompt. */
import { isDeepStrictEqual } from 'node:util'
import { generationResponseSchema, P028_GENERATION_PROMPT_VERSION, P028_LIGHT_PROMPT_VERSION, P028_LIGHT2_PROMPT_VERSION } from '../core/summarizer/prompts.ts'
import { redactSecrets } from '../core/redact.ts'
import type { GenerationRequest } from '../core/summarizer/prompts.ts'
export interface NativeSchemaOptions {nativeSchema?:Record<string,unknown>}
const obj=(x:unknown):x is Record<string,unknown> => !!x && typeof x==='object' && !Array.isArray(x) && Object.getPrototypeOf(x)===Object.prototype
const id=(x:unknown):x is string => typeof x==='string' && /^[A-Za-z0-9][A-Za-z0-9#_.:-]{0,191}$/.test(x) && redactSecrets(x)===x
/** R11 opts in only for native local Ollama v0.5.0+ (official release introducing format schemas). */
export function hasNativeOllamaSchema(v:unknown):boolean {
  if(typeof v!=='string'||v.length>32)return false
  const m=/^v?(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,3})$/.exec(v)
  return !!m && (Number(m[1])>=1 || Number(m[2])>=5)
}
export function canonicalNativeSchema(raw:unknown):Record<string,unknown>|undefined {
  try{
    if(!obj(raw)||!obj(raw.properties)||Object.keys(raw.properties).length!==1)return
    const k=Object.keys(raw.properties)[0]
    if(!['units','turnSummary','unchanged'].includes(k))return
    let ids:string[]=[]
    if(k==='units'){
      const arr=raw.properties.units
      if(!obj(arr)||!obj(arr.items)||!obj(arr.items.properties)||!obj(arr.items.properties.unitId))return
      const v=arr.items.properties.unitId.enum
      if(!Array.isArray(v)||v.length<1||v.length>4||!v.every(id)||new Set(v).size!==v.length)return
      ids=v.slice()
    }
    const phase:GenerationRequest['phase']=k==='turnSummary'?'closeout':'live'
    // R11.4.8: light contract shapes are identifiable by their smaller required
    // field sets, so a raw schema can be matched against full/L1/L2 candidates.
    // A closeout schema does not mention the mode/level: only the payload does.
    const shapes:[('light'|'full'),(1|2|3)][]=[['full',3],['light',1],['light',2]]
    for(const generationLength of ['concise','balanced','detailed'] as const){
      for(const [narrativeMode,narrativeLevel] of shapes){
        const p028Version=narrativeMode==='full'?P028_GENERATION_PROMPT_VERSION:narrativeLevel===2?P028_LIGHT2_PROMPT_VERSION:P028_LIGHT_PROMPT_VERSION
        const variants:[string|undefined,'fix14'|undefined][]=[[undefined,undefined],[p028Version,undefined]]
        if(narrativeMode==='full')variants.push([p028Version,'fix14'])
        for(const [promptVersion,lengthExperiment] of variants){
          const base={phase,generationLength,targetUnitIds:ids,narrativeMode,narrativeLevel,...(promptVersion?{promptVersion}:{}),...(lengthExperiment?{lengthExperiment}:{})}
          const schema=generationResponseSchema(base)
          // Allow no descriptions, examples, remote references or answer-bearing default/enum values.
          // Return our fresh production value, not the caller's mutable object.
          if(isDeepStrictEqual(schema,raw))return schema
          if(k==='units'&&narrativeMode==='full'){
            for(const reviewExperiment of (lengthExperiment?[lengthExperiment]:[undefined,'fix14'] as const)){
              const review=generationResponseSchema({...base,reviewBody:true,...(reviewExperiment?{lengthExperiment:reviewExperiment}:{})})
              if(isDeepStrictEqual(review,raw))return review
            }
          }
        }
      }
    }
  }catch{/* Malformed/unbounded shapes are never sent. */}
  return undefined
}

/** Bind schema fields and IDs to the exact outgoing production phase, length and user payload.
 * No account/peer/session is consulted, and arbitrary prose is never inserted into a schema. */
export function schemaMatchesWire(schema:Record<string,unknown>,user:string):boolean {
  if(typeof user!=='string'||user.length>48000)return false
  try{
    const payload:unknown=JSON.parse(user)
    if(!obj(payload)||!['live','closeout','backfill'].includes(String(payload.phase))||
      !['concise','balanced','detailed'].includes(String(payload.generationLength)))return false
    const rawPromptVersion=typeof payload.promptVersion==='string'?payload.promptVersion:undefined
    const p028=typeof rawPromptVersion==='string'&&/^r12-p028-r4-(?:narrative|light2?)-v1$/.test(rawPromptVersion)
    // FIX14 P028 closeout/backfill wires remove output targets and carry
    // evidence in focusTurn/evidenceUnits; live wires still list every target.
    const rawTargets=payload.targetUnits===undefined&&payload.phase!=='live'&&p028?[]:payload.targetUnits
    if(!Array.isArray(rawTargets)||rawTargets.length>64)return false
    const ids=rawTargets.map(x=>obj(x)?x.unitId:undefined)
    if(!ids.every(id))return false
    if(p028&&ids.length>4)return false
    // R11.4.8: the wire payload is authoritative for the actual mode/level. A
    // full wire has no mode field and old callers' payloads remain unchanged.
    const rawMode=(payload as Record<string,unknown>).narrativeMode
    const rawLevel=(payload as Record<string,unknown>).narrativeLevel
    if(rawMode!==undefined&&rawMode!=='light'&&rawMode!=='full')return false
    const narrativeMode: 'light'|'full'=rawMode==='light'?'light':'full'
    if(narrativeMode==='light'&&rawLevel!==1&&rawLevel!==2)return false
    if(narrativeMode==='full'&&rawLevel!==undefined&&rawLevel!==3)return false
    const narrativeLevel:1|2|3=narrativeMode==='light'?(rawLevel as 1|2):3
    const reviewBody=rawPromptVersion===P028_GENERATION_PROMPT_VERSION&&payload.phase==='live'&&rawMode==='full'&&rawLevel===3?true:undefined
    const lengthExperiment=p028&&payload.lengthExperiment==='fix14'?'fix14' as const:undefined
    const expected=generationResponseSchema({reviewBody,phase:payload.phase as GenerationRequest['phase'],generationLength:payload.generationLength as GenerationRequest['generationLength'],targetUnitIds:ids,narrativeMode,narrativeLevel,...(rawPromptVersion?{promptVersion:rawPromptVersion}:{}),...(lengthExperiment?{lengthExperiment}:{})})
    return isDeepStrictEqual(expected,schema)
  }catch{return false}
}
