import type {ToolActivity,CoordinationNotice} from './types.ts'
import {publicPart,ownValue} from './publicReceiptScope.ts'
import {foldLaneEvents, type LaneChild, type LaneState} from './collaborationLanes.ts'

type Status=NonNullable<ToolActivity['coordination']>
export function control(t:ToolActivity):Status|undefined {
 if(t.intentCategory!=='subagent')return
 switch(t.toolName){
 case 'list_agents':return 'query'
 case 'send_message':return 'send'
 case 'wait_agent':return t.coordination==='timeout'?'timeout':'wait'
 // FIX19's compatibility state could say ended at the *launch* call.
 // Never describe an asynchronous notification as that call's receipt.
 default:return (t.coordination==='ended'||t.coordination==='stopped'||t.settledSeq!==undefined)?(t.coordinationNotices?.length?'started':'launch'):t.coordination
 }
}
export function controlText(t:ToolActivity,subject:string,en=false){
 const kind=control(t)
 if(!kind)return ''
 const ok=t.isError===false&&t.endedAt!==undefined
 const labels:Record<Status,[string,string]>={
 query:['查看成员进度','Checking member status'],
 send:ok?['已发送协作消息','Message sent']:['发送协作消息','Sending a message'],
 wait:ok?['本次等待已结束','Wait ended']:['等待成员更新','Waiting for an update'],
 timeout:['等待超时，尚未收到新进展','Wait timed out without an update'],
 launch:[subject+'的启动结果待确认',subject+' launch unconfirmed'],
 started:[subject+'已启动',subject+' started'],
 ended:[subject+'已结束',subject+' ended'],
 stopped:[subject+'已停止',subject+' stopped']}
 return labels[kind][en?1:0]
}

