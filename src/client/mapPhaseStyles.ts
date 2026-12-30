import {mapFilterStyles} from './mapFilterStyles.ts'
/** Path-only tokens. Keep DSH's theme, zoom and native reduced-motion preferences. */
export const mapPhaseStyles=mapFilterStyles+`
.dsv-p025-scope{max-width:100%;min-width:0;color:var(--dsv-fg);font:inherit}
.dsv-p025-scope>summary{cursor:pointer;display:flex;align-items:baseline;justify-content:space-between;gap:8px;color:var(--dsv-fg2);padding:6px 5px;min-height:26px;box-sizing:border-box;font-size:12px;line-height:1.45;list-style:none}
.dsv-p025-scope>summary>span:first-child{font-weight:600;color:var(--dsv-fg)}.dsv-p025-scope>summary small{font-weight:400;font-size:inherit;color:var(--dsv-fg2)}.dsv-p025-scope>summary span:last-child:after{content:' ▸'}.dsv-p025-scope[open]>summary span:last-child:after{content:' ▾'}
.dsv-p025-scope>summary:focus-visible{outline:2px solid currentColor;outline-offset:-1px}
.dsv-overlay-dialog .dsv-p025-scope{background:var(--dsv-card);flex-shrink:0;padding:0 8px}
.dsv-overlay-dialog .dsv-node[data-map-start]{display:flex;flex-direction:row;align-items:center;justify-content:center;gap:4px;white-space:nowrap;padding:0 4px;font-size:12px;line-height:1.25}
.dsv-p025-path {padding:4px 3px 9px;min-width:0}
.dsv-p025-path .dsv-phase-heading {align-items:baseline;gap:8px;margin:6px 0 9px}
.dsv-p025-path .dsv-phase-heading small,.dsv-p025-kicker,.dsv-map-p025-notes small {color:var(--dsv-fg2);font-size:11.5px;line-height:1.48;font-weight:500}
.dsv-p025-point {position:relative;margin:0 0 0 4px;padding:3px 0 9px 13px;border-left:1px solid var(--dsv-border);min-width:0}
.dsv-p025-point:before {content:"";position:absolute;inset-inline-start:-3px;top:13px;width:5px;height:5px;border-radius:50%;background:var(--dsv-fg2)}
.dsv-p025-point[data-phase-priority="error"]:before {background:var(--dsv-err)}
.dsv-p025-point .dsv-phase-one {display:grid;gap:3px;text-align:start;width:100%;min-width:0;padding:2px 4px;border:0;border-radius:4px;background:transparent;color:var(--dsv-fg)}
.dsv-p025-point .dsv-phase-one strong {font-size:13.5px;line-height:1.45;white-space:normal;overflow-wrap:anywhere}
.dsv-p025-point .dsv-phase-one small:not(.dsv-p025-kicker) {font-size:12.5px;line-height:1.5;color:var(--dsv-fg2)}
.dsv-p025-point .dsv-phase-one:hover,.dsv-map-p025-receipts button:hover {background:color-mix(in srgb,var(--dsv-fg) 6%,transparent)}
.dsv-p025-receipts {margin:5px 0 0 4px;color:var(--dsv-fg2);font-size:12px}
.dsv-map-p025-receipts{padding:0 0 0 10px;margin:4px 0;list-style:none;display:grid;gap:3px;border-left:1px solid var(--dsv-border)}
.dsv-map-p025-receipts button{padding:3px;text-align:start;font-size:12.5px;line-height:1.48;border:0;border-radius:4px;background:none;color:var(--dsv-fg);overflow-wrap:anywhere}
.dsv-map-p025-notes {border-inline-start:2px solid var(--dsv-border);margin:7px 0 7px 6px;padding:2px 8px;font-size:12.5px;line-height:1.5;overflow-wrap:anywhere}
.dsv-map-p025-notes p {margin:3px 0}.dsv-map-p025-notes small {display:block}.dsv-map-p025-notes ol{padding-inline-start:1.45em;margin:3px 0}
.dsv-p025-path button:focus-visible,.dsv-p025-path summary:focus-visible,.dsv-map-p025-notes button:focus-visible{outline:2px solid currentColor;outline-offset:1px}

/* Natural document flow, actual buttons, and role labels. Neither this CSS nor the
   rendering changes a model grant, history identity, focus scope or camera. */
.dsv-p027-materials {margin:2px 0 13px;padding:2px 2px 8px 10px;border-inline-start:2px solid var(--dsv-border)}
.dsv-p027-exception {width:100%;display:flex;gap:8px;align-items:baseline;padding:4px 0;text-align:start;color:var(--dsv-fg);background:none;border:0;cursor:pointer}
.dsv-p027-exception>span {line-height:1.2;min-width:14px;border:1px solid currentColor;text-align:center;border-radius:50%;font-size:10px;font-weight:700;color:var(--dsv-err)}
.dsv-p027-exception strong{font-size:14px;line-height:1.55;overflow-wrap:anywhere}
.dsv-p027-exception small{margin-inline-start:auto;font-size:11.5px;color:var(--dsv-fg2);white-space:nowrap}
.dsv-p027-materials>p{margin:3px 0 4px;color:var(--dsv-fg2);font-size:12.5px;line-height:1.5;overflow-wrap:anywhere}
.dsv-p027-material-fold{max-width:100%;margin:2px 0;color:var(--dsv-fg2);font-size:12px}
.dsv-p027-material-fold summary{cursor:pointer;padding:4px 1px}
.dsv-p027-material-fold ol{background:transparent;border-inline-start:1px solid var(--dsv-border);margin:6px 0 3px 4px;list-style:none;padding:0 0 0 9px}
.dsv-p027-material-fold button{border:0;background:none;text-align:start;padding:3px 2px;color:var(--dsv-fg);font-size:12px;line-height:1.4;cursor:pointer}
.dsv-p027-bound-relation{display:block;margin:2px 0 3px 5px;color:var(--dsv-fg2);line-height:1.4}
.dsv-p027-lead{margin:5px 0 12px 2px;padding:2px 8px 2px 11px;border-inline-start:2px solid var(--dsv-border)}
.dsv-p027-lead [data-p027-statement-source]>header{display:flex;gap:8px;align-items:baseline;justify-content:space-between}
.dsv-p027-lead header button{flex-shrink:0}
.dsv-p027-report-line {padding:2px 0}
.dsv-p025-path [data-p028-choice] .dsv-p027-report-line,
.dsv-p025-path [data-p027-statement-role=reported-limit] {
 display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;row-gap:1px
}
.dsv-p025-path [data-p028-choice] .dsv-p027-report-line p,
.dsv-p025-path [data-p027-statement-role=reported-limit] p {flex:1 1 145px;min-width:0;margin:0}
.dsv-p025-path [data-p028-choice] small,
.dsv-p025-path [data-p027-statement-role=reported-limit] small{min-inline-size:4em}

@media (forced-colors:none) {
 .dsv-p025-path [data-p027-statement-role=reported-limit] small,
 .dsv-p025-path [data-stage-child=waiting] .dsv-phase-jump{color:var(--dsv-warn-text)}
 .dsv-p025-path [data-p027-statement-role=reported-choice] small{
   color:var(--dsv-fg);text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--dsv-border2)
 }
 .dsv-p025-path [data-stage-child=recorded] .dsv-phase-jump{color:var(--dsv-fg2)}
}
.dsv-p027-report-line small{font-weight:600;font-size:11.5px;line-height:1.4}
.dsv-p027-report-line p{color:var(--dsv-fg);font-size:13px;line-height:1.53;overflow-wrap:anywhere}
.dsv-p027-route{flex:none;min-width:0;max-height:min(31vh,202px);overflow:auto;scrollbar-width:thin;padding:7px 13px 9px;border-block-end:1px solid var(--dsv-border);background:var(--dsv-card)}
.dsv-p027-route>header{display:flex;gap:8px;align-items:baseline;font-size:12.5px}.dsv-p027-route>header small{font-size:11px;color:var(--dsv-fg2)}
.dsv-p027-route>ol{display:flex;gap:0;list-style:none;padding:0;margin:5px 0 1px;overflow-x:auto;scrollbar-width:thin;align-items:start}
.dsv-p027-route>ol>li{min-width:116px;max-width:220px;flex:1 0 138px;position:relative;border-block-start:1px dotted var(--dsv-border);padding:5px 10px 0 4px}
.dsv-p027-route>ol>li::before{content:"";position:absolute;width:7px;height:7px;border:1px solid var(--dsv-fg2);background:var(--dsv-card);border-radius:50%;top:-1px;inset-inline-start:1px}
.dsv-p027-route button[data-route-stage-id]{border:0;background:transparent;color:var(--dsv-fg);padding:4px 0;text-align:start;max-width:100%;display:grid;gap:2px;cursor:pointer}
.dsv-p027-route li button small,.dsv-p027-route li>span {color:var(--dsv-fg2);font-size:11px;line-height:1.4}
.dsv-p027-route li button strong{font-size:12px;line-height:1.42;white-space:normal;overflow-wrap:anywhere;font-weight:600}
.dsv-p027-route li>span{display:block;border-inline-start:2px solid var(--dsv-border);padding:1px 4px;white-space:normal;overflow-wrap:anywhere}
.dsv-p027-route button:focus-visible {outline:2px solid currentColor;outline-offset:-1px}
.dsv-p027-route .dsv-p027-lead{margin:5px 0 0;padding:1px 7px}
.dsv-p027-route .dsv-p027-report-line {display:inline}
.dsv-p027-route .dsv-p027-report-line p{font-size:12px;line-height:1.4;margin:2px 0}

.dsv-p027-exception.is-pending>span{color:var(--dsv-fg2);border-style:dotted}
.dsv-p027-source-fold{font-size:12px;color:var(--dsv-fg2);line-height:1.45;margin:2px 0}
.dsv-p027-source-fold summary{cursor:pointer;padding:3px 0}
.dsv-p027-source-fold blockquote{margin:3px 0;padding:2px 6px;border-inline-start:1px solid var(--dsv-border);color:var(--dsv-fg)}

/* On a wide graph use its horizontal space, rather than cropping the current
   limitation beneath a row of stage nodes. Reports stay whole and selectable. */
@media(min-width:850px){
 .dsv-p027-route{display:grid;grid-template-columns:minmax(0,1.48fr) minmax(270px,1fr);column-gap:15px;align-content:start;max-height:min(39vh,245px);box-sizing:border-box}
 .dsv-p027-route>header{grid-area:1/1/2/2}.dsv-p027-route>ol{grid-area:2/1/3/2}
 .dsv-p027-route>ol>li{flex:1 0 105px;max-width:none;min-width:94px}
 .dsv-p027-route>.dsv-p027-lead{grid-area:1/2/3/3;align-self:start;padding:0 0 0 12px;margin:1px 0}
 .dsv-p027-route:not(:has(.dsv-p027-lead)){grid-template-columns:minmax(0,1fr)}
 .dsv-p027-route .dsv-p027-report-line{display:flex;align-items:baseline;gap:6px;margin:2px 0}
 .dsv-p027-route .dsv-p027-report-line small{white-space:nowrap;flex-shrink:0;font-weight:600}
 .dsv-p027-route .dsv-p027-report-line p{font-size:12.5px;line-height:1.45;margin:0}
 .dsv-p027-route .dsv-p027-source-fold[open] blockquote{max-width:65ch}
}
.dsv-p027-route li>.dsv-p027-lane{position:relative;margin-inline-start:4px;padding-inline-start:10px;border-inline-start:1px solid var(--dsv-border)}
.dsv-p027-route li>.dsv-p027-lane::before{content:"";position:absolute;inset-inline-start:0;top:.8em;width:6px;height:1px;background:var(--dsv-border)}
.dsv-p027-route li>.dsv-p027-lane:last-child{border-end-start-radius:3px}

.dsv-p027-receipt-wire{stroke:var(--dsv-fg2);stroke-width:1.5;stroke-linejoin:round;opacity:.85}
.dsv-p027-canvas-leaf{z-index:2;background:var(--dsv-card);color:var(--dsv-fg);border:1px solid var(--dsv-border);border-radius:8px;padding:5px 9px;text-align:start;cursor:pointer;display:grid;align-content:center;gap:2px;box-sizing:border-box;min-width:0;overflow:hidden}
.dsv-p027-canvas-leaf[data-p027-receipt-state=waiting]{border-style:dashed}
.dsv-p027-canvas-leaf small{color:var(--dsv-fg2);font-size:12px;line-height:1.25}
.dsv-p027-canvas-leaf small span{padding-inline-end:4px}
.dsv-p027-canvas-leaf strong{font-size:13px;line-height:1.3;white-space:normal;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.dsv-p027-canvas-leaf:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.dsv-p027-goal-label{font-weight:600;color:var(--dsv-fg2);margin-inline-end:3px}

/* A stem stands for grouped receipts only. It never asserts concurrency. */
.dsv-p025-path .dsv-read-tally {display:flex;flex-wrap:wrap;gap:3px 10px;font-size:12px;line-height:1.6;margin-block-end:3px}
@media(forced-colors:none){
 .dsv-read-tally [data-read-state=failed]{color:var(--dsv-err-text);font-weight:650}
 .dsv-read-tally [data-read-state=waiting]{color:var(--dsv-warn-text);font-weight:650}
}
.dsv-r4-read-scope{display:block;color:var(--dsv-fg2);font-size:11.5px;line-height:1.4;margin-block-end:3px}
.dsv-p027-exception strong{min-width:0;flex:1}
.dsv-p027-exception small{flex-shrink:0}
.dsv-r4-route-more{font-size:11.5px;margin:4px 0 1px;min-width:0;color:var(--dsv-fg2)}
.dsv-r4-route-more summary{cursor:pointer;overflow-wrap:anywhere;padding:3px 0}
.dsv-r4-route-more ol{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));list-style:none;gap:4px 10px;margin:4px 0;padding:0}
.dsv-r4-route-more li{min-width:0;border-inline-start:2px solid var(--dsv-border);padding-inline-start:6px}
.dsv-r4-route-more button[data-r4-route-more-id]{border:0;background:none;color:var(--dsv-fg);cursor:pointer;text-align:start;display:grid;gap:2px;padding:3px 0;max-width:100%;overflow-wrap:anywhere}
.dsv-r4-route-more summary:focus-visible{outline:2px solid currentColor;outline-offset:1px}
@media(min-width:850px){.dsv-p027-route>.dsv-r4-route-more{grid-area:3/1/4/2}}
@media(forced-colors:none){
 .dsv-r4-route-more [data-route-stage-kind=issue]{border-inline-start-color:var(--dsv-err-text)}
 .dsv-r4-route-more [data-route-stage-kind=waiting]{border-inline-start-color:var(--dsv-warn-text)}
}
.dsv-p025-path .dsv-p025-point[data-p028-path=delegated]::before {border-radius:1px;transform:rotate(45deg) scale(1.3)}
.dsv-p025-path .dsv-p025-point:is([data-p028-path=excluded],[data-p028-path=detour]){border-inline-start-style:dashed}
.dsv-p025-path .dsv-p025-point[data-p028-path=recovery]::before {background:var(--dsv-ok-text);box-shadow:0 0 0 2px var(--dsv-card),0 0 0 3px var(--dsv-ok-text)}
.dsv-p025-path ul[data-p028-branches]{border:0;padding-inline-start:16px;margin-inline-start:5px}
.dsv-p025-path [data-p028-branches] li{position:relative;min-width:0}
.dsv-p025-path [data-p028-branches] li::before{content:"";position:absolute;inset-inline-start:-15px;top:-3px;height:calc(.75em + 5px);width:11px;border-inline-start:1px solid var(--dsv-fg2);border-block-end:1px solid var(--dsv-fg2);border-end-start-radius:5px;pointer-events:none}
.dsv-p025-path [data-p028-branches] li:not(:last-child)::after{content:"";position:absolute;inset-inline-start:-15px;top:0;bottom:-3px;border-inline-start:1px solid var(--dsv-fg2);pointer-events:none}
.dsv-p025-path [data-p028-branches] [data-stage-child=waiting]::before {border-block-end-style:dashed;border-block-end-color:var(--dsv-warn-text)}
.dsv-p027-route [data-route-stage-kind=issue]::before {background:var(--dsv-err-text)}
.dsv-p027-route [data-route-stage-kind=waiting]::before {border-color:var(--dsv-warn-text);border-style:dashed}
.dsv-p027-route [data-route-stage-kind=decision]::before {border-radius:1px;transform:rotate(45deg)}
.dsv-p027-route [data-route-relation=recovery]{border-inline-start-color:var(--dsv-ok-text)}

.dsv-r4-accepted-map{display:block;min-width:0;margin:3px 0;color:var(--dsv-fg);border-inline-start:2px dotted var(--dsv-border2);padding:2px 6px;overflow-wrap:anywhere;white-space:normal;font-size:12px;line-height:1.45}
.dsv-r4-accepted-map>small{display:block;font-size:10.5px;line-height:1.3;color:var(--dsv-fg2)}
.dsv-r4-accepted-map>span{display:block}
.dsv-node>.dsv-r4-accepted-map{margin:1px 0;font-size:11.5px;padding:1px 3px}
.dsv-r4-accepted-map button{display:block;padding:3px 0;font-size:11.5px}

.dsv-scope .dsv-map-local-tools{position:sticky;top:0;z-index:12;padding-block:6px;background:var(--dsv-bg);box-shadow:0 4px 6px color-mix(in srgb,var(--dsv-bg) 80%,transparent)}
.dsv-fishbone-tab :is([data-node-id],[data-stage-target]){scroll-margin-block-start:70px}
.dsv-p025-path button[aria-pressed=true]{background:color-mix(in srgb,var(--dsv-fg) 10%,var(--dsv-card));box-shadow:inset 3px 0 var(--dsv-accent)}
.dsv-p027-route .dsv-r4-route-more[open]{grid-column:1/-1;grid-row:auto;min-width:0}
.dsv-p027-route .dsv-r4-route-more ol{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:9px;margin:8px 0;padding:0}
.dsv-p027-route .dsv-r4-route-more li{background:var(--dsv-card2);padding:9px 12px;border-radius:6px;overflow-wrap:anywhere}
.dsv-p027-route .dsv-r4-route-more button[data-r4-route-more-id]{width:100%;display:grid;gap:5px;line-height:1.55;white-space:normal}
.dsv-p027-route .dsv-r4-route-more button strong{font-size:13px;line-height:1.55}

.dsv-scope .dsv-map-local-tools::before{content:"";position:absolute;inset:-10px 0 100%;background:var(--dsv-bg);pointer-events:none}
.dsv-fishbone-tab .dsv-fish-node.is-dim:not(.is-selected){opacity:.82}
.dsv-fishbone-tab .dsv-fish-node{scroll-margin-top:80px}

.dsv-stage-caption{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;color:var(--dsv-fg2);padding:0 4px;line-height:1.7}
.dsv-stage-caption strong{color:var(--dsv-accent)}
.dsv-p025-point[data-selected]{border-inline-start-color:var(--dsv-accent);background:color-mix(in srgb,var(--dsv-accent) 7%,transparent);border-radius:0 8px 8px 0}
.dsv-p025-point[data-selected]:before{background:var(--dsv-accent)}
.dsv-p025-point[data-story-stage]{padding-block:8px}
.dsv-p025-point[data-story-stage]:before{top:15px}
@media(prefers-reduced-motion:no-preference){.dsv-p025-point[data-story-stage]{transition:background-color .16s,border-color .16s}}
`
