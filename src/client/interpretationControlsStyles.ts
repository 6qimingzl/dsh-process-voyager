/** Scoped to the component; token palette supplied by the host. No global portal or viewport width assumptions. */
export const INTERPRETATION_CONTROLS_CSS = `
.dsv-ai-control { min-inline-size:0; max-inline-size:100%; color:var(--dsv-fg); }
.dsv-scope .dsv-ai-trigger { display:inline-flex; align-items:center; gap:.32em; min-height:30px; max-width:100%; border:1px solid var(--dsv-hairline); border-radius:8px; padding:3px 8px; background:var(--dsv-card); font-weight:500; font-family:inherit; font-size:12px; line-height:1.5; color:var(--dsv-fg); cursor:pointer; white-space:normal; }
.dsv-ai-trigger-state,.dsv-ai-trigger svg {color:var(--dsv-fg2)} .dsv-ai-trigger svg{flex:none}
.dsv-ai-trigger:hover,.dsv-ai-trigger[aria-expanded=true]{background:var(--dsv-card2)}
.dsv-scope .dsv-ai-control button:focus-visible {outline:2px solid var(--dsv-accent);outline-offset:1px}
.dsv-ai-surface {position:absolute; z-index:34; inset-inline:8px; bottom:calc(100% + 5px); max-inline-size:400px; max-height:min(440px,65vh); overflow:auto; overscroll-behavior:contain; scrollbar-width:thin; background:var(--dsv-card); color:var(--dsv-fg); border:1px solid var(--dsv-border2); border-radius:12px; padding:12px; box-shadow:var(--dsv-shadow); text-align:start; overflow-wrap:anywhere}
.dsv-ai-surface header,.dsv-ai-surface footer {display:flex;align-items:center;justify-content:space-between;gap:8px}
.dsv-ai-surface h3,.dsv-ai-quick-title {font:600 14px/1.5 system-ui,sans-serif; margin:0;color:var(--dsv-fg)}
.dsv-ai-surface h3:focus{outline:none}
.dsv-scope .dsv-ai-close,.dsv-scope .dsv-ai-settings{min-height:28px;border:none;background:transparent;color:var(--dsv-fg2);cursor:pointer;padding:3px 5px;border-radius:5px}
.dsv-scope .dsv-ai-close{display:grid;place-items:center;width:28px;flex:none}
.dsv-ai-scope,.dsv-ai-quick p {margin:2px 0 9px;color:var(--dsv-fg2);font-size:12px;line-height:1.6}
.dsv-ai-options,.dsv-ai-quick-options{display:grid;gap:0}
.dsv-scope .dsv-ai-option {display:flex;flex-direction:column;gap:2px;align-items:start; width:100%;min-width:0; min-height:36px; padding:8px 6px; color:var(--dsv-fg); border:0; background:transparent; border-radius:6px; text-align:start; cursor:pointer; line-height:1.55; overflow-wrap:anywhere;white-space:normal}
.dsv-ai-option strong{font-size:13px;font-weight:600}.dsv-ai-option span,.dsv-ai-surface footer,.dsv-ai-notes,.dsv-ai-feedback,.dsv-scope .dsv-ai-settings{font-size:12px;line-height:1.5;color:var(--dsv-fg2)}
.dsv-ai-option:is(:hover,:focus-visible):not([aria-disabled=true]),.dsv-ai-close:hover,.dsv-ai-settings:hover{background:var(--dsv-card2)}
.dsv-ai-option[aria-disabled=true]{cursor:not-allowed;opacity:.68}
.dsv-ai-surface footer{margin-top:5px;padding-top:8px;border-top:1px solid var(--dsv-hairline);flex-wrap:wrap}
.dsv-ai-notes{list-style:none;padding:7px 8px;margin:5px 0;background:var(--dsv-card2);border-radius:6px}
.dsv-ai-notes li+li{margin-top:4px}
.dsv-ai-feedback:not(:empty){padding-top:5px;color:var(--dsv-warn-text)}
.dsv-ai-control.is-quick{flex:1 0 100%}.dsv-ai-quick-options{grid-template-columns:repeat(2,minmax(0,1fr));gap:4px}
.dsv-scope .dsv-ai-option.is-quick{border:1px solid var(--dsv-border);border-radius:8px;padding:6px 8px}
.dsv-ai-quick p{margin:6px 0 0}.dsv-ai-quick-title{display:block;margin-bottom:5px;font-size:12px}
@media (forced-colors:active){.dsv-ai-trigger,.dsv-ai-surface,.dsv-ai-option{border:1px solid ButtonText}.dsv-ai-option[aria-disabled=true]{color:GrayText}}

.dsv-scope .dsv-ai-surface{padding:12px 15px;max-inline-size:410px;overflow-anchor:none}
.dsv-scope .dsv-ai-surface h3{font-size:16px;display:flex;align-items:center;gap:9px}
.dsv-r5-chat{font-size:12px;font-weight:500;background:var(--r5-soft);color:var(--r5-muted);border-radius:5px;padding:2px 6px}
.dsv-ai-surface .dsv-ai-scope{display:flex;align-items:center;gap:6px;padding-bottom:10px;margin:3px 0 0;border-bottom:1px solid var(--r5-line);color:var(--r5-muted)}
.dsv-r5-dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--dsv-warn);flex:none}
[data-p026-ai-status=ready] .dsv-r5-dot,[data-p026-ai-status=running] .dsv-r5-dot{background:var(--dsv-ok)}
.dsv-scope .dsv-ai-trigger{gap:6px}
.dsv-ai-surface .dsv-ai-settings{color:var(--r5-ink)}
.dsv-scope .dsv-ai-surface [data-r4-model-source]{padding-inline-start:0}
.dsv-ai-surface .dsv-ai-option span{text-wrap:pretty}
.dsv-scope .dsv-ai-trigger .dsv-r5-dot{margin-inline-end:1px}
.dsv-scope .dsv-ai-control[data-p026-ai-status=localOnly] .dsv-r5-dot{background:var(--dsv-fg2)}
.dsv-scope .dsv-ai-control:is([data-p026-ai-status=paused],[data-p026-ai-status=closed]) .dsv-r5-dot{background:transparent;box-shadow:inset 0 0 0 1px var(--dsv-fg2)}
.dsv-ai-surface .dsv-ai-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:7px 0}
.dsv-ai-surface .dsv-ai-option{background:var(--r5-soft);padding:8px;border-radius:9px;line-height:1.5}
.dsv-ai-surface .dsv-ai-option span{font-size:12px;color:var(--r5-muted)}
.dsv-ai-surface .dsv-ai-option:only-child{grid-column:1/-1}
.dsv-ai-surface footer{padding-top:4px}
.dsv-task-toolbar:has(.dsv-ai-control)>.dsv-btn{padding-inline:4px}
.dsv-task-toolbar:has(.dsv-ai-control,.dsv-ai-surface){column-gap:4px}
/* Keep settings' footprint stable; preserve space reserved by the host floating control. */
.dsv-scope .dsv-btn.dsv-settings-toggle{font-weight:600}
.dsv-settings-toggle .dsv-settings-caret{display:inline-block;inline-size:.8em;text-align:center}
.dsv-footer-wrap{container-name:dsv-footer-actions;container-type:inline-size}
.dsv-back-bottom .dsv-history-label-short,.dsv-settings-symbol{display:none}
@container dsv-footer-actions (max-width:345px){
 .dsv-task-toolbar .dsv-settings-word,.dsv-task-toolbar .dsv-settings-caret{display:none}
 .dsv-task-toolbar .dsv-settings-symbol{display:inline;font-size:16px;line-height:1}
 .dsv-task-toolbar .dsv-settings-toggle,.dsv-task-toolbar .dsv-back-bottom{min-width:25px;min-height:25px}
 .dsv-task-toolbar .dsv-history-label-short{font-size:14px}
 .dsv-task-toolbar .dsv-history-label-short::after{content:attr(data-short)}
 .dsv-task-toolbar>.dsv-btn{min-height:25px}
 .dsv-scope .dsv-task-toolbar .dsv-ai-control .dsv-ai-trigger{font-size:11px;padding-inline:3px}
}
@container dsv-footer-actions (max-width:345px){
 .dsv-back-bottom .dsv-history-label-long{display:none}
 .dsv-back-bottom .dsv-history-label-short{display:inline}
 .dsv-task-toolbar:has(.dsv-history-label-short){column-gap:1px}
 .dsv-task-toolbar:has(.dsv-history-label-short)>.dsv-btn{padding-inline:2px;min-height:24px}
 .dsv-task-toolbar:has(.dsv-history-label-short) .dsv-ai-trigger{gap:2px;padding-inline:3px}
}

@container dsv-footer-actions (max-width:12em){
 .dsv-scope .dsv-ai-surface header{align-items:flex-start}
 .dsv-scope .dsv-ai-surface h3{display:block;min-width:0}
 .dsv-ai-surface .dsv-r5-chat{display:block;inline-size:fit-content;max-inline-size:100%;margin-block-start:2px}
}
@media(prefers-reduced-motion:no-preference){
 .dsv-ai-surface{animation:dsv-r5-open 120ms ease-out}
 @keyframes dsv-r5-open{from{opacity:.82;transform:translateY(3px)}to{opacity:1;transform:none}}
}
`
