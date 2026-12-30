export const LIVE_READER_CSS = `
.dsv-task-card.dsv-reader{border:0;border-radius:0;background:transparent;padding:9px 5px 11px;min-width:0}
.dsv-reader .dsv-task-eyebrow{font-size:12px;gap:5px 9px}
.dsv-reader .dsv-task-state{margin-inline-start:auto;border:0;border-radius:0;padding:0;color:var(--dsv-fg2);font-size:12px}
.dsv-reader .dsv-task-state[data-state=waiting-user],.dsv-reader .dsv-task-state[data-state=interrupted],.dsv-reader .dsv-task-state[data-state=needs-review]{color:var(--dsv-warn-text,var(--dsv-fg))}
.dsv-reader .dsv-task-goal{font-size:clamp(16px,1em + 1px,20px);font-weight:660;line-height:1.5;margin:7px 0 12px}
.dsv-reader .dsv-reader-current{padding:3px 0 4px;min-width:0}
.dsv-reader .dsv-reader-subhead,.dsv-reader .dsv-task-group h4{color:var(--dsv-fg2);font-size:12px;font-weight:550;line-height:1.5;margin:0 0 4px}
.dsv-reader .dsv-task-current{font-weight:590;line-height:1.65;font-size:14px}.dsv-reader .dsv-task-current[hidden]{display:none}
.dsv-reader .dsv-read-error{color:var(--dsv-warn-text,var(--dsv-fg))}
.dsv-reader .dsv-task-actions{gap:3px 13px;margin-top:3px}
.dsv-reader .dsv-task-button,.dsv-reader .dsv-task-actions .dsv-task-inline-link,.dsv-reader .dsv-task-more .dsv-task-inline-link{border:0;background:transparent;text-decoration:underline;text-decoration-color:var(--dsv-hairline);text-underline-offset:4px;padding:3px 0;min-height:29px;font-size:12px;font-weight:500}
.dsv-reader [data-r12-brief-group="progress"]{border-top:none;padding-top:0;margin-top:10px}
.dsv-reader [data-r12-brief-group="progress"] h4{margin-bottom:3px}
.dsv-reader .dsv-action-row,.dsv-reader .dsv-episode summary{min-height:30px}
.dsv-reader .dsv-story-hint{margin-top:5px;padding-inline-start:0}
.dsv-reader .dsv-story-hint strong,.dsv-reader .dsv-task-source{font-size:12px;font-weight:550}
.dsv-reader .dsv-story-result{margin-top:3px}
.dsv-reader .dsv-reader-source{display:block;color:var(--dsv-fg2);font-size:12px;font-weight:400;line-height:1.6;margin-inline-start:24px;margin-bottom:4px}
.dsv-reader .dsv-reader-levels{display:flex;flex-wrap:wrap;align-items:center;gap:4px 5px;border-top:1px solid var(--dsv-hairline);padding-top:8px;margin-top:11px}
.dsv-reader .dsv-reader-levels>span{font-size:12px;color:var(--dsv-fg2);margin-inline-end:2px}
.dsv-reader .dsv-reader-level{border:1px solid transparent;background:transparent;color:var(--dsv-fg2);font:inherit;font-size:12px;padding:3px 5px;min-height:28px;border-radius:5px;cursor:pointer}
.dsv-reader .dsv-reader-level[aria-pressed=true]{border-color:var(--dsv-hairline);background:var(--dsw-alias-bg-hover,var(--dsv-bg));color:var(--dsv-fg);font-weight:650}
.dsv-reader .dsv-reader-level:focus-visible,.dsv-reader summary:focus-visible{outline:2px solid var(--dsv-accent,var(--dsv-fg));outline-offset:1px}
.dsv-reader .dsv-reader-layers{padding-block:4px}.dsv-reader .dsv-reader-layers p{margin:2px 0;line-height:1.6}
.dsv-reader .dsv-reader-levels+div:empty{display:none}
@media(forced-colors:active){.dsv-reader .dsv-reader-level[aria-pressed=true]{border:1px solid Highlight;color:Highlight}.dsv-reader .dsv-task-state{color:CanvasText}}
.dsv-live-card{padding:9px 5px 11px}
.dsv-live-overview{display:flex;flex-direction:column;gap:0;min-width:0}
.dsv-live-head{display:flex;align-items:baseline;justify-content:space-between;gap:4px 8px;flex-wrap:wrap;min-width:0}
.dsv-live-head .dsv-task-eyebrow{display:flex;gap:6px;flex-wrap:wrap;font-size:12px;color:var(--dsv-fg2);font-weight:550;line-height:1.5}
.dsv-live-head .dsv-task-state{margin-inline-start:0;border:0;border-radius:0;padding:0;font-size:12px;line-height:1.5;color:var(--dsv-fg2)}
.dsv-live-head .dsv-task-state[data-state=waiting-user],.dsv-live-head .dsv-task-state[data-state=needs-review],.dsv-live-head .dsv-task-state[data-state=interrupted]{color:var(--dsv-warn-text,var(--dsv-fg))}
.dsv-live-goal{margin:4px 0 8px;font-size:clamp(16px,1em + 1px,20px);font-weight:660;line-height:1.5;overflow-wrap:anywhere}
.dsv-live-now{display:flex;align-items:flex-start;flex-wrap:wrap;gap:5px 8px;margin:0 0 8px;padding:6px 9px;border-radius:10px;background:color-mix(in srgb,var(--dsv-accent) 7%,transparent);font-size:13px;line-height:1.6;min-width:0}
.dsv-live-now.is-action{background:color-mix(in srgb,var(--dsv-warn) 11%,var(--dsv-card))}
.dsv-live-mark{flex:0 0 6px;width:6px;height:6px;border-radius:50%;margin-top:5px;background:var(--dsv-accent)}
.dsv-live-now.is-action .dsv-live-mark{background:var(--dsv-warn)}
.dsv-live-now.is-failed .dsv-live-mark{background:var(--dsv-err-text,var(--dsv-warn))}
.dsv-live-now-text{flex:1 1 140px;min-width:0;font-weight:620;overflow-wrap:anywhere}
.dsv-live-primary{flex:0 0 auto;border:1px solid color-mix(in srgb,var(--dsv-warn) 42%,var(--dsv-hairline));background:color-mix(in srgb,var(--dsv-warn) 12%,transparent);color:var(--dsv-fg);border-radius:8px;padding:3px 10px;min-height:28px;font:inherit;font-size:12px;font-weight:600;line-height:1.5;cursor:pointer}
.dsv-live-primary:hover{background:color-mix(in srgb,var(--dsv-warn) 20%,transparent)}
.dsv-live-primary:disabled{opacity:.55;cursor:default}
.dsv-live-body{display:flex;flex-direction:column;gap:3px;margin:0 0 6px;min-width:0}
.dsv-live-line{margin:0;font-size:12.5px;line-height:1.68;overflow-wrap:anywhere;color:var(--dsv-fg2)}
.dsv-live-line.is-done{color:var(--dsv-fg)}
.dsv-live-issues{color:var(--dsv-fg)}
.dsv-live-overview .dsv-f8-revision{margin:4px 0 6px;line-height:1.65;color:var(--dsv-fg)}
.dsv-live-overview .dsv-f8-story section{margin:8px 0 5px}
.dsv-live-overview .dsv-f8-story h4{font-size:12px;line-height:1.6;font-weight:650;color:var(--dsv-fg2);margin:0 0 3px}
.dsv-f8-receipts{display:flex;align-items:start;flex-wrap:wrap;gap:2px 14px}
.dsv-f8-receipts details[open]{flex-basis:100%}
.dsv-f8-receipts details{min-width:0;max-width:100%}
.dsv-live-overview .dsv-f8-receipts summary.dsv-live-issue{color:var(--dsv-fg)}
.dsv-reader details.dsv-f7-fold>summary{cursor:pointer;line-height:1.6;padding-block:3px;overflow-wrap:anywhere}
.dsv-live-overview .dsv-f7-fold strong{white-space:nowrap;font-variant-numeric:tabular-nums}
.dsv-live-overview .dsv-f7-fold[open]>.dsv-live-line{padding-inline-start:12px}
.dsv-live-overview .dsv-f7-fold>summary:focus-visible{outline:2px solid var(--dsv-accent);outline-offset:1px}
.dsv-live-issue.is-failed{color:var(--dsv-err-text,var(--dsv-fg))}
.dsv-live-issue.is-partial{color:var(--dsv-warn-text,var(--dsv-fg))}
.dsv-live-line.is-waiting{color:var(--dsv-fg2)}
.dsv-live-alerts{display:flex;flex-direction:column;gap:3px;margin:0 0 6px}
.dsv-live-alert{margin:0;font-size:12.5px;line-height:1.65;overflow-wrap:anywhere;padding:5px 9px;border-radius:9px;background:color-mix(in srgb,var(--dsv-fg) 4%,transparent)}
.dsv-live-alert.is-failed{color:var(--dsv-err-text,var(--dsv-fg));background:color-mix(in srgb,var(--dsv-err-text,var(--dsv-warn)) 9%,transparent)}
.dsv-live-alert.is-pending{color:var(--dsv-warn-text,var(--dsv-fg));background:color-mix(in srgb,var(--dsv-warn) 9%,transparent)}
.dsv-live-notes{display:flex;flex-direction:column;gap:4px;margin:4px 0 6px;padding-top:6px;border-top:1px dashed var(--dsv-hairline)}
.dsv-live-note{margin:0;display:flex;align-items:baseline;flex-wrap:wrap;gap:3px 7px;font-size:12px;line-height:1.65;overflow-wrap:anywhere;color:var(--dsv-fg2)}
.dsv-live-note-text{min-width:0;flex:1 1 160px}
.dsv-live-label{flex:0 0 auto;color:var(--dsv-fg2);font-size:11px;font-weight:650;letter-spacing:.02em;line-height:1.6}
.dsv-live-findings{margin:4px 0 6px;padding-top:6px;border-top:1px dashed var(--dsv-hairline);min-width:0}
.dsv-live-findings h4{margin:0 0 3px}
.dsv-live-findings ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
.dsv-live-findings li{display:flex;align-items:baseline;flex-wrap:wrap;gap:2px 8px;font-size:12px;line-height:1.65;color:var(--dsv-fg2);overflow-wrap:anywhere}
.dsv-live-findings li>span{min-width:0;flex:0 1 auto}
.dsv-live-evidence{flex:0 0 auto;border:0;background:transparent;padding:2px 0;color:var(--dsv-accent);font:inherit;font-size:11.5px;line-height:1.6;cursor:pointer;text-decoration:underline;text-decoration-color:color-mix(in srgb,var(--dsv-accent) 40%,transparent);text-underline-offset:3px;min-height:26px}
.dsv-live-evidence:hover{text-decoration-color:currentColor}
.dsv-live-more-row{display:flex;align-items:center;gap:8px;margin-top:6px}
.dsv-live-more{border:0;background:transparent;padding:3px 0;color:var(--dsv-accent);font:inherit;font-size:12px;font-weight:600;line-height:1.6;cursor:pointer;text-decoration:underline;text-decoration-color:color-mix(in srgb,var(--dsv-accent) 40%,transparent);text-underline-offset:4px;min-height:29px;text-align:left}
.dsv-live-more:hover{text-decoration-color:currentColor}
.dsv-live-full-bar{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 9px;margin:0 0 4px;padding-bottom:5px;border-bottom:1px dashed var(--dsv-hairline)}
.dsv-live-full-hint{color:var(--dsv-fg2);font-size:11px;line-height:1.5}
.dsv-live-primary:focus-visible,.dsv-live-evidence:focus-visible,.dsv-live-more:focus-visible{outline:2px solid var(--dsv-accent,var(--dsv-fg));outline-offset:2px;border-radius:4px}

.dsv-live-overview .dsv-live-goal{margin:6px 0 11px;font-size:16px;line-height:1.48;letter-spacing:.01em}
.dsv-live-overview .dsv-live-now{align-items:center;border-radius:7px;padding:8px 10px;margin-bottom:10px;font-size:13px}
.dsv-live-now .dsv-live-mark{margin:0}
.dsv-live-overview .dsv-live-context{padding:1px 0 1px 11px;border-inline-start:2px solid var(--dsv-accent);margin:1px 0 12px;min-width:0}
.dsv-live-context :is(.dsv-semantic-line,.dsv-public-line){display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:3px 5px;min-width:0;margin:0;padding:0}
.dsv-live-context .dsv-context-label{font-size:12px;line-height:1.5;color:var(--dsv-fg2)}
.dsv-live-overview .dsv-live-context p{order:3;flex:1 0 100%;max-width:100%;font-weight:500;font-size:14px;line-height:1.65;color:var(--dsv-fg);margin:0;overflow-wrap:anywhere}
.dsv-live-overview .dsv-live-body{gap:6px}
.dsv-live-overview .dsv-live-line{font-size:13px;line-height:1.6;position:relative;padding-inline-start:15px}
.dsv-live-overview .dsv-live-line::before{content:'';position:absolute;inset-inline-start:2px;top:.56em;width:5px;height:5px;border-radius:50%;background:var(--dsv-fg2)}
.dsv-live-overview .dsv-live-issues::before{background:var(--dsv-warn-text,var(--dsv-fg))}
.dsv-live-overview .dsv-live-issues span+span{margin-inline-start:.2em}
.dsv-live-overview .dsv-live-findings{border-top:1px solid var(--dsv-hairline);padding-top:8px}
.dsv-live-overview .dsv-live-label,.dsv-live-materials summary{font-size:12px;line-height:1.6;font-weight:550;color:var(--dsv-fg2)}
.dsv-live-materials summary{cursor:pointer;padding:3px 0}
.dsv-live-materials summary:focus-visible{outline:2px solid var(--dsv-accent)}
.dsv-live-materials[open] summary{margin-bottom:4px}
.dsv-live-overview .dsv-live-findings li{justify-content:space-between;font-size:13px}
.dsv-live-card .dsv-reader-levels{margin-top:6px;padding-top:6px}
@media(forced-colors:active){.dsv-live-primary,.dsv-live-evidence,.dsv-live-more{color:LinkText}.dsv-live-primary{border:1px solid ButtonText}.dsv-live-issue.is-failed,.dsv-live-alert.is-failed{color:CanvasText;font-weight:700}}

/* P025: a reading column, not a stack of status cards. Source controls stay
   quiet until hovered/focused; discourse order never depends on CSS order. */
.dsv-task-card.dsv-reader.dsv-live-card{padding:4px 5px 10px}
.dsv-live-overview .dsv-live-head{margin:0 0 3px;align-items:center}
.dsv-live-head .dsv-task-eyebrow{font-size:12px;font-weight:500;gap:8px}
.dsv-live-head .dsv-task-eyebrow span+span{padding-inline-start:8px;border-inline-start:1px solid var(--dsv-hairline)}
.dsv-live-head [data-r12-live-state-label]{display:inline-flex;align-items:center;gap:5px}
.dsv-live-head [data-r12-live-state-label]::before{content:'';width:6px;height:6px;border-radius:50%;background:var(--dsv-fg2)}
.dsv-live-head [data-state=waiting-receipt]::before,.dsv-live-head [data-state=waiting-user]::before{background:var(--dsv-warn)}
.dsv-live-overview .dsv-live-goal,.dsv-live-overview .dsv-live-now.is-headline .dsv-live-now-text{font-size:18px;line-height:1.48;font-weight:650;letter-spacing:0;overflow-wrap:anywhere}
.dsv-live-overview .dsv-live-goal{margin:4px 0 11px}
.dsv-live-overview .dsv-live-now{background:transparent;border:none;border-inline-start:2px solid var(--dsv-hairline);border-radius:0;margin:0 0 9px;padding:2px 0 2px 10px}
.dsv-live-overview .dsv-live-now.is-action{border-inline-start-color:var(--dsv-warn);background:color-mix(in srgb,var(--dsv-warn) 6%,transparent);padding-block:5px}
.dsv-live-overview .dsv-live-now.is-headline{border:0;background:none;padding:0;margin:4px 0 2px}
.dsv-live-overview .dsv-live-now.is-headline h2{margin:0}
.dsv-live-overview .dsv-live-mark{display:none}
.dsv-live-goal-source{font-size:12px;line-height:1.55;color:var(--dsv-fg2);margin:1px 0 12px;min-width:0}
.dsv-live-goal-source summary{display:flex;align-items:baseline;gap:6px;cursor:pointer;font-weight:550;min-height:26px}
.dsv-live-goal-source summary::after{content:'⌄';flex:none}
.dsv-live-goal-source .dsv-goal-preview{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-weight:400}
.dsv-live-goal-source[open] .dsv-goal-preview{display:none}
.dsv-live-goal-source[open] summary::after{content:'⌃'}
.dsv-live-goal-source p{margin:1px 0 5px;color:var(--dsv-fg);font-size:13px;line-height:1.65}
.dsv-live-overview .dsv-live-context{border:0;padding:0;margin:5px 0 13px}
.dsv-live-context :is(.dsv-semantic-line,.dsv-public-line){display:block;margin:0;padding:0}
.dsv-live-context .dsv-note-heading{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:0 0 1px}
.dsv-live-context .dsv-context-label{font-size:12px;line-height:1.55;font-weight:560}
.dsv-note-verify{font-weight:400}
.dsv-live-overview .dsv-live-context p{margin:0;font-size:15px;line-height:1.72;letter-spacing:.005em;font-weight:450}
.dsv-live-context.is-earlier{border-inline-start:2px solid var(--dsv-hairline);padding-inline-start:10px}
.dsv-live-overview .dsv-live-context.is-earlier p{font-size:14px}
.dsv-note-source,.dsv-live-overview .dsv-fact-source,.dsv-reader .dsv-live-evidence,.dsv-reader .dsv-live-more{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:28px;color:var(--dsv-fg2);background:transparent;border:0;border-radius:5px;padding:2px 5px;text-decoration:none;font:inherit;font-size:12px;line-height:1.4;font-weight:500;cursor:pointer}
.dsv-live-overview .dsv-fact-source{min-height:24px;min-width:25px;margin-inline-start:4px;vertical-align:middle;padding:0 3px}
.dsv-live-overview .dsv-live-evidence::after{content:'›';line-height:1}
.dsv-reader .dsv-live-more{font-size:13px;min-height:30px;gap:5px;color:var(--dsv-fg)}
.dsv-reader :is(.dsv-note-source,.dsv-live-evidence,.dsv-live-more,.dsv-fact-source):hover,.dsv-reader :is(.dsv-note-source,.dsv-live-evidence,.dsv-live-more,.dsv-fact-source):focus-visible{color:var(--dsv-fg);background:var(--dsw-alias-bg-hover,color-mix(in srgb,var(--dsv-fg) 7%,transparent))}
.dsv-reader :is(.dsv-note-source,.dsv-fact-source):focus-visible{outline:2px solid var(--dsv-accent,var(--dsv-fg));outline-offset:1px}
.dsv-source-record{margin:6px 0 3px;padding:8px 10px;border-inline-start:2px solid var(--dsv-hairline);color:var(--dsv-fg2);font-size:12px;line-height:1.6}
.dsv-source-record blockquote{margin:4px 0;font-size:13px;color:var(--dsv-fg);overflow-wrap:anywhere}
.dsv-source-record small{display:block;font-size:12px}
.dsv-live-overview .dsv-live-body{gap:1px;margin:0 0 7px}
.dsv-live-overview .dsv-live-line,.dsv-chronology .dsv-count-row{font-size:13px;line-height:1.72;min-width:0;color:var(--dsv-fg2)}
.dsv-chronology{display:grid;gap:3px}
.dsv-count-row{display:flex;align-items:baseline;gap:4px}
.dsv-count-row>span{flex:1 1 auto}
.dsv-live-overview .dsv-live-line{padding-inline-start:10px}
.dsv-live-overview .dsv-live-line::before{inset-inline-start:0;top:.75em;width:3px;height:3px}
.dsv-live-overview .dsv-live-materials summary{padding-block:4px}
.dsv-live-overview .dsv-live-findings{padding-top:6px;margin-top:4px}
.dsv-live-overview .dsv-live-more-row{margin-top:4px}
@media(forced-colors:active){.dsv-note-source,.dsv-reader .dsv-live-evidence,.dsv-reader .dsv-live-more,.dsv-live-overview .dsv-fact-source{color:LinkText}.dsv-live-head [data-r12-live-state-label]::before{background:CanvasText}}


.dsv-short-original{display:flex;align-items:baseline;gap:7px;margin:1px 0 10px;color:var(--dsv-fg2);font-size:12px;line-height:1.6}.dsv-short-original>strong{font-weight:550;flex:none}.dsv-short-original>span{overflow-wrap:anywhere;min-width:0}.dsv-live-goal .dsv-fact-source{vertical-align:.1em}
.dsv-live-goal-source summary{display:flex;align-items:flex-start;gap:7px}
.dsv-live-goal-source .dsv-goal-caption{flex:none;font-weight:550}
.dsv-live-goal-source .dsv-goal-preview{white-space:normal;text-overflow:clip;overflow:visible;line-height:1.55}
.dsv-live-goal-source summary::after{display:none}
.dsv-live-goal-source:not([open]) summary .dsv-goal-caption::after{content:' ›'}
.dsv-live-goal-source[open] summary .dsv-goal-caption::after{content:' ⌄'}
.dsv-reading-link{margin:7px 0 12px;padding:4px 0 3px 11px;border-inline-start:2px solid var(--dsv-accent);min-width:0}
.dsv-reading-link .dsv-note-heading{display:flex;align-items:center;justify-content:space-between;gap:5px}
.dsv-reading-link .dsv-context-label,.dsv-reading-ref-title,.dsv-reading-relation{font-size:12px;line-height:1.5;color:var(--dsv-fg2);font-weight:550}
.dsv-reading-link .dsv-reading-conclusion{font-size:15px;line-height:1.68;color:var(--dsv-fg);font-weight:500;margin:0}
.dsv-reading-link .dsv-reading-segment{font-size:14px;line-height:1.65;margin:3px 0}
.dsv-reading-link .dsv-reading-segment>span{color:var(--dsv-fg2);font-size:12px}
.dsv-reading-record ol{list-style:none;padding:0;margin:5px 0}
.dsv-reading-record li+li{margin-top:8px}
.dsv-reading-record p{font-size:13px;color:var(--dsv-fg);line-height:1.6;margin:1px 0}
/* P026: keep reported words and observed records visually distinct without nested cards. */
.dsv-live-overview[data-p026-story] .dsv-live-goal{font-size:17px;line-height:1.5;margin-block:4px 11px;overflow-wrap:anywhere;text-wrap:pretty}
.dsv-live-overview[data-p026-story] .dsv-live-context{margin:0 0 10px;padding:0 0 9px;border-bottom:1px solid var(--dsv-hairline)}
.dsv-live-overview[data-p026-story] .dsv-live-context p{font-size:15px;line-height:1.65;color:var(--dsv-fg)}
.dsv-live-overview[data-p026-story] .dsv-live-now{margin-block:3px 7px}
.dsv-live-overview[data-p026-story] .dsv-live-now-text{font-size:13px;line-height:1.65;font-weight:500}
.dsv-live-overview[data-p026-story] .dsv-live-issues{margin-bottom:5px}
.dsv-rb-ack-note{display:block;font-size:12px;color:var(--dsv-fg2);line-height:1.55;margin:2px 0 0}
.dsv-brief-goal-context{margin:0 0 8px;color:var(--dsv-fg2);font-size:12px;line-height:1.6}.dsv-brief-goal-context p{margin:0;overflow-wrap:anywhere}.dsv-brief-goal-context p strong{margin-inline-end:6px}.dsv-brief-goal-context summary{cursor:pointer;width:fit-content;padding:2px 0}.dsv-live-overview .dsv-attributed-headline{font-size:18px;line-height:1.5;margin:1px 0 3px;color:var(--dsv-fg);font-weight:650;overflow-wrap:anywhere;text-wrap:pretty}.dsv-live-overview[data-p026-story] .dsv-live-context .dsv-quote-context{font-size:13px;color:var(--dsv-fg2);line-height:1.7}

/* P028 R2. Paint only. The host owns typography, metrics and contrast mode.
   Links use the luminance of the host foreground to adapt to theme changes. */
@media (forced-colors:none) {
 .dsv-task-card.dsv-reader {
   --read-link:var(--dsv-fg);
   --read-muted:color-mix(in srgb,var(--dsv-fg) 72%,var(--dsv-bg));
   --read-rule:color-mix(in srgb,var(--dsv-fg) 14%,transparent);
 }
 @supports (color:oklch(from currentColor l c h)) {
   .dsv-task-card.dsv-reader {
     --read-link:oklch(from var(--dsv-fg) clamp(.425,calc(l * .55 + .295),.84) .115 254);
   }
 }
 .dsv-task-card.dsv-reader :is(.dsv-task-eyebrow,.dsv-note-verify,.dsv-brief-goal-context,.dsv-short-original,.dsv-reader-source) {color:var(--read-muted)}
 .dsv-task-card.dsv-reader :is(.dsv-task-eyebrow span:first-child,.dsv-task-group h4,.dsv-live-label) {color:var(--read-link)}
 .dsv-task-card.dsv-reader .dsv-live-head .dsv-task-state[data-state=waiting-receipt] {color:var(--dsv-warn-text)}
 .dsv-task-card.dsv-reader .dsv-live-head [data-state=running]::before {background:var(--read-link)}
 .dsv-task-card.dsv-reader .dsv-live-context {border-bottom-color:var(--read-rule)}
 .dsv-task-card.dsv-reader .dsv-live-overview .dsv-live-now:not(.is-action):not(.is-headline) {
   background-color:color-mix(in srgb,var(--read-link) 8%,transparent);
   border-inline-start-color:var(--read-link);
   border-radius:0 5px 5px 0;
 }
 .dsv-task-card.dsv-reader .dsv-task-current[data-r12-certainty=pending] {color:var(--read-link)}
 .dsv-task-card.dsv-reader .dsv-live-line.is-done {color:var(--dsv-fg)}
 .dsv-task-card.dsv-reader .dsv-live-line.is-done::before {
   background:var(--read-muted);border-radius:1px;transform:rotate(45deg) scale(1.35)
 }
 .dsv-task-card.dsv-reader .dsv-live-line.is-waiting::before {
   background:transparent;box-shadow:0 0 0 1.5px var(--dsv-warn-text)
 }
 .dsv-task-card.dsv-reader .dsv-live-line:has(.is-failed)::before {
   background:var(--dsv-err-text);border-radius:0;transform:scale(1.65)
 }
 .dsv-task-card.dsv-reader :is(.dsv-note-source,.dsv-fact-source,.dsv-live-evidence,.dsv-live-more,.dsv-task-inline-link,.dsv-task-actions .dsv-task-button):not(:disabled) {
   color:var(--read-link);text-decoration-color:currentColor
 }
 .dsv-task-card.dsv-reader .dsv-fact-source:not(:disabled) {
   background-color:color-mix(in srgb,var(--read-link) 7%,transparent);border-radius:5px
 }
 .dsv-task-card.dsv-reader :is(.dsv-note-source,.dsv-fact-source,.dsv-live-evidence,.dsv-live-more,.dsv-action-row):not(:disabled):hover {
   background-color:color-mix(in srgb,var(--read-link) 14%,transparent);color:var(--dsv-fg)
 }
 .dsv-task-card.dsv-reader :is(button,summary,select):focus-visible {outline:2px solid var(--read-link);outline-offset:1px}
}

.dsv-task-card.dsv-reader[data-r12-live-mode=full] .dsv-task-eyebrow,
.dsv-task-card.dsv-reader[data-r12-brief-scope=historical] .dsv-task-eyebrow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--read-muted,var(--dsv-fg2))}
.dsv-task-card.dsv-reader[data-r12-live-mode=full] .dsv-task-goal{font-size:17px;line-height:1.5;margin:4px 0 11px}
.dsv-reader .dsv-reader-current:has([data-r12-current]:not([hidden])){border-inline-start:2px solid var(--read-link,var(--dsv-accent));padding:4px 8px;background:color-mix(in srgb,var(--read-link,var(--dsv-accent)) 8%,transparent)}
.dsv-reader .dsv-reader-current .dsv-task-current{font-size:13px;line-height:1.65;font-weight:500}
.dsv-reader .dsv-brief-turn-select select option{background-color:Canvas;color:CanvasText}


.dsv-live-overview [data-summary-part="check"]{margin-block-start:9px}
.dsv-live-overview [data-summary-part="check"] .dsv-task-eyebrow{color:var(--dsv-fg2);font-weight:600}
.dsv-live-overview:has(.dsv-live-focus) .dsv-live-goal-source:not([open]){margin-block-end:0}
.dsv-live-focus{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin:12px 0 5px;color:var(--dsv-fg)}
.dsv-live-focus strong{font-size:14px;line-height:1.5;overflow-wrap:anywhere}
.dsv-live-focus button{flex:none;font-size:12px}
.dsv-live-stages{margin:10px 0 2px;border-top:1px solid var(--dsv-border);color:var(--dsv-fg2);font-size:12px}
.dsv-live-stages summary{padding:9px 0 4px;cursor:pointer}
.dsv-live-stages ol{margin:4px 0;padding-inline-start:24px;list-style:decimal-leading-zero;max-height:32vh;overflow:auto;overscroll-behavior:contain}
.dsv-live-stages li::marker{font-variant-numeric:tabular-nums}
.dsv-live-stages button{display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:start;color:var(--dsv-fg2);width:100%;background:transparent;border:0;cursor:pointer;border-radius:6px;padding:7px;line-height:1.55;overflow-wrap:anywhere}
.dsv-live-stages button:hover,.dsv-live-stages button[aria-current]{background:color-mix(in srgb,var(--dsv-accent) 10%,transparent);color:var(--dsv-fg)}
.dsv-live-stages button[aria-current]{font-weight:600}
.dsv-live-stages button:focus-visible,.dsv-live-focus button:focus-visible{outline:2px solid var(--dsv-accent);outline-offset:-2px}
@media(prefers-reduced-motion:no-preference){.dsv-live-stages button,.dsv-live-focus button{transition:background-color .14s,color .14s}}
`