const NOTICE_LIMIT=32
const ord=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0
const endStates=new Set(['completed','failed','cancelled','ended-unknown'])
/** DTO validation is closed and bounded. Never read or return inbox content. */
export function coordinationNotices(t:{coordinationNotices?:CoordinationNotice[]}):readonly CoordinationNotice[]{
 const rows=t.coordinationNotices
 if(!Array.isArray(rows)||rows.length>NOTICE_LIMIT)return []
 let prior=-1,round=0
 for(const row of rows){
  const seq=ownValue(row,'seq'),start=ownValue(row,'activationSeq'),r=ownValue(row,'round'),state=ownValue(row,'state')
  if(!row||typeof row!=='object'||Object.keys(row).length!==4||!ord(seq)||!ord(start)||!ord(r)||
     start>=seq||start<=prior||r!==round+1||!endStates.has(state))return []
  prior=seq;round=r
 }
 return rows
}
export function noticeText(n:CoordinationNotice,subject:string,en=false){
 const label=n.state==='completed'?(en?' reported that work ended':'报告本轮已结束'):
  n.state==='failed'?(en?' reported failure':'报告本轮失败'):
  n.state==='cancelled'?(en?' reported cancellation':'报告本轮已取消'):(en?' reported an end; result unknown':'报告本轮结束，结果未知')
 return en?subject+' · Round '+n.round+label:subject+' · 第 '+n.round+' 轮'+label
}
// Session-local metadata only. Neither inbox bodies nor agent names leave this index.
type Member={id:string;created:number;row:LaneChild;state:LaneState;continuable:boolean;call?:ToolActivity;activated?:number;round:number;lastNotice?:number;seenNotices?:Set<string>}
export class MemberIndex{
 private members=new Map<string,Member>()
 private names=new Map<string,Member|null>()
 private invalid=new Set<string>()
 private pending=new Map<string,{name:string,call:ToolActivity,member?:Member}>()
 private witness?:{seq:number;rows:unknown[][]}
 witnessAt(seq:number){return this.witness?.seq===seq?this.witness.rows:undefined}
 private addWitness(seq:number,row:unknown[]){if(this.witness?.seq!==seq)this.witness={seq,rows:[]};this.witness.rows.push(row)}
 private sid:string
 constructor(sid:string){this.sid=sid}
 private valid(x:unknown){
  return publicPart(x)&&['sessionId','rootSessionId','ownerSessionId','sourceSessionId','rootId','scope'].every(k=>{const d=Object.getOwnPropertyDescriptor(x as object,k);return d?'value' in d&&(d.value===undefined||k!=='scope'&&d.value===this.sid):!(k in (x as object))})
 }
 observe(event:unknown,seq:number){
  const data=ownValue(event,'data')
  if(!Number.isSafeInteger(seq)||seq<0||ownValue(event,'seq')!==undefined&&ownValue(event,'seq')!==seq||!this.valid(event)||!this.valid(data))return
  if(ownValue(event,'type')==='subagent/catalog'){
   const id=ownValue(data,'childId'),created=ownValue(data,'childCreatedAt'),name=ownValue(data,'name')
   if(this.invalid.has(id)||this.members.size+this.invalid.size>=32)return
   const picked=Object.fromEntries(['childId','childCreatedAt','mode','version'].map(k=>[k,ownValue(data,k)]))
   const row=foldLaneEvents([{seq,type:'subagent/catalog',data:picked}],[seq,seq+1],seq,this.sid,0).children[0]
   if(!row)return
   const prior=this.members.get(id)
   if(prior){
    if(prior.created!==created||prior.row.mode!==row.mode){
     this.invalid.add(id);this.members.delete(id)
     if(prior.call){delete prior.call.coordinationNotices;delete prior.call.coordinationNoticesTruncated;delete prior.call.settledSeq;prior.call.coordination='started'}
     this.addWitness(seq,['identity-conflict',prior.row.at])
    }
    return
   }
   const m:Member={id,created,row,state:'registered',continuable:picked.mode==='continuable',round:0}
   this.members.set(id,m)
   if(typeof name==='string'&&name.length<=128)this.names.set(name,this.names.has(name)?null:m)
   return
  }
  if(ownValue(event,'type')!=='agent/inbox/spliced')return
  const items=ownValue(data,'inserted')
  if(!Array.isArray(items)||items.length>64)return
  for(let i=0;i<items.length;i++){
   const item=Object.getOwnPropertyDescriptor(items,String(i))?.value,s=ownValue(item,'source')
   if(!this.valid(item)||!this.valid(s)||ownValue(s,'kind')!=='subagent-settled'||ownValue(s,'form')!=='notice')continue
   const role=Object.getOwnPropertyDescriptor(item,'role');if(role&&(!('value' in role)||role.value!=='user'))continue
   const m=this.members.get(ownValue(s,'senderSessionId'))
   if(!m?.call||m.row.mode!=='local'||m.activated===undefined||m.lastNotice!==undefined&&m.lastNotice>=m.activated||seq<=m.activated||seq<=m.row.at)continue
   // Native message identity prevents a repeated delivery of the same
   // old notice from being interpreted as a new round after send_message.
   const desc=Object.getOwnPropertyDescriptor(item,'id'),receiptId=ownValue(item,'id')
   if(desc&&(!('value' in desc)||typeof receiptId!=='string'||!receiptId||receiptId.length>256||/[\p{Cc}\p{Cf}\p{Cs}]/u.test(receiptId)))continue
   if(receiptId&&m.seenNotices?.has(receiptId))continue
   if(receiptId&&(m.seenNotices?.size??0)<NOTICE_LIMIT)(m.seenNotices??=new Set()).add(receiptId)
   const end=ownValue(s,'stopReason')
   const state:CoordinationNotice['state']=end==='completed'?'completed':end==='failed'?'failed':end==='cancelled'?'cancelled':'ended-unknown'
   m.state=state;m.lastNotice=seq
   // Keep one actual notice per launch or subsequent successful targeted
   // message followed by a distinct native notice. A send alone never attests restart.
   // An extra duplicate event or an ambiguous wake cannot invent another round.
   const notice:CoordinationNotice={seq,round:m.round,state,activationSeq:m.activated}
   if((m.call.coordinationNotices?.length??0)<NOTICE_LIMIT)(m.call.coordinationNotices??=[]).push(notice)
   else m.call.coordinationNoticesTruncated=true
   // Kept for FIX19 compatibility only, no chronology or source claim may use this field.
   m.call.coordination=m.state==='completed'?'ended':m.state==='ended-unknown'?'launch':'stopped'
   m.call.settledSeq=seq
   this.addWitness(seq,['member-settled-20',m.row.at,notice])
  }
 }
 begin(t:ToolActivity,args:string){
  if(!['subagent','subagent_fork','send_message'].includes(t.toolName))return
  try{
   const a=JSON.parse(args),n=t.toolName==='send_message'?(a?.agent??a?.name):a?.name
   if(t.toolName==='send_message'&&a?.agent!==undefined&&a?.name!==undefined&&a.agent!==a.name)return
   if(typeof n==='string'&&n&&n.length<=128){
    if(t.toolName==='send_message'){
     const m=this.names.get(n)
     if(m?.continuable&&this.members.get(m.id)===m&&m.lastNotice!==undefined&&m.lastNotice<t.seq&&m.activated!==undefined&&m.lastNotice>=m.activated&&this.pending.size<64)
      this.pending.set(t.toolCallId,{name:n,call:t,member:m})
    }else{
     t.coordination='launch'
     if(this.pending.size<64)this.pending.set(t.toolCallId,{name:n,call:t})
    }
   }
  }catch{}
 }
 arrive(t:ToolActivity,raw:unknown,text:string){
  const p=this.pending.get(t.toolCallId)
  this.pending.delete(t.toolCallId)
  if(t.isError!==false||t.statusOnly)return
  if(t.toolName==='wait_agent'&&text.length<256){
    try{if(JSON.parse(text)?.timedOut===true)t.coordination='timeout'}catch{}
  }
  const meta=ownValue(raw,'meta')
  if(t.toolName==='send_message'){
   const m=p?.member
   if(m&&p?.call===t&&this.members.get(m.id)===m&&m.lastNotice!==undefined&&m.lastNotice<t.seq&&m.activated!==undefined&&m.lastNotice>=m.activated&&ord(t.resultSeq)&&t.resultSeq>t.seq){
    m.activated=t.resultSeq;m.round++;m.state='registered'
   }
   return
  }
  if(!['subagent','subagent_fork'].includes(t.toolName))return
  if(this.valid(meta)&&ownValue(meta,'kind')==='activation'||/^started subagent /i.test(text)){
   t.coordination='started'
   if(!p||p.call!==t||!this.valid(meta)||ownValue(meta,'name')!==p.name)return
   const m=this.names.get(p.name)
   if(!m||this.members.get(m.id)!==m||m.row.mode!=='local'||m.row.at<=t.seq||m.row.at>=t.resultSeq!||m.call)return
   m.state='started';m.call=t;m.activated=t.resultSeq;m.round=1
  }
 }
 lanes(first:number,end:number,peek:(id:string,at:number)=>LaneState|undefined){
  return [...this.members.values()].filter(m=>m.row.at>=first&&m.row.at<end).map(m=>({
   ...m.row,state:m.row.mode==='local'?(peek(m.id,m.created)??m.state):m.row.state
  }))
 }
}
