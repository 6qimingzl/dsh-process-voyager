/** Reading-first filter controls. Only the chooser moves; scope changes still
 * belong to the original turn/filter reducers and camera handlers. */
export const mapFilterStyles=`
.dsv-map-local-tools,.dsv-map-filterbar{display:flex;align-items:center;flex-wrap:wrap;gap:5px 9px;min-width:0;max-width:100%}
.dsv-map-local-tools{justify-content:space-between;margin:0 0 7px;padding:0 0 5px;border-bottom:1px solid var(--dsv-border)}
.dsv-map-filter-trigger,.dsv-map-clear,.dsv-map-view-toggle{appearance:none;display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:100%;min-height:30px;line-height:1.4;font-family:inherit;font-size:12px;border:0;border-radius:5px;background:transparent;color:var(--dsv-fg);padding:4px;cursor:pointer;text-align:start}
.dsv-map-filter-trigger svg{flex-shrink:0;color:var(--dsv-fg2)}.dsv-map-filter-trigger strong{font-weight:650;white-space:nowrap}.dsv-map-filter-trigger>span{margin-inline-start:2px;font-size:11.5px;color:var(--dsv-fg2);overflow-wrap:anywhere}
.dsv-map-clear,.dsv-map-view-toggle{color:var(--dsv-accent,var(--dsv-fg));white-space:normal}
.dsv-map-filter-trigger:hover,.dsv-map-clear:hover,.dsv-map-view-toggle:hover{background:color-mix(in srgb,var(--dsv-fg) 7%,transparent)}
.dsv-map-filter-trigger:focus-visible,.dsv-map-clear:focus-visible,.dsv-map-view-toggle:focus-visible,.dsv-map-filter-sheet button:focus-visible{outline:2px solid var(--dsv-accent,currentColor);outline-offset:-2px}
.dsv-scope dialog.dsv-map-filter-sheet{position:fixed;inset:auto;margin:0;width:min(390px,calc(100vw - 16px));max-height:min(460px,calc(100dvh - 16px));box-sizing:border-box;padding:0;overflow:auto;overscroll-behavior:contain;text-align:start;border:1px solid var(--dsv-border);border-radius:12px;color:var(--dsv-fg);background:var(--dsv-card);box-shadow:0 10px 32px #0003;font-family:inherit}
.dsv-map-filter-sheet::backdrop{background:rgba(15,18,25,.14)}
.dsv-map-filter-sheet-head{display:flex;align-items:center;justify-content:space-between;padding:9px 12px 6px;gap:12px}
.dsv-map-filter-sheet-head h3{font-weight:600;font-family:inherit;line-height:1.45;font-size:14px;margin:0}
.dsv-map-filter-sheet-head h3:focus{outline:none}
.dsv-map-filter-sheet-body{padding:4px 12px 11px}
.dsv-map-type-heading{display:block;color:var(--dsv-fg2);font-size:12px;font-weight:550;margin-bottom:6px}
.dsv-map-filter-sheet .dsv-fish-filter{margin:0 0 8px}
.dsv-map-filter-sheet .dsv-scope-controls{margin:4px 0 0;padding:5px 0 0;border-block-start:1px solid var(--dsv-border)}
.dsv-overlay-controls>.dsv-map-filterbar{flex:0 1 auto}
`
