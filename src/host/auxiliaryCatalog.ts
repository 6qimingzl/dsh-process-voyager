import type {SummaryModelCatalog} from '../core/types.ts'

// rc.1 exposes bindSlot on the service class. No static package dependency:
// older compositions must keep loading even when auxiliaryModel is absent.
// Only represent a suggestion. Never reuse an authorization or switch provider.
type Slot={resolve(primary:undefined,signal:AbortSignal):Promise<{route?:{provider?:unknown;model?:unknown}}>}
export function bindAuxiliaryCatalog(ctx:any):Slot|undefined {
  try {
    const api=ctx.get('auxiliaryModel')?.constructor
    if(typeof api?.bindSlot!=='function')return
    return api.bindSlot(ctx,{id:'process-voyager',label:{zh:'过程领航员',en:'Process Voyager'},defaultModel:'auxiliary',defaultEffort:'inherit'},'builtin')
  } catch {return}
}

export async function markAuxiliary(data:SummaryModelCatalog,slot:Slot|undefined,signal:AbortSignal):Promise<SummaryModelCatalog>{
  if(!slot||signal.aborted||data.source!=='dsh'||!data.models.length)return data
  // No primary supplied: Automatic without an exact match must not suggest
  // the conversation model. Do not surface unlisted IDs or adapter errors.
  let abort:()=>void=()=>{}
  try {
    const stop=new Promise<undefined>(ok=>{abort=()=>ok(undefined);signal.addEventListener('abort',abort,{once:true})})
    const pick=await Promise.race([slot.resolve(undefined,signal),stop])
    if(signal.aborted||!pick?.route)return data
    const {provider,model}=pick.route
    const hits=data.models.filter(x=>x.provider===provider&&x.model===model)
    if(hits.length!==1)return data
    return {...data,models:[{...hits[0],auxiliary:true},...data.models.filter(x=>x!==hits[0])]}
  } catch {return data}
  finally {signal.removeEventListener('abort',abort)}
}
