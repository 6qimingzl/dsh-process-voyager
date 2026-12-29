// DSH preserves tool ids on the call tree even in searchable, folded groups.
// Use only public DOM attributes, never labels, rendered order or React state.
export interface CallAddress {sessionId:string; turn:number; callId:string; seq:number}
const rootSelector='[data-conversation-content][data-conversation-session]'
const callSelector='[data-chat-call-id]'
function conversation(id:string){
 const roots=Array.from(document.querySelectorAll<HTMLElement>(rootSelector)).filter(el=>
   el.dataset.conversationSession===id&&el.getClientRects().length&&!el.closest('[hidden]'))
 return roots.length===1?roots[0]:undefined
}
function findCall(root:HTMLElement,a:CallAddress){
 const hits=Array.from(root.querySelectorAll<HTMLElement>(callSelector)).filter(el=>
   el.dataset.chatCallId===a.callId&&el.closest(rootSelector)===root&&
   el.closest<HTMLElement>('[data-chat-turn]')?.dataset.chatTurn===String(a.turn))
 return hits.length===1?hits[0]:undefined
}
function header(call:HTMLElement){
 return Array.from(call.querySelectorAll<HTMLElement>('[data-disclosure-header] > [data-disclosure-row]')).find(el=>
   el.closest(callSelector)===call&&el.closest('[data-tool],[data-program-call]'))
}

let marked:HTMLElement|undefined
let cleanup:number|undefined
function unmark(){
 window.clearTimeout(cleanup)
 marked?.removeAttribute('data-dsv-chat-match')
 marked=undefined
}
export function clearChatMatch(){unmark()}

function align(el:HTMLElement){
 // The group and conversation scroll independently. Keep the title visible
 // even when the expanded patch is taller than the entire conversation.
 el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})
}
function inView(el:HTMLElement,root:HTMLElement){
 const box=el.getBoundingClientRect()
 if(!box.width||!box.height||el.closest('[hidden]'))return false
 const y=box.top+box.height/2
 if(y<0||y>window.innerHeight)return false
 for(let p=el.parentElement;p;p=p.parentElement){
  if(p===root||getComputedStyle(p).overflowY!=='visible'){
   const r=p.getBoundingClientRect()
   if(y<r.top||y>r.bottom)return false
  }
  if(p===root)break
 }
 return true
}

export async function revealChatCall(a:CallAddress,load:((seq:number)=>Promise<unknown>)|undefined,signal:AbortSignal){
 const root=conversation(a.sessionId)
 if(!root||!a.callId)return false
 const current=()=>!signal.aborted&&conversation(a.sessionId)===root
 if(!findCall(root,a)&&load){
  try{await Promise.race([load(a.seq),new Promise(resolve=>window.setTimeout(resolve,2500))])}catch{/* loaded rows can still be used */}
 }
 const deadline=performance.now()+2200
 const opened=new WeakSet<HTMLElement>()
 let aligned:HTMLElement|undefined
 let stableSince=0
 while(current()&&performance.now()<deadline){
  const call=findCall(root,a)
  if(call){
   // Native search reveal tells the host to update its own fold state.
   // Reveal outermost first since opening a turn can reset inner groups.
   let folded:HTMLElement|undefined
   for(let p:HTMLElement|null=call;p&&p!==root;p=p.parentElement)
    if(p.getAttribute('hidden')==='until-found')folded=p
   if(folded){
    if(!opened.has(folded)){
     opened.add(folded)
     folded.dispatchEvent(new Event('beforematch',{bubbles:true}))
    }
   }else{
    const row=header(call)
    if(row?.matches('[role="button"][data-expandable][aria-expanded="false"]')){
     if(!opened.has(row)){opened.add(row);row.click()}
    }else if(!row||row.getAttribute('aria-expanded')!=='false'){
     const target=row??call
     if(target.getClientRects().length&&!target.closest('[hidden]')){
      if(target!==aligned){align(target);aligned=target;stableSince=performance.now()}
      else if(performance.now()-stableSince>=240){
       align(target)
       if(current()&&findCall(root,a)===call&&inView(target,root)){
        marked=target
        target.setAttribute('data-dsv-chat-match',String(a.seq))
        cleanup=window.setTimeout(unmark,4500)
        return true
       }
      }
     }
    }
   }
  }
  await new Promise(resolve=>window.setTimeout(resolve,40))
 }
 return false
}
