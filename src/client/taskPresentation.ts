/** Only R12 task and consent surfaces. Host-native tokens; no global selectors or motion hacks. */
export const R12_TASK_CSS=`
.dsv-task-card{min-width:0;position:relative;container-type:inline-size;border:1px solid var(--dsv-hairline);border-radius:10px;background:var(--dsw-alias-bg-secondary,var(--dsv-bg));padding:14px 13px 12px;color:var(--dsv-fg);overflow-wrap:anywhere}
.dsv-task-eyebrow{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;color:var(--dsv-fg2);font-size:12px;line-height:1.5}
.dsv-brief-turn-select{min-width:0;max-width:100%;display:inline-flex}.dsv-brief-turn-select select{font:inherit;max-width:100%;color:var(--dsv-fg);background:var(--dsv-bg);border:1px solid var(--dsv-hairline);padding:2px 4px;border-radius:5px;min-height:26px}.dsv-brief-turn-select select:focus-visible{outline:2px solid var(--dsw-alias-interactive-primary,var(--dsv-fg));outline-offset:2px}.dsv-task-state{font-size:11.5px;line-height:1.45;border:1px solid var(--dsv-hairline);border-radius:100px;padding:1px 7px}
.dsv-task-state[data-state=waiting-user],.dsv-task-state[data-state=needs-review]{color:var(--dsw-alias-state-warning-primary,var(--dsv-fg));border-color:currentColor}
.dsv-task-goal{font-size:16px;font-weight:650;line-height:1.45;letter-spacing:0;margin:7px 0 4px;color:var(--dsv-fg)}
.dsv-task-current{font-size:14px;line-height:1.65;color:var(--dsv-fg)}
.dsv-task-quote{margin-top:7px;padding-inline-start:8px;border-inline-start:2px solid var(--dsv-hairline);color:var(--dsv-fg);font-size:13px;line-height:1.55}.dsv-task-current>.dsv-task-quote{margin-top:0}.dsv-task-quote-label{font-size:12px;font-weight:600;color:var(--dsv-fg2)}.dsv-task-quote-label span{font-weight:400}.dsv-task-group{margin-top:9px}.dsv-task-group h4{font-size:12px;line-height:1.5;color:var(--dsv-fg2);font-weight:600;margin:0 0 2px}
.dsv-task-group ul{padding:0 0 0 15px;margin:0}.dsv-task-group li{line-height:1.55;font-size:13px;margin:2px 0}
.dsv-task-source,.dsv-task-intervention{color:var(--dsv-fg2);font-size:12px;line-height:1.6}
.dsv-task-intervention{margin:9px 0 0}.dsv-task-attention{border-inline-start:2px solid var(--dsw-alias-state-warning-primary,var(--dsv-fg));padding-inline-start:8px;margin:9px 0 0}
.dsv-task-actions{display:flex;align-items:center;flex-wrap:wrap;gap:2px 8px;margin-top:8px}
.dsv-task-card+.dsv-child-rail{margin:0;max-height:180px}.dsv-task-toolbar{flex-wrap:wrap;gap:3px 5px}.dsv-task-actions:empty{display:none}.dsv-task-button,.dsv-task-inline-link{font:inherit;cursor:pointer;min-height:29px;color:var(--dsv-fg);line-height:1.45}
.dsv-task-button{background:var(--dsw-alias-bg-hover,var(--dsv-bg));border:1px solid var(--dsv-hairline);border-radius:6px;padding:3px 9px;font-size:12px;font-weight:550}
.dsv-task-inline-link{border:none;background:transparent;padding:2px 3px;font-size:12px;text-decoration:underline;text-underline-offset:3px}
.dsv-task-group .dsv-task-inline-link{margin-inline-start:6px;min-height:23px}
.dsv-task-button:focus-visible,.dsv-task-inline-link:focus-visible,.dsv-history-enter:focus-visible,.dsv-gate-compact summary:focus-visible{outline:2px solid var(--dsw-alias-interactive-primary,var(--dsv-fg));outline-offset:2px}
.dsv-task-more:empty{display:none}.dsv-task-more{margin-top:3px}.dsv-task-context{border-top:1px solid var(--dsv-hairline);margin-top:9px}
.dsv-history-enter{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;min-height:37px;padding:5px 10px;text-align:start;border:1px solid var(--dsv-hairline);border-radius:7px;background:transparent;color:var(--dsv-fg);font-size:13px;cursor:pointer}
.dsv-r12-history{display:grid;gap:var(--dsw-spacing-2,8px);min-width:0}.dsv-history-technical>summary{font-size:12px;color:var(--dsv-fg2);cursor:pointer;padding:6px 1px}
.dsv-gate-compact{font-size:12px;line-height:1.45;color:var(--dsv-fg2);padding:4px 3px}
.dsv-gate-compact>summary{cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:28px}
.dsv-gate-compact>summary::-webkit-details-marker{display:none}
.dsv-gate-compact>summary span:first-child{font-weight:500}.dsv-gate-compact>summary span:last-child{color:var(--dsv-fg);text-decoration:underline;text-underline-offset:3px}
.dsv-gate-compact[open]{border:1px solid var(--dsv-hairline);border-radius:8px;padding:6px 9px}.dsv-gate-compact .dsv-notice-body{margin:5px 0 8px}
.dsv-permission-ribbon{display:flex;align-items:center;justify-content:space-between;gap:7px;padding:1px 9px;font-size:12px;line-height:1.5;color:var(--dsv-fg2);border-block-start:1px solid var(--dsv-hairline)}
.dsv-access{display:grid;gap:8px;min-width:0;overflow-wrap:anywhere}
.dsv-access p{margin:0;color:var(--dsv-fg2)}
.dsv-access-options{border:1px solid var(--dsv-hairline);border-radius:10px;overflow:hidden}
.dsv-access-options>div{padding:6px 10px}.dsv-access-options p{font-size:12px;line-height:1.5}
.dsv-access-options>div+div{border-top:1px solid var(--dsv-hairline)}
.dsv-access-options [data-selected=true]{background:color-mix(in srgb,currentColor 5%,transparent)}
.dsv-access-options small{margin-inline-start:8px;font-size:12px;font-weight:500}
.dsv-access-links{display:flex;gap:6px 14px;flex-wrap:wrap}
.dsv-access button{overflow-wrap:anywhere;white-space:normal;max-width:100%;height:auto}
.dsv-access .dsv-settings-actions{flex-wrap:wrap}
.dsv-permission-ribbon[hidden]{display:none}.dsv-settings-permission p{font-size:13px;line-height:1.65}
.dsv-decision-summary{display:grid;gap:4px}.dsv-decision-summary .dsv-decision-title{font-size:14px;line-height:1.5;font-weight:650}.dsv-decision-summary .dsv-brief-line{margin:0}.dsv-setting-tier{margin:9px 0 3px;font-weight:620;color:var(--dsv-fg2);font-size:12px;line-height:1.5}

.dsv-task-card .dsv-action-icon{vertical-align:-3px;color:var(--dsv-fg2);margin-inline-end:7px}
.dsv-task-card [data-r12-brief-group="progress"]{border-top:1px solid var(--dsv-hairline);padding-top:10px;margin-top:12px}
.dsv-task-card [data-r12-brief-group="progress"] h4{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:5px}
.dsv-task-card [data-r12-brief-group="progress"] h4 button{min-height:25px;font-size:12px;font-weight:500}
.dsv-task-card [data-r12-brief-group="progress"] ul{list-style:none;padding:0}
.dsv-task-card [data-r12-brief-group="progress"] li{display:grid;grid-template-columns:16px minmax(0,1fr) auto;align-items:start;gap:7px;padding-block:4px;color:var(--dsv-fg2)}
.dsv-task-card [data-r12-brief-group="progress"] li:last-child{color:var(--dsv-fg);font-weight:550}
.dsv-task-card [data-r12-brief-group="progress"] svg{margin-top:2px}
.dsv-task-card [data-r12-brief-group="progress"] li:has(.dsv-action-row){display:block;padding:0}
.dsv-task-card button.dsv-action-row{margin:0;padding:5px 3px;display:grid;grid-template-columns:16px minmax(0,1fr) 12px;align-items:start;gap:8px;white-space:normal;overflow-wrap:anywhere;text-align:start;color:inherit;font:inherit;background:transparent;border:0;border-radius:5px;cursor:pointer;width:100%}
.dsv-task-card button.dsv-action-row:hover,.dsv-task-card button.dsv-action-row:focus-visible{background:color-mix(in srgb,var(--dsv-fg) 7%,transparent)}
.dsv-task-card button.dsv-action-row:focus-visible{outline:2px solid var(--dsv-accent)}
.dsv-action-row>span:last-child:not(.dsv-op-ref){color:var(--dsv-fg2);font-size:17px;line-height:1.1}
.dsv-side-turn-title:has(.dsv-turn-path){flex-wrap:wrap}
.dsv-side-turn-title .dsv-turn-path{display:flex;flex:1 0 100%;gap:5px 12px;flex-wrap:wrap;line-height:1.5;font-size:12px;font-weight:500;color:var(--dsv-fg2)}
.dsv-turn-path span:before{content:"";display:inline-block;width:7px;height:6px;border-inline-start:1.5px solid currentColor;border-bottom:1.5px solid currentColor;margin-inline-end:5px;vertical-align:3px;border-end-start-radius:3px}

.dsv-task-card [data-r12-brief-group="progress"] li.dsv-episode{display:block;padding:0}
.dsv-episode summary{display:flex;align-items:baseline;gap:7px;padding:6px 2px;cursor:pointer;list-style:none}
.dsv-episode summary svg{align-self:flex-start;flex:none}
.dsv-episode summary small{margin-inline-start:auto;color:var(--dsv-fg2);font-size:12px;white-space:nowrap;font-weight:450}
.dsv-episode summary small::after{content:' ▸'}
.dsv-episode details[open]>summary small::after{content:' ▾'}
.dsv-task-card [data-r12-brief-group="progress"] .dsv-episode ul{padding-inline-start:9px;margin-inline-start:9px;border-inline-start:1px solid var(--dsv-hairline)}
.dsv-task-card .dsv-story-hint{font-size:13px;line-height:1.65;margin:3px 0 9px;color:var(--dsv-fg2)}
.dsv-story-hint strong{color:var(--dsv-fg);font-size:12px;margin-inline-end:7px}
.dsv-task-card .dsv-story-result{font-size:14px;line-height:1.65;margin:2px 0 5px}
.dsv-task-card .dsv-outcome-heading{font-size:12px;margin:10px 0 4px;color:var(--dsv-fg2)}
.dsv-scope .dsv-path-index{display:grid;place-items:center;min-width:20px;min-height:20px;padding:0 2px;box-sizing:border-box;font:600 11px/1.3 system-ui;font-variant-numeric:tabular-nums;border-radius:20px;background:color-mix(in srgb,var(--dsv-accent) 10%,var(--dsv-bg));color:var(--dsv-fg);border:1px solid color-mix(in srgb,var(--dsv-accent) 38%,var(--dsv-hairline))}
.dsv-scope .dsv-fish-branches{margin-inline-start:11px;padding:3px 0 6px 15px;border-inline-start:2px solid var(--dsv-hairline)}
.dsv-scope .dsv-fish-branches .dsv-fish-row::before{content:'';position:absolute;inset-inline-start:-16px;top:0;width:15px;height:17px;border-bottom:1px solid var(--dsv-fg2);border-inline-start:1px solid var(--dsv-fg2);border-end-start-radius:7px;pointer-events:none}
.dsv-scope .dsv-fish-node.is-branch.role-ruled_out:not(.is-selected){background:color-mix(in srgb,var(--dsv-fg2) 6%,transparent);border-inline-start:2px solid var(--dsv-hairline)}
.dsv-scope .dsv-fish-node.is-branch.role-detour:not(.is-selected){border-inline-start:2px solid var(--dsv-warn-text)}
.dsv-scope .dsv-side-turn-title .dsv-turn-path span{font-size:12px}
.dsv-scope .dsv-path-key{margin:9px 0;font-size:12px;color:var(--dsv-fg2)}
.dsv-path-key summary{cursor:pointer;padding:5px}
@container(max-width:330px){.dsv-task-goal{font-size:15px}.dsv-task-card{padding:11px 10px}.dsv-task-actions{column-gap:5px}}
@media(forced-colors:active){.dsv-task-button,.dsv-history-enter,.dsv-task-state,.dsv-task-attention{border-color:ButtonText}.dsv-task-inline-link{color:LinkText}}
`
