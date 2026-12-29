export const LANE_CSS=`
.dsv-lane-main:not([hidden]){display:contents}.dsv-lane-main[hidden],.dsv-panel .dsv-overview-btn[hidden]{display:none}
.dsv-lanes{overflow:auto;flex:1;min-height:0;padding:14px 16px 22px;color:var(--dsv-fg);font-size:14px;line-height:1.5;overflow-wrap:anywhere}
.dsv-lanes h2{font-size:18px;margin:3px 0 6px;line-height:1.35}.dsv-lanes h3{font-size:14px;margin:20px 0 4px}.dsv-lanes h3 span{font-size:12px;color:var(--dsv-fg2);font-weight:normal}
.dsv-lanes p,.dsv-lanes small{margin:4px 0 8px;color:var(--dsv-fg2)}.dsv-lanes small{font-size:12px;display:block}
.dsv-lane-bar,.dsv-lane-root{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:12px 0;color:var(--dsv-fg2);font-size:12px}
.dsv-lane-root{padding:8px 12px;background:var(--dsv-card2);border-inline-start:3px solid var(--dsv-accent)}.dsv-lane-root strong{font-size:14px;color:var(--dsv-fg)}
.dsv-lanes details{border-bottom:1px solid var(--dsv-hairline);padding:6px 0}.dsv-lanes summary{cursor:pointer;line-height:1.5;padding:5px 4px}
.dsv-lanes summary span{margin-inline-start:8px;color:var(--dsv-fg2);font-size:12px}.dsv-lanes summary:focus-visible{outline:2px solid var(--dsv-accent);outline-offset:1px}.dsv-lanes ol{list-style:none;margin:8px 0;padding-inline-start:22px}.dsv-lanes li{margin-bottom:6px}
.dsv-lane-detail,.dsv-lanes details > p{padding-inline-start:16px}.dsv-lane-note{border-inline-start:2px solid var(--dsv-hairline);padding-inline-start:8px}
`
