/** Shared between the sidebar popover, chat overrides and profile defaults. */
export const READING_CSS = `
.dsv-r4-prefs{display:grid;grid-template-columns:minmax(0,1fr);gap:11px;margin:9px 0 5px;min-width:0;color:var(--dsv-fg);font-size:12px;line-height:1.5}
.dsv-r4-prefs fieldset{padding:0;margin:0;border:none;min-inline-size:0}
.dsv-r4-prefs legend{display:flex;align-items:center;justify-content:space-between;width:100%;min-height:23px;font-size:13px;font-weight:620;padding:0;margin:0 0 4px;color:var(--dsv-fg)}
.dsv-r4-prefs .dsv-r5-reset{display:inline-flex;align-items:center;gap:4px;padding:1px 3px;border:0;background:none;color:var(--r5-ink);font-family:inherit;line-height:1.5;font-size:12px;font-weight:400;cursor:pointer;min-height:24px;border-radius:5px}
.dsv-r4-prefs .dsv-r5-reset::before{content:'↶';font-size:15px;line-height:1}
.dsv-r4-prefs .dsv-r5-reset:hover{background:var(--r5-tint)}
.dsv-r4-prefs .dsv-r4-choice{display:grid;grid-template-columns:repeat(var(--r4-cols),minmax(0,1fr));gap:2px;background:var(--r5-soft);border-radius:9px;padding:3px}
.dsv-r4-prefs .dsv-r4-choice label{min-width:0;display:flex;position:relative;align-items:center;justify-content:center;text-align:center;cursor:pointer;padding:4px 1px;min-height:31px;box-sizing:border-box;line-height:1.35;overflow-wrap:anywhere;border-radius:7px;color:var(--r5-muted);font-weight:500}
.dsv-r4-prefs[data-r5-lang=en] .dsv-r4-choice label span{display:block;min-width:0}
.dsv-r4-prefs[data-r5-lang=en] .dsv-r4-choice label span::before{position:absolute;top:0;left:50%;width:14px;height:2px;background:currentColor;border:0;transform:translateX(-50%);border-radius:3px}
.dsv-r4-prefs .dsv-r4-choice label:not(:has(:disabled)):hover{background:var(--dsv-card);color:var(--dsv-fg)}
.dsv-r4-prefs .dsv-r4-choice label[data-selected=true],.dsv-r4-prefs .dsv-r4-choice label[data-selected=true]:hover{background:var(--r5-tint);color:var(--r5-ink);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--r5-ink) 38%,transparent)}
.dsv-r4-choice label span::before{content:'';display:inline-block;width:7px;height:4px;margin-inline-end:5px;border:solid currentColor;border-width:0 0 1.7px 1.7px;transform:translateY(-3px) rotate(-45deg);visibility:hidden}
.dsv-r4-choice label[data-selected=true] span::before{visibility:visible}
.dsv-r4-prefs .dsv-r4-choice input{position:absolute;inset:0;opacity:0;width:100%;height:100%;margin:0;cursor:pointer}
.dsv-r4-prefs .dsv-r4-choice label:has(:focus-visible),.dsv-r4-prefs button:focus-visible{outline:2px solid var(--r5-ink);outline-offset:1px}
.dsv-r4-prefs .dsv-r4-choice label:has(:disabled){cursor:not-allowed;opacity:.7}
.dsv-r4-prefs p{margin:0;color:var(--r5-muted);font-size:12px;line-height:1.5;overflow-wrap:anywhere;text-wrap:pretty}
.dsv-r4-prefs fieldset p{margin:5px 1px 0}
.dsv-r4-prefs .dsv-r4-source{display:flex;align-items:baseline;justify-content:space-between;gap:6px;flex-wrap:wrap;color:var(--r5-muted);border-top:1px solid var(--r5-line);padding-top:10px}
.dsv-r4-source strong{font-weight:500;color:var(--dsv-fg);overflow-wrap:anywhere;min-width:0}
.dsv-r4-prefs .dsv-r4-confirm{background:var(--r5-soft);padding:12px;border-radius:10px;display:grid;gap:9px;min-width:0}
.dsv-r4-prefs .dsv-r4-confirm>strong{font-size:16px}
.dsv-r4-prefs .dsv-r5-switch{color:var(--dsv-warn-text);font-weight:600}
.dsv-r4-prefs [data-r4-confirmation-receipt]{display:grid;gap:5px;padding:9px;background:var(--dsv-card);border-radius:7px}
.dsv-r4-prefs .dsv-r4-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;position:sticky;bottom:0;padding:6px 0;background:var(--dsv-card);border-radius:6px}
.dsv-r4-prefs .dsv-r4-actions button{min-height:34px;border:1px solid var(--r5-line);padding:5px 12px;cursor:pointer;border-radius:7px}
.dsv-r4-prefs .dsv-r4-actions [data-r4-confirm-full]{color:var(--dsv-card);background:var(--r5-ink);font-weight:600}
.dsv-r4-prefs:has([data-r4-full-confirm])>:not([data-r4-full-confirm]),
.dsv-ai-surface:has([data-r4-full-confirm])>:not(header,.dsv-r4-prefs,.dsv-ai-feedback){display:none}
.dsv-ai-surface .dsv-r5-scope,.dsv-popover [data-r5-draft=false] .dsv-r5-scope{display:none}
/* Min-content must not widen a confirmation beyond the real sidebar at large text sizes. */
.dsv-r4-prefs .dsv-r4-confirm{grid-template-columns:minmax(0,1fr)}
.dsv-r4-prefs .dsv-r4-confirm>*{min-inline-size:0}
.dsv-r4-prefs .dsv-r4-actions button{max-inline-size:100%;min-inline-size:0;white-space:normal;overflow-wrap:anywhere}

.dsv-r4-prefs .dsv-r5-narrow-cost{display:none}
/* At a narrow effective measure, paint the fee warning with the consent title. */
@container dsv-footer-actions (max-width:23em){.dsv-r4-prefs .dsv-r5-narrow-cost{display:inline}}
/* Only when text leaves less than twelve ems: let the fee actions stick to the
   full scrollport (not below the oversized header). No control or disclosure is removed. */
@container dsv-footer-actions (max-width:12em){
 .dsv-ai-surface .dsv-r4-prefs:has([data-r4-full-confirm]),.dsv-ai-surface .dsv-r4-prefs [data-r4-full-confirm]{display:contents}
 .dsv-ai-surface .dsv-r4-confirm>strong{display:block;margin-block:8px}
 .dsv-ai-surface .dsv-r4-confirm>p,.dsv-ai-surface .dsv-r4-confirm>[data-r4-confirmation-receipt]{margin-block:6px}
 .dsv-ai-surface .dsv-r4-confirm .dsv-r4-actions{display:grid;grid-template-columns:minmax(0,1fr);gap:3px;padding-block:3px;bottom:0}
 .dsv-ai-surface .dsv-r4-confirm .dsv-r4-actions button{padding:3px 4px;overflow-wrap:break-word}
}
@media (prefers-reduced-motion:no-preference){
 .dsv-r4-prefs .dsv-r4-choice label{transition:color 110ms,background-color 110ms,box-shadow 110ms}
}
@media (forced-colors:active){
 .dsv-r4-prefs .dsv-r4-choice label[data-selected=true]{outline:2px solid Highlight}
 .dsv-r4-prefs .dsv-r4-choice label:has(:focus-visible){outline:2px dashed Highlight}
}
`
