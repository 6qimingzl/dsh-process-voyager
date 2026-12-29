/**
 * Local integrity checkpoint, not an authentication mechanism. No source strings are
 * retained here, sent to a model, or attached to the client snapshot. Only an
 * opaque digest + existing event sequence is persisted in the plugin cache.
 */
import type {Hash} from 'node:crypto'
import type {SessionJourney} from './types.ts'
export const FACT_PREFIX_RE=/^public-facts-v1:[a-f0-9]{64}$/
const snapshots=new WeakMap<SessionJourney,{cacheFactAnchor?:string;cacheReadOnlyThrough?:number}>()
export function stampCacheSnapshot(j:SessionJourney,digest:string|undefined,readOnlyThrough:number):void {
  snapshots.set(j,{...(digest?{cacheFactAnchor:digest}:{}),...(readOnlyThrough>0?{cacheReadOnlyThrough:readOnlyThrough}:{})})
}
export function snapshotCacheMetadata(j:SessionJourney){return snapshots.get(j)??{}}
export class FactPrefix {
  private hash?:Hash
  constructor(sessionId:string) {
    // This shared reducer can also run in a browser. Only an actual Node Host
    // supplies the standard hash. No crypto or paid-model fallback is used.
    try{const native=(globalThis as any).process?.getBuiltinModule?.('node:crypto')
      if(native&&typeof native.createHash==='function'){this.hash=native.createHash('sha256') as Hash;this.hash.update(JSON.stringify(['voyager-public-facts-v1',sessionId])+'\n')}}catch{this.hash=undefined}
  }
  add(fields:readonly unknown[]):void {
    if(!this.hash)return
    try{const row=JSON.stringify(fields);if(row.length>1048576){this.hash=undefined;return};this.hash.update(row+'\n')}catch{this.hash=undefined}
  }
  peek():string|undefined {try{return this.hash?'public-facts-v1:'+this.hash.copy().digest('hex'):undefined}catch{return undefined}}
}
