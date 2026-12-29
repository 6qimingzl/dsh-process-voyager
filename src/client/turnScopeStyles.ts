/** Turn controls: snap to a complete number of measured chip/locate pairs.
 * Selection, viewport position and keyboard focus intentionally use separate marks. */
export const R1149_TURN_CSS=String.raw`
.dsv-scope .dsv-scope-controls{gap:2px;container-type:inline-size;container-name:turn-range}
.dsv-scope .dsv-turn-chip.is-active{box-shadow:none;border-color:color-mix(in srgb,var(--dsv-accent) 62%,var(--dsv-border));background:color-mix(in srgb,var(--dsv-accent) 11%,var(--dsv-card))}
@container turn-range (max-width:365px){.dsv-scope .dsv-scope-summary{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:6px}.dsv-scope .dsv-scope-title{grid-column:1;grid-row:1}.dsv-scope .dsv-scope-reset{grid-column:2;grid-row:1}.dsv-scope [data-turn-scope-summary]{grid-column:1/-1;grid-row:2}}
.dsv-scope .dsv-turn-tools{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px}
.dsv-scope .dsv-turn-tools .dsv-turn-chip,.dsv-scope .dsv-turn-tools .dsv-btn{min-height:32px}
.dsv-scope .dsv-turn-tools .dsv-turn-chip{flex:none}
.dsv-scope .dsv-turn-tools .dsv-turn-picker-open{font:inherit;color:var(--dsv-fg);font-weight:600}

.dsv-scope .dsv-scope-stripwrap>button{font:inherit;font-size:16px;color:var(--dsv-fg);background:transparent;border:1px solid var(--dsv-border);border-radius:7px;min-width:28px;min-height:30px;cursor:pointer}
.dsv-scope .dsv-scope-stripwrap>button:disabled{opacity:.38;cursor:default}
.dsv-scope .dsv-scope-stripwrap[data-has-arrows=true]{display:grid;align-items:center;grid-template-columns:28px minmax(0,1fr) 28px;gap:3px}
.dsv-scope .dsv-scope-controls .dsv-scope-strip{display:grid;grid-auto-flow:column;grid-template-rows:auto;grid-auto-columns:calc((100% + 4px) / var(--dsv-turn-slots,1) - 4px);align-items:center;justify-content:start;gap:4px;box-sizing:border-box;padding:3px 0 5px;margin:0;scroll-snap-type:x mandatory;scrollbar-width:thin;overscroll-behavior-inline:contain;overflow-x:auto}
.dsv-scope .dsv-scope-controls .dsv-scope-pair{width:max-content;justify-self:start;scroll-snap-align:start;padding-inline:2px;box-sizing:border-box;touch-action:pan-x pan-y}
.dsv-scope .dsv-scope-controls .dsv-scope-locate{display:inline-flex;align-items:center;justify-content:center;gap:3px;padding:2px 5px;color:var(--dsv-fg);background:var(--dsv-card);min-height:32px;font-size:12px}
.dsv-scope .dsv-scope-controls .dsv-scope-locate svg{width:13px;height:13px}
.dsv-scope .dsv-turn-tools button:focus-visible,.dsv-scope .dsv-turn-picker :is(button,input):focus-visible{outline:2px solid var(--dsv-accent);outline-offset:2px}
.dsv-scope .dsv-scope-density{font:inherit;font-weight:600;line-height:1.4;min-height:28px;color:var(--dsv-fg);background:transparent;border:0;padding:2px 3px;cursor:pointer;text-decoration:underline;text-decoration-color:var(--dsv-border);text-underline-offset:3px}
.dsv-scope .dsv-scope-density:focus-visible{outline:2px solid var(--dsv-accent);outline-offset:2px}
.dsv-scope .dsv-scope-legend{color:var(--dsv-fg2)}
.dsv-scope dialog.dsv-turn-picker{color:var(--dsv-fg);background:var(--dsv-card);border:1px solid var(--dsv-border);padding:0;box-sizing:border-box;width:min(340px,calc(100vw - 24px));max-height:min(500px,80vh);border-radius:14px;box-shadow:0 12px 44px #0003;overflow:hidden}
.dsv-scope .dsv-turn-picker[open]{display:flex;flex-direction:column}
.dsv-scope .dsv-turn-picker::backdrop{background:rgba(15,19,26,.32)}
.dsv-scope .dsv-turn-picker-head,.dsv-scope .dsv-turn-picker-search{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 14px 6px}
.dsv-scope .dsv-turn-picker-head h3{margin:0;font-size:16px;color:var(--dsv-fg)}
.dsv-scope .dsv-turn-picker-search{padding:6px 14px 10px}
.dsv-scope .dsv-turn-picker input[type=search]{width:100%;box-sizing:border-box;font:inherit;font-size:14px;line-height:1.4;color:var(--dsv-fg);padding:7px 10px;background:var(--dsv-bg);border:1px solid var(--dsv-border);border-radius:8px}
.dsv-scope .dsv-turn-picker-list{overflow-y:auto;overscroll-behavior:contain;min-height:0;padding:0 10px 10px}
.dsv-scope .dsv-turn-picker-option{display:flex;align-items:center;gap:9px;min-height:38px;padding:3px 8px;font-size:14px;cursor:pointer;border-radius:6px}
.dsv-scope .dsv-turn-picker-option:has(input:checked){background:color-mix(in srgb,var(--dsv-accent) 10%,transparent)}
.dsv-scope .dsv-turn-picker-option input{accent-color:var(--dsv-accent);width:16px;height:16px}
.dsv-scope .dsv-turn-picker-option .dsv-turn-chip-count{margin-inline-start:auto}
.dsv-scope .dsv-turn-picker-empty{color:var(--dsv-fg2);padding:4px 8px}
.dsv-scope .dsv-turn-picker-current{margin:0;padding:8px 14px;border-top:1px solid var(--dsv-border);font-size:13px;line-height:1.4;color:var(--dsv-fg2)}
@container turn-range (max-width:365px){.dsv-scope .dsv-turn-tools .dsv-turn-picker-open{padding:3px 3px;min-width:0}.dsv-scope .dsv-turn-tools{column-gap:5px}}
.dsv-scope .dsv-scope-stripwrap[data-has-arrows=true][data-arrow-layout=below]{grid-template-columns:minmax(0,1fr) 28px 28px;grid-template-rows:auto auto;row-gap:0}
.dsv-scope .dsv-scope-stripwrap[data-arrow-layout=below]>.dsv-scope-strip{grid-column:1/-1;grid-row:1}
.dsv-scope .dsv-scope-stripwrap[data-arrow-layout=below]>[data-turn-rail-prev]{grid-column:2;grid-row:2}
.dsv-scope .dsv-scope-stripwrap[data-arrow-layout=below]>[data-turn-rail-next]{grid-column:3;grid-row:2}
.dsv-scope .dsv-turn-picker-row{display:flex;align-items:center;gap:4px}
.dsv-scope .dsv-turn-picker-option{flex:1;min-width:0}
.dsv-scope .dsv-turn-picker-locate{min-height:32px;color:var(--dsv-fg)}
@media(forced-colors:active){.dsv-scope .dsv-turn-picker-option:has(input:checked){outline:1px solid Highlight}}
`
