/** All motion is local to an interaction. The heartbeat never remounts the
 * scrolling surface, animates individual events or drives a frame loop. */
export const READING_MOTION=`
.dsv-scope,.dsv-overlay-root,.dsv-evidence-root {
 --dsv-ease:cubic-bezier(.2,.75,.24,1);
 --dsv-hover:color-mix(in srgb,var(--dsv-fg) 6%,transparent);
 --dsv-soft:color-mix(in srgb,var(--dsv-accent) 11%,transparent);
}
.dsv-scope .dsv-live-head.dsv-turn-bar {display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:10px;min-height:28px;font-size:12px}
.dsv-scope .dsv-turn-bar>strong{color:var(--dsv-fg);font-weight:650;font-size:14px}
.dsv-turn-nav{display:flex;align-items:center;gap:8px;margin-inline-start:auto}
.dsv-scope .dsv-turn-nav>button{font:inherit;padding:4px 2px;border:none;color:var(--dsv-accent);cursor:pointer;background:none}
.dsv-turn-nav>button:hover{text-decoration:underline}
.dsv-scope .dsv-turn-select{position:relative;display:inline-flex;align-items:center;gap:6px;padding:4px 8px;background:var(--dsv-card2);color:var(--dsv-fg);border:1px solid var(--dsv-border);border-radius:8px;line-height:18px;font-weight:550;cursor:pointer;font-variant-numeric:tabular-nums}
.dsv-turn-select svg{color:var(--dsv-fg2);flex-shrink:0}
.dsv-turn-select:is(:hover,:focus-within){border-color:var(--dsv-accent)}
.dsv-turn-select:has(select:focus-visible){outline:2px solid var(--dsv-accent);outline-offset:2px}
.dsv-scope .dsv-turn-select select{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;font:inherit;color:var(--dsv-fg);background:var(--dsv-card)}
.dsv-turn-select option{color:var(--dsv-fg);background:var(--dsv-card)}
.dsv-scope .dsv-operation-list{margin-top:9px;border-block:1px solid var(--dsv-border);padding-block:4px;font-size:12.5px;line-height:1.55}
.dsv-operation-list>details{margin:1px 0;border-radius:7px}
.dsv-operation-list>details[open]{background:color-mix(in srgb,var(--dsv-card2) 50%,transparent)}
.dsv-scope .dsv-operation-list>details>summary,
.dsv-scope .dsv-operation-list button.dsv-action-row{
 display:grid;grid-template-columns:12px minmax(0,1fr) auto;gap:8px;align-items:center;
 min-height:34px;width:100%;box-sizing:border-box;cursor:pointer;list-style:none;
 padding:6px 9px;margin:0;border-radius:7px;font-size:inherit;line-height:1.55;text-align:start;color:var(--dsv-fg);overflow-wrap:anywhere
}
.dsv-operation-list summary::-webkit-details-marker{display:none}
.dsv-operation-list>details>summary::before{content:"";width:5px;height:5px;border:solid var(--dsv-fg2);border-width:0 1.5px 1.5px 0;transform:rotate(-45deg);justify-self:center}
.dsv-operation-list>details[open]>summary::before{transform:rotate(45deg)}
.dsv-operation-list>details>summary>span:first-child{font-weight:560}
.dsv-op-count{font-size:11.5px;font-variant-numeric:tabular-nums;padding:1px 7px;border-radius:6px;color:var(--dsv-accent);background:var(--dsv-soft)}
.dsv-operation-list summary small{grid-column:2/-1;color:var(--dsv-warn-text)}
.dsv-op-children{margin-inline-start:14px;padding:0 1px 4px 7px;border-inline-start:1px solid var(--dsv-border2)}
.dsv-op-mark{height:4px;width:4px;border-radius:50%;background:var(--dsv-fg2);opacity:.55;justify-self:center}
.dsv-op-mark[data-cited=true]{opacity:1;background:var(--dsv-accent);width:6px;height:6px}
.dsv-scope .dsv-citation-key{display:inline-flex;align-items:center;gap:6px;font-size:11px;color:var(--dsv-fg2)}
.dsv-op-run{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:10px;padding:6px 5px;align-items:baseline}
.dsv-op-run+.dsv-op-run{border-top:1px solid var(--dsv-border)}
.dsv-op-run>span{font-size:12px;color:var(--dsv-fg2);line-height:26px}
.dsv-op-run>div{display:flex;gap:4px;flex-wrap:wrap;align-items:baseline}
.dsv-scope .dsv-op-run .dsv-op-chip{display:inline-flex;align-items:center;gap:4px;min-height:26px;background:var(--dsv-card);border:1px solid var(--dsv-border);border-radius:6px;font:inherit;font-size:11.5px;color:var(--dsv-fg);padding:2px 6px;cursor:pointer;font-variant-numeric:tabular-nums}
.dsv-scope .dsv-op-run .dsv-op-chip:is(:hover,:focus-visible){border-color:var(--dsv-accent);background:var(--dsv-soft)}
.dsv-op-chip [data-state=failed]{color:var(--dsv-err-text)}
.dsv-op-chip [data-state=pending]{color:var(--dsv-warn-text)}
.dsv-op-ref{display:inline-flex;align-items:center;gap:9px;font-size:11px;color:var(--dsv-fg2);font-variant-numeric:tabular-nums;white-space:nowrap}
.dsv-op-ref>span{font-size:16px;line-height:1}
.dsv-op-title small{margin-inline-start:7px;color:var(--dsv-fg2)}
.dsv-op-title small[data-state=failed]{color:var(--dsv-err-text)}
.dsv-op-title small[data-state=pending]{color:var(--dsv-warn-text)}
.dsv-operation-list :is(button,summary):is(:hover,:focus-visible){background:var(--dsv-hover)}
.dsv-operation-list button:hover .dsv-op-ref{color:var(--dsv-accent)}
@keyframes dsv-pane-in{from{opacity:.48;translate:0 4px}}
@keyframes dsv-pane-next{from{opacity:.48;translate:5px 0}}
@keyframes dsv-inset-in{from{opacity:.5;translate:0 -3px}}
@media(prefers-reduced-motion:no-preference){
 .dsv-tabs::before{transition:transform 190ms var(--dsv-ease)}
 .dsv-scope [data-dsv-tabpanel=live],.dsv-scope .dsv-lanes{animation:dsv-pane-in 160ms var(--dsv-ease)}
 .dsv-scope [data-dsv-tabpanel=fishbone]{animation:dsv-pane-next 160ms var(--dsv-ease)}
 .dsv-scope :is(.dsv-live-overview>.dsv-task-context,.dsv-setting-page-content,.dsv-source-record){animation:dsv-inset-in 155ms var(--dsv-ease)}
 .dsv-scope :is(.dsv-tab,.dsv-level,.dsv-btn,.dsv-op-chip,.dsv-action-row,.dsv-setting-entry,.dsv-live-more,.dsv-ai-trigger,.dsv-reader-level,.dsv-operation-list summary),
 .dsv-overlay-root :is(.dsv-level,.dsv-btn){
   transition:background-color 140ms var(--dsv-ease),color 140ms var(--dsv-ease),scale 105ms var(--dsv-ease)
 }
 .dsv-scope :is(.dsv-tab,.dsv-level,.dsv-btn,.dsv-op-chip,.dsv-ai-trigger,.dsv-live-more,.dsv-reader-level):enabled:active,
 .dsv-overlay-root :is(.dsv-level,.dsv-btn):enabled:active{scale:.963}
 .dsv-scope .dsv-operation-list :is(summary,button):active{background:var(--dsv-soft)}
 .dsv-operation-list>details>summary::before,.dsv-op-ref>span{transition:transform 155ms var(--dsv-ease)}
 .dsv-action-row:hover .dsv-op-ref>span{transform:translateX(2px)}
 @supports (interpolate-size:allow-keywords) and selector(details::details-content) {
  :is(.dsv-scope,.dsv-overlay-root,.dsv-evidence-root) details:is([data-story-operation-group],.dsv-inline-details,.dsv-live-goal-source,.dsv-history-technical,[data-lane-run])::details-content{
    interpolate-size:allow-keywords;block-size:0;overflow:clip;
    transition:block-size 175ms var(--dsv-ease),content-visibility 175ms allow-discrete
  }
  :is(.dsv-scope,.dsv-overlay-root,.dsv-evidence-root) details[open]:is([data-story-operation-group],.dsv-inline-details,.dsv-live-goal-source,.dsv-history-technical,[data-lane-run])::details-content{block-size:auto}
 }
}
 .dsv-overlay-root .dsv-stage-strip{display:flex;align-items:stretch;gap:16px;padding:10px 16px;max-height:min(34vh,245px)}
 .dsv-stage-strip .dsv-stops{flex:1 1 60%;min-width:0}
 .dsv-stage-strip>.dsv-p027-lead{flex:1 1 35%;min-width:0;max-height:210px;overflow:auto;align-self:flex-start}
 .dsv-stops>header{display:flex;align-items:center;gap:10px;margin-bottom:6px;min-height:26px;font-size:13px}
 .dsv-stops>header>div{margin-inline-start:auto;display:flex;gap:4px}
 .dsv-stops>header button{width:27px;height:26px;line-height:20px;font-size:19px;background:var(--dsv-hover);color:var(--dsv-fg);border:0;border-radius:7px;cursor:pointer}
 .dsv-stops>header small{color:var(--dsv-fg2);font-variant-numeric:tabular-nums}
 .dsv-stops ol{display:flex;gap:7px;list-style:none;margin:0;padding:0 0 3px;overflow-x:auto;scrollbar-width:thin;overscroll-behavior-x:contain}
 .dsv-stops li{flex:1 0 clamp(154px,14vw,228px);min-width:0;max-width:310px}
 .dsv-stops>header button:disabled{opacity:.35;cursor:default}
 .dsv-stage-strip .dsv-p027-lead>strong{display:block;font-size:12px;margin:3px 0 7px;color:var(--dsv-fg2)}
 .dsv-stops li button[data-route-stage-id]{width:100%;height:100%;border:1px solid var(--dsv-border);border-radius:9px;background:var(--dsv-bg);padding:7px 10px;align-content:start;gap:4px}
 .dsv-stops li button[data-route-stage-id] small{color:var(--dsv-accent);font-variant-numeric:tabular-nums}
 .dsv-stops li button span{font-size:12.5px;line-height:18px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
 .dsv-stops li button[aria-current=step],.dsv-stops button:hover{background:var(--dsv-soft);border-color:var(--dsv-accent)}
 .dsv-overlay-root .dsv-stage-strip .dsv-p027-lead details[open]{overflow-anchor:none}

 .dsv-overlay-root :is(.dsv-stops button,.dsv-p025-receipts summary,.dsv-detail-card summary){cursor:pointer;border-radius:6px}
 .dsv-overlay-root :is(.dsv-p025-receipts summary,.dsv-detail-card summary):hover{background:var(--dsv-hover)}
 @media(prefers-reduced-motion:no-preference){
 .dsv-overlay-root :is(.dsv-stops button,.dsv-p025-receipts summary,.dsv-detail-card summary){transition:background-color 130ms var(--dsv-ease),border-color 130ms var(--dsv-ease),scale 110ms var(--dsv-ease)}
 .dsv-overlay-root :is(.dsv-stops button,.dsv-node):active{scale:.985}
 .dsv-overlay-root .dsv-detail-card{animation:dsv-inset-in 140ms var(--dsv-ease)}
 @supports (interpolate-size:allow-keywords) and selector(details::details-content){
 .dsv-overlay-root :is(.dsv-p025-receipts,.dsv-detail-card details)::details-content{interpolate-size:allow-keywords;block-size:0;overflow:clip;transition:block-size 165ms var(--dsv-ease),content-visibility 165ms allow-discrete}
 .dsv-overlay-root :is(.dsv-p025-receipts,.dsv-detail-card details)[open]::details-content{block-size:auto}
 }}
@media(prefers-reduced-motion:reduce){
 :is(.dsv-scope,.dsv-overlay-root,.dsv-evidence-root) :is(button,summary,details::details-content,.dsv-setting-page-content,.dsv-ai-surface){animation:none!important;transition:none!important}
}
`
