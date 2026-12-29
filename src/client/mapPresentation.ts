import {R1149_TURN_CSS} from './turnScopeStyles.ts'
/** R11.3 process map: local presentation only. UI palette follows the host theme; colour is never the sole marker. */

/* ---------------------------------------------------------------------------
 * R11.4.2 turn-scope wording (pure, shared by sidebar and panorama).
 * The summary only says "已选 N 轮" when N really is the selected count; long
 * selections collapse to a count plus a real disclosure listing every turn.
 * ------------------------------------------------------------------------- */
export type ScopeTextFn = (key: string) => string
export const SCOPE_COMPACT_THRESHOLD = 4
function scopeFill(template: string, vars: Record<string, string | number>): string {
  return String(template).replace(/\{(\w+)\}/g, (whole, key: string) => (key in vars ? String(vars[key]) : whole))
}
/** "61 项" / "61 matches" / "1 match" for one turn's chip. */
export function scopeCountLabel(n: number, t: ScopeTextFn): string {
  return scopeFill(t(n === 1 ? 'scope.matchOne' : 'scope.matchMany'), { n })
}
export interface ScopeSummaryModel {
  text: string
  compact: boolean
  expired: boolean
  selectedCount: number
  shownIndices: number[]
  hitCount: number
}
/**
 * Summary line for a ScopedResult. `all` counts every turn; `selected` names
 * the selected turns in range order unless more than four are selected.
 */
export function scopeSummaryModel(
  input: { mode: 'all' | 'selected'; totalTurns: number; shown: ReadonlyArray<{ turnIndex: number }>; hitCount: number; filter?: string; categoryLabel?: string; records?: boolean },
  t: ScopeTextFn,
): ScopeSummaryModel {
  const hits = Math.max(0, input.hitCount)
  const hitWord = t(input.records ? hits === 1 ? 'scope.recordWordOne' : 'scope.recordWordMany' : hits === 1 ? 'scope.hitWordOne' : 'scope.hitWordMany')
  const filter = input.filter || 'all'
  const totalText = scopeFill(t(filter === 'all' ? 'scope.total' : filter === 'error' && !input.records ? 'scope.errorCards' : 'scope.filtered'), { hits, hitWord, category: input.categoryLabel || t('filter.' + filter) })
  const indices = input.shown.map((s) => s.turnIndex)
  const sep = t('scope.listSep')
  if (input.mode === 'all') {
    const total = Math.max(0, input.totalTurns)
    return {
      text: scopeFill(t('scope.summaryAll'), { turns: total, turnWord: t(total === 1 ? 'scope.turnWordOne' : 'scope.turnWordMany'), total: totalText }),
      compact: false, expired: false, selectedCount: total, shownIndices: indices, hitCount: hits,
    }
  }
  if (indices.length === 0) {
    // Scope was selected but every selected turn vanished: keep the explicit
    // expired state instead of silently widening to all turns.
    return { text: t('scope.expired'), compact: false, expired: true, selectedCount: 0, shownIndices: [], hitCount: hits }
  }
  const compact = indices.length > SCOPE_COMPACT_THRESHOLD
  if (compact) {
    return {
      text: scopeFill(t('scope.summaryCompact'), { n: indices.length, turnWord: t('scope.turnWordMany'), total: totalText }),
      compact: true, expired: false, selectedCount: indices.length, shownIndices: indices, hitCount: hits,
    }
  }
  const single = indices.length === 1
  return {
    text: scopeFill(t(single ? 'scope.summaryOne' : 'scope.summaryMany'), {
      turns: indices.join(sep), turnWord: t(single ? 'scope.turnWordOne' : 'scope.turnWordMany'), total: totalText,
    }),
    compact: false, expired: false, selectedCount: indices.length, shownIndices: indices, hitCount: hits,
  }
}

