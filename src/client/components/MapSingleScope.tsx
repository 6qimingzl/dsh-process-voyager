import * as React from 'react'
import type {ScopedResult} from '../../core/turnScope.ts'
import type {T} from './parts.tsx'

/** The single-turn controls still exist behind one native, keyboard-operable disclosure.
 * Nothing about the selected range, type filter, focus anchor or camera changes on open/close.
 * Multi-turn navigation stays expanded, since choosing and comparing turns is its purpose. */
export function MapSingleScope({result,lang,t,children}:{result:ScopedResult;lang:'zh'|'en';t:T;children:React.ReactNode}){
 if(result.turns.length!==1)return <>{children}</>
 const [one]=result.turns,selected=result.shown.some(t=>t.turnId===one.turnId&&t.turnIndex===one.turnIndex)
 const desc=lang==='zh'?(selected?'第 '+one.turnIndex+' 轮':'未选择轮次'):(selected?'Turn '+one.turnIndex:'No turn selected')
 return <details className="dsv-p025-scope" data-overlay-ui data-map-single-scope=""><summary aria-label={lang==='zh'?'调整轮次范围：'+desc+'，'+t('filter.'+result.filter):'Adjust turn range: '+desc+', '+t('filter.'+result.filter)}>
  <span>{desc}<small>{' · '+t('filter.'+result.filter)}</small></span><span>{lang==='zh'?'轮次范围':'Turn range'}</span></summary>{children}</details>
}
