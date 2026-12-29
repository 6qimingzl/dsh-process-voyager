import {BUILD_ID,validBuildIdentity} from '../core/buildIdentity.ts'
import type {SnapshotResponse} from '../core/types.ts'
type Seen={start:number;deadline:number;key:string;turn:string;ticket:string;generation:string}
const fresh=new WeakMap<SnapshotResponse,Seen>()
export const commandClock=()=>performance.now()
export function rememberCommandFeed(s:SnapshotResponse,sid:string,host:unknown,start:number):void{
 const v=s.commandView,t=s.journey?.turns?.at(-1),k=s.readOnlyLaneTicket,n=commandClock()
 if(host!==BUILD_ID||!validBuildIdentity(host)||!s.panelActive||s.journey?.sessionId!==sid||s.journey.turnActive!==true||!s.preferences.firstRunNoticeAck||s.preferences.paused||!t||t.endedAt!==undefined||typeof k!=='string'||!/^[a-f0-9]{48}$/.test(k)||v?.v!==1||v.turnId!==t.turnId||typeof v.generation!=='string'||!/^[a-f0-9]{32}$/.test(v.generation)||!Number.isSafeInteger(v.remainingMs)||v.remainingMs<=0||v.remainingMs>60_000||n<start)return
 const deadline=start+Math.min(2800,v.remainingMs);if(n>=deadline)return
 fresh.set(s,{start,deadline,key:k+'/'+v.generation,turn:v.turnId,ticket:k,generation:v.generation})
}
export const commandReceipt=(s?:SnapshotResponse|null)=>s&&fresh.get(s)
