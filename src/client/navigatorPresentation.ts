/** Briefing, destination and evidence share the host palette. Movement is controlled by the existing reversible disclosure. */
export const R113_NAV_CSS = `
.dsv-scope,.dsv-overlay-root,.dsv-evidence-root {--dsv-rule:color-mix(in srgb,var(--dsv-fg) 15%,var(--dsv-card));--dsv-soft:color-mix(in srgb,var(--dsv-fg) 4%,var(--dsv-card));--dsv-current:color-mix(in srgb,var(--dsv-accent) 52%,var(--dsv-fg));--dsv-inset:12px}
.dsv-judgment{position:relative;border:0;border-radius:12px;box-shadow:none;background:linear-gradient(110deg,color-mix(in srgb,var(--dsv-accent) 6%,var(--dsv-card)),var(--dsv-card) 70%);padding:12px 14px 11px}
.dsv-judgment:before{position:absolute;content:"";width:3px;inset-block:14px;inset-inline-start:0;border-radius:3px;background:var(--dsv-current)}
.dsv-brief-kicker{display:inline-flex;gap:7px;align-items:center;flex-wrap:wrap;line-height:18px}.dsv-brief-turn{font-size:12px;font-weight:700;color:var(--dsv-current);font-variant-numeric:tabular-nums}
.dsv-brief-kicker>.dsv-kicker{margin:0;padding-inline-start:8px;border-inline-start:1px solid var(--dsv-rule);color:var(--dsv-fg2);font-size:12px;font-weight:550}
.dsv-judgment .dsv-card-top{gap:5px;margin-bottom:4px}.dsv-judgment .dsv-judgment-title{font-size:17px;line-height:24px;letter-spacing:normal;font-weight:680;margin:0;color:var(--dsv-fg)}
.dsv-judgment .dsv-judgment-detail{font-size:14px;line-height:21px;margin:3px 0 0;color:var(--dsv-fg2)}
.dsv-judgment .dsv-statusrow{min-height:28px;padding:0;margin-top:4px;align-items:center;font-size:12px;line-height:18px;gap:5px}
.dsv-judgment .dsv-dot.is-live{animation:none}
.dsv-brief-strip{display:flex;align-items:center;flex-wrap:wrap;gap:2px 6px;margin-top:4px}.dsv-brief-strip>.dsv-statusrow{flex:1 1 auto;margin-top:0}.dsv-brief-evidence{border:0;background:transparent;color:var(--dsv-current);font:inherit;font-size:12px;font-weight:650;line-height:18px;min-height:32px;padding:3px 0 3px 4px;cursor:pointer}
.dsv-brief-evidence:hover,.dsv-brief-evidence:focus-visible{text-decoration:underline;text-underline-offset:3px}
.dsv-judgment .dsv-ai-context{margin-top:5px;background:none;border:0;border-top:1px solid var(--dsv-rule);border-radius:0;padding:3px 0 0}
.dsv-judgment .dsv-ai-context-summary{font-size:12px;line-height:18px;min-height:24px}.dsv-judgment .dsv-stale-ai{margin-top:5px}
.dsv-settings-head{border:0;padding-bottom:0}.dsv-settings-titlewrap{gap:8px}.dsv-settings-head .dsv-pop-title{font-size:17px;line-height:24px;font-weight:680;letter-spacing:normal}
.dsv-settings-context{display:flex;align-items:center;gap:6px;font-size:12px;line-height:18px;color:var(--dsv-fg2);margin:0 0 8px}
.dsv-scope-mark{width:14px;height:10px;border-inline-start:2px solid var(--dsv-current);border-block-end:2px solid var(--dsv-current);border-radius:0 0 0 3px}
.dsv-settings-overview{padding:10px 12px 9px;border-radius:8px;border:0;border-inline-start:3px solid var(--dsv-current);background:var(--dsv-soft);box-shadow:none}
.dsv-settings-current-label{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;min-width:0}
.dsv-settings-current-label>.dsv-settings-eyebrow{color:var(--dsv-fg2);font-size:12px;line-height:18px;font-weight:500}
.dsv-settings-current-label>.dsv-settings-current{font-size:15px;line-height:21px;font-weight:680;color:var(--dsv-fg);overflow-wrap:anywhere}
.dsv-settings-receiver,.dsv-setting-origin-line,.dsv-settings-overview-bottom{font-size:12px;line-height:18px;color:var(--dsv-fg2)}
.dsv-settings-overview-bottom{column-gap:10px;row-gap:0}.dsv-settings-overview-bottom b{color:var(--dsv-fg);font-weight:600}
.dsv-settings-overview .dsv-settings-tag{padding:1px 6px;min-height:18px;border:1px solid var(--dsv-rule);color:var(--dsv-fg2);background:var(--dsv-card);font-size:12px;font-weight:500}
.dsv-settings-dot{background:transparent;border:1.5px solid var(--dsv-fg2)}
.dsv-settings-import{min-height:36px;border-radius:8px}.dsv-settings-import:focus-visible,.dsv-brief-evidence:focus-visible,.dsv-error-evidence:focus-visible{outline:2px solid var(--dsv-current);outline-offset:2px}
.dsv-setting-family{display:flex;gap:9px;align-items:center;margin:10px 0 3px;color:var(--dsv-fg2);font-size:12px;font-weight:650;line-height:18px;letter-spacing:normal}
.dsv-setting-family:after{content:"";height:1px;flex:1;background:var(--dsv-rule)}
.dsv-settings-main>.dsv-settings-group,.dsv-popover>.dsv-settings-group{border:0;border-bottom:1px solid var(--dsv-rule);border-radius:0;margin:0;background:transparent;box-shadow:none}
.dsv-settings-main>.dsv-settings-group>summary,.dsv-popover>.dsv-settings-group>summary{padding:5px 4px;min-height:39px;gap:8px;border-radius:4px;background:transparent}
.dsv-settings-main>.dsv-settings-group>summary:hover,.dsv-popover>.dsv-settings-group>summary:hover{background:var(--dsv-soft)}
.dsv-settings-main>.dsv-settings-group[open]>summary,.dsv-popover>.dsv-settings-group[open]>summary{background:var(--dsv-soft);box-shadow:inset 2px 0 0 var(--dsv-current)}
.dsv-settings-group-title{font-size:14px;line-height:21px;font-weight:600}
.dsv-settings-group .dsv-settings-gicon{width:24px;height:24px;border-radius:5px;color:var(--dsv-fg2);background:transparent}
.dsv-settings-group[open]>summary .dsv-settings-gicon{color:var(--dsv-current)}
.dsv-settings-main>.dsv-settings-group[open]>.dsv-settings-body,.dsv-popover>.dsv-settings-group[open]>.dsv-settings-body{border-top:0;margin:0;padding:10px 6px 12px 12px;gap:9px;box-shadow:inset 2px 0 0 var(--dsv-rule)}
.dsv-settings-body .dsv-settings-group{border:1px solid var(--dsv-rule);border-radius:5px}
.dsv-settings-main>.dsv-settings-group[data-settings-group=verification]{margin-top:0}
.dsv-settings-global.dsv-scope{font-size:14px;line-height:21px;color:var(--dsv-fg);box-sizing:border-box}
.dsv-profile-header h2{font-weight:680;letter-spacing:normal}.dsv-profile-header>p,.dsv-settings-global .dsv-profile-boundary,.dsv-profile-safety small{color:var(--dsv-fg2);font-size:13px;line-height:19px;margin:4px 0}
.dsv-settings-global .dsv-settings-main{margin-block:12px 16px}.dsv-settings-global .dsv-profile-safety{margin-top:12px}.dsv-settings-global .dsv-settings-main>.dsv-settings-group>summary{min-height:42px}
.dsv-judgment-done:before{background:var(--dsv-fg2)}
@media(forced-colors:active){.dsv-judgment:before,.dsv-scope-mark,.dsv-setting-family:after{background:CanvasText}.dsv-settings-group[open]>summary,.dsv-settings-overview{border-inline-start:2px solid Highlight}.dsv-brief-evidence{color:LinkText}}

.dsv-error-heading{margin:4px 0 8px;border:0;border-inline-start:3px solid var(--dsv-warn-text);border-radius:0;padding:5px 10px;background:var(--dsv-soft)}
.dsv-error-heading .dsv-error-heading-text{display:flex;align-items:baseline;flex-wrap:wrap;column-gap:10px;row-gap:1px;font-size:13px;line-height:19px;color:var(--dsv-fg);overflow-wrap:anywhere}
.dsv-error-heading-text strong{font-size:16px;line-height:23px;font-weight:680}
.dsv-ledger-readout{font-weight:600}.dsv-ledger-slash{color:var(--dsv-fg2);font-weight:400}
.dsv-error-heading{display:block;container-type:inline-size;container-name:dsvledgerhead}.dsv-overlay-error-bar .dsv-error-heading{min-width:0;flex:1}
.dsv-ledger-cols{display:none}
@container dsvledgerhead (min-width:442px){.dsv-error-heading:not(.dsv-overlay-error-heading) .dsv-ledger-cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(62px,.35fr) minmax(66px,.4fr);padding:8px 0 0 22px;column-gap:8px;font-size:12px;line-height:18px;color:var(--dsv-fg2);font-weight:550}}
.dsv-ledger-action-count{font-size:12px;font-weight:400;color:var(--dsv-fg2)}
.dsv-error-review.is-row,.dsv-error-review.is-detail,.dsv-error-review.is-extra{padding:8px 10px;min-width:0;border:0;border-block-end:1px solid var(--dsv-rule);border-radius:0;box-shadow:none;background:transparent;gap:4px}
.dsv-error-review.is-selected,.dsv-error-review[data-current-failure=true]{box-shadow:inset 2px 0 0 var(--dsv-current);background:var(--dsv-soft)}
.dsv-error-review .dsv-error-main{border-radius:3px;text-align:start;gap:2px;min-width:0}
.dsv-error-review .dsv-error-title{font-weight:650;font-size:14px;line-height:21px;color:var(--dsv-fg)}
.dsv-error-review .dsv-error-reason,.dsv-error-review .dsv-error-meta{font-size:12px;line-height:18px;color:var(--dsv-fg2)}
.dsv-error-review .dsv-error-foot{align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.dsv-error-review .dsv-error-meta{display:inline-flex;align-items:center;gap:5px;min-width:0}
.dsv-ledger-state-mark{width:7px;height:7px;flex:none;border:1.5px solid var(--dsv-warn-text);transform:rotate(45deg)}
.dsv-error-review.is-recovered .dsv-ledger-state-mark{width:8px;height:5px;border:0;border-block-end:2px solid var(--dsv-ok-text);border-inline-start:2px solid var(--dsv-ok-text);transform:rotate(-45deg)}
.dsv-error-review .dsv-error-evidence{font-size:12px;line-height:18px;min-height:32px;border:0;background:transparent;padding:3px 5px;border-radius:3px;color:var(--dsv-current);text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--dsv-rule)}
.dsv-error-review .dsv-error-evidence.is-recovery{color:var(--dsv-ok-text)}.dsv-error-review .dsv-error-evidence:hover{text-decoration-color:currentColor}
.dsv-error-extras,.dsv-error-detail-list{gap:0}
.dsv-error-node-card,.dsv-error-detail-list{container-type:inline-size;container-name:dsvledger}
@container dsvledger (min-width:440px){
 .dsv-error-review.is-row,.dsv-error-review.is-extra,.dsv-error-review.is-detail{display:grid;grid-template-columns:minmax(0,1fr) minmax(62px,.35fr) minmax(66px,.4fr);align-items:start;column-gap:8px}
 .dsv-error-review .dsv-error-main{grid-column:1;grid-row:1}.dsv-error-review .dsv-error-foot{display:contents}
 .dsv-error-review .dsv-error-meta{grid-column:2;grid-row:1;margin-top:4px}.dsv-error-review .dsv-error-actions{grid-column:3;grid-row:1;margin:0;justify-content:flex-start}.dsv-error-review .dsv-error-ai-hint{grid-column:1/-1}
}
.dsv-evidence .dsv-evidence-head{padding:12px 16px;border-bottom:1px solid var(--dsv-rule)}
.dsv-evidence .dsv-evidence-head .dsv-title{font-size:17px;line-height:24px;font-weight:680}
.dsv-evidence .dsv-evidence-body{padding:12px 16px}
.dsv-evidence-section+.dsv-evidence-section{margin-top:16px;padding-block-start:12px;border-block-start:1px solid var(--dsv-rule)}
.dsv-evidence-section .dsv-evidence-label{color:var(--dsv-fg);font-size:13px;line-height:19px;font-weight:650}
.dsv-ledger-error-label{color:var(--dsv-err-text)}
.dsv-evidence .dsv-error-summary{background:var(--dsv-soft);padding:9px 12px;border-radius:6px;border-inline-start:3px solid var(--dsv-err-text)}
.dsv-evidence .dsv-tool{background:transparent;box-shadow:none;border:0;border-bottom:1px solid var(--dsv-rule);padding:7px 4px}
.dsv-evidence .dsv-tool.is-evidence-focus{background:var(--dsv-soft);box-shadow:inset 2px 0 0 var(--dsv-current);padding-inline-start:8px}
.dsv-evidence .dsv-tool-title{display:flex;gap:6px;align-items:baseline;flex-wrap:wrap;font-size:14px;line-height:21px}
.dsv-evidence .dsv-tool-sub,.dsv-evidence .dsv-note{font-size:12px;line-height:18px}
.dsv-receipt-label{border:1px solid var(--dsv-rule);border-radius:4px;padding:0 4px;font-size:12px;line-height:17px;font-weight:500;color:var(--dsv-fg2)}
.dsv-receipt-label.is-error{color:var(--dsv-err-text)}.dsv-receipt-label.is-pending{border-style:dashed;color:var(--dsv-warn-text)}

.dsv-compact-status{border:0;border-inline-start:3px solid var(--dsv-current);border-radius:0 5px 5px 0;background:var(--dsv-card);box-shadow:0 1px 0 var(--dsv-rule);gap:6px}
.dsv-compact-status .dsv-compact-headline{font-size:14px;line-height:21px;font-weight:650;color:var(--dsv-fg)}
.dsv-compact-status .dsv-compact-time,.dsv-compact-status .dsv-compact-stale{font-size:12px;line-height:18px}
.dsv-compact-status .dsv-dot.is-live{animation:none}

`
