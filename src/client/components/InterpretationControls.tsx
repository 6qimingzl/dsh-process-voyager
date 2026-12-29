import * as React from 'react'
import {useRemovedReadingFocus} from '../readingFocus.ts'
import {aiControlText, type AIControlField,type AIControlLang,type AIControlState,type CopyKey} from '../interpretationControls.ts'
import {pushEscapeLayer} from '../escapeStack.ts'
import {INTERPRETATION_CONTROLS_CSS} from '../interpretationControlsStyles.ts'

let nextControlId=0
type Props={lang:AIControlLang;view:AIControlState;busy:boolean;obscured?:boolean;variant?:'A'|'B';
  readingLabel?:string;preferencePanel?:React.ReactNode; policyLabel?:string; onWrite:(field:AIControlField,value:boolean)=>Promise<boolean>;onRead:()=>void;
  onSettings:(page:'reading'|'permission'|'index'|'model'|'verification'|'usage',returnTo:HTMLElement)=>void}
export function InterpretationControls({lang,view,busy,obscured,variant='B',onWrite,onRead,onSettings,preferencePanel,policyLabel,readingLabel}:Props){
  const text=(k:CopyKey)=>aiControlText(k,lang)
  const [open,setOpen]=React.useState(false),[msg,setMsg]=React.useState<'retry'|'refresh'|null>(null)
  const [pending,setPending]=React.useState<{field:AIControlField;value:boolean}|null>(null)
  const writing=React.useRef(false),alive=React.useRef(true),awaited=React.useRef<{field:AIControlField;value:boolean}|null>(null)
  const trigger=React.useRef<HTMLButtonElement>(null),root=React.useRef<HTMLDivElement>(null),panel=React.useRef<HTMLElement>(null)
  const title=React.useRef<HTMLHeadingElement>(null),[id]=React.useState(()=> 'dsv-ai-controls-'+(++nextControlId))
  useRemovedReadingFocus(root,'[data-p026-ai-action], .dsv-ai-settings','[data-p026-ai-surface] h3, [data-p026-ai-toggle]',obscured)
  const currentValue=(field:AIControlField)=>field==='factsOnly'?view.off:view.paused
  const close=(focus=false)=>{setOpen(false);if(focus)trigger.current?.focus({preventScroll:true})}
  React.useLayoutEffect(()=>{alive.current=true;return ()=>{alive.current=false}},[])
  React.useEffect(()=>{if(obscured)setOpen(false)},[obscured])
  React.useEffect(()=>{
    if(!pending){const want=awaited.current;if(want&&currentValue(want.field)===want.value){awaited.current=null;setMsg(null)}return}
    if(currentValue(pending.field)===pending.value){writing.current=false;awaited.current=null;setPending(null);setMsg(null);return}
    if(busy)return
    const timer=setTimeout(()=>{writing.current=false;setPending(null);setMsg('refresh');onRead()},2800)
    return ()=>clearTimeout(timer)
  },[pending,busy,view.off,view.paused,onRead])
  React.useLayoutEffect(()=>{
    if(!open||obscured)return
    const el=panel.current,owner=root.current;if(!el||!owner)return
    const bar=owner.closest('.dsv-footer-wrap'),scope=owner.closest('.dsv-scope')
    const fit=()=>{if(!bar||!scope)return;const avail=Math.max(68,Math.floor(bar.getBoundingClientRect().top-scope.getBoundingClientRect().top-12));el.style.maxHeight=avail+'px'}
    fit();title.current?.focus({preventScroll:true})
    const ob=typeof ResizeObserver==='undefined'?null:new ResizeObserver(fit);if(bar)ob?.observe(bar);if(scope)ob?.observe(scope)
    const doc=owner.ownerDocument
    const leave=(e:Event)=>{if(e.target instanceof Node&&!owner.contains(e.target))setOpen(false)}
    doc.addEventListener('pointerdown',leave,true);doc.addEventListener('focusin',leave,true)
    const un=pushEscapeLayer(()=>close(true),'interpretation-controls')
    return ()=>{ob?.disconnect();un();doc.removeEventListener('pointerdown',leave,true);doc.removeEventListener('focusin',leave,true)}
  },[open,obscured])
  const act=async(field:AIControlField,value:boolean)=>{
    const action=view.actions.find(a=>a.field===field)
    if(!action||action.disabled||busy||writing.current||action.value!==value||obscured)return
    writing.current=true;awaited.current={field,value};setMsg(null);setPending({field,value})
    try{if(await onWrite(field,value))return}catch{}
    if(alive.current){writing.current=false;awaited.current=null;setPending(null);setMsg('retry')}
  }
  const go=(page:'reading'|'permission'|'index'|'model'|'verification'|'usage',target:HTMLButtonElement)=>{
    const back=variant==='B'&&trigger.current?trigger.current:target
    setOpen(false);onSettings(page,back)
  }
  const controls=(quick:boolean)=><>
    {!view.first?<button type="button" className="dsv-ai-option" data-p026-ai-action="permission" aria-haspopup="dialog" onClick={e=>go('permission',e.currentTarget)}><strong>{text('about')}</strong><span>{text('aboutDetail')}</span></button>:null}
    {view.actions.map(a=><button type="button" key={a.field} className={'dsv-ai-option'+(quick?' is-quick':'')} data-p026-ai-action={a.field}
      title={text(a.detail)} aria-description={text(a.detail)} aria-disabled={a.disabled||busy||!!pending||undefined} onClick={()=>void act(a.field,a.value)}>
      <strong>{a.label==='hide'?(lang==='en'?'Facts only':'仅看事实'):a.label==='pause'?(lang==='en'?'Pause':'暂停生成'):text(a.label)}</strong><span>{a.label==='hide'?(lang==='en'?'Hide insights and stop new ones':'隐藏解读，停止生成'):a.label==='pause'?(lang==='en'?'Keep saved insights; hide grant-only ones':'停止新概括，保留已保存的内容'):text(a.detail)}</span>
    </button>)}
  </>
  const extraNotes=view.notes.filter(k=>!(k==='unknownDetail'&&view.status==='unknown'&&policyLabel===text('unknown')))
  const notes=extraNotes.length?<ul className="dsv-ai-notes">{extraNotes.map(k=><li key={k}>{text(k)}</li>)}</ul>:null
  const feedback=<div className="dsv-ai-feedback" role="status" aria-live="polite">{pending||busy?text('save'):msg?text(msg):null}</div>
  const statusLabel=policyLabel??text(view.status)
  const nameLabel=policyLabel?(lang==='en'?'AI':'AI'):text('name')
  const titleText=nameLabel+' · '+statusLabel
  const heading=lang==='en'?'Reading & AI':'显示与概括'
  const quickLabel=view.status==='unknown'||view.status==='ready'?heading:
   statusLabel.length<=(lang==='en'?12:7)?'AI · '+statusLabel:(lang==='en'?'AI status':'AI 状态')
  return <div className={'dsv-ai-control'+(variant==='A'?' is-quick':'')} ref={root} data-p026-ai-control={variant} data-p026-ai-status={view.status}>
    <style>{INTERPRETATION_CONTROLS_CSS}</style>
    {variant==='A'?<div className="dsv-ai-quick"><strong className="dsv-ai-quick-title">{titleText}</strong>{notes}<div className="dsv-ai-quick-options">{controls(true)}</div><p><span className="dsv-r5-dot" aria-hidden="true"/>{statusLabel}</p>{feedback}</div>:<>
      <button type="button" ref={trigger} className="dsv-ai-trigger" data-p026-ai-toggle="" title={titleText} aria-label={(readingLabel??quickLabel)+' · '+titleText+(lang==='en'?'. ':'。')+text(open?'close':'menuName')} aria-haspopup="dialog" aria-expanded={open&&!obscured} aria-controls={open&&!obscured?id:undefined} disabled={obscured||undefined}
        onClick={()=>{if(!obscured)setOpen(!open)}} onKeyDown={e=>{if(e.key==='ArrowDown'&&!obscured){e.preventDefault();setOpen(true)}}}>
         <span className="dsv-r5-dot" style={view.status==='route'?{background:'currentColor'}:undefined} aria-hidden="true"/><span>{readingLabel??quickLabel}</span><svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><path d={open?'M3 4.5l3 3 3-3':'M3 7.5l3-3 3 3'} fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round"/></svg>
      </button>
      {open&&!obscured?<section ref={panel} className="dsv-ai-surface" role="dialog" id={id} aria-labelledby={id+'-heading'} aria-describedby={id+'-scope'} data-p026-ai-surface="">
        <header><h3 tabIndex={-1} ref={title} id={id+'-heading'}>{heading}<span className="dsv-r5-chat">{lang==='en'?'This chat':'本会话'}</span></h3><button type="button" className="dsv-ai-close" aria-label={text('close')} onClick={()=>close(true)}><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8m0-8-8 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg></button></header>
        <p className="dsv-ai-scope" id={id+'-scope'}><span className="dsv-r5-dot" aria-hidden="true"/>{statusLabel}</p>
        {preferencePanel}
        {preferencePanel?<button type="button" className="dsv-ai-settings" data-reading-settings="" onClick={e=>go('reading',e.currentTarget)}>{lang==='en'?'All reading settings':'更多概括设置'} ›</button>:null}
        {preferencePanel?<button type="button" className="dsv-ai-settings" data-r4-model-source="" onClick={e=>go('model',e.currentTarget)}>{lang==='en'?'Choose model':'选择模型'} ›</button>:null}{notes}<div className="dsv-ai-options">{controls(false)}</div>
        <footer><span>{text('menuFree')}</span>{view.first&&view.needsSettings?<button type="button" className="dsv-ai-settings" aria-haspopup="dialog" onClick={e=>go(view.settingsPage,e.currentTarget)}>{view.settingsPage==='verification'?(lang==='en'?'Check connection':'检查连接'):text('settings')}</button>:null}</footer>{feedback}
      </section>:null}
    </>}
  </div>
}
