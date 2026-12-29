/** R11.4.9 settings: one stable surface with its own index / page scrollports. */
export const SETTINGS_NAV_CSS=`
.dsv-r4-prefs,.dsv-ai-surface,.dsv-popover[data-dsv-settings-popover]{
 --r5-ink:var(--dsv-fg);--r5-soft:color-mix(in srgb,var(--dsv-fg) 6%,transparent);
 --r5-line:color-mix(in srgb,var(--dsv-fg) 13%,transparent);
 --r5-muted:color-mix(in srgb,var(--dsv-fg) 73%,var(--dsv-card));
 --r5-tint:color-mix(in srgb,var(--r5-ink) 13%,var(--dsv-card));
}
@supports(color:oklch(from currentColor l c h)){
 :is(.dsv-r4-prefs,.dsv-ai-surface,.dsv-popover[data-dsv-settings-popover]){
 --r5-ink:oklch(from var(--dsv-fg) clamp(.415,calc(l * .56 + .29),.845) .125 255)
 }
}
.dsv-popover[data-dsv-settings-popover]{display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box;padding:0;border-radius:13px;border:1px solid var(--dsv-hairline);box-shadow:0 12px 36px color-mix(in srgb,var(--dsv-fg) 16%,transparent);isolation:isolate}
.dsv-popover[data-dsv-settings-popover]:focus,.dsv-popover[data-dsv-settings-popover]:focus-visible{outline:0}
.dsv-panel:has([data-dsv-settings-popover]) .dsv-scroll{overflow-anchor:none}
.dsv-popover .dsv-settings-head{flex:none;min-height:42px;padding:7px 13px;box-sizing:border-box;border-bottom:1px solid var(--dsv-hairline);margin:0;gap:8px}
.dsv-popover .dsv-pop-title{font-size:15px;line-height:1.4;font-weight:650;letter-spacing:0;overflow-wrap:anywhere}
.dsv-header-scope{margin-inline-start:auto;color:var(--dsv-fg2);font-size:12px;line-height:1.4;overflow-wrap:anywhere}
.dsv-settings-close{width:28px;height:28px;flex:none}
.dsv-setting-nav{position:relative;min-height:0;min-width:0;flex:1;overflow:hidden;isolation:isolate;line-height:1.5;color:var(--dsv-fg)}
.dsv-settings-global .dsv-setting-nav{height:clamp(225px,46vh,348px);border-block:1px solid var(--dsv-hairline);margin-block:12px}
.dsv-setting-index,.dsv-setting-scroll{box-sizing:border-box;width:100%;height:100%;min-height:0;overflow:auto;overscroll-behavior:contain;overflow-anchor:none;scroll-padding:12px;scrollbar-width:thin;padding:9px 13px 12px}
.dsv-setting-index[aria-hidden=true]{visibility:hidden}
.dsv-setting-page{position:absolute;inset:0;display:flex;flex-direction:column;margin:0;background:var(--dsv-card);color:var(--dsv-fg);min-height:0}
.dsv-setting-page[hidden]{display:none}
.dsv-setting-page-head{flex:none;display:flex;align-items:center;padding:7px 12px;gap:9px;border-bottom:1px solid var(--dsv-hairline);background:var(--dsv-card);min-height:32px}
.dsv-setting-page-head select{background:transparent;color:var(--dsv-fg);border:0;min-width:0;max-width:100%;font:inherit;font-size:14px;font-weight:650;cursor:pointer}
.dsv-page-back{background:transparent;color:var(--dsv-settings-active);border:0;border-radius:5px;padding:4px 6px;font:inherit;font-size:13px;line-height:1.3;cursor:pointer}
.dsv-page-back span{font-size:18px;vertical-align:-1px;line-height:12px}
.dsv-setting-scroll{flex:1;height:auto;padding:12px 14px 20px}
.dsv-setting-page-content.dsv-settings-body{display:grid;gap:10px;padding:0;background:none;border:0;min-width:0;align-content:start}
.dsv-setting-page-content>*{min-width:0}
.dsv-setting-entry{display:flex;align-items:center;gap:9px;min-width:0;width:100%;min-height:39px;padding:7px 3px;border:0;border-bottom:1px solid var(--dsv-hairline);border-radius:0;text-align:start;background:transparent;color:var(--dsv-fg);font:inherit;cursor:pointer}
.dsv-setting-entry:hover,.dsv-page-back:hover{background:var(--dsv-settings-soft)}
.dsv-entry-symbol,.dsv-entry-arrow{display:inline-flex;align-items:center;flex:none;color:var(--dsv-fg2)}
.dsv-entry-symbol{width:22px;justify-content:center}.dsv-entry-arrow svg{width:13px;height:13px}
.dsv-entry-title{font-size:14px;line-height:1.45;font-weight:560;min-width:0;overflow-wrap:anywhere}
.dsv-entry-value{margin-inline-start:auto;font-size:12px;color:var(--dsv-fg2);max-width:38%;overflow-wrap:anywhere;line-height:1.4}
.dsv-entry-title:nth-last-child(2){flex:1}
.dsv-settings-main{display:block}
.dsv-brief{padding:2px 1px 9px;margin:0 0 4px;border-bottom:1px solid var(--dsv-hairline);font-size:13px;line-height:1.48;overflow-wrap:anywhere}
.dsv-brief:focus{outline:none}.dsv-brief-line{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 4px}
.dsv-brief-line>span,.dsv-brief-secondary{color:var(--dsv-fg2);font-size:12.5px}
.dsv-brief strong,.dsv-brief b{color:var(--dsv-fg);font-weight:600}
.dsv-brief-secondary{margin-top:2px}.dsv-brief-secondary b{font-weight:500}
.dsv-brief-warning,.dsv-setting-index .dsv-settings-alert{border:0;border-inline-start:3px solid var(--dsw-alias-state-warn-primary,var(--dsv-fg2));border-radius:3px;background:var(--dsv-settings-soft);padding:6px 8px;margin:4px 0 7px;color:var(--dsv-fg);font-size:12.5px;line-height:1.45}
.dsv-setting-index .dsv-settings-alert .dsv-settings-actions{margin:3px 0}
.dsv-sharing-note{padding:8px 1px 3px;font-size:12px;line-height:1.45}
.dsv-scope-tools{margin:7px 0}
.dsv-setting-scroll .dsv-settings-note,.dsv-setting-nav .dsv-inline-details,.dsv-setting-scroll .dsv-capability-note{font-size:13px;line-height:1.5;color:var(--dsv-fg2)}
.dsv-setting-scroll .dsv-settings-field{font-size:14px;line-height:1.45}
.dsv-setting-scroll .dsv-select,.dsv-setting-scroll input:not([type=radio]):not([type=checkbox]){min-height:32px;padding:4px 8px;box-sizing:border-box}
.dsv-setting-scroll .dsv-mode-group{gap:6px}.dsv-setting-scroll .dsv-mode-options{display:flex;flex-wrap:wrap;gap:5px}
.dsv-setting-scroll .dsv-mode-option{box-sizing:border-box;flex:1 1 76px;align-items:center;justify-content:center;padding:5px 6px;gap:5px;background:transparent}
.dsv-setting-scroll .dsv-mode-option input{width:14px;height:14px;margin:0}
.dsv-setting-scroll .dsv-mode-option-body{flex:initial;display:block}
.dsv-setting-scroll .dsv-mode-option-title{font-size:13px;line-height:1.5}
.dsv-setting-scroll .dsv-mode-option:has(input:checked){background:var(--dsv-settings-soft);border-color:var(--dsv-settings-active)}
.dsv-setting-scroll dl{margin:4px 0}.dsv-setting-scroll dt{font-weight:550}.dsv-setting-scroll dd{margin:0 0 5px}
.dsv-setting-page-content{animation:dsv-setting-enter 130ms cubic-bezier(.2,.7,.3,1) both}
@keyframes dsv-setting-enter{from{opacity:.965;transform:translateX(4px)}to{opacity:1;transform:none}}
@media(prefers-reduced-motion:reduce){.dsv-setting-page-content{animation:none!important}}
@media(forced-colors:active){.dsv-setting-entry{border-bottom-color:ButtonText}.dsv-brief-warning{border-color:Highlight}}

/* Reading preferences are scoped to this plugin. A page and its index share a
   stable scrollbar gutter; the page switcher remains anchored while scrolling. */
.dsv-setting-index,.dsv-setting-scroll{scrollbar-gutter:stable}
.dsv-setting-entry{min-height:41px;padding-inline:6px}
.dsv-entry-symbol{color:var(--dsv-settings-active);opacity:.92}
.dsv-entry-value{font-variant-numeric:tabular-nums}
.dsv-settings-main .dsv-setting-tier{margin:12px 0 3px;padding-inline:6px;color:var(--dsv-fg2);font-size:12px;line-height:1.45;font-weight:620}
.dsv-setting-field-head{display:flex;align-items:baseline;justify-content:space-between;gap:3px 8px;flex-wrap:wrap}
.dsv-setting-origin{font-size:12px;font-weight:400;line-height:1.5;color:var(--dsv-fg2);overflow-wrap:anywhere}
.dsv-setting-origin[data-origin=session]{color:var(--dsv-settings-active)}
.dsv-setting-meta{font-size:13px;color:var(--dsv-fg2);border-bottom:1px solid var(--dsv-hairline);padding-bottom:7px}
.dsv-setting-intro,.dsv-settings-locked{font-size:13px;color:var(--dsv-fg2);line-height:1.55;margin:0}
.dsv-settings-locked{display:block;margin-top:4px}
.dsv-profile-boundary>summary{cursor:pointer;color:var(--dsv-fg2);font-size:13px}
.dsv-setting-page-head select:focus-visible,.dsv-page-back:focus-visible,.dsv-setting-entry:focus-visible{outline:2px solid var(--dsv-settings-active);outline-offset:-2px}
.dsv-setting-page-head select{color-scheme:inherit}
@supports selector(details::details-content) and (interpolate-size:allow-keywords){
 .dsv-setting-scroll details.dsv-settings-group,.dsv-setting-scroll details.dsv-inline-details{interpolate-size:allow-keywords}
 .dsv-setting-scroll details.dsv-settings-group::details-content,.dsv-setting-scroll details.dsv-inline-details::details-content{block-size:0;overflow:clip;transition:block-size 140ms cubic-bezier(.2,.72,.3,1),content-visibility 140ms allow-discrete}
 .dsv-setting-scroll details.dsv-settings-group[open]::details-content,.dsv-setting-scroll details.dsv-inline-details[open]::details-content{block-size:auto}
 @media(prefers-reduced-motion:reduce){.dsv-setting-scroll details.dsv-settings-group::details-content,.dsv-setting-scroll details.dsv-inline-details::details-content{transition:none}}
}

/* Preserve the navigation shell while switching between the index and a section. */
.dsv-popover[data-dsv-settings-popover] .dsv-settings-head{min-height:44px;background:var(--dsv-card)}
.dsv-popover .dsv-header-scope{background:var(--r5-soft);color:var(--r5-muted);padding:3px 7px;border-radius:6px}
.dsv-popover .dsv-setting-page-head select{appearance:auto;background-color:var(--r5-soft);border-radius:6px;padding:4px 5px}
.dsv-popover .dsv-page-back,.dsv-popover .dsv-entry-symbol{color:var(--r5-ink)}
.dsv-popover .dsv-decision-summary{padding:10px 12px;background:var(--r5-soft);border:0;border-radius:10px;margin:0}
.dsv-popover .dsv-decision-title{color:var(--dsv-fg);font-size:14px;font-weight:600;margin-bottom:4px}
.dsv-popover .dsv-decision-summary .dsv-brief-secondary,.dsv-popover .dsv-decision-summary .dsv-brief-secondary b{font-weight:400;color:var(--r5-muted)}
.dsv-popover .dsv-setting-entry{border:0;border-radius:7px;padding-inline:7px;min-height:39px;gap:10px}
.dsv-popover .dsv-setting-entry:hover{background:var(--r5-soft)}
.dsv-popover .dsv-setting-entry[data-settings-group=reading]:hover {background:var(--r5-tint)}
.dsv-popover .dsv-setting-entry[data-settings-group=reading] .dsv-entry-title{color:var(--r5-ink)}
.dsv-popover .dsv-entry-value{font-size:12px;color:var(--r5-muted)}
.dsv-popover .dsv-setting-tier{color:var(--r5-muted);margin:12px 0 2px;border-top:1px solid var(--r5-line);padding-top:9px}
.dsv-popover .dsv-decision-summary+.dsv-setting-tier{border-top:0;margin-top:3px}
.dsv-popover .dsv-setting-intro{color:var(--r5-muted);font-size:12px}
.dsv-popover .dsv-setting-page-content:has([data-r4-full-confirm])>.dsv-setting-intro{display:none}
.dsv-popover .dsv-setting-page-content{animation:none}
@media(prefers-reduced-motion:no-preference){
 .dsv-popover .dsv-setting-entry{transition:background-color 110ms ease-out}
 .dsv-popover .dsv-setting-page-content{animation:dsv-r5-enter 115ms ease-out}
 @keyframes dsv-r5-enter{from{opacity:.97;transform:translateX(2px)}to{opacity:1;transform:none}}
}

.dsv-scope :is(.dsv-setting-page-head,.dsv-setting-scroll,.dsv-pb-body) select option,
 .dsv-scope select[data-dsv-group-switch] option,.dsv-settings-global select option{background-color:Canvas;color:CanvasText}
.dsv-f5-method{margin-top:6px;padding-block-start:12px;border-block-start:1px solid var(--r5-line)}
.dsv-f5-method p,.dsv-f5-extra-tests p{margin:5px 0;font-size:12px;color:var(--dsv-fg2);line-height:1.6}
.dsv-f5-extra-tests summary{cursor:pointer;color:var(--r5-ink);padding:6px 0}

`