/** Button label for the explicit "allow this locate" confirmation. */
export function scopeLocateActionLabel(
  input: { addTurn: boolean; clearType: boolean; nodeLevel: boolean; scopeAll: boolean; turnIndex: number },
  t: ScopeTextFn,
): string {
  if (input.addTurn) return scopeFill(t(input.clearType ? 'scope.expandType' : 'scope.expand'), { n: input.turnIndex })
  if (input.clearType) return t(input.scopeAll ? 'scope.expandOnlyTypeAll' : 'scope.expandOnlyType')
  return t('scope.unfoldLocate')
}
/** Why a locate request could not be honoured without a change (never mutates). */
export function scopeLocateReasonText(
  reason: 'out-range' | 'zero-hit' | 'out-range-zero' | 'node-outside' | 'node-outside-range' | '',
  input: { turnIndex: number; category: string },
  t: ScopeTextFn,
): string {
  switch (reason) {
    case 'out-range': return scopeFill(t('scope.outRange'), { n: input.turnIndex })
    case 'zero-hit': return scopeFill(t('scope.outZero'), { n: input.turnIndex, category: input.category })
    case 'out-range-zero': return scopeFill(t('scope.outRangeZero'), { n: input.turnIndex, category: input.category })
    case 'node-outside': return t('scope.outNode')
    case 'node-outside-range': return scopeFill(t('scope.outNodeRange'), { n: input.turnIndex })
    default: return ''
  }
}
/** Explicit effect preview: which turn is added, whether the category changes. */
export function scopeLocateEffectText(
  input: { addTurn: boolean; clearType: boolean; nodeLevel: boolean; scopeAll: boolean; turnIndex: number; category: string },
  t: ScopeTextFn,
): string {
  const parts: string[] = []
  if (input.addTurn) parts.push(scopeFill(t('scope.effectAdd'), { n: input.turnIndex }))
  else parts.push(t(input.scopeAll ? 'scope.effectKeepAll' : 'scope.effectKeepSelected'))
  parts.push(input.clearType ? t('scope.effectAllTypes') : scopeFill(t('scope.effectKeepType'), { category: input.category }))
  parts.push(input.nodeLevel && !input.clearType ? t('scope.effectUnfold') : scopeFill(t('scope.effectLocate'), { n: input.turnIndex }))
  return scopeFill(t('scope.effect'), { effect: parts.join(t('scope.effectSep')) })
}

