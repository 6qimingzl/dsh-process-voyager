export const PLAYBACK_CSS=`
.dsv-scope .dsv-pb-open{display:inline-flex;align-items:center;min-height:36px;flex:none}
.dsv-scope .dsv-pb-dialog{box-sizing:border-box;width:min(1000px,calc(100vw - 24px));max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px);padding:0;color:var(--dsv-fg,CanvasText);background:var(--dsv-bg,Canvas);border:1px solid var(--dsv-border,GrayText);border-radius:12px;overflow:auto;overscroll-behavior:contain;text-align:start}
.dsv-scope .dsv-pb-dialog::backdrop{background:rgba(15,20,27,.55)}
.dsv-pb-body{padding:clamp(11px,2vw,23px);overflow-wrap:anywhere;min-width:0}
.dsv-pb-body *{box-sizing:border-box}.dsv-pb-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}.dsv-pb-head h2,.dsv-pb-body h3{margin:0;line-height:1.35}
.dsv-pb-sub{font-size:.92em;line-height:1.5;color:var(--dsv-fg2,CanvasText);margin:.45em 0}.dsv-pb-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.dsv-scope .dsv-pb-dialog .dsv-btn{min-width:0;white-space:normal;overflow-wrap:anywhere}.dsv-pb-route li,.dsv-pb-grid>*,.dsv-pb-controls{min-width:0}.dsv-pb-limits{font-size:.9em;margin-block:5px;color:var(--dsv-fg2,CanvasText)}.dsv-pb-limits summary{cursor:pointer;line-height:1.5}
.dsv-pb-body button,.dsv-pb-body select{min-height:36px;max-width:100%;font:inherit}
.dsv-pb-body input[type=range]{width:100%;accent-color:var(--dsv-accent,Highlight);height:28px}
.dsv-pb-body button[aria-pressed=true]{outline:2px solid var(--dsv-accent,Highlight);outline-offset:-2px}
.dsv-pb-body button:focus-visible,.dsv-pb-body input:focus-visible,.dsv-pb-body select:focus-visible{outline:2px solid var(--dsv-accent,Highlight);outline-offset:2px}
.dsv-pb-controls,.dsv-pb-detail{padding:10px 12px;border:1px solid var(--dsv-border,GrayText);border-radius:8px;margin-block:9px;background:var(--dsv-card,Canvas)}
.dsv-pb-grid{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(210px,1fr);gap:12px;align-items:start}
.dsv-pb-route{border-inline-start:2px solid var(--dsv-rule,var(--dsv-border,GrayText));list-style:none;margin:8px 4px;padding-inline-start:13px}
.dsv-pb-route li{position:relative;margin-block:5px}.dsv-pb-route li::before{content:'';position:absolute;inset-inline-start:-14px;top:50%;width:10px;border-top:1px solid var(--dsv-rule,var(--dsv-border,GrayText))}
.dsv-pb-record{width:100%;text-align:start;display:block;padding:6px 8px;line-height:1.4}.dsv-pb-record small,.dsv-pb-detail small{display:block;color:var(--dsv-fg2,CanvasText)}
.dsv-pb-body label{display:inline-flex;align-items:center;gap:3px;min-height:32px}.dsv-pb-detail{min-width:0;margin-block:0}.dsv-pb-detail p{margin:.4em 0}
@media(max-width:540px){.dsv-pb-grid{grid-template-columns:minmax(0,1fr)}.dsv-scope .dsv-pb-dialog{width:calc(100vw - 10px);max-width:calc(100vw - 10px);max-height:calc(100dvh - 10px)}.dsv-pb-body button{min-height:40px}.dsv-pb-detail{order:0}}
@media(prefers-reduced-motion:reduce){.dsv-pb-dialog *{scroll-behavior:auto!important;transition:none!important;animation:none!important}}
@media(forced-colors:active){.dsv-pb-route,.dsv-pb-record,.dsv-pb-detail,.dsv-pb-controls{border-color:CanvasText}.dsv-pb-body button[aria-pressed=true]{outline-color:Highlight}}

.dsv-scope .dsv-pb-dialog{height:min(850px,calc(100dvh - 24px));margin:auto;overflow-anchor:none;scrollbar-gutter:stable}
.dsv-pb-body{overflow-anchor:none}
.dsv-pb-controls [data-pb-cursor]{font-variant-numeric:tabular-nums;min-inline-size:11em;text-align:center}
.dsv-pb-controls .dsv-pb-jump{margin:5px 0;gap:4px}
.dsv-pb-jump input{width:7em;max-width:100%;font:inherit;color:var(--dsv-fg);background:var(--dsv-bg);border:1px solid var(--dsv-border2);border-radius:5px;padding:4px}
.dsv-pb-grid{min-height:min(42vh,430px)}
@media(min-height:640px){.dsv-pb-body .dsv-pb-controls{position:sticky;top:0;z-index:3;max-height:52vh;overflow:auto}}

`
