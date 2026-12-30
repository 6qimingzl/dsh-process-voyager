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
.dsv-scope .dsv-operation-list>.dsv-action-section>summary{grid-template-columns:12px minmax(0,1fr);gap:2px 8px;padding-block:8px}
.dsv-scope .dsv-action-section>summary>span{font-weight:600;overflow-wrap:anywhere}
.dsv-scope .dsv-operation-list>.dsv-action-section>summary small{color:var(--dsv-fg2);font-size:12px;font-variant-numeric:tabular-nums}
.dsv-scope .dsv-action-section>.dsv-operation-list{margin:0 4px 6px 14px;border:0;border-inline-start:1px solid var(--dsv-border);padding-inline-start:4px}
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
[data-dsv-substeps]{display:grid;gap:4px;min-width:0;width:100%;text-align:start;box-sizing:border-box;flex:none;border-top:1px solid var(--dsv-border);padding-top:6px;margin:4px 0 2px;font-size:12px;line-height:1.4;font-weight:450;color:var(--dsv-fg)}
[data-dsv-substeps]>span{display:grid;grid-template-columns:1.65em minmax(0,1fr);align-items:baseline;white-space:normal;word-break:break-all;overflow-wrap:anywhere}
[data-dsv-substeps]>span>span:first-child{color:var(--dsv-fg2);font-variant-numeric:tabular-nums}
.dsv-world [data-dsv-substeps]{font:400 15px/1.4 "Segoe UI","Microsoft YaHei UI",sans-serif}
.dsv-step-events [data-step-branch]>span,.dsv-phase-forks{border-inline-start:2px solid var(--dsv-accent);padding-inline-start:9px;margin-inline-start:6px}
.dsv-phase-forks ol{list-style:none;padding-inline-start:0!important}
.dsv-story-fork{position:absolute;display:flex;flex-direction:column;justify-content:center;align-items:stretch;gap:4px;box-sizing:border-box;padding:9px 12px;background:var(--dsv-card);color:var(--dsv-fg);border:1px solid var(--dsv-border);border-inline-start:3px solid var(--dsv-accent);border-radius:9px;text-align:start;cursor:pointer}
.dsv-story-fork[data-story-fork=detour]{border-inline-start-style:dashed;border-inline-start-color:var(--dsv-warn-text)}
.dsv-story-fork small{font-size:12px;line-height:16px;color:var(--dsv-fg2)}
.dsv-story-fork strong{font-size:14px;line-height:19px;overflow-wrap:anywhere;white-space:normal;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3}
.dsv-story-fork:hover,.dsv-story-fork[aria-pressed=true]{outline:2px solid var(--dsv-accent)}
.dsv-step-events{display:grid;width:100%;font-size:13px;line-height:1.55;font-weight:500}
.dsv-step-events>[role=listitem]{display:grid;grid-template-columns:4.4ch minmax(0,1fr);gap:10px;padding:6px 0;text-align:start;overflow-wrap:anywhere}
.dsv-step-events>[role=listitem]+[role=listitem]{border-top:1px solid var(--dsv-border)}
.dsv-step-events small{font-size:11px;display:block;color:var(--dsv-fg2);font-weight:400;font-variant-numeric:tabular-nums}
.dsv-step-events>[role=listitem]>small{color:var(--dsv-accent);padding-top:2px}
.dsv-step-events small[data-failed=true]{color:var(--dsv-err-text)}
.dsv-world .dsv-more-steps{font-size:var(--dsv-map-status-size,12px);color:var(--dsv-fg2);font-weight:450;margin-top:2px;line-height:1.25}
@keyframes dsv-pane-in{from{opacity:.86}}

@keyframes dsv-inset-in{from{opacity:.8;translate:0 -2px}}
@media(prefers-reduced-motion:no-preference){
 .dsv-tabs::before{transition:transform 190ms var(--dsv-ease)}
 .dsv-scope .dsv-lanes{animation:dsv-pane-in 160ms var(--dsv-ease)}

 .dsv-scope :is(.dsv-setting-page-content){animation:dsv-inset-in 155ms var(--dsv-ease)}
 .dsv-scope :is(.dsv-tab,.dsv-level,.dsv-btn,.dsv-op-chip,.dsv-action-row,.dsv-setting-entry,.dsv-live-more,.dsv-ai-trigger,.dsv-reader-level,.dsv-operation-list summary),
 .dsv-overlay-root :is(.dsv-level,.dsv-btn){
   transition:background-color 140ms var(--dsv-ease),color 140ms var(--dsv-ease),scale 90ms var(--dsv-ease)
 }
 .dsv-scope :is(.dsv-tab,.dsv-level,.dsv-btn,.dsv-op-chip,.dsv-ai-trigger,.dsv-live-more,.dsv-reader-level):enabled:active,
 .dsv-overlay-root :is(.dsv-level,.dsv-btn):enabled:active{scale:.985}
 .dsv-scope .dsv-operation-list :is(summary,button):active{background:var(--dsv-soft)}
 .dsv-operation-list>details>summary::before,.dsv-op-ref>span{transition:transform 155ms var(--dsv-ease)}
 .dsv-action-row:hover .dsv-op-ref>span{transform:translateX(2px)}
 @supports (interpolate-size:allow-keywords) and selector(details::details-content) {
  :is(.dsv-scope,.dsv-overlay-root,.dsv-evidence-root) details:is([data-story-operation-group],.dsv-inline-details,.dsv-live-goal-source,.dsv-live-stages,.dsv-audit,.dsv-p025-receipts,.dsv-history-technical,[data-lane-run])::details-content{
    interpolate-size:allow-keywords;block-size:0;overflow:clip;
    transition:block-size 175ms var(--dsv-ease),content-visibility 175ms allow-discrete
  }
  :is(.dsv-scope,.dsv-overlay-root,.dsv-evidence-root) details[open]:is([data-story-operation-group],.dsv-inline-details,.dsv-live-goal-source,.dsv-live-stages,.dsv-audit,.dsv-p025-receipts,.dsv-history-technical,[data-lane-run])::details-content{block-size:auto}
 }
}
 .dsv-overlay-root .dsv-stage-strip{display:flex;align-items:flex-start;gap:14px;padding:6px 16px;max-height:24vh}
 .dsv-stage-strip .dsv-stops{display:flex;align-items:center;gap:5px;flex:0 1 440px;min-width:0}
 .dsv-stops select{font:inherit;font-size:12px;color:var(--dsv-fg);background:var(--dsv-bg);border:1px solid var(--dsv-border);border-radius:6px;padding:4px 8px;min-width:0;flex:1;text-overflow:ellipsis}
 .dsv-stops button{width:28px;height:28px;font-size:18px;border:0;color:var(--dsv-fg);background:var(--dsv-hover)}
 .dsv-stops button:disabled{opacity:.34}
 .dsv-stops button:enabled:hover{background:var(--dsv-soft)}
 .dsv-stage-strip>.dsv-p027-lead{min-width:0;flex:1;margin:0;font-size:12px}
 .dsv-stage-strip>.dsv-p027-lead>summary{cursor:pointer;line-height:28px}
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