export const R113_MAP_CSS=String.raw`
.dsv-scope .dsv-map-switch{display:inline-flex;align-items:center;gap:2px;border:1px solid var(--dsv-border);padding:2px;border-radius:9px;vertical-align:middle;background:var(--dsv-card)}
.dsv-scope .dsv-map-switch button{appearance:none;color:var(--dsv-fg2);background:transparent;border:0;border-radius:6px;padding:5px 10px;min-height:30px;line-height:1.2;white-space:nowrap;font:inherit;font-size:12px;cursor:pointer}
.dsv-scope .dsv-map-switch button[aria-pressed=true]{background:color-mix(in srgb,var(--dsv-accent) 15%,var(--dsv-card));color:var(--dsv-fg);font-weight:700}
.dsv-scope .dsv-map-switch button:focus-visible,.dsv-scope .dsv-route-row:focus-visible{outline:2px solid var(--dsv-accent);outline-offset:2px}
.dsv-scope .dsv-side-turn-title{display:flex;gap:9px;align-items:baseline;margin:9px 0 5px;padding:5px 6px;border-inline-start:3px solid var(--dsv-accent);color:var(--dsv-fg)}
.dsv-scope .dsv-side-turn-title strong{font-size:12.5px;line-height:1.45}
.dsv-scope .dsv-side-turn-title span{font-size:11px;color:var(--dsv-fg2)}
.dsv-scope .dsv-map-turn-marker{position:absolute;z-index:1;display:inline-flex;align-items:center;gap:7px;padding:2px 6px;font-size:11.5px;line-height:1.2;font-weight:700;letter-spacing:.025em;border-inline-start:3px solid var(--dsv-accent);color:var(--dsv-fg2);background:var(--dsv-card);border-radius:2px;pointer-events:none}
.dsv-scope .dsv-map-family-tag{font-size:10px;font-weight:650;line-height:1.3;white-space:nowrap;order:2;margin-inline-start:auto;color:var(--dsv-fg2)}
.dsv-scope .dsv-map-family-tag.is-hit{color:var(--dsv-current,var(--dsv-fg));border-inline-start:2px solid currentColor;padding-inline-start:4px}
.dsv-scope .dsv-world .dsv-node[data-map-class=hit]:not(.dsv-anchor-node){border-inline-start:3px solid var(--dsv-current,var(--dsv-accent))}
.dsv-scope .dsv-world .dsv-node[data-map-class=context]:not(.dsv-anchor-node):not(.is-selected){border:1px dashed var(--dsv-border);box-shadow:none}
.dsv-scope .dsv-map-turn-marker small{font-size:10px;font-weight:500}
.dsv-scope .dsv-node[data-result-kind=context]:not(.is-selected):not(.is-dim) .dsv-node-title{font-weight:500}
.dsv-scope .dsv-node[data-result-kind=hit].is-trunk-node .dsv-node-title{font-weight:690}
.dsv-scope .dsv-node.is-selected{outline-width:2px;outline-offset:2px}
.dsv-scope .dsv-route-index{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;padding:8px 12px 18px;color:var(--dsv-fg);background:var(--dsv-card)}
.dsv-scope .dsv-route-index.dsv-world{position:relative;inset:auto;display:block;transform:none;will-change:auto;width:100%;box-sizing:border-box;min-width:0;touch-action:pan-y}
.dsv-scope .dsv-route-row.dsv-node{position:relative;inset:auto;box-shadow:none;border-radius:0;opacity:1;transform:none;overflow:visible}
.dsv-scope .dsv-route-turn{margin:0 0 12px;scroll-margin-block:8px}
.dsv-scope .dsv-route-turn-head{display:flex;align-items:baseline;gap:8px;padding:8px 3px 6px;border-bottom:1px solid var(--dsv-border)}
.dsv-scope .dsv-route-turn-head strong{font-size:13px;color:var(--dsv-fg)}
.dsv-scope .dsv-route-turn-head small,.dsv-scope .dsv-route-source,.dsv-scope .dsv-route-meta{font-size:11px;line-height:1.4;color:var(--dsv-fg2)}
.dsv-scope .dsv-route-list-items{list-style:none;margin:0;padding:1px 0 0 9px;border-inline-start:2px solid color-mix(in srgb,var(--dsv-fg2) 26%,transparent)}
.dsv-scope .dsv-route-row{position:relative;text-align:start;width:100%;display:grid;grid-template-columns:16px minmax(0,1fr);gap:6px;min-height:44px;align-items:start;padding:8px 6px;border:none;border-bottom:1px solid color-mix(in srgb,var(--dsv-border) 64%,transparent);background:transparent;color:var(--dsv-fg);cursor:pointer;font:inherit;overflow-wrap:anywhere}
.dsv-scope .dsv-route-role{font-size:13px;line-height:1.6;text-align:center;color:var(--dsv-accent)}
.dsv-scope .dsv-route-row[data-route-branch=true] .dsv-route-role{color:var(--dsv-fg2)}
.dsv-scope .dsv-route-row[data-route-branch=true]{padding-inline-start:13px}
.dsv-scope .dsv-route-row-title{display:block;font-size:13px;line-height:1.5;font-weight:650}
.dsv-scope .dsv-route-row[data-result-kind=context] .dsv-route-row-title{font-weight:500}
.dsv-scope .dsv-route-meta{display:flex;flex-wrap:wrap;gap:2px 8px;align-items:center}
.dsv-scope .dsv-route-row[aria-pressed=true]{background:color-mix(in srgb,var(--dsv-accent) 12%,var(--dsv-card));border-inline-start:3px solid var(--dsv-accent);border-radius:5px}
.dsv-scope .dsv-route-row[data-located=true] .dsv-route-role{outline:1px dashed currentColor;border-radius:3px}
.dsv-scope .dsv-route-fold{margin:4px 0 4px 20px}
.dsv-scope .dsv-route-reading .dsv-overlay-viewport{flex:1;min-height:0;display:flex;flex-direction:column;position:relative;background:var(--dsv-card);overflow:hidden;touch-action:auto;cursor:default}
.dsv-scope .dsv-route-reading .dsv-detail-card{position:relative!important;left:auto!important;bottom:auto!important;width:auto;max-width:none!important;max-height:44%;min-height:0;overflow:auto;flex:none;margin:0 8px 6px;box-shadow:none!important}
.dsv-scope .dsv-route-reading .dsv-overlay-legend{display:none}
.dsv-scope .dsv-route-fold,.dsv-scope .dsv-route-row,.dsv-scope .dsv-map-switch,.dsv-scope .dsv-scope-pair{touch-action:manipulation}
.dsv-scope .dsv-route-empty-turn{margin:7px 4px;font-size:12px;color:var(--dsv-fg2)}
.dsv-scope .dsv-map-short-title{display:none}
.dsv-scope .dsv-scope-locate svg{display:block;width:14px;height:14px;margin:auto}
@media(max-width:540px){
 .dsv-scope .dsv-map-wide-title{display:none}
 .dsv-scope .dsv-map-short-title{display:inline}
 .dsv-scope .dsv-overlay-controls .dsv-levels{flex-wrap:wrap;min-width:0;max-width:100%;margin-inline:0}
 .dsv-scope .dsv-overlay-controls .dsv-levels .dsv-level-meaning{white-space:normal!important}
 .dsv-scope .dsv-scope-controls .dsv-scope-strip{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsv-fg) 32%,transparent) transparent}

 .dsv-scope .dsv-overlay-head{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:5px;padding:7px 9px}
 .dsv-scope .dsv-overlay-head .dsv-overlay-title{grid-row:1;grid-column:1;font-size:14px}
 .dsv-scope .dsv-overlay-head .dsv-overlay-sub{grid-row:2;grid-column:1/-1;min-width:0;max-width:100%;font-size:12px;line-height:1.4;color:var(--dsv-fg2)}
 .dsv-scope .dsv-overlay-head .dsv-map-switch{grid-row:1;grid-column:2}
 .dsv-scope .dsv-overlay-head .dsv-iconbtn{grid-row:1;grid-column:3;min-width:32px;min-height:32px}
 .dsv-scope .dsv-overlay-head>.dsv-spacer,.dsv-scope .dsv-overlay-head>.dsv-muted{display:none}
 .dsv-scope .dsv-overlay-controls{gap:5px 7px;padding:5px 8px}
 .dsv-scope .dsv-scope-controls{padding:3px 9px}
 .dsv-scope .dsv-scope-summary{font-size:12px}
 .dsv-scope .dsv-overlay-legend{flex-wrap:wrap;gap:4px 7px;font-size:10px}
 .dsv-scope .dsv-scope-strip{overflow-x:auto;overflow-y:hidden;flex-wrap:nowrap;max-width:100%;padding:3px 4px 4px}
 .dsv-scope .dsv-turn-chip,.dsv-scope .dsv-scope-choice,.dsv-scope .dsv-scope-locate{min-height:32px}
 .dsv-scope .dsv-scope-locate{min-width:32px;min-height:32px}
 .dsv-scope .dsv-scope-controls .dsv-scope-strip{gap:2px;padding:3px 2px 4px}
 .dsv-scope .dsv-turn-chip{gap:4px;padding:3px 7px 3px 5px}
 .dsv-scope .dsv-turn-chip-count{padding:1px 5px}
 .dsv-scope .dsv-route-reading .dsv-overlay-error-bar .dsv-error-explain{display:none}
}
@media(forced-colors:active){.dsv-scope .dsv-route-row[aria-pressed=true],.dsv-scope .dsv-map-switch button[aria-pressed=true]{outline:2px solid Highlight}.dsv-scope .dsv-map-turn-marker{border-inline-start-color:CanvasText}}
.dsv-scope .dsv-route-provenance{border-inline-start:2px dotted var(--dsv-border);padding:2px 6px;color:var(--dsv-fg2);font-size:11.5px;line-height:1.5}
.dsv-scope .dsv-path-explainer{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 8px;border-inline-start:2px dotted var(--dsv-fg2);padding:3px 8px;margin-block:5px 8px;color:var(--dsv-fg2);line-height:1.5}
.dsv-scope .dsv-path-explainer strong{font-weight:650;color:var(--dsv-fg)}
.dsv-scope .dsv-path-explainer small{display:block;flex-basis:100%;font-size:inherit}
.dsv-scope .dsv-fish-node[data-path-kind=chronology],.dsv-scope .dsv-world .dsv-node[data-path-kind=chronology]:not(.is-selected){border-inline-start:2px dotted var(--dsv-fg2)}
.dsv-scope [data-path-kind=chronology] .dsv-path-index{border:1px dashed var(--dsv-fg2);background:none;color:var(--dsv-fg)}
.dsv-scope .dsv-world .dsv-wire[data-wire-origin=chronology]{stroke-dasharray:2 5}
.dsv-scope .dsv-world .dsv-wire[data-wire-origin=layout]{stroke-dasharray:2 4}
.dsv-scope .dsv-world .dsv-node[data-path-kind=main]:not(.is-selected){border-inline-start:3px solid var(--dsv-accent)}
.dsv-scope .dsv-route-row[data-path-kind=chronology] .dsv-route-role{font-weight:400;color:var(--dsv-fg2)}
.dsv-scope .dsv-phase-reader{margin:7px 0 10px;padding:10px;border:1px solid var(--dsv-border);border-radius:10px;background:var(--dsv-card)}
.dsv-scope .dsv-phase-heading,.dsv-scope .dsv-phase-switch{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 8px}
.dsv-scope .dsv-phase-switch [aria-pressed=true]{border-color:var(--dsv-accent);font-weight:650}
.dsv-scope .dsv-phase-one{display:block;box-sizing:border-box;width:100%;color:var(--dsv-fg);text-align:start;margin:6px 0;padding:5px 8px;border:0;border-inline-start:2px solid var(--dsv-border);background:transparent;line-height:1.45}
.dsv-scope .dsv-phase-one.is-priority{border-inline-start-color:var(--dsv-accent)}
.dsv-scope .dsv-phase-one[data-phase-priority=error]{border-inline-start-color:var(--dsv-err);background:color-mix(in srgb,var(--dsv-err) 5%,transparent)}
.dsv-scope .dsv-phase-one[data-phase-priority=waiting]{border-inline-start-color:var(--dsv-warn);background:color-mix(in srgb,var(--dsv-warn) 5%,transparent)}
.dsv-scope .dsv-phase-jump:focus-visible,.dsv-scope .dsv-phase-reader summary:focus-visible{outline:2px solid var(--dsv-accent);outline-offset:2px}
.dsv-scope .dsv-phase-one strong,.dsv-scope .dsv-phase-one small{display:block;overflow-wrap:anywhere}
.dsv-scope .dsv-phase-one small,.dsv-scope .dsv-phase-heading small,.dsv-scope .dsv-map-phase-summary{font-size:11.5px;color:var(--dsv-fg2)}
.dsv-scope .dsv-phase-one summary,.dsv-scope .dsv-phase-more>summary,.dsv-scope .dsv-meaning-detail>summary,.dsv-scope .dsv-meaning-proof>summary{cursor:pointer}
.dsv-scope .dsv-phase-one summary strong,.dsv-scope .dsv-phase-one summary small{display:inline;margin-inline-end:6px}
.dsv-scope .dsv-phase-jump{cursor:pointer}
.dsv-scope .dsv-meaning-detail{margin:7px 0;border-block-start:1px solid var(--dsv-border);padding-block-start:5px}
.dsv-scope .dsv-meaning-detail dl{margin:5px 0}
.dsv-scope .dsv-meaning-line{margin:4px 0;line-height:1.5;overflow-wrap:anywhere}
.dsv-scope .dsv-meaning-line dt{font-size:11px;color:var(--dsv-fg2)}
.dsv-scope .dsv-meaning-line dd{margin-inline-start:0}
.dsv-scope .dsv-meaning-line dd small{display:block;color:var(--dsv-fg2)}
.dsv-scope .dsv-meaning-proof{font-size:11px}
.dsv-scope .dsv-map-phase-summary{line-height:1.4;overflow-wrap:anywhere;margin:3px 0}
.dsv-scope .dsv-world .dsv-node .dsv-map-line{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;}
.dsv-scope .dsv-world .dsv-node [data-map-action-outcome]{font-size:var(--dsv-map-status-size,11px);line-height:1.25;}

.dsv-scope .dsv-route-reading .dsv-overlay-viewport:has(.dsv-detail-card){display:grid;grid-template-columns:minmax(0,1fr) clamp(310px,35%,500px);grid-template-rows:minmax(0,1fr);gap:10px}
.dsv-scope .dsv-route-reading .dsv-overlay-viewport .dsv-detail-card{max-height:100%;margin:0;align-self:stretch;border-radius:8px;backdrop-filter:none;overflow:auto;overscroll-behavior:contain}
.dsv-route-reading .dsv-detail-card .dsv-card-top{position:sticky;top:-12px;z-index:2;background:var(--dsv-card);padding-block:7px;flex-wrap:wrap}
@media(max-width:760px){
 .dsv-scope .dsv-route-reading .dsv-overlay-viewport:has(.dsv-detail-card){grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr) minmax(0,43%)}
}

` + R1149_TURN_CSS

/** A graph detail is a local viewport surface, not a fraction of the full
 * desktop. Long detail content must never cover or escape the actual canvas.
 * Reserve a readable portion even when controls consume most of the window. */
export function graphDetailSurface(width:number,height:number):{compact:boolean;inset:number;maxHeight:number|undefined}{
 const compact=(width>0&&width<560)||(height>0&&height<380),inset=compact?8:16
 if(!(height>0))return {compact,inset,maxHeight:undefined}
 // In a very short graph, give the focused card more of the usable area.
 const fraction=compact&&height<300?.44:.54
 const maxHeight=Math.max(1,Math.floor(Math.min(height*fraction,height-inset*2)))
 return {compact,inset,maxHeight}
}
