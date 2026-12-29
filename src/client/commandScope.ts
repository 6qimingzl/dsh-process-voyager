import type {SessionJourney} from '../core/types.ts'
import type {CommandScope} from './components/CommandDisclosure.tsx'
const commandNames=new Set(['bash','ops_bash','pwsh','shell','exec'])
const codeNames=new Set(['run_code','cua_run_code'])
/** Identity/category only, no parameter lookup. A source is never reconstructed
 * from a display brief or a nearby error/result. A code runner is deliberately
 * not an approved original shell command just because its category is command. */
export const isShellTool=(name:unknown)=>typeof name==='string'&&commandNames.has(name.toLowerCase())
export const hideLegacyCommandArgs=(t:{toolName?:string;intentCategory?:string})=>isShellTool(t.toolName)||codeNames.has((t.toolName??'').toLowerCase())||(!t.toolName&&['command','test','build'].includes(t.intentCategory??''))
export function scopedCommandRef(j:SessionJourney,turn:string,unitId:string,call:string):CommandScope|undefined{
 const turns=j.turns.filter(x=>x.turnId===turn);if(turns.length!==1)return
 const us=turns[0].units.filter(x=>x.unitId===unitId)
 if(us.length!==1||us[0].sessionId!==j.sessionId||us[0].turnId!==turn||us[0].toolCallIds.filter(x=>x===call).length!==1)return
 const refs=turns[0].units.flatMap(u=>(u.tools??[]).filter(t=>t.toolCallId===call).map(t=>({u,t})))
 if(refs.length!==1||refs[0].u!==us[0])return
 const t=refs[0].t;if(t.unitId&&t.unitId!==unitId||t.sessionId!==j.sessionId||t.turnId!==turn||!Number.isSafeInteger(t.seq)||t.seq<=0||t.seq>j.latestSeq||!isShellTool(t.toolName))return
 return {sessionId:j.sessionId,turnId:turn,unitId,callId:call,seq:t.seq}
}
