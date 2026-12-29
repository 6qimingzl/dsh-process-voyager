import { READING_MOTION } from './readingMotion.ts'
import {R12_TASK_CSS} from './taskPresentation.ts'
import {SETTINGS_NAV_CSS} from './settingsNavigationStyles.ts'
import {PLAYBACK_CSS} from './playbackPresentation.ts'
import {LANE_CSS} from './lanePresentation.ts'
import {R113_NAV_CSS} from './navigatorPresentation.ts'
import {R113_MAP_CSS} from './mapPresentation.ts'
export const STYLE_ID = 'dsh-process-voyager-styles'

/**
 * Theme-token only stylesheet. No literal colors; light/dark follows the host.
 * Rework direction: quieter surfaces (layer-1/layer-2 + weight + spacing instead
 * of stacked outlines), a two-row top rail, a calm footer, and a real fishbone
 * visual language for the narrow tab and the panorama overlay.
 */
export const VOYAGER_CSS = `
[data-conversation-content] [data-dsv-chat-match]{
 outline:2px solid var(--dsw-alias-label-link,#679cff);outline-offset:-2px;border-radius:7px;
 background:color-mix(in srgb,var(--dsw-alias-label-link,#679cff) 16%,transparent);
 box-shadow:inset 4px 0 0 var(--dsw-alias-label-link,#679cff)
}

.dsv-audit{margin:8px 0;overflow-wrap:anywhere;font-size:13px;line-height:1.6}
.dsv-audit>summary{color:var(--dsv-accent);cursor:pointer;padding:5px 0}
.dsv-audit section{border-top:1px solid var(--dsv-border);margin-top:8px;padding:9px 0}
.dsv-audit blockquote{border-inline-start:2px solid var(--dsv-accent);margin:6px 0;padding-inline-start:12px;color:var(--dsv-fg2)}
.dsv-audit p{margin:4px 0;white-space:pre-wrap}
.dsv-audit-setting{border:0;padding:5px 0;margin:4px 0}
.dsv-audit-setting p{font-size:12px;color:var(--dsv-fg2);margin:3px 0}

.dsv-action-outline{list-style:none;padding:0;margin:6px 0 10px;min-width:0}
.dsv-action-outline>li{position:relative;padding:0 0 3px 16px;min-width:0}
.dsv-action-outline>li:not(:last-child)::before{content:'';position:absolute;left:4px;top:16px;bottom:-16px;border-left:1px solid color-mix(in srgb,var(--dsv-fg2) 30%,transparent)}
.dsv-action-outline>li::after{content:'';position:absolute;left:1px;top:13px;width:7px;height:7px;border-radius:50%;background:var(--dsv-fg2)}
.dsv-action-outline>li>button{display:flex;align-items:baseline;gap:6px;min-height:33px;width:100%;padding:6px;border:0;border-radius:6px;text-align:start;font:inherit;color:var(--dsv-fg);background:transparent;cursor:pointer}
.dsv-action-outline>li>button:is(:hover,:focus-visible){background:color-mix(in srgb,var(--dsv-fg) 8%,transparent)}
.dsv-action-outline>li>button>span:first-child{flex:1;min-width:0;overflow-wrap:anywhere}
.dsv-action-outline>li>button>span:last-child{white-space:nowrap;font-size:12px;font-variant-numeric:tabular-nums}
.dsv-action-outline>li>button small{max-width:40%;overflow-wrap:anywhere}
.dsv-action-outline>li>.dsv-smart-note{padding:3px 8px 8px;overflow-wrap:anywhere;color:var(--dsv-fg2)}

.dsv-scope, .dsv-overlay-root, .dsv-evidence-root, .dsv-capsule {
  --dsv-fg: var(--dsw-alias-label-primary);
  --dsv-fg2: color-mix(in srgb, var(--dsw-alias-label-primary) 46%, var(--dsw-alias-label-secondary));
  --dsv-bg: var(--dsw-alias-bg-base);
  --dsv-card: var(--dsw-alias-bg-layer-1);
  --dsv-card2: var(--dsw-alias-bg-layer-2);
  --dsv-overlay: var(--dsw-alias-bg-overlay);
  --dsv-border: var(--dsw-alias-border-l1);
  --dsv-border2: var(--dsw-alias-border-l2);
  --dsv-accent: var(--dsw-alias-brand-primary);
  --dsv-warn: var(--dsw-alias-state-warn-primary);
  --dsv-err: var(--dsw-alias-state-error-primary);
  --dsv-ok: var(--dsw-alias-state-success-primary);
  --dsv-idle: var(--dsw-alias-state-idle-primary);
  /* Text-safe state colors: raw success/warn/err tokens are vivid surfaces and
     fail 4.5:1 as small text on the light theme. Mix with primary text so the
     same semantic hue stays readable in both themes. */
  --dsv-ok-text: color-mix(in srgb, var(--dsv-ok) 40%, var(--dsv-fg));
  --dsv-warn-text: color-mix(in srgb, var(--dsv-warn) 42%, var(--dsv-fg));
  --dsv-err-text: color-mix(in srgb, var(--dsv-err) 45%, var(--dsv-fg));
  --dsv-hairline: color-mix(in srgb, var(--dsv-border) 62%, transparent);
  --dsv-shadow: 0 0 0 1px color-mix(in srgb, var(--dsv-fg) 7%, transparent), 0 6px 18px color-mix(in srgb, var(--dsv-fg) 6%, transparent);
  color: var(--dsv-fg);
  font-family: inherit;
  font-size: 12.5px;
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}
.dsv-scope *, .dsv-overlay-root *, .dsv-evidence-root *, .dsv-capsule * { box-sizing: border-box; }
.dsv-scope button, .dsv-overlay-root button, .dsv-evidence-root button { font: inherit; color: inherit; }

.dsv-scope { height: 100%; min-height: 0; display: flex; flex-direction: column; background: var(--dsv-bg); }
.dsv-panel { position: relative; height: 100%; min-height: 0; display: flex; flex-direction: column; }
.dsv-strong { font-weight: 650; }
.dsv-muted { color: var(--dsv-fg2); }
.dsv-num { font-variant-numeric: tabular-nums; }
.dsv-spacer { flex: 1 1 auto; }

/* ---- Capsule ---- */
.dsv-capsule {
  display: inline-flex; align-items: center; gap: 6px; max-width: 280px; height: 28px;
  padding: 0 10px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--dsv-border) 70%, transparent);
  background: color-mix(in srgb, var(--dsv-card) 82%, transparent);
  color: var(--dsv-fg); font-size: 12px; font-weight: 560; white-space: nowrap; cursor: pointer;
  transition: background .16s ease, border-color .16s ease, transform .16s ease;
}
.dsv-capsule:hover { background: var(--dsv-card2); border-color: transparent; }
.dsv-capsule:active { transform: translateY(1px); }
.dsv-capsule:focus-visible, .dsv-scope button:focus-visible, .dsv-overlay-root button:focus-visible, .dsv-evidence-root button:focus-visible {
  outline: 2px solid var(--dsv-accent); outline-offset: 2px;
}
.dsv-capsule-label { overflow: hidden; text-overflow: ellipsis; max-width: 200px; }
.dsv-capsule-time { color: var(--dsv-fg2); font-variant-numeric: tabular-nums; font-size: 11px; }
.dsv-dot { width: 7px; height: 7px; flex: 0 0 7px; border-radius: 50%; background: var(--dsv-accent); display: inline-block; }
.dsv-dot.is-live { animation: dsv-breath 1.9s ease-in-out infinite; }
.dsv-capsule.tone-warn { border-color: transparent; background: color-mix(in srgb, var(--dsv-warn) 11%, var(--dsv-card)); }
.dsv-capsule.tone-critical { border-color: transparent; background: color-mix(in srgb, var(--dsv-err) 12%, var(--dsv-card)); color: var(--dsv-err-text); }
.dsv-capsule.tone-ok { color: var(--dsv-fg2); }
.dsv-capsule.tone-idle { color: var(--dsv-fg2); }
.dsv-capsule.tone-warn .dsv-dot { background: var(--dsv-warn); }
.dsv-capsule.tone-critical .dsv-dot { background: var(--dsv-err); }
.dsv-capsule.tone-ok .dsv-dot { background: var(--dsv-ok); }
.dsv-capsule.tone-idle .dsv-dot { background: var(--dsv-idle); }

/* ---- Panel chrome / two-row top rail ---- */
.dsv-topbar { padding: 11px 12px 9px; background: var(--dsv-bg); flex: 0 0 auto; display: flex; flex-direction: column; gap: 7px; }
.dsv-topline { display: flex; align-items: center; gap: 8px; flex-wrap: nowrap; min-width: 0; }
.dsv-tabs { display:grid; grid-template-columns:repeat(3,1fr); position:relative; isolation:isolate; padding:3px; border-radius:10px; background:var(--dsv-card2); flex:0 0 auto; }
.dsv-tabs::before { content:""; position:absolute; inset:3px auto 3px 3px; width:calc((100% - 6px)/3); border-radius:7px; background:var(--dsv-card); box-shadow:0 1px 3px color-mix(in srgb,var(--dsv-fg) 10%,transparent),inset 0 0 0 1px var(--dsv-border); pointer-events:none; z-index:-1 }
.dsv-tabs[data-current=fishbone]::before { transform:translateX(100%) }
.dsv-tabs[data-current=lanes]::before { transform:translateX(200%) }
.dsv-tab { border:0; background:transparent; color:var(--dsv-fg2); padding:5px 9px; border-radius:7px; cursor:pointer; font-size:12px; font-weight:580; line-height:1.45; white-space:nowrap }
.dsv-tab:hover,.dsv-tab.is-active { color:var(--dsv-fg) }
.dsv-tab.is-active { font-weight:670 }
.dsv-panel .dsv-topbar { border-bottom:1px solid var(--dsv-border) }
@media(forced-colors:active){.dsv-tabs .is-active{outline:1px solid Highlight}}
.dsv-overview-btn { flex: 0 0 auto; color: var(--dsv-fg2); font-size: 11.5px; padding: 3px 5px; margin-left: auto; }
.dsv-overview-btn:hover { color: var(--dsv-accent); background: transparent; }
.dsv-topline2, .dsv-levels-row { display: flex; align-items: center; flex-wrap: nowrap; white-space: nowrap; min-width: 0; }
.dsv-levels { display: inline-flex; align-items: center; gap: 1px; margin-left: auto; white-space: nowrap; flex-wrap: nowrap; }
.dsv-topline2 .dsv-levels, .dsv-levels-row .dsv-levels { margin-left: 0; }
.dsv-levels-label { color: var(--dsv-fg2); font-size: 11px; margin-right: 4px; letter-spacing: .02em; }
.dsv-level { border: 0; background: transparent; color: var(--dsv-fg2); border-radius: 6px; padding: 2px 6px; cursor: pointer; font-size: 11px; line-height: 1.5; white-space: nowrap; transition: background .15s ease, color .15s ease; }
.dsv-level:hover { color: var(--dsv-fg); background: color-mix(in srgb, var(--dsv-card2) 75%, transparent); }
.dsv-level.is-active { color: var(--dsv-accent); background: color-mix(in srgb, var(--dsv-accent) 11%, transparent); font-weight: 650; }

/* ---- Buttons ---- */
.dsv-btn {
  border: 1px solid transparent; background: color-mix(in srgb, var(--dsv-card2) 68%, transparent); color: var(--dsv-fg); border-radius: 8px;
  padding: 3px 9px; cursor: pointer; font-size: 11.5px; line-height: 1.55; white-space: nowrap;
  transition: background .15s ease, border-color .15s ease, color .15s ease;
}
.dsv-btn:hover { background: var(--dsv-card2); }
.dsv-btn:disabled { opacity: .42; cursor: not-allowed; }
.dsv-btn.is-on { color: var(--dsv-accent); background: color-mix(in srgb, var(--dsv-accent) 11%, transparent); }
.dsv-btn.is-primary { color: var(--dsv-fg); background: color-mix(in srgb, var(--dsv-accent) 15%, var(--dsv-card)); font-weight: 600; }
.dsv-btn.is-primary:hover { background: color-mix(in srgb, var(--dsv-accent) 21%, var(--dsv-card)); }
.dsv-btn.is-quiet { border-color: transparent; background: transparent; color: var(--dsv-fg2); padding: 2px 6px; }
.dsv-btn.is-quiet:hover { color: var(--dsv-fg); background: color-mix(in srgb, var(--dsv-card2) 68%, transparent); }
.dsv-btn.is-ghost { border-color: transparent; background: transparent; padding: 2px 7px; color: var(--dsv-fg2); }
.dsv-btn.is-ghost:hover { color: var(--dsv-fg); background: color-mix(in srgb, var(--dsv-card2) 68%, transparent); }
.dsv-btn.is-ghost.is-on { color: var(--dsv-accent); background: color-mix(in srgb, var(--dsv-accent) 11%, transparent); font-weight: 600; }
.dsv-btn.is-subtle { color: var(--dsv-fg2); font-size: 11px; }
.dsv-btn.is-danger { color: var(--dsv-err-text); background: color-mix(in srgb, var(--dsv-err) 8%, transparent); }
.dsv-btn.is-danger:hover { background: color-mix(in srgb, var(--dsv-err) 13%, transparent); }
.dsv-iconbtn { border: 0; background: transparent; color: var(--dsv-fg2); width: 26px; height: 26px; padding: 0; display: inline-flex; align-items: center; justify-content: center; border-radius: 7px; cursor: pointer; line-height: 1; }
.dsv-iconbtn:hover { color: var(--dsv-fg); background: color-mix(in srgb, var(--dsv-card2) 75%, transparent); }

.dsv-scroll { overflow-anchor:none;scrollbar-gutter:stable;flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 10px 12px 20px; scrollbar-width: thin; scrollbar-color: var(--dsv-border2) transparent; }
.dsv-scroll::-webkit-scrollbar { width: 6px; }
.dsv-scroll::-webkit-scrollbar-thumb { background: var(--dsv-border2); border-radius: 6px; }
.dsv-stack { display: flex; flex-direction: column; gap: 8px; }

/* ---- Notices / gate / catchup ---- */
.dsv-notice { background: color-mix(in srgb, var(--dsv-accent) 8%, var(--dsv-card)); border: 1px solid color-mix(in srgb, var(--dsv-accent) 18%, transparent); border-radius: 13px; padding: 11px 12px; }
.dsv-notice-title { font-weight: 660; font-size: 12.5px; margin-bottom: 3px; }
.dsv-notice-body { color: var(--dsv-fg2); font-size: 11.5px; line-height: 1.65; }
.dsv-notice-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 9px; }
.dsv-errorbox { background: color-mix(in srgb, var(--dsv-err) 8%, var(--dsv-card)); border-radius: 11px; padding: 10px 12px; }
.dsv-errorbox .dsv-strong { color: var(--dsv-err-text); }
.dsv-catchup { display: flex; align-items: flex-start; gap: 6px; border-radius: 10px; padding: 8px 10px; background: color-mix(in srgb, var(--dsv-accent) 7%, transparent); font-size: 11.5px; }
.dsv-catchup .dsv-strong { color: var(--dsv-accent); }
/* R12.2 return brief: what changed while away, what failed, whether to act. */
.dsv-return { display: flex; flex-direction: column; gap: 8px; border-radius: 14px; padding: 11px 12px 10px; background: linear-gradient(180deg, color-mix(in srgb, var(--dsv-accent) 8%, var(--dsv-card)) 0%, var(--dsv-card) 78%); box-shadow: var(--dsv-shadow); border: 1px solid color-mix(in srgb, var(--dsv-accent) 22%, transparent); }
.dsv-return-head { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
.dsv-return-titles { flex: 1 1 auto; min-width: 0; }
.dsv-return-kicker { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px; color: var(--dsv-accent); font-size: 10.5px; font-weight: 700; letter-spacing: .06em; }
.dsv-return-kicker .dsv-muted { font-weight: 500; letter-spacing: 0; }
.dsv-return-headline { margin-top: 3px; color: var(--dsv-fg); font-size: 12.5px; font-weight: 600; line-height: 1.62; overflow-wrap: anywhere; }
.dsv-return-action-row, .dsv-return-current { display: flex; align-items: flex-start; flex-wrap: wrap; gap: 5px 6px; padding: 7px 9px; border-radius: 10px; background: color-mix(in srgb, var(--dsv-accent) 7%, transparent); font-size: 11.5px; line-height: 1.55; color: var(--dsv-fg); }
.dsv-return-action-row { background: color-mix(in srgb, var(--dsv-warn) 11%, var(--dsv-card)); }
.dsv-return-action-text { font-weight: 650; flex: 1 1 auto; min-width: 0; }
.dsv-return-current { color: var(--dsv-fg2); align-items: center; }
.dsv-return-action-dot, .dsv-return-current-dot { width: 6px; height: 6px; flex: 0 0 6px; border-radius: 50%; margin-top: 5px; background: var(--dsv-warn); }
.dsv-return-current-dot { background: var(--dsv-accent); margin-top: 0; }
.dsv-return-stages { display: flex; flex-direction: column; gap: 5px; }
.dsv-return-stage { display: grid; grid-template-columns: minmax(52px, auto) minmax(0, 1fr); align-items: start; gap: 7px; padding: 5px 7px; border-radius: 9px; background: color-mix(in srgb, var(--dsv-fg) 3%, transparent); }
.dsv-return-stage-title { color: var(--dsv-fg2); font-size: 10.5px; font-weight: 650; line-height: 1.65; white-space: nowrap; }
.dsv-return-stage-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dsv-return-item { display: inline-flex; align-items: flex-start; gap: 5px; border: 0; background: transparent; padding: 0; margin: 0; text-align: left; cursor: pointer; font-size: 11.5px; line-height: 1.6; color: var(--dsv-fg); overflow-wrap: anywhere; }
.dsv-return-item:disabled { cursor: default; opacity: 1; }
.dsv-return-item-dot { width: 5px; height: 5px; flex: 0 0 5px; border-radius: 50%; margin-top: 6px; background: var(--dsv-fg2); }
.dsv-return-item.is-done .dsv-return-item-dot { background: var(--dsv-ok-text); }
.dsv-return-item.is-failed .dsv-return-item-dot { background: var(--dsv-err-text); }
.dsv-return-item.is-failed { color: var(--dsv-err-text); }
.dsv-return-item.is-waiting .dsv-return-item-dot, .dsv-return-item.is-pending .dsv-return-item-dot { background: var(--dsv-warn-text); }
.dsv-return-item.is-unknown .dsv-return-item-dot { background: var(--dsv-fg2); }
.dsv-return-detail { display: flex; flex-direction: column; gap: 3px; padding: 4px 0 1px; border-top: 1px dashed var(--dsv-hairline); }
.dsv-return-detail-title { color: var(--dsv-fg2); font-size: 10px; line-height: 1.5; }
.dsv-return-detail-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; font-size: 11px; line-height: 1.55; color: var(--dsv-fg2); padding: 2px 1px; }
.dsv-return-detail-row > span { min-width: 0; overflow-wrap: anywhere; }
.dsv-return-link { border: 0; background: transparent; padding: 0; color: var(--dsv-accent); font-size: 11px; line-height: 1.55; cursor: pointer; white-space: nowrap; text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--dsv-accent) 40%, transparent); text-underline-offset: 2px; }
.dsv-return-link.is-strong { font-weight: 650; }
.dsv-return-link:disabled { color: var(--dsv-fg2); cursor: default; text-decoration: none; }
.dsv-return-actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
/* P022 compact return brief: one current state + at most two sentences, with
   stages and per-item evidence disclosed on demand. All colors are theme
   tokens so light/dark and all four reading levels keep the same hierarchy. */
.dsv-rb { display: flex; flex-direction: column; gap: 7px; border-radius: 14px; padding: 10px 12px 9px; background: linear-gradient(180deg, color-mix(in srgb, var(--dsv-accent) 7%, var(--dsv-card)) 0%, var(--dsv-card) 78%); box-shadow: var(--dsv-shadow); min-width: 0; }
.dsv-rb-top { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; min-width: 0; }
.dsv-rb-kicker { color: var(--dsv-accent); font-size: 10.5px; font-weight: 700; letter-spacing: .05em; line-height: 1.5; }
.dsv-rb-goal { color: var(--dsv-fg2); font-size: 11px; line-height: 1.55; overflow-wrap: anywhere; }
.dsv-rb-status { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; min-width: 0; color: var(--dsv-fg); font-size: 13.5px; font-weight: 660; line-height: 1.55; }
.dsv-rb-status.is-user { color: var(--dsv-warn-text); }
.dsv-rb-status.is-warn { color: var(--dsv-warn-text); }
.dsv-rb-status.is-waiting { color: var(--dsv-accent); }
.dsv-rb-status-text { min-width: 0; overflow-wrap: anywhere; }
.dsv-rb-request { flex: 0 0 auto; border: 1px solid color-mix(in srgb, var(--dsv-warn) 42%, var(--dsv-hairline)); background: color-mix(in srgb, var(--dsv-warn) 12%, transparent); color: var(--dsv-fg); border-radius: 8px; padding: 3px 10px; min-height: 27px; font-size: 11.5px; font-weight: 650; line-height: 1.5; cursor: pointer; white-space: nowrap; }
.dsv-rb-request:hover { background: color-mix(in srgb, var(--dsv-warn) 20%, transparent); }
.dsv-rb-request:disabled { opacity: .55; cursor: default; }
.dsv-rb-body { margin: 0; color: var(--dsv-fg2); font-size: 12px; line-height: 1.7; overflow-wrap: anywhere; }
.dsv-rb-extra { margin: 0; color: var(--dsv-fg2); font-size: 11.5px; line-height: 1.6; overflow-wrap: anywhere; }
.dsv-rb-links { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 10px; padding-top: 1px; }
.dsv-rb-link { border: 0; background: transparent; padding: 2px 0; color: var(--dsv-accent); font-size: 11.5px; line-height: 1.6; cursor: pointer; text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--dsv-accent) 40%, transparent); text-underline-offset: 2px; min-height: 24px; }
.dsv-rb-link.is-strong { font-weight: 650; }
.dsv-rb-back { border: 1px solid var(--dsv-hairline); background: transparent; color: var(--dsv-fg2); border-radius: 8px; padding: 3px 10px; min-height: 28px; font-size: 11.5px; line-height: 1.5; cursor: pointer; }
.dsv-rb-back:hover { color: var(--dsv-fg); border-color: var(--dsv-accent); }
.dsv-rb-back:disabled { opacity: .55; cursor: default; }
.dsv-rb-request:focus-visible, .dsv-rb-link:focus-visible, .dsv-rb-back:focus-visible, .dsv-rb-evidence:focus-visible { outline: 2px solid var(--dsv-accent); outline-offset: 2px; border-radius: 4px; }
.dsv-rb-details { display: flex; flex-direction: column; gap: 6px; padding-top: 7px; border-top: 1px dashed var(--dsv-hairline); min-width: 0; }
.dsv-rb-details-head { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 2px 8px; color: var(--dsv-fg2); font-size: 10.5px; line-height: 1.5; }
.dsv-rb-details-title { color: var(--dsv-fg); font-weight: 650; }
.dsv-rb-range { font-variant-numeric: tabular-nums; }
.dsv-rb-prior { margin: 0; color: var(--dsv-fg2); font-size: 10.5px; line-height: 1.55; overflow-wrap: anywhere; }
.dsv-rb-stage { display: flex; flex-direction: column; gap: 3px; padding: 4px 0 2px; min-width: 0; }
.dsv-rb-stage + .dsv-rb-stage { border-top: 1px solid color-mix(in srgb, var(--dsv-hairline) 65%, transparent); }
.dsv-rb-stage-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dsv-rb-stage-title { margin: 0; color: var(--dsv-fg); font-size: 11px; font-weight: 650; line-height: 1.55; }
.dsv-rb-pill { flex: 0 0 auto; border-radius: 999px; padding: 1px 7px; font-size: 10px; line-height: 1.55; color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 9%, transparent); white-space: nowrap; }
.dsv-rb-pill.is-failed { color: var(--dsv-err-text); background: color-mix(in srgb, var(--dsv-err) 11%, transparent); }
.dsv-rb-pill.is-needs-user, .dsv-rb-pill.is-waiting, .dsv-rb-pill.is-mixed { color: var(--dsv-warn-text); background: color-mix(in srgb, var(--dsv-warn) 11%, transparent); }
.dsv-rb-pill.is-done, .dsv-rb-pill.is-recovered { color: var(--dsv-ok-text); background: color-mix(in srgb, var(--dsv-ok) 11%, transparent); }
.dsv-rb-items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
.dsv-rb-item { display: flex; align-items: flex-start; gap: 6px; min-width: 0; color: var(--dsv-fg2); font-size: 11.5px; line-height: 1.58; }
.dsv-rb-dot { flex: 0 0 5px; width: 5px; height: 5px; border-radius: 50%; margin-top: 6px; background: var(--dsv-fg2); }
.dsv-rb-item.is-done .dsv-rb-dot, .dsv-rb-item.is-recovered .dsv-rb-dot { background: var(--dsv-ok-text); }
.dsv-rb-item.is-failed .dsv-rb-dot { background: var(--dsv-err-text); }
.dsv-rb-item.is-waiting-approval .dsv-rb-dot, .dsv-rb-item.is-waiting-answer .dsv-rb-dot { background: var(--dsv-warn-text); }
.dsv-rb-item.is-waiting-subagent .dsv-rb-dot, .dsv-rb-item.is-waiting-background .dsv-rb-dot, .dsv-rb-item.is-waiting-command .dsv-rb-dot, .dsv-rb-item.is-waiting-result .dsv-rb-dot { background: var(--dsv-accent); }
.dsv-rb-item.is-failed .dsv-rb-item-text { color: var(--dsv-err-text); }
.dsv-rb-item-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dsv-rb-item-text { overflow-wrap: anywhere; }
.dsv-rb-item-tags { display: flex; flex-wrap: wrap; gap: 3px 4px; }
.dsv-rb-tag { font-size: 9.5px; line-height: 1.5; color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 7%, transparent); border-radius: 4px; padding: 0 4px; }
.dsv-rb-tag.is-old { color: var(--dsv-warn-text); background: color-mix(in srgb, var(--dsv-warn) 9%, transparent); }
.dsv-rb-evidence { flex: 0 0 auto; border: 0; background: transparent; color: var(--dsv-accent); font-size: 10.5px; line-height: 1.55; padding: 1px 2px; min-height: 22px; cursor: pointer; text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--dsv-accent) 40%, transparent); text-underline-offset: 2px; white-space: nowrap; }
.dsv-rb-more { align-self: flex-start; }
.dsv-rb-hint { margin: 0; color: var(--dsv-fg2); font-size: 10px; line-height: 1.55; }
.dsv-rb-empty { margin: 0; color: var(--dsv-fg2); font-size: 11px; line-height: 1.55; }
@media (max-width: 360px) {
  .dsv-rb { padding: 9px 10px 8px; }
  .dsv-rb-status { font-size: 13px; }
  .dsv-rb-back { padding: 3px 8px; }
}
@media (prefers-reduced-motion: reduce) {
  .dsv-rb, .dsv-rb * { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
}
.dsv-empty { text-align: center; padding: 32px 14px; color: var(--dsv-fg2); }
.dsv-empty-title { color: var(--dsv-fg); font-weight: 620; margin-bottom: 3px; }

/* ---- Cards / typographic hierarchy ---- */
.dsv-card { background: var(--dsv-card); border: 0; border-radius: 14px; padding: 13px 14px; box-shadow: var(--dsv-shadow); }
.dsv-judgment { background: linear-gradient(180deg, color-mix(in srgb, var(--dsv-accent) 7%, var(--dsv-card)) 0%, var(--dsv-card) 72%); }
.dsv-judgment.is-alert { box-shadow: inset 2px 0 0 var(--dsv-warn), var(--dsv-shadow); }
.dsv-judgment.is-critical { box-shadow: inset 2px 0 0 var(--dsv-err), var(--dsv-shadow); }
.dsv-judgment-done.is-ok { background: linear-gradient(180deg, color-mix(in srgb, var(--dsv-ok) 9%, var(--dsv-card)) 0%, var(--dsv-card) 76%); }
.dsv-judgment-done.is-warn { background: linear-gradient(180deg, color-mix(in srgb, var(--dsv-warn) 8%, var(--dsv-card)) 0%, var(--dsv-card) 76%); }
.dsv-judgment-done.is-critical { background: linear-gradient(180deg, color-mix(in srgb, var(--dsv-err) 8%, var(--dsv-card)) 0%, var(--dsv-card) 76%); }
.dsv-card-top { display: flex; align-items: center; gap: 6px; margin-bottom: 5px; min-height: 18px; }
.dsv-kicker { color: var(--dsv-fg2); font-size: 10.5px; letter-spacing: .055em; text-transform: uppercase; font-weight: 650; }
.dsv-badge { display: inline-flex; align-items: center; gap: 4px; font-size: 10.5px; line-height: 1.55; padding: 1px 6px; border-radius: 6px; border: 0; color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 8%, transparent); white-space: nowrap; }
.dsv-badge.is-ai { color: var(--dsv-accent); background: color-mix(in srgb, var(--dsv-accent) 10%, transparent); }
.dsv-badge.is-fact { color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 8%, transparent); }
.dsv-badge.is-error { color: var(--dsv-err-text); background: color-mix(in srgb, var(--dsv-err) 10%, transparent); }
.dsv-badge.is-warn { color: var(--dsv-warn-text); background: color-mix(in srgb, var(--dsv-warn) 11%, transparent); }
.dsv-badge.is-ok { color: var(--dsv-ok-text); background: color-mix(in srgb, var(--dsv-ok) 10%, transparent); }
.dsv-badge.is-compact { font-size: 10px; padding: 0 5px; border-radius: 5px; }
.dsv-judgment-title { font-size: 16px; line-height: 1.38; font-weight: 690; letter-spacing: -.012em; margin: 1px 0 6px; overflow-wrap: anywhere; }
.dsv-judgment-detail { color: var(--dsv-fg); opacity: .86; font-size: 12.5px; line-height: 1.65; margin: 0; white-space: pre-line; overflow-wrap: anywhere; }
.dsv-judgment-next { margin-top: 7px; font-size: 11.5px; color: var(--dsv-fg2); }
.dsv-statusrow { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 10px; color: var(--dsv-fg2); font-size: 11.5px; }
.dsv-resultrow { margin-top: 9px; }
.dsv-result-stats { display: inline-flex; flex-wrap: wrap; gap: 2px 10px; color: var(--dsv-fg2); font-size: 11.5px; font-variant-numeric: tabular-nums; }
.dsv-result-stat { white-space: nowrap; }
.dsv-status-pill { display: inline-flex; align-items: center; gap: 5px; color: var(--dsv-fg); }
.dsv-status-pill .dsv-dot { width: 6px; height: 6px; flex-basis: 6px; }
.dsv-status-pill.state-waiting_user { color: var(--dsv-err-text); font-weight: 600; }
.dsv-status-pill.state-retrying { color: var(--dsv-warn-text); font-weight: 600; }
.dsv-status-pill.state-waiting_tool .dsv-dot, .dsv-status-pill.state-waiting_background .dsv-dot { background: var(--dsv-warn); }
.dsv-status-pill.state-completed .dsv-dot { background: var(--dsv-ok); }
.dsv-status-pill.state-failed .dsv-dot, .dsv-status-pill.state-aborted .dsv-dot { background: var(--dsv-err); }
.dsv-status-pill.state-idle .dsv-dot { background: var(--dsv-idle); }
.dsv-meta-line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 6px; color: var(--dsv-fg2); font-size: 10.5px; }
.dsv-alert { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-top: 8px; padding: 7px 9px; border-radius: 9px; font-size: 11.5px; line-height: 1.55; }
.dsv-alert.sev-warn { background: color-mix(in srgb, var(--dsv-warn) 10%, transparent); color: var(--dsv-fg); }
.dsv-alert.sev-critical { background: color-mix(in srgb, var(--dsv-err) 10%, transparent); box-shadow: inset 2px 0 0 var(--dsv-err); }
.dsv-alert-msg { flex: 1 1 140px; min-width: 0; font-weight: 550; overflow-wrap: anywhere; }
.dsv-alert-more { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }

/* ---- Waypoints (turn summaries) ---- */
.dsv-section-label { display: flex; align-items: center; gap: 7px; color: var(--dsv-fg); font-size: 14px; font-weight: 660; letter-spacing: -.005em; line-height: 1.45; margin: 10px 1px 6px; }
.dsv-section-label::before { content: "◆"; color: var(--dsv-accent); font-size: 10px; }
.dsv-section-label::after { content: ""; height: 1px; flex: 1; background: var(--dsv-hairline); }
.dsv-waypoint { border-radius: 12px; border: 0; background: var(--dsv-card); overflow: hidden; box-shadow: var(--dsv-shadow); }
.dsv-waypoint-head { display: flex; width: 100%; gap: 8px; align-items: center; padding: 9px 11px; border: 0; background: transparent; text-align: left; cursor: pointer; }
.dsv-waypoint-head:hover { background: color-mix(in srgb, var(--dsv-card2) 55%, transparent); }
.dsv-waypoint-glyph { color: var(--dsv-accent); font-size: 13px; line-height: 1; }
.dsv-waypoint-title { font-weight: 650; font-size: 12px; white-space: nowrap; }
.dsv-waypoint-head .dsv-chevron { margin-inline-start:auto }
.dsv-waypoint-meta { color: var(--dsv-fg2); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; text-align: right; font-variant-numeric: tabular-nums; }
.dsv-waypoint-body { padding: 0 12px 12px; border-top: 1px solid var(--dsv-hairline); }
.dsv-six { list-style: none; padding: 0; margin: 10px 0 0; display: flex; flex-direction: column; gap: 6px; }
.dsv-six li { display: grid; grid-template-columns: 66px 1fr; gap: 8px; font-size: 11.5px; line-height: 1.62; }
.dsv-six-label { color: var(--dsv-fg2); }
.dsv-six-value { overflow-wrap: anywhere; }
.dsv-six-sub { margin-top: 3px; display: flex; flex-direction: column; gap: 2px; }
.dsv-copybtn { border: 0; background: transparent; color: var(--dsv-fg2); cursor: pointer; font-size: 10.5px; padding: 1px 5px; border-radius: 5px; white-space: nowrap; }
.dsv-copybtn:hover { color: var(--dsv-accent); background: color-mix(in srgb, var(--dsv-accent) 8%, transparent); }

/* ---- Live units / groups ---- */
.dsv-units { display: flex; flex-direction: column; gap: 5px; }
.dsv-unit { background: var(--dsv-card); border: 0; border-radius: 12px; overflow: hidden; box-shadow: var(--dsv-shadow); transition: background .2s ease, box-shadow .2s ease, opacity .2s ease; }
.dsv-unit.is-important { background: color-mix(in srgb, var(--dsv-accent) 3%, var(--dsv-card)); }
.dsv-unit.is-active { background: color-mix(in srgb, var(--dsv-accent) 5%, var(--dsv-card)); box-shadow: inset 2px 0 0 var(--dsv-accent), var(--dsv-shadow); }
.dsv-unit.is-low { background: color-mix(in srgb, var(--dsv-card) 62%, var(--dsv-bg)); box-shadow: none; }
.dsv-unit.is-branch { background: color-mix(in srgb, var(--dsv-card) 52%, var(--dsv-bg)); box-shadow: none; }
.dsv-unit.is-detour { box-shadow: inset 2px 0 0 var(--dsv-warn); }
.dsv-unit.is-ruled_out { opacity: .76; box-shadow: none; }
.dsv-unit.is-tangent { opacity: .68; box-shadow: none; }
.dsv-unit.is-dim { opacity: .32; }
.dsv-unit.is-focus { opacity: 1; box-shadow: 0 0 0 1.5px var(--dsv-accent); }
.dsv-unit-head { display: flex; align-items: flex-start; gap: 7px; width: 100%; padding: 9px 11px 8px; border: 0; background: transparent; text-align: left; cursor: pointer; }
.dsv-unit-head:hover { background: color-mix(in srgb, var(--dsv-card2) 50%, transparent); }
.dsv-chevron { width: 14px; flex: 0 0 14px; color: var(--dsv-fg2); font-size: 10px; line-height: 1.75; text-align: center; }
.dsv-unit-content { flex: 1; min-width: 0; }
.dsv-unit-toprow { display: flex; align-items: flex-start; gap: 6px; flex-wrap: wrap; }
.dsv-unit-title { font-weight: 650; font-size: 12.5px; line-height: 1.5; overflow-wrap: anywhere; flex: 1 1 auto; }
.dsv-role { display: inline-flex; align-items: center; border-radius: 6px; font-size: 10px; line-height: 1.55; padding: 1px 6px; white-space: nowrap; border: 0; color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 8%, transparent); }
.dsv-role.role-spine { color: var(--dsv-accent); background: color-mix(in srgb, var(--dsv-accent) 10%, transparent); }
.dsv-role.role-ruled_out { color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 7%, transparent); }
.dsv-role.role-support { color: var(--dsv-fg); background: color-mix(in srgb, var(--dsv-fg2) 11%, transparent); }
.dsv-role.role-detour { color: var(--dsv-warn-text); background: color-mix(in srgb, var(--dsv-warn) 12%, transparent); }
.dsv-role.role-tangent { color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 6%, transparent); }
.dsv-role.role-unclassified { color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 7%, transparent); }
.dsv-unit-summary { color: var(--dsv-fg); opacity: .9; font-size: 11.5px; line-height: 1.65; margin-top: 4px; overflow-wrap: anywhere; }
.dsv-unit-meta { color: var(--dsv-fg2); font-size: 10.5px; line-height: 1.55; margin-top: 5px; display: flex; flex-wrap: wrap; gap: 3px 8px; align-items: center; font-variant-numeric: tabular-nums; }
.dsv-tool-digest { color: var(--dsv-fg2); }
.dsv-badges { display: inline-flex; flex-wrap: wrap; gap: 3px; }
.dsv-detail { border-top: 1px solid var(--dsv-hairline); padding: 9px 11px 10px 32px; background: color-mix(in srgb, var(--dsv-bg) 26%, transparent); }
.dsv-detail p { margin: 0 0 6px; font-size: 11.5px; line-height: 1.65; color: var(--dsv-fg); overflow-wrap: anywhere; }
.dsv-lowpoints { margin: 4px 0 8px; padding-left: 16px; color: var(--dsv-fg); font-size: 11.5px; line-height: 1.68; }
.dsv-lowpoints li { margin: 3px 0; }
.dsv-reason { color: var(--dsv-fg2); font-size: 10.5px; margin: 4px 0 6px; }
.dsv-tool { display: flex; gap: 6px; align-items: flex-start; padding: 5px 0; border-top: 1px dashed var(--dsv-hairline); font-size: 11px; line-height: 1.55; }
.dsv-tool:first-of-type { border-top: 1px solid var(--dsv-hairline); }
.dsv-tool-icon { color: var(--dsv-fg2); width: 14px; flex: 0 0 14px; text-align: center; }
.dsv-tool-main { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.dsv-tool-title { color: var(--dsv-fg); font-weight: 560; }
.dsv-tool-sub { color: var(--dsv-fg2); font-size: 10.5px; margin-top: 1px; }
.dsv-tool.is-error .dsv-tool-title { color: var(--dsv-err-text); }
.dsv-detail-actions { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px; }
.dsv-detail-actions .dsv-btn { padding: 2px 7px; font-size: 10.5px; }
.dsv-judgment-actions { justify-content: flex-end; margin-top: 10px; }
.dsv-loading { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 30px 10px; color: var(--dsv-fg2); font-size: 12px; }
.dsv-spinner { width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--dsv-border2); border-top-color: var(--dsv-accent); animation: dsv-spin .9s linear infinite; }

.dsv-group { background: color-mix(in srgb, var(--dsv-card) 92%, var(--dsv-card2)); }
.dsv-group-head { padding-bottom: 8px; }
.dsv-group.is-open { background: var(--dsv-card); }
.dsv-group-count { color: var(--dsv-accent); background: color-mix(in srgb, var(--dsv-accent) 9%, transparent); }
.dsv-group-children { display: flex; flex-direction: column; gap: 6px; padding: 2px 8px 9px 26px; border-top: 1px dashed var(--dsv-hairline); }
.dsv-group-children > .dsv-unit { background: color-mix(in srgb, var(--dsv-card2) 42%, transparent); box-shadow: none; border-radius: 10px; }
.dsv-group-children > .dsv-unit.is-active { background: color-mix(in srgb, var(--dsv-accent) 5%, transparent); box-shadow: inset 2px 0 0 var(--dsv-accent); }

/* ---- Footer / settings popover ---- */
.dsv-footer-wrap { position: relative; flex: 0 0 auto; }
.dsv-footer { flex: 0 0 auto; border-top: 1px solid color-mix(in srgb, var(--dsv-border) 48%, transparent); background: var(--dsv-bg); padding: 7px 11px 9px; display: flex; flex-direction: column; gap: 3px; }
.dsv-footer-row { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.dsv-footer-primary { gap: 3px; }
.dsv-footer-secondary .dsv-btn { font-size: 11px; padding-top: 1px; padding-bottom: 1px; }
.dsv-footer-label { color: var(--dsv-fg2); font-size: 10.5px; margin-right: 1px; }
.dsv-back-bottom { color: var(--dsv-fg2); }
.dsv-select { border: 1px solid transparent; border-radius: 7px; background: color-mix(in srgb, var(--dsv-card2) 68%, transparent); color: var(--dsv-fg); font: inherit; font-size: 11px; padding: 2px 5px; line-height: 1.5; max-width: 100%; }
.dsv-select:hover { background: var(--dsv-card2); }
.dsv-popover { position: absolute; left: 10px; right: 10px; bottom: calc(100% + 6px); z-index: 35; background: var(--dsv-card); border: 1px solid color-mix(in srgb, var(--dsv-border) 52%, transparent); border-radius: 14px; box-shadow: 0 16px 42px color-mix(in srgb, var(--dsv-fg) 16%, transparent); padding: 12px 13px; max-height: min(70vh, 300px); overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
.dsv-popover:focus { outline: none; }
.dsv-popover :is(input,select,button,textarea):focus-visible {outline:2px solid var(--dsv-accent);outline-offset:2px;}
.dsv-popover :is(input:not([type=checkbox]),select,textarea){color:var(--dsv-fg);background-color:var(--dsv-bg);}
.dsv-popover:focus-visible { outline: 2px solid var(--dsv-accent); outline-offset: 2px; }
.dsv-pop-title { font-weight: 660; font-size: 13px; margin-bottom: 6px; }
.dsv-pop-section { border-top: 1px solid var(--dsv-hairline); margin-top: 9px; padding-top: 9px; }
.dsv-pop-line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 11.5px; line-height: 1.6; }
.dsv-pop-muted { color: var(--dsv-fg2); font-size: 11.5px; line-height: 1.6; overflow-wrap: anywhere; }
.dsv-radio { display: inline-flex; gap: 4px; flex-wrap: wrap; }
.dsv-radio button { border: 0; border-radius: 6px; background: color-mix(in srgb, var(--dsv-card2) 68%, transparent); padding: 3px 8px; font-size: 11.5px; cursor: pointer; color: var(--dsv-fg2); }
.dsv-radio button.is-on { color: var(--dsv-accent); background: color-mix(in srgb, var(--dsv-accent) 11%, var(--dsv-card)); font-weight: 600; }
.dsv-toast { position: absolute; left: 50%; bottom: 68px; transform: translateX(-50%); background: var(--dsv-overlay); border: 1px solid color-mix(in srgb, var(--dsv-border) 50%, transparent); box-shadow: 0 8px 26px color-mix(in srgb, var(--dsv-fg) 14%, transparent); padding: 4px 11px; border-radius: 999px; font-size: 11px; color: var(--dsv-fg); z-index: 25; white-space: nowrap; pointer-events: none; }

/* ---- Evidence drawer / sheet ---- */
.dsv-evidence-root { position: fixed; inset: 0; z-index: 100010; }
.dsv-evidence-backdrop { position: absolute; inset: 0; background: color-mix(in srgb, var(--dsv-bg) 48%, transparent); backdrop-filter: blur(2px); }
.dsv-evidence { position: absolute; top: 0; right: 0; bottom: 0; width: min(480px, 94vw); display: flex; flex-direction: column; background: var(--dsv-bg); border-left: 1px solid color-mix(in srgb, var(--dsv-border) 42%, transparent); box-shadow: -16px 0 48px color-mix(in srgb, var(--dsv-fg) 14%, transparent); animation: dsv-slide-in .2s ease-out; }
.dsv-evidence.is-sheet { top: auto; left: 50%; right: auto; bottom: 0; width: min(900px, calc(100% - 28px)); height: min(58vh, 560px); transform: translateX(-50%); border: 1px solid color-mix(in srgb, var(--dsv-border) 52%, transparent); border-radius: 16px 16px 0 0; border-bottom: 0; animation: dsv-sheet-up .2s ease-out; }
.dsv-evidence-head { display: flex; align-items: flex-start; gap: 8px; padding: 13px 15px 11px; border-bottom: 1px solid var(--dsv-hairline); }
.dsv-evidence-head .dsv-title { font-size: 13.5px; font-weight: 660; line-height: 1.45; overflow-wrap: anywhere; flex: 1; }
.dsv-evidence-body { flex: 1; overflow: auto; padding: 11px 15px 18px; min-height: 0; }
.dsv-evidence-section { margin-top: 13px; }
.dsv-evidence-section:first-child { margin-top: 0; }
.dsv-evidence-label { font-size: 10.5px; color: var(--dsv-fg2); text-transform: uppercase; letter-spacing: .045em; font-weight: 620; margin-bottom: 5px; display: flex; gap: 6px; align-items: center; }
.dsv-pre { margin: 0; padding: 10px 11px; background: var(--dsv-card); border: 0; border-radius: 9px; white-space: pre-wrap; overflow-wrap: anywhere; font: 11px/1.65 ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace; color: var(--dsv-fg); max-height: 300px; overflow: auto; }
.dsv-note { color: var(--dsv-fg2); font-size: 10.5px; margin-top: 4px; line-height: 1.55; }
.dsv-history-item { display: grid; grid-template-columns: 1fr; gap: 2px; padding: 6px 0; border-top: 1px dashed var(--dsv-hairline); font-size: 11px; line-height: 1.6; }
.dsv-history-item:first-child { border-top: 0; }

/* ---- Fishbone narrow rail ---- */
.dsv-fishbone-tab { display: flex; flex-direction: column; }
.dsv-fish-filter { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 8px; }
.dsv-filter-chip { border: 0; border-radius: 999px; background: transparent; color: var(--dsv-fg2); padding: 3px 9px; cursor: pointer; font-size: 10.5px; line-height: 1.5; transition: background .15s ease, color .15s ease; }
.dsv-filter-chip:hover { color: var(--dsv-fg); background: color-mix(in srgb, var(--dsv-card2) 68%, transparent); }
.dsv-filter-chip.is-active { color: var(--dsv-accent); background: color-mix(in srgb, var(--dsv-accent) 11%, transparent); font-weight: 620; }
.dsv-fish-note { color: var(--dsv-fg2); font-size: 10.5px; line-height: 1.55; margin: 0 1px 8px; }
.dsv-fish { display: flex; flex-direction: column; gap: 0; }
.dsv-fish-row { display: grid; grid-template-columns: 22px minmax(0, 1fr); gap: 3px; position: relative; align-items: stretch; }
.dsv-fish-rail { display: flex; flex-direction: column; align-items: center; color: var(--dsv-fg2); font-size: 11px; line-height: 1.5; padding-top: 8px; position: relative; }
.dsv-fish-rail::after { content: ""; width: 1px; flex: 1; min-height: 8px; background: color-mix(in srgb, var(--dsv-fg2) 20%, transparent); margin: 3px 0; }
.dsv-fish-row:last-child .dsv-fish-rail::after { display: none; }
.dsv-fish-row.is-trunk-row > .dsv-fish-rail { color: var(--dsv-accent); font-size: 12px; padding-top: 9px; }
.dsv-fish-row.is-trunk-row > .dsv-fish-rail::after { width: 2px; background: color-mix(in srgb, var(--dsv-accent) 34%, var(--dsv-border2)); margin: 3px 0; border-radius: 2px; }
.dsv-fish-row.is-trunk-row.role-waypoint > .dsv-fish-rail { color: var(--dsv-accent); }
.dsv-fish-row.is-trunk-row.role-topic_reset > .dsv-fish-rail { color: var(--dsv-accent); }
.dsv-fish-row.is-trunk-row.role-goal > .dsv-fish-rail { color: var(--dsv-ok-text); }
.dsv-fish-row.is-topic-break > .dsv-fish-rail::after { display: none; }
.dsv-fish-row.is-branch-row > .dsv-fish-rail { padding-top: 10px; font-size: 10px; color: var(--dsv-fg2); }
.dsv-fish-row.is-branch-row > .dsv-fish-rail::after { width: 1px; background: color-mix(in srgb, var(--dsv-fg2) 20%, transparent); }
.dsv-fish-row.is-branch-row.role-detour > .dsv-fish-rail { color: var(--dsv-warn-text); }
.dsv-fish-row.is-branch-row.role-ruled_out > .dsv-fish-rail { color: var(--dsv-fg2); }
.dsv-fish-row.is-branch-row.role-tangent > .dsv-fish-rail { color: var(--dsv-fg2); }
.dsv-fish-break { display: flex; align-items: center; gap: 8px; margin: 11px 0 10px 22px; padding: 1px 0; }
.dsv-fish-break-rule { flex: 1; height: 0; border-top: 1px dashed color-mix(in srgb, var(--dsv-fg2) 34%, transparent); }
.dsv-fish-break-label { color: var(--dsv-fg2); font-size: 10px; letter-spacing: .06em; padding: 1px 8px; border-radius: 999px; background: color-mix(in srgb, var(--dsv-fg2) 7%, transparent); white-space: nowrap; }
.dsv-fish-node-wrap { display: flex; flex-direction: column; align-items: stretch; gap: 2px; min-width: 0; }
.dsv-fish-node { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; width: 100%; text-align: left; padding: 8px 10px; margin-bottom: 5px; border: 0; border-radius: 10px; background: transparent; cursor: pointer; transition: opacity .2s ease, background .2s ease, box-shadow .2s ease; position: relative; }
.dsv-fish-node.is-trunk { background: var(--dsv-card); box-shadow: var(--dsv-shadow); }
.dsv-fish-node.is-trunk:hover { background: color-mix(in srgb, var(--dsv-card2) 48%, var(--dsv-card)); }
.dsv-fish-node.is-branch { padding: 6px 9px 6px 12px; margin-bottom: 3px; border-radius: 8px; }
.dsv-fish-node.is-branch:hover { background: color-mix(in srgb, var(--dsv-card2) 42%, transparent); }
.dsv-fish-node.is-branch::before { content: ""; position: absolute; left: 2px; top: 7px; bottom: 7px; width: 2px; border-radius: 2px; background: color-mix(in srgb, var(--dsv-fg2) 38%, transparent); opacity: .75; }
.dsv-fish-node.is-branch.role-support::before { background: color-mix(in srgb, var(--dsv-fg2) 68%, transparent); opacity: 1; }
.dsv-fish-node.is-branch.role-ruled_out::before { background: color-mix(in srgb, var(--dsv-fg2) 30%, transparent); opacity: 1; }
.dsv-fish-node.is-branch.role-detour::before { background: repeating-linear-gradient(to bottom, var(--dsv-warn) 0 4px, transparent 4px 8px); opacity: .95; }
.dsv-fish-node.is-branch.role-tangent::before { background: repeating-linear-gradient(to bottom, color-mix(in srgb, var(--dsv-fg2) 42%, transparent) 0 3px, transparent 3px 8px); opacity: 1; }
.dsv-fish-node.is-dim { opacity: .3; }
.dsv-fish-node.is-selected { background: color-mix(in srgb, var(--dsv-accent) 6%, var(--dsv-card)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dsv-accent) 48%, transparent), 0 0 0 3px color-mix(in srgb, var(--dsv-accent) 10%, transparent); opacity: 1; }
.dsv-fish-node.is-branch.is-selected { background: color-mix(in srgb, var(--dsv-accent) 6%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dsv-accent) 40%, transparent); }
.dsv-fish-node.role-goal.is-trunk { background: color-mix(in srgb, var(--dsv-ok) 5%, var(--dsv-card)); }
.dsv-fish-node.role-waypoint.is-trunk { background: linear-gradient(180deg, color-mix(in srgb, var(--dsv-accent) 7%, var(--dsv-card)) 0%, var(--dsv-card) 80%); }
.dsv-fish-node.role-topic_reset.is-trunk { background: linear-gradient(180deg, color-mix(in srgb, var(--dsv-accent) 6%, var(--dsv-card)) 0%, var(--dsv-card) 80%); }
.dsv-fish-node.role-tangent .dsv-fish-node-title { color: var(--dsv-fg2); }
.dsv-fish-node.role-detour .dsv-fish-flag { color: var(--dsv-warn-text); background: color-mix(in srgb, var(--dsv-warn) 11%, transparent); }
.dsv-fish-node.is-record-only:not(.is-selected):not(:hover) { background:transparent; box-shadow:none; padding-block:5px; }
.dsv-fish-node.is-record-only .dsv-fish-node-title {font-size:11.5px;}
.dsv-fish-node.is-record-only .dsv-fish-node-meta {font-size:11px;}
[data-story-stage]:has(>details[open]) > .dsv-phase-jump [data-story-reading] {display:block!important;overflow:visible!important;-webkit-line-clamp:unset!important;}
.dsv-fish-node-row { display: flex; flex-wrap: wrap; gap: 3px 7px; align-items: center; width: 100%; }
.dsv-fish-node-title { font-weight: 640; font-size: 12px; line-height: 1.5; flex: 1 1 auto; overflow-wrap: anywhere; }
.dsv-fish-node.is-branch .dsv-fish-node-title { font-weight: 580; font-size: 11.5px; }
.dsv-fish-node-meta { color: color-mix(in srgb, var(--dsv-fg) 22%, var(--dsv-fg2)); font-size: 10.5px; line-height: 1.55; overflow-wrap: anywhere; }
.dsv-fish-node-sub { color: var(--dsv-fg); opacity: .84; }
.dsv-fish-node-time { opacity: .86; }
.dsv-fish-flag { display: inline-flex; align-items: center; font-size: 10px; line-height: 1.55; padding: 0 5px; border-radius: 5px; white-space: nowrap; color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 8%, transparent); }
.dsv-fish-flag.is-support { color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 9%, transparent); }
.dsv-fish-flag.is-ruled_out { color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 7%, transparent); }
.dsv-fish-flag.is-detour { color: var(--dsv-warn-text); background: color-mix(in srgb, var(--dsv-warn) 11%, transparent); }
.dsv-fish-flag.is-tangent { color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 6%, transparent); }
.dsv-fish-bullets { display: flex; flex-direction: column; gap: 2px; margin-top: 3px; width: 100%; }
.dsv-fish-bullet { position: relative; padding-left: 9px; font-size: 10.5px; line-height: 1.55; color: var(--dsv-fg); overflow-wrap: anywhere; }
.dsv-fish-bullet::before { content: "·"; position: absolute; left: 1px; color: var(--dsv-fg2); }
.dsv-fish-facts { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 3px; }
.dsv-fish-fact { font-size: 10px; color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 7%, transparent); border-radius: 5px; padding: 1px 5px; white-space: nowrap; }
.dsv-fish-tools { display: flex; flex-direction: column; gap: 3px; margin-top: 4px; width: 100%; }
.dsv-fish-tool { display: flex; flex-wrap: wrap; gap: 1px 6px; padding: 3px 6px; border-radius: 6px; background: color-mix(in srgb, var(--dsv-bg) 38%, transparent); font-size: 10.5px; line-height: 1.5; }
.dsv-fish-tool-label { color: var(--dsv-fg); }
.dsv-fish-tool-detail, .dsv-fish-tool-result { color: color-mix(in srgb, var(--dsv-fg) 30%, var(--dsv-fg2)); overflow-wrap: anywhere; }
.dsv-fish-tool.is-error .dsv-fish-tool-label { color: var(--dsv-err-text); }
.dsv-fish-reason { font-size: 10px; line-height: 1.5; color: color-mix(in srgb, var(--dsv-fg) 28%, var(--dsv-fg2)); margin-top: 3px; }
.dsv-fish-branches { margin: 0 0 5px 24px; padding-left: 10px; border-left: 1px dashed color-mix(in srgb, var(--dsv-fg2) 24%, transparent); display: flex; flex-direction: column; gap: 2px; }
.dsv-fish-foldbtn { align-self: flex-start; border: 0; background: transparent; color: var(--dsv-accent); font-size: 10px; line-height: 1.6; padding: 1px 7px; margin: -1px 0 4px 1px; border-radius: 6px; cursor: pointer; }
.dsv-fish-foldbtn:hover { background: color-mix(in srgb, var(--dsv-accent) 9%, transparent); }
.dsv-fish-inspector { margin-top: 9px; padding: 11px 12px; }
.dsv-fish-inspector-points { display: flex; flex-direction: column; gap: 2px; margin-top: 6px; }
.dsv-fish-inspector-point { font-size: 11px; line-height: 1.6; color: var(--dsv-fg); overflow-wrap: anywhere; }
.dsv-legend { display: flex; flex-wrap: wrap; gap: 4px 10px; color: var(--dsv-fg2); font-size: 10px; line-height: 1.6; margin-top: 10px; }

/* ---- Panorama overlay ---- */
.dsv-overlay-root { position: fixed; inset: 0; z-index: 100000; display: flex; align-items: stretch; justify-content: center; background: color-mix(in srgb, var(--dsv-bg) 62%, transparent); backdrop-filter: blur(4px); padding: 22px; animation: dsv-fade-in .16s ease-out; }
.dsv-overlay-dialog { flex: 1; max-width: 1520px; min-width: 0; display: flex; flex-direction: column; background: var(--dsv-bg); border: 1px solid color-mix(in srgb, var(--dsv-border) 56%, transparent); border-radius: 18px; box-shadow: 0 24px 80px color-mix(in srgb, var(--dsv-fg) 22%, transparent); overflow: hidden; }
.dsv-overlay-head { display: flex; align-items: center; gap: 8px; padding: 12px 18px; border-bottom: 1px solid color-mix(in srgb, var(--dsv-border) 42%, transparent); flex: 0 0 auto; }
.dsv-overlay-title { font-size: 14px; font-weight: 690; letter-spacing: -.012em; }
.dsv-overlay-sub { color: var(--dsv-fg2); font-size: 11px; margin-left: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 42%; }
.dsv-overlay-controls { display: flex; align-items: center; gap: 10px; padding: 8px 18px; border-bottom: 1px solid color-mix(in srgb, var(--dsv-border) 38%, transparent); flex-wrap: wrap; flex: 0 0 auto; }
.dsv-zoom { display: inline-flex; align-items: center; gap: 2px; margin-left: auto; }
.dsv-zoom-read { min-width: 46px; text-align: center; font-size: 11px; color: var(--dsv-fg2); font-variant-numeric: tabular-nums; }
.dsv-overlay-viewport { flex: 1 1 auto; min-height: 0; position: relative; overflow: hidden; background: var(--dsv-bg); background-image: radial-gradient(color-mix(in srgb, var(--dsv-fg2) 15%, transparent) 0.75px, transparent 0.75px); background-size: 20px 20px; cursor: grab; touch-action: none; user-select: none; }
.dsv-overlay-viewport.is-dragging { cursor: grabbing; }
.dsv-world { position: absolute; left: 0; top: 0; transform-origin: 0 0; will-change: transform; }
.dsv-world-svg { position: absolute; left: 0; top: 0; overflow: visible; pointer-events: none; }
.dsv-wire { fill: none; stroke: color-mix(in srgb, var(--dsv-fg2) 36%, transparent); stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.dsv-wire.is-trunk { stroke: var(--dsv-accent); stroke-width: 4.6; }
.dsv-wire.is-trunk.is-hot { stroke-width: 5.4; }
.dsv-wire.is-break, .dsv-wire.is-topic-break { stroke: color-mix(in srgb, var(--dsv-fg2) 52%, transparent); stroke-width: 1.8; stroke-dasharray: 4 6; }
.dsv-wire.is-branch { stroke: color-mix(in srgb, var(--dsv-fg2) 54%, transparent); stroke-width: 1.45; }
.dsv-wire.is-branch.role-support { stroke: color-mix(in srgb, var(--dsv-fg2) 82%, transparent); stroke-width: 1.8; }
.dsv-wire.is-branch.role-ruled_out { stroke: color-mix(in srgb, var(--dsv-fg2) 38%, transparent); }
.dsv-wire.is-branch.role-detour { stroke: var(--dsv-warn); stroke-dasharray: 5 5; stroke-width: 1.7; }
.dsv-wire.is-branch.role-tangent { stroke: color-mix(in srgb, var(--dsv-fg2) 34%, transparent); stroke-dasharray: 2 6; }
.dsv-wire.is-branch.is-hot { stroke-width: 3; }
.dsv-wire.is-dim { opacity: .14; }
.dsv-wire.is-hot { stroke-width: 3.2; }

.dsv-topic-break-marker { display: inline-flex; flex-direction: column; align-items: center; gap: 2px; }
.dsv-topic-break-rule { display: block; width: 30px; height: 0; border-top: 2px dashed color-mix(in srgb, var(--dsv-warn) 55%, var(--dsv-fg2)); }
.dsv-topic-break-text { color: var(--dsv-fg2); font-size: 10px; line-height: 1.5; padding: 1px 7px; border-radius: 999px; background: var(--dsv-bg); border: 1px solid color-mix(in srgb, var(--dsv-border) 55%, transparent); white-space: nowrap; }

.dsv-node { position: absolute; display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border: 0; border-radius: 11px; background: var(--dsv-card); color: var(--dsv-fg); text-align: left; cursor: pointer; box-shadow: var(--dsv-shadow); transition: background .18s ease, box-shadow .18s ease, opacity .18s ease; overflow: hidden; }
.dsv-node:hover { background: color-mix(in srgb, var(--dsv-card2) 44%, var(--dsv-card)); }
.dsv-node.is-dim { opacity: .28; }
.dsv-node.is-selected { box-shadow: 0 0 0 1.5px var(--dsv-accent), 0 0 0 4px color-mix(in srgb, var(--dsv-accent) 16%, transparent); opacity: 1; z-index: 2; }
.dsv-node-head { display: flex; align-items: center; gap: 5px; min-height: 14px; }
.dsv-node-shape { color: var(--dsv-fg2); font-size: 10px; line-height: 1.25; }
.dsv-node.is-trunk-node .dsv-node-shape { color: var(--dsv-accent); }
.dsv-node-title { font-weight: 640; font-size: 12px; line-height: 1.4; overflow-wrap: anywhere; }
.dsv-node-meta { color: color-mix(in srgb, var(--dsv-fg) 22%, var(--dsv-fg2)); font-size: 10px; line-height: 1.45; overflow-wrap: anywhere; }
.dsv-node-time { opacity: .88; }
.dsv-node.is-branch { background: color-mix(in srgb, var(--dsv-card) 62%, var(--dsv-bg)); padding: 7px 9px; border-radius: 10px; box-shadow: none; }
.dsv-node.is-branch:hover { background: color-mix(in srgb, var(--dsv-card2) 52%, var(--dsv-card)); }
.dsv-node.is-branch.role-detour { background: color-mix(in srgb, var(--dsv-warn) 7%, var(--dsv-card)); }
.dsv-node.is-branch.role-ruled_out { background: color-mix(in srgb, var(--dsv-fg2) 4%, var(--dsv-card)); }
.dsv-node.is-branch.role-tangent { background: color-mix(in srgb, var(--dsv-card) 44%, transparent); color: var(--dsv-fg2); }
.dsv-node.is-branch.role-support { background: color-mix(in srgb, var(--dsv-card) 80%, var(--dsv-bg)); }
.dsv-node.is-branch .dsv-node-title { font-size: 11.5px; font-weight: 600; }
.dsv-node.role-start { padding: 8px 0; text-align: center; align-items: center; border-radius: 999px; background: var(--dsv-bg); box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--dsv-accent) 58%, transparent); }
.dsv-node.role-start .dsv-node-title { font-size: 11px; color: var(--dsv-accent); }
.dsv-node.role-goal { background: color-mix(in srgb, var(--dsv-ok) 6%, var(--dsv-card)); }
.dsv-node.role-goal[data-status="completed"] { background: color-mix(in srgb, var(--dsv-ok) 9%, var(--dsv-card)); }
.dsv-node.role-goal[data-status="aborted"], .dsv-node.role-goal[data-status="failed"] { background: color-mix(in srgb, var(--dsv-err) 7%, var(--dsv-card)); }
.dsv-node-bullets { display: flex; flex-direction: column; gap: 1px; margin-top: 2px; }
.dsv-node-bullet { position: relative; padding-left: 8px; font-size: 10px; line-height: 1.45; color: var(--dsv-fg); overflow-wrap: anywhere; }
.dsv-node-bullet::before { content: "·"; position: absolute; left: 0; color: var(--dsv-fg2); }
.dsv-node-facts { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 3px; }
.dsv-node-fact { font-size: 9.5px; line-height: 1.5; color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 7%, transparent); border-radius: 5px; padding: 0 4px; white-space: nowrap; }
.dsv-node-tools { display: flex; flex-direction: column; gap: 2px; margin-top: 3px; }
.dsv-node-tool { display: flex; flex-wrap: wrap; gap: 1px 5px; font-size: 9.5px; line-height: 1.45; padding: 2px 4px; border-radius: 5px; background: color-mix(in srgb, var(--dsv-bg) 36%, transparent); }
.dsv-node-tool-label { color: var(--dsv-fg); }
.dsv-node-tool-detail, .dsv-node-tool-result { color: color-mix(in srgb, var(--dsv-fg) 30%, var(--dsv-fg2)); overflow-wrap: anywhere; }
.dsv-node-tool.is-error .dsv-node-tool-label { color: var(--dsv-err-text); }
.dsv-node-reason { font-size: 9.5px; line-height: 1.45; color: color-mix(in srgb, var(--dsv-fg) 28%, var(--dsv-fg2)); margin-top: 2px; }
.dsv-node-badges { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 2px; }
.dsv-node-badges .dsv-badge { font-size: 9px; padding: 0 4px; }
.dsv-node .dsv-fish-flag { font-size: 9.5px; padding: 0 4px; }

/* Trunk anchor nodes: diamond waypoint + double-ring topic reset. */
.dsv-node.dsv-anchor-node { background: transparent; border: 0; box-shadow: none; padding: 0; overflow: visible; border-radius: 0; align-items: stretch; }
.dsv-node.dsv-anchor-node:hover { background: transparent; }
.dsv-anchor-diamond { background: var(--dsv-accent); border-radius: 6px; box-shadow: 0 0 0 4px color-mix(in srgb, var(--dsv-accent) 16%, transparent), 0 4px 10px color-mix(in srgb, var(--dsv-accent) 20%, transparent); }
.dsv-anchor-diamond-core { position: absolute; inset: 7px; border-radius: 2px; background: var(--dsv-bg); opacity: .9; }
.dsv-node.is-waypoint.is-selected .dsv-anchor-diamond { box-shadow: 0 0 0 5px color-mix(in srgb, var(--dsv-accent) 22%, transparent), 0 0 0 8px color-mix(in srgb, var(--dsv-accent) 10%, transparent); }
.dsv-anchor-ring { color: var(--dsv-accent); overflow: visible; }
.dsv-anchor-ring .dsv-ring-outer { stroke-width: 2.2; }
.dsv-anchor-ring .dsv-ring-inner { stroke-width: 1.6; opacity: .85; }
.dsv-node.is-topic-reset.is-selected .dsv-anchor-ring { filter: drop-shadow(0 0 5px color-mix(in srgb, var(--dsv-accent) 40%, transparent)); }
.dsv-anchor-card { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border-radius: 11px; background: var(--dsv-card); text-align: left; box-shadow: var(--dsv-shadow); transition: box-shadow .18s ease, background .18s ease; }
.dsv-node.is-waypoint .dsv-anchor-card { background: linear-gradient(180deg, color-mix(in srgb, var(--dsv-accent) 8%, var(--dsv-card)) 0%, var(--dsv-card) 82%); }
.dsv-node.is-topic-reset .dsv-anchor-card { background: linear-gradient(180deg, color-mix(in srgb, var(--dsv-accent) 6%, var(--dsv-card)) 0%, var(--dsv-card) 82%); }
.dsv-node.is-selected .dsv-anchor-card { box-shadow: 0 0 0 1.5px var(--dsv-accent), 0 0 0 4px color-mix(in srgb, var(--dsv-accent) 14%, transparent); }
/* Dimming belongs only to the node; never multiply by a second descendant opacity. */
.dsv-node.is-dim .dsv-anchor-card { opacity: 1; }
.dsv-node.is-dim .dsv-anchor-diamond, .dsv-node.is-dim .dsv-anchor-ring { opacity: 1; }

.dsv-detail-card { background: var(--dsv-card); border: 1px solid color-mix(in srgb, var(--dsv-border) 48%, transparent); border-radius: 14px; padding: 12px 13px; backdrop-filter: blur(10px); max-height: 46vh; overflow: auto; }
.dsv-detail-sub { color: var(--dsv-fg2); font-size: 11.5px; line-height: 1.55; margin-top: 3px; }
.dsv-detail-bullets { display: flex; flex-direction: column; gap: 2px; margin-top: 5px; }
.dsv-detail-bullet { font-size: 11px; line-height: 1.55; color: var(--dsv-fg); overflow-wrap: anywhere; }
.dsv-detail-card .dsv-card-top { margin-bottom: 7px; }

.dsv-overlay-legend { display: flex; align-items: center; gap: 4px 12px; flex-wrap: wrap; padding: 8px 18px; border-top: 1px solid color-mix(in srgb, var(--dsv-border) 42%, transparent); color: var(--dsv-fg2); font-size: 10.5px; flex: 0 0 auto; background: var(--dsv-bg); }
.dsv-no-select { user-select: none; -webkit-user-select: none; }

/* ============================================================
   Second rework: measured desktop fixes (facts, levels, layout)
   ============================================================ */

/* Typography hierarchy: current result > turn > group > step > auxiliary. */
.dsv-waypoint-title { font-size: 13.5px; font-weight: 660; }
.dsv-unit-title { font-size: 13px; font-weight: 610; line-height: 1.45; }
.dsv-group > .dsv-group-head .dsv-unit-title { font-size: 13.5px; font-weight: 650; }
.dsv-unit-summary { font-size: 12.5px; line-height: 1.62; }
.dsv-unit-meta { font-size: 12px; line-height: 1.55; }
.dsv-role { font-size: 11px; }
.dsv-six li { font-size: 12px; line-height: 1.62; }
.dsv-fish-note, .dsv-fish-count { font-size: 11px; line-height: 1.55; }
.dsv-judgment-title, .dsv-statusrow, .dsv-result-stats, .dsv-waypoint-numbers, .dsv-capsule { font-variant-numeric: tabular-nums; }
.dsv-jumpwrap { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; max-width: 100%; }
.dsv-jumpwrap .dsv-btn.is-jump-failed { color: var(--dsv-warn-text); background: color-mix(in srgb, var(--dsv-warn) 10%, transparent); }
.dsv-jumpfail { color: var(--dsv-warn-text); font-size: 11px; line-height: 1.45; }
.dsv-jumpdebug { color: var(--dsv-fg2); font-size: 10px; margin-left: 3px; }
.dsv-compact-status { position: sticky; top: 0; z-index: 30; display: flex; align-items: center; gap: 7px; margin: 0 0 6px; padding: 6px 10px; border-radius: 10px; background: var(--dsv-card); box-shadow: 0 0 0 1px color-mix(in srgb, var(--dsv-fg) 10%, transparent), 0 6px 18px color-mix(in srgb, var(--dsv-fg) 12%, transparent); font-size: 12px; line-height: 1.45; color: var(--dsv-fg); }
.dsv-compact-headline { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.dsv-compact-time { flex: 0 0 auto; color: var(--dsv-fg2); font-size: 11.5px; font-variant-numeric: tabular-nums; }
.dsv-compact-stale { flex: 0 0 auto; color: var(--dsv-warn-text); font-size: 11px; }
@keyframes dsv-row-in { from { opacity: .25; } to { opacity: 1; } }
.dsv-steprow { animation: dsv-row-in .12s ease-out both; }
.dsv-keystep { animation: dsv-row-in .12s ease-out both; }
.dsv-legend { display: flex; flex-wrap: wrap; gap: 4px 10px; padding: 9px 2px 2px; color: var(--dsv-fg2); font-size: 10.5px; line-height: 1.5; }
.dsv-legend > span { white-space: nowrap; }

/* Completed Live result card + four-level turn preview. */
.dsv-result-stat { display: inline-flex; align-items: baseline; gap: 4px; padding: 1px 0; }
.dsv-result-stat-value { color: var(--dsv-fg); font-weight: 650; font-size: 12.5px; font-variant-numeric: tabular-nums; }
.dsv-result-stat-hint { color: var(--dsv-fg2); font-size: 10px; }
.dsv-result-stat.is-ai-fail { color: var(--dsv-fg2); }
.dsv-result-stat.is-ai-fail .dsv-result-stat-value { color: var(--dsv-warn-text); font-weight: 600; }
.dsv-ai-failures { color: var(--dsv-fg2); font-size: 11px; line-height: 1.55; }
.dsv-result-issues { margin-top: 9px; padding: 8px 10px; border-radius: 10px; background: color-mix(in srgb, var(--dsv-warn) 8%, transparent); }
.dsv-result-issues-label { font-size: 10.5px; font-weight: 650; color: var(--dsv-warn-text); letter-spacing: .02em; margin-bottom: 3px; }
.dsv-result-issue-list { margin: 0; padding-left: 16px; font-size: 12px; line-height: 1.62; color: var(--dsv-fg); }
.dsv-result-issue { overflow-wrap: anywhere; }
.dsv-editnotice { display: flex; flex-direction: column; gap: 2px; padding: 6px 9px; border-radius: 8px; background: color-mix(in srgb, var(--dsv-warn) 10%, transparent); color: var(--dsv-fg); font-size: 11.5px; line-height: 1.55; }
.dsv-editnotice-item { display: block; overflow-wrap: anywhere; }
.dsv-editnotice-item.is-failed { color: var(--dsv-fg); }
.dsv-editnotice-item.is-failed::before { content: "× "; color: var(--dsv-err-text); font-weight: 700; }
.dsv-editnotice-item.is-unconfirmed::before { content: "? "; color: var(--dsv-warn-text); font-weight: 700; }
.dsv-waypoint { margin-top: 7px; }
.dsv-waypoint-head { padding: 10px 11px 7px; }
.dsv-waypoint-preview { padding: 0 11px 10px 32px; display: flex; flex-direction: column; gap: 6px; }
.dsv-waypoint-conclusion-row { display: flex; align-items: flex-start; gap: 6px; }
.dsv-waypoint-conclusion { margin: 0; flex: 1; min-width: 0; font-size: 12.5px; line-height: 1.62; font-weight: 550; color: var(--dsv-fg); overflow-wrap: anywhere; }
.dsv-waypoint-conclusion-row .dsv-badge { flex: 0 0 auto; margin-top: 2px; }
.dsv-waypoint-issues { padding: 6px 8px; border-radius: 8px; background: color-mix(in srgb, var(--dsv-warn) 7%, transparent); }
.dsv-waypoint-sublabel { color: var(--dsv-fg2); font-size: 10.5px; font-weight: 640; letter-spacing: .02em; margin-bottom: 2px; }
.dsv-waypoint-issue-list { margin: 0; padding-left: 16px; font-size: 11.5px; line-height: 1.6; color: var(--dsv-fg); }
.dsv-waypoint-issue-list li { overflow-wrap: anywhere; margin: 1px 0; }
.dsv-waypoint-high { display: flex; flex-direction: column; gap: 6px; }
.dsv-waypoint-decisions, .dsv-waypoint-result { font-size: 11.5px; line-height: 1.6; }
.dsv-waypoint-decision-list { margin: 0; padding-left: 16px; color: var(--dsv-fg); }
.dsv-waypoint-decision-list li { margin: 1px 0; overflow-wrap: anywhere; }
.dsv-waypoint-result-text { color: var(--dsv-fg); overflow-wrap: anywhere; }
.dsv-waypoint-numbers { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 11px; color: var(--dsv-fg2); font-variant-numeric: tabular-nums; }
.dsv-waypoint-number { display: inline-flex; align-items: baseline; gap: 3px; white-space: nowrap; }
.dsv-waypoint-number-label { color: var(--dsv-fg2); font-size: 10px; }
.dsv-waypoint-number-value { color: var(--dsv-fg); font-weight: 620; font-size: 11.5px; }
.dsv-waypoint-number.is-toolErrors .dsv-waypoint-number-value { color: var(--dsv-warn-text); }
.dsv-waypoint-number.is-files .dsv-waypoint-number-value { color: var(--dsv-fg); }
.dsv-waypoint-keysteps { display: flex; flex-direction: column; gap: 3px; }
.dsv-keysteps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.dsv-keystep { display: flex; flex-direction: column; gap: 2px; padding: 4px 7px; border-radius: 7px; background: color-mix(in srgb, var(--dsv-card2) 46%, transparent); font-size: 11.5px; line-height: 1.55; }
.dsv-keystep.is-error { background: color-mix(in srgb, var(--dsv-err) 6%, transparent); }
.dsv-keystep-main { display: flex; align-items: baseline; gap: 5px; flex-wrap: wrap; }
.dsv-keystep-state, .dsv-steprow-state { font-size: 10px; font-weight: 620; color: var(--dsv-fg2); flex: 0 0 auto; }
.dsv-keystep-state.is-completed, .dsv-steprow-state.is-completed { color: var(--dsv-ok-text); }
.dsv-keystep-state.is-failed, .dsv-keystep-state.is-aborted, .dsv-steprow-state.is-failed, .dsv-steprow-state.is-aborted { color: var(--dsv-err-text); }
.dsv-keystep-state.is-active, .dsv-keystep-state.is-waiting_user, .dsv-steprow-state.is-active, .dsv-steprow-state.is-waiting_user { color: var(--dsv-warn-text); font-weight: 700; }
.dsv-keystep-title { color: var(--dsv-fg); overflow-wrap: anywhere; }
.dsv-keystep-meta { display: flex; flex-wrap: wrap; gap: 2px 6px; align-items: center; color: var(--dsv-fg2); font-size: 10.5px; }
.dsv-keystep-edit, .dsv-steprow-edit { color: var(--dsv-fg2); }
.dsv-keystep-wait, .dsv-steprow-wait { color: var(--dsv-fg2); }
.dsv-recovery { color: var(--dsv-fg2); }
.dsv-waypoint-toggles { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 1px; }
.dsv-waypoint-toggles .dsv-btn { font-size: 11px; padding: 2px 8px; color: var(--dsv-fg2); }
.dsv-waypoint-toggles .dsv-btn:hover, .dsv-waypoint-toggles .dsv-btn.is-open { color: var(--dsv-accent); background: color-mix(in srgb, var(--dsv-accent) 8%, transparent); }
.dsv-steps { margin: 0 11px 10px 32px; border-top: 1px dashed var(--dsv-hairline); padding-top: 7px; }
.dsv-steps-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; margin-bottom: 3px; }
.dsv-steps-title { font-size: 11.5px; font-weight: 640; color: var(--dsv-fg); }
.dsv-steps-count { font-size: 10.5px; color: var(--dsv-fg2); }
.dsv-steps-remaining { font-size: 10.5px; color: var(--dsv-fg2); }
.dsv-steprows { list-style: none; margin: 0; padding: 0; }
.dsv-steprow { display: flex; align-items: flex-start; gap: 6px; padding: 5px 0; border-top: 1px dashed var(--dsv-hairline); font-size: 11.5px; line-height: 1.55; }
.dsv-steprow:first-child { border-top: 0; }
.dsv-steprow.is-error { background: color-mix(in srgb, var(--dsv-err) 4%, transparent); }
.dsv-steprow.is-active { background: color-mix(in srgb, var(--dsv-accent) 4%, transparent); }
.dsv-steprow-content { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dsv-steprow-top { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 6px; }
.dsv-steprow-title { color: var(--dsv-fg); font-weight: 540; overflow-wrap: anywhere; }
.dsv-steprow-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 7px; color: var(--dsv-fg2); font-size: 10.5px; line-height: 1.5; overflow-wrap: anywhere; }
.dsv-steprow-error { flex: 0 0 auto; }
.dsv-steprow-evidence { flex: 0 0 auto; font-size: 10.5px; padding: 1px 6px; color: var(--dsv-fg2); }
.dsv-steps-more { display: block; width: 100%; margin-top: 6px; font-size: 11px; padding: 4px 8px; color: var(--dsv-accent); background: color-mix(in srgb, var(--dsv-accent) 6%, transparent); border-radius: 8px; }
.dsv-steps-foot { margin-top: 4px; }
.dsv-waypoint-body.dsv-waypoint-six { padding: 10px 12px 11px 32px; border-top: 1px solid var(--dsv-hairline); }
.dsv-waypoint-actions { margin-top: 9px; }
.dsv-waitnote { color: var(--dsv-fg2); font-size: 11px; line-height: 1.55; margin: 4px 0; padding: 4px 7px; border-radius: 6px; background: color-mix(in srgb, var(--dsv-fg2) 6%, transparent); }
.dsv-needs-confirm { font-weight: 650; color: var(--dsv-warn-text) !important; }
.dsv-unit.is-waiting-user { box-shadow: inset 2px 0 0 var(--dsv-warn), var(--dsv-shadow); }
.dsv-unit.is-waiting-user .dsv-unit-title { color: var(--dsv-warn-text); }
.dsv-group-active { color: var(--dsv-accent); }
.dsv-group-status.is-warn { color: var(--dsv-warn-text); }
.dsv-group-status.is-error { color: var(--dsv-err-text); }
.dsv-group-status.is-fact { color: var(--dsv-fg2); }
.dsv-group.is-group-failed { box-shadow: inset 2px 0 0 var(--dsv-err), var(--dsv-shadow); }
.dsv-status-pill.is-pending { color: var(--dsv-warn-text); font-weight: 600; }
.dsv-status-pill.is-wait-neutral { color: var(--dsv-fg2); }

/* Narrow fishbone: docked inspector, hints, folded counts, detail blocks. */
.dsv-fish-inspector.is-docked { background: var(--dsv-card); border: 1px solid color-mix(in srgb, var(--dsv-border) 58%, transparent); border-radius: 12px 12px 4px 4px; box-shadow: 0 -10px 28px color-mix(in srgb, var(--dsv-fg) 16%, transparent); padding: 10px 12px 11px; margin-top: 8px; }
.dsv-hiddenhint { color: var(--dsv-fg); font-size: 11px; line-height: 1.5; }
.dsv-hiddenhint-btn { font-size: 10.5px; padding: 1px 7px; }
.dsv-fish-hiddenhint { background: var(--dsv-card); border: 1px solid color-mix(in srgb, var(--dsv-border) 55%, transparent); border-radius: 10px; padding: 6px 9px; box-shadow: 0 6px 20px color-mix(in srgb, var(--dsv-fg) 14%, transparent); }
.dsv-fish-more, .dsv-node-more { color: var(--dsv-fg2); font-size: 10px; line-height: 1.45; margin-top: 2px; }
.dsv-fish-count { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; margin: -2px 1px 7px; }
.dsv-filter-empty-text { color: var(--dsv-fg2); }
.dsv-overlay-filter-count { color: var(--dsv-fg2); font-size: 11px; white-space: nowrap; }
.dsv-fish-substeps, .dsv-node-substeps { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 3px; }
.dsv-fish-substep, .dsv-node-substep { font-size: 9.5px; line-height: 1.5; padding: 1px 5px; border-radius: 5px; background: color-mix(in srgb, var(--dsv-fg2) 8%, transparent); color: var(--dsv-fg); white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.dsv-fish-members, .dsv-detail-members { display: flex; flex-direction: column; gap: 3px; margin-top: 5px; }
.dsv-fish-member, .dsv-detail-member { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 6px; padding: 3px 6px; border-radius: 6px; background: color-mix(in srgb, var(--dsv-fg2) 5%, transparent); font-size: 10.5px; line-height: 1.5; }
.dsv-fish-covered, .dsv-detail-covered { color: var(--dsv-fg2); font-size: 10.5px; margin-top: 4px; }
.dsv-fish-inspector-points { display: flex; flex-direction: column; gap: 2px; margin-top: 5px; }
.dsv-fish-inspector-point { font-size: 11.5px; line-height: 1.58; color: var(--dsv-fg); overflow-wrap: anywhere; }
.dsv-fish-detail-facts, .dsv-detail-facts { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 4px; }
.dsv-fish-detail-meta, .dsv-detail-sub { color: var(--dsv-fg2); font-size: 10.5px; line-height: 1.55; margin-top: 4px; overflow-wrap: anywhere; }
.dsv-fish-detail-tools, .dsv-detail-tools { margin-top: 7px; display: flex; flex-direction: column; gap: 4px; }
.dsv-detail-tool { padding: 4px 6px; border-radius: 6px; background: color-mix(in srgb, var(--dsv-bg) 46%, transparent); }
.dsv-fish-tool-detail, .dsv-fish-tool-result { overflow-wrap: anywhere; }
.dsv-fish-error-inline { color: var(--dsv-err-text); font-weight: 600; }
.dsv-fish-foldbtn { border: 0; cursor: pointer; border-radius: 999px; font-size: 10px; line-height: 1.5; padding: 1px 7px; font-weight: 620; margin-top: 3px; }
.dsv-fish-foldbtn.is-expanded { background: color-mix(in srgb, var(--dsv-accent) 10%, transparent); color: var(--dsv-accent); }
.dsv-fish-row.is-orphan-row { opacity: .92; }

/* Overlay: fit/zoom, turn navigator, overview, folded-branch button. */
.dsv-overlay-turns { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; padding: 7px 18px; border-bottom: 1px solid color-mix(in srgb, var(--dsv-border) 36%, transparent); background: color-mix(in srgb, var(--dsv-card) 40%, var(--dsv-bg)); flex: 0 0 auto; }
.dsv-overlay-turns-label { color: var(--dsv-fg2); font-size: 10.5px; margin-right: 2px; white-space: nowrap; }
.dsv-turn-chip { display: inline-flex; align-items: baseline; gap: 5px; border: 0; cursor: pointer; border-radius: 8px; padding: 3px 8px; background: color-mix(in srgb, var(--dsv-card2) 58%, transparent); color: var(--dsv-fg); font-size: 11px; line-height: 1.5; font-variant-numeric: tabular-nums; }
.dsv-turn-chip:hover { background: color-mix(in srgb, var(--dsv-accent) 10%, var(--dsv-card)); }
.dsv-turn-chip.is-active { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dsv-accent) 50%, transparent); color: var(--dsv-accent); background: color-mix(in srgb, var(--dsv-accent) 8%, var(--dsv-card)); }
.dsv-turn-chip.is-muted { opacity: .82; color: var(--dsv-fg2); }
.dsv-turn-chip.is-muted .dsv-turn-chip-title, .dsv-turn-chip.is-muted .dsv-turn-chip-meta { color: var(--dsv-fg2); }
.dsv-turn-chip:disabled { opacity: .72; cursor: default; }
.dsv-turn-chip-title { font-weight: 630; }
.dsv-turn-chip-meta { color: var(--dsv-fg2); font-size: 10px; }
.dsv-overview-note { display: inline-flex; align-items: center; gap: 6px; font-size: 10.5px; color: var(--dsv-fg2); margin-left: auto; }
.dsv-overlay-hiddenhint { position: absolute; top: 8px; left: 50%; transform: translateX(-50%); z-index: 8; display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 10px; background: var(--dsv-overlay); border: 1px solid color-mix(in srgb, var(--dsv-border) 55%, transparent); box-shadow: 0 6px 20px color-mix(in srgb, var(--dsv-fg) 16%, transparent); font-size: 11px; color: var(--dsv-fg); white-space: nowrap; }
.dsv-node-foldbtn { border: 0; cursor: pointer; border-radius: 999px; font-size: 9.5px; line-height: 1.5; padding: 1px 6px; background: color-mix(in srgb, var(--dsv-accent) 11%, var(--dsv-card)); color: var(--dsv-accent); font-weight: 650; }
.dsv-node-foldbtn:hover { background: color-mix(in srgb, var(--dsv-accent) 18%, var(--dsv-card)); }
.dsv-node-foldbtn.is-expanded { background: color-mix(in srgb, var(--dsv-fg2) 10%, var(--dsv-card)); color: var(--dsv-fg2); }
.dsv-locate-btn, .dsv-locate-selected-btn { font-size: 10.5px; padding: 1px 7px; }
.dsv-overlay-viewport.is-overview .dsv-node-title,
.dsv-overlay-viewport.is-overview .dsv-node-meta,
.dsv-overlay-viewport.is-overview .dsv-node-facts,
.dsv-overlay-viewport.is-overview .dsv-node-bullets,
.dsv-overlay-viewport.is-overview .dsv-node-reason,
.dsv-overlay-viewport.is-overview .dsv-node-badges,
.dsv-overlay-viewport.is-overview .dsv-node-tools,
.dsv-overlay-viewport.is-overview .dsv-node-substeps,
.dsv-overlay-viewport.is-overview .dsv-node-more,
.dsv-overlay-viewport.is-overview .dsv-node-foldbtn { display: none !important; }
.dsv-overlay-viewport.is-overview .dsv-anchor-card { display: none !important; }
.dsv-overlay-viewport.is-overview .dsv-node { opacity: .88; }
.dsv-overlay-viewport.is-overview .dsv-node.is-selected { opacity: 1; }
.dsv-overlay-viewport.is-overview .dsv-node-head { min-height: 0; justify-content: center; }
.dsv-overlay-viewport.is-overview .dsv-node.role-start .dsv-node-title { display: block !important; }

/* Keep nodes readable: clamped on canvas, full text in the docked/detail panel. */
.dsv-node-title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.dsv-node.is-anchor-node .dsv-node-title, .dsv-anchor-card .dsv-node-title { -webkit-line-clamp: 2; }
.dsv-node-meta { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.dsv-node-reason { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.dsv-node-bullet { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.dsv-node { padding: 9px 11px 10px; gap: 3px; }
.dsv-node.is-branch { padding: 8px 10px 9px; }
.dsv-node-badges { margin-top: 3px; }
.dsv-node .dsv-fish-flag { font-size: 10px; padding: 1px 5px; }
.dsv-anchor-card { padding: 8px 10px 9px; }
.dsv-node.role-goal { background: color-mix(in srgb, var(--dsv-accent) 4%, var(--dsv-card)); }
.dsv-node.role-goal[data-status="completed"] { background: color-mix(in srgb, var(--dsv-ok) 9%, var(--dsv-card)); }
.dsv-node.role-goal[data-status="completed"][data-review-pending],
.dsv-fish-node.role-goal.is-trunk[data-review-pending] { background: color-mix(in srgb, var(--dsv-warn) 9%, var(--dsv-card)); }
.dsv-node.role-goal[data-review-pending] .dsv-node-title,
.dsv-fish-node.role-goal[data-review-pending] .dsv-fish-node-title { color: var(--dsv-warn-text); }
.dsv-node.role-goal[data-status="waiting_user"] { background: color-mix(in srgb, var(--dsv-warn) 10%, var(--dsv-card)); box-shadow: inset 2px 0 0 var(--dsv-warn), var(--dsv-shadow); }
.dsv-node.role-goal[data-status="waiting_user"] .dsv-node-title { color: var(--dsv-warn-text); }
.dsv-node.role-goal[data-status="failed"], .dsv-node.role-goal[data-status="aborted"], .dsv-node.role-goal[data-status="interrupted"] { background: color-mix(in srgb, var(--dsv-err) 7%, var(--dsv-card)); }
.dsv-node.role-goal[data-status="failed"] .dsv-node-title, .dsv-node.role-goal[data-status="aborted"] .dsv-node-title { color: var(--dsv-err-text); }
.dsv-node.is-dim { opacity: .32; }
.dsv-detail-card { max-width: min(560px, calc(100% - 32px)); }
.dsv-detail-tool .dsv-fish-tool, .dsv-detail-tool .dsv-node-tool { padding: 2px 0; }

/* Evidence drawer: safe top inset, clear close, error-first blocks. */
.dsv-evidence { top: 44px; border-top-left-radius: 14px; }
.dsv-evidence.is-sheet { top: auto; border-top-left-radius: 16px; }
.dsv-evidence-head { padding: 14px 16px 12px; align-items: center; }
.dsv-evidence-close { flex: 0 0 auto; font-size: 11px; padding: 2px 8px; }
.dsv-evidence-backdrop { background: color-mix(in srgb, var(--dsv-bg) 32%, transparent); backdrop-filter: blur(3px); }
.dsv-evidence-body { padding: 12px 16px 20px; }
.dsv-evidence-section { margin-top: 14px; }
.dsv-error-summary { margin: 0 0 10px; padding: 9px 11px; border-radius: 10px; background: color-mix(in srgb, var(--dsv-err) 8%, var(--dsv-card)); box-shadow: inset 3px 0 0 var(--dsv-err); }
.dsv-error-summary-title { font-size: 11px; font-weight: 660; color: var(--dsv-err-text); margin-bottom: 4px; }
.dsv-error-item { padding: 5px 0; border-top: 1px dashed color-mix(in srgb, var(--dsv-err) 25%, transparent); font-size: 11.5px; line-height: 1.58; }
.dsv-error-item:first-of-type { border-top: 0; }
.dsv-error-head { display: flex; flex-wrap: wrap; gap: 3px 7px; align-items: baseline; color: var(--dsv-fg); font-weight: 580; }
.dsv-error-msg { color: var(--dsv-fg); overflow-wrap: anywhere; white-space: pre-wrap; font: 11px/1.58 ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace; margin-top: 2px; }
.dsv-evidence-reasoning { margin-top: 12px; }
.dsv-evidence-reasoning summary { cursor: pointer; color: var(--dsv-fg2); font-size: 11px; line-height: 1.6; padding: 3px 0; }
.dsv-evidence-reasoning .dsv-pre { max-height: 280px; margin-top: 5px; }
.dsv-evidence-tool-detail { color: var(--dsv-fg2); overflow-wrap: anywhere; }

/* Footer/settings: host floating icon clearance and clearer danger zone. */
.dsv-footer { padding-right: 48px; }
.dsv-pop-scope { margin-left: auto; color: var(--dsv-fg2); font-size: 11.5px; }
.dsv-pop-danger { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; padding: 8px 9px; margin-top: 10px; border-radius: 10px; background: color-mix(in srgb, var(--dsv-err) 6%, var(--dsv-card)); }
.dsv-pop-danger .dsv-pop-line { width: 100%; }
.dsv-danger-label { color: var(--dsv-err-text) !important; font-size: 12px; }
.dsv-pop-danger .dsv-btn { min-height: 28px; padding: 3px 8px; font-size: 11.5px; max-width: 100%; white-space: normal; }
.dsv-pop-danger .dsv-btn.is-danger { color: var(--dsv-err-text); background: color-mix(in srgb, var(--dsv-err) 12%, transparent); font-weight: 620; }
.dsv-pop-danger .dsv-btn.is-danger:hover { background: color-mix(in srgb, var(--dsv-err) 18%, transparent); }

/* Live default-density (rework §7.3): compact header, level-specific body. */
.dsv-unit-result { color: var(--dsv-fg); font-size: 12.5px; line-height: 1.6; margin-top: 3px; overflow-wrap: anywhere; }
.dsv-unit-status { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 7px; margin-top: 4px; font-size: 12px; line-height: 1.5; color: var(--dsv-fg2); }
.dsv-unit-status-line { overflow-wrap: anywhere; }
.dsv-unit-compact { display: flex; flex-direction: column; gap: 5px; padding: 1px 11px 6px 32px; }
.dsv-toolstats { display: flex; flex-wrap: wrap; gap: 3px 5px; }
.dsv-toolstat { font-size: 11px; line-height: 1.5; color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 8%, transparent); border-radius: 6px; padding: 1px 6px; white-space: nowrap; }
.dsv-unit-counts { font-size: 11.5px; line-height: 1.5; color: var(--dsv-fg2); }
.dsv-actions { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
.dsv-action { display: flex; align-items: flex-start; gap: 6px; font-size: 12px; line-height: 1.55; color: var(--dsv-fg); }
.dsv-action-dot { flex: 0 0 5px; width: 5px; height: 5px; margin-top: 6px; border-radius: 50%; background: var(--dsv-fg2); }
.dsv-action-dot.is-error, .dsv-action-dot.is-edit_failed, .dsv-action-dot.is-failed { background: var(--dsv-err); }
.dsv-action-dot.is-running, .dsv-action-dot.is-pending, .dsv-action-dot.is-open { background: var(--dsv-warn); }
.dsv-action-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.dsv-action-list { gap: 5px; }
.dsv-action-glyph { flex: 0 0 14px; width: 14px; text-align: center; color: var(--dsv-fg2); font-size: 11px; line-height: 1.55; }
.dsv-action-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.dsv-action-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 6px; }
.dsv-action-name { color: var(--dsv-fg); font-weight: 560; overflow-wrap: anywhere; }
.dsv-action-state { font-size: 10.5px; font-weight: 620; color: var(--dsv-fg2); }
.dsv-action-state.is-error, .dsv-action-state.is-edit_failed, .dsv-action-state.is-failed { color: var(--dsv-err-text); }
.dsv-action-state.is-running, .dsv-action-state.is-pending, .dsv-action-state.is-open { color: var(--dsv-warn-text); }
.dsv-action-state.is-ok, .dsv-action-state.is-success { color: var(--dsv-ok-text); }
.dsv-action-duration { font-size: 11px; color: var(--dsv-fg2); font-variant-numeric: tabular-nums; }
.dsv-action-sub { display: flex; flex-direction: column; gap: 1px; font-size: 11.5px; line-height: 1.5; color: var(--dsv-fg2); overflow-wrap: anywhere; }
.dsv-action-result { color: var(--dsv-fg); }
.dsv-action-brief { color: var(--dsv-fg2); }
.dsv-more-actions { align-self: flex-start; font-size: 11.5px; padding: 2px 5px; color: var(--dsv-accent); }
.dsv-unit-foot { display: flex; justify-content: flex-end; padding: 0 9px 5px 30px; }
.dsv-unit-toggle { font-size: 11px; padding: 1px 6px; color: var(--dsv-fg2); }
.dsv-unit-toggle:hover, .dsv-unit.is-open .dsv-unit-toggle { color: var(--dsv-accent); background: color-mix(in srgb, var(--dsv-accent) 7%, transparent); }
.dsv-group-foot { padding-left: 30px; }
.dsv-detail-summary { font-size: 12px; line-height: 1.62; color: var(--dsv-fg); margin-bottom: 6px; overflow-wrap: anywhere; }
.dsv-detail-label { display: block; font-size: 10.5px; line-height: 1.5; letter-spacing: .03em; color: var(--dsv-fg2); font-weight: 650; margin-bottom: 2px; }
.dsv-detail-block { margin: 5px 0; }
.dsv-recovery-note { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; font-size: 11px; line-height: 1.5; margin: 4px 0; color: var(--dsv-fg2); }
.dsv-detail-tools { display: flex; flex-direction: column; gap: 2px; margin-top: 5px; }
.dsv-toolstats + .dsv-unit-counts { margin-top: -1px; }
.dsv-steprow-state.is-edit_failed, .dsv-steprow-state.is-error_continued, .dsv-keystep-state.is-edit_failed, .dsv-keystep-state.is-error_continued { color: var(--dsv-err-text); }
.dsv-steprow-state.is-partial, .dsv-keystep-state.is-partial { color: var(--dsv-warn-text); }
.dsv-steprow-range, .dsv-keystep-range { color: var(--dsv-fg2); font-size: 10.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsv-stale-ai { margin-top: 9px; padding: 7px 9px; border-radius: 9px; background: color-mix(in srgb, var(--dsv-warn) 7%, transparent); }
.dsv-stale-hint { font-size: 11.5px; line-height: 1.55; color: var(--dsv-warn-text); font-weight: 560; }
.dsv-stale-details { margin-top: 3px; }
.dsv-stale-summary { cursor: pointer; font-size: 11.5px; color: var(--dsv-fg2); line-height: 1.55; }
.dsv-stale-body { margin-top: 5px; display: flex; flex-direction: column; gap: 3px; padding-left: 2px; border-left: 2px solid color-mix(in srgb, var(--dsv-warn) 35%, transparent); }
.dsv-stale-headline, .dsv-stale-detail, .dsv-stale-next { margin: 0; font-size: 11.5px; line-height: 1.58; color: var(--dsv-fg2); overflow-wrap: anywhere; padding-left: 6px; }
.dsv-stale-tag { display: inline-block; font-size: 10px; color: var(--dsv-warn-text); margin-right: 5px; white-space: nowrap; }
.dsv-wait-label { color: var(--dsv-fg2); font-variant-numeric: tabular-nums; }
.dsv-turn-elapsed { color: var(--dsv-fg2); font-variant-numeric: tabular-nums; }
.dsv-filter-chip:disabled { opacity: .45; cursor: not-allowed; }
.dsv-filter-chip:disabled:hover { background: transparent; color: var(--dsv-fg2); }
.dsv-fish-filter-note { color: var(--dsv-fg2); font-size: 11px; line-height: 1.55; margin: -3px 1px 8px; }
.dsv-result-confirmed, .dsv-waypoint-confirmed, .dsv-six-confirmed { color: var(--dsv-fg2); font-size: 11.5px; line-height: 1.55; margin-top: 3px; }
.dsv-tool .dsv-tool-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 6px; }
.dsv-tool-action { color: var(--dsv-fg); font-weight: 560; overflow-wrap: anywhere; }
.dsv-tool-cat { font-size: 10px; line-height: 1.5; color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 8%, transparent); border-radius: 5px; padding: 0 5px; white-space: nowrap; }
.dsv-tool-state { font-size: 10.5px; font-weight: 600; color: var(--dsv-fg2); }
.dsv-tool-state.is-success { color: var(--dsv-ok-text); }
.dsv-tool-state.is-error { color: var(--dsv-err-text); }
.dsv-tool-state.is-pending { color: var(--dsv-warn-text); }
.dsv-tool-duration { font-size: 10.5px; color: var(--dsv-fg2); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsv-tool-target { color: var(--dsv-fg); overflow-wrap: anywhere; }
.dsv-tool-flag { font-size: 10px; color: var(--dsv-warn-text); margin-left: 5px; white-space: nowrap; }
.dsv-tool-field { color: var(--dsv-fg2); font-size: 10px; margin-right: 4px; white-space: nowrap; }
.dsv-tool-args, .dsv-tool-result, .dsv-tool-error { overflow-wrap: anywhere; }
.dsv-tool.is-error .dsv-tool-action { color: var(--dsv-err-text); }
.dsv-group-badge { font-size: 10px; }
.dsv-group-badge.is-error { color: var(--dsv-err-text); background: color-mix(in srgb, var(--dsv-err) 10%, transparent); }
.dsv-group-badge.is-warn { color: var(--dsv-warn-text); background: color-mix(in srgb, var(--dsv-warn) 11%, transparent); }
.dsv-group-badge.is-fact { color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 8%, transparent); }
.dsv-group-toggle { font-size: 11px; padding: 1px 6px; color: var(--dsv-fg2); }
.dsv-group-waitnote { margin: 3px 0 4px; }

/* B3: destructive cache-clear confirmation dialog. Panel-scoped (absolute inside
   .dsv-panel) so it never covers host window chrome or the host floating tools,
   and uses only DSH tokens / color-mix for light + dark readability. */
.dsv-clear-backdrop { position: absolute; inset: 0; z-index: 40; display: flex; align-items: center; justify-content: center; padding: 12px; background: color-mix(in srgb, var(--dsv-bg) 66%, transparent); backdrop-filter: blur(3px); animation: dsv-fade-in .14s ease-out; }
.dsv-clear-dialog { width: min(100%, 420px); max-height: 100%; min-height: 0; overflow: hidden; display: flex; flex-direction: column; gap: 8px; padding: 12px 13px 11px; border-radius: 14px; border: 1px solid color-mix(in srgb, var(--dsv-err) 30%, var(--dsv-border)); background: var(--dsv-overlay); color: var(--dsv-fg); box-shadow: 0 18px 48px color-mix(in srgb, var(--dsv-fg) 22%, transparent); }
.dsv-clear-dialog:focus-visible { outline: 2px solid var(--dsv-accent); outline-offset: 2px; }
.dsv-clear-dialog button:focus, .dsv-clear-dialog button:focus-visible { outline: 2px solid var(--dsv-accent); outline-offset: 2px; }
.dsv-clear-head { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; }
.dsv-clear-title { flex: 1; min-width: 0; font-size: 14px; font-weight: 700; line-height: 1.4; letter-spacing: -.01em; overflow-wrap: anywhere; }
.dsv-clear-close { flex: 0 0 auto; min-width: 24px; min-height: 24px; padding: 1px 7px; font-size: 14px; line-height: 1.4; }
.dsv-clear-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; display: flex; flex-direction: column; gap: 7px; font-size: 12px; line-height: 1.58; min-width: 0; padding-right: 2px; }
.dsv-clear-scope-row { padding: 8px 9px; border-radius: 10px; background: color-mix(in srgb, var(--dsv-accent) 7%, var(--dsv-card)); }
.dsv-clear-scope-line { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 8px; }
.dsv-clear-scope-label { color: var(--dsv-fg2); font-size: 11.5px; font-weight: 620; letter-spacing: .03em; }
.dsv-clear-scope-value { font-weight: 680; color: var(--dsv-fg); }
.dsv-clear-scope-detail { color: var(--dsv-fg2); font-size: 11.5px; line-height: 1.55; margin-top: 2px; overflow-wrap: anywhere; }
.dsv-clear-notice { padding: 7px 9px; border-radius: 9px; background: color-mix(in srgb, var(--dsv-warn) 10%, var(--dsv-card)); color: var(--dsv-warn-text); font-size: 12px; font-weight: 620; line-height: 1.55; overflow-wrap: anywhere; box-shadow: inset 3px 0 0 var(--dsv-warn); }
.dsv-clear-loading { display: flex; align-items: center; gap: 6px; color: var(--dsv-fg); font-size: 11.5px; padding: 2px 1px; }
.dsv-clear-loading .dsv-spinner { flex: 0 0 auto; }
.dsv-clear-counts { padding: 8px 9px; border-radius: 10px; background: color-mix(in srgb, var(--dsv-card2) 52%, transparent); }
.dsv-clear-affected { font-weight: 650; overflow-wrap: anywhere; }
.dsv-clear-breakdown { color: var(--dsv-fg2); font-size: 11.5px; line-height: 1.55; margin-top: 1px; overflow-wrap: anywhere; }
.dsv-clear-empty { padding: 7px 9px; border-radius: 9px; background: color-mix(in srgb, var(--dsv-warn) 9%, var(--dsv-card)); color: var(--dsv-warn-text); font-weight: 600; }
.dsv-clear-delete { display: flex; flex-direction: column; gap: 2px; }
.dsv-clear-section-label { color: var(--dsv-fg); font-size: 11.5px; font-weight: 660; }
.dsv-clear-delete-text { color: var(--dsv-fg2); font-size: 11.5px; line-height: 1.6; overflow-wrap: anywhere; }
.dsv-clear-delete-server { color: var(--dsv-fg); font-size: 11.5px; line-height: 1.58; overflow-wrap: anywhere; }
.dsv-clear-cost { padding: 7px 9px; border-radius: 9px; background: color-mix(in srgb, var(--dsv-fg2) 7%, transparent); color: var(--dsv-fg2); font-size: 11.5px; line-height: 1.58; overflow-wrap: anywhere; }
.dsv-clear-cost.is-warn { background: color-mix(in srgb, var(--dsv-warn) 10%, var(--dsv-card)); color: var(--dsv-warn-text); }
.dsv-clear-irreversible { color: var(--dsv-fg); font-size: 11.5px; font-weight: 680; line-height: 1.55; overflow-wrap: anywhere; padding-left: 9px; box-shadow: inset 3px 0 0 var(--dsv-err); }
.dsv-clear-error { padding: 8px 9px; border-radius: 9px; background: color-mix(in srgb, var(--dsv-err) 9%, var(--dsv-card)); color: var(--dsv-err-text); font-size: 12px; line-height: 1.58; overflow-wrap: anywhere; box-shadow: inset 3px 0 0 var(--dsv-err); }
.dsv-clear-actions { flex: 0 0 auto; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px; padding-top: 2px; }
.dsv-clear-actions .dsv-btn { min-height: 28px; max-width: 100%; padding: 4px 10px; font-size: 11.5px; white-space: normal; text-align: center; }
.dsv-clear-confirm { color: var(--dsv-err-text) !important; background: color-mix(in srgb, var(--dsv-err) 15%, var(--dsv-card)) !important; font-weight: 660; }
.dsv-clear-confirm.is-danger:hover { background: color-mix(in srgb, var(--dsv-err) 22%, var(--dsv-card)) !important; }
.dsv-clear-confirm:disabled, .dsv-clear-cancel:disabled, .dsv-clear-close:disabled { opacity: .48; cursor: not-allowed; }
.dsv-clear-confirm:disabled { color: var(--dsv-fg2) !important; background: color-mix(in srgb, var(--dsv-fg2) 9%, transparent) !important; }
.dsv-clear-result { display: flex; flex-direction: column; gap: 4px; padding: 9px 10px; border-radius: 10px; background: color-mix(in srgb, var(--dsv-accent) 6%, var(--dsv-card)); box-shadow: inset 3px 0 0 var(--dsv-accent); }
.dsv-clear-result-title { font-size: 11.5px; font-weight: 650; color: var(--dsv-fg2); }
.dsv-clear-result-text { font-size: 13px; font-weight: 680; color: var(--dsv-fg); line-height: 1.55; overflow-wrap: anywhere; }
.dsv-clear-result-detail { font-size: 11.5px; color: var(--dsv-fg2); line-height: 1.55; overflow-wrap: anywhere; }
.dsv-clear-result-scope { font-size: 11.5px; color: var(--dsv-fg2); }
.dsv-clear-done { font-weight: 640; }

/* ============================================================
   C: live reading experience
   - fresh AI is secondary context: one collapsed summary line, <details> opens full
   - active judgment card stays compact (structured primary + status row)
   - earlier turns of an active live view are compact history rows
   ============================================================ */
.dsv-ai-context { margin-top: 6px; padding: 4px 8px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--dsv-accent) 20%, var(--dsv-border)); background: color-mix(in srgb, var(--dsv-accent) 5%, transparent); font-size: 11.5px; line-height: 1.5; }
.dsv-ai-context-summary { display: flex; align-items: center; gap: 5px; min-width: 0; cursor: pointer; list-style: none; }
.dsv-ai-context-summary::-webkit-details-marker { display: none; }
.dsv-ai-context-summary::after { content: "展开"; flex: 0 0 auto; color: var(--dsv-fg2); font-size: 10px; margin-left: auto; white-space: nowrap; }
.dsv-ai-context[open] > .dsv-ai-context-summary::after { content: "收起"; }
.dsv-ai-context-summary:focus-visible { outline: 2px solid var(--dsv-accent); outline-offset: 2px; border-radius: 6px; }
.dsv-ai-context-preview { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsv-fg); }
.dsv-ai-context-hint { flex: 0 0 auto; color: var(--dsv-fg2); font-size: 10px; white-space: nowrap; }
.dsv-ai-context-body { margin-top: 5px; padding-top: 5px; border-top: 1px dashed var(--dsv-hairline); display: flex; flex-direction: column; gap: 3px; }
.dsv-ai-context-body p { margin: 0; font-size: 11.5px; line-height: 1.55; color: var(--dsv-fg); overflow-wrap: anywhere; }
.dsv-ai-context-tag { color: var(--dsv-fg2); font-size: 10px; margin-right: 4px; white-space: nowrap; }
.dsv-ai-context-meta-line { display: flex; flex-wrap: wrap; font-size: 10px; line-height: 1.5; }

.dsv-judgment:not(.dsv-judgment-done) { padding: 10px 12px 9px; }
.dsv-judgment:not(.dsv-judgment-done) .dsv-card-top { margin-bottom: 3px; }
.dsv-judgment:not(.dsv-judgment-done) .dsv-judgment-title { margin: 0 0 3px; }
.dsv-judgment:not(.dsv-judgment-done) .dsv-statusrow { margin-top: 7px; }

.dsv-waypoint.is-history-compact { margin-top: 0; box-shadow: 0 0 0 1px color-mix(in srgb, var(--dsv-fg) 6%, transparent); background: color-mix(in srgb, var(--dsv-card) 86%, var(--dsv-bg)); }
.dsv-history-row { display: flex; align-items: flex-start; gap: 7px; padding: 7px 10px; min-height: 34px; }
.dsv-history-row > .dsv-waypoint-glyph { margin-top: 2px; flex: 0 0 auto; }
.dsv-history-summary { flex: 1 1 auto; min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 1px 6px; font-size: 11.5px; line-height: 1.5; }
.dsv-history-title { flex: 0 0 auto; font-weight: 650; font-size: 12px; color: var(--dsv-fg); white-space: nowrap; }
.dsv-history-state { flex: 0 0 auto; font-size: 10px; font-weight: 650; line-height: 1.5; padding: 0 5px; border-radius: 5px; white-space: nowrap; color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-fg2) 9%, transparent); }
.dsv-history-state.is-completed { color: var(--dsv-ok-text); background: color-mix(in srgb, var(--dsv-ok) 10%, transparent); }
.dsv-history-state.is-failed { color: var(--dsv-err-text); background: color-mix(in srgb, var(--dsv-err) 11%, transparent); }
.dsv-history-state.is-aborted { color: var(--dsv-warn-text); background: color-mix(in srgb, var(--dsv-warn) 11%, transparent); }
.dsv-history-conclusion { flex: 1 1 120px; min-width: 0; color: var(--dsv-fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsv-history-meta { flex: 0 1 auto; color: var(--dsv-fg2); font-size: 10.5px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.dsv-history-anomaly { flex: 0 0 auto; font-size: 10px; font-weight: 650; line-height: 1.5; padding: 0 5px; border-radius: 5px; white-space: nowrap; }
.dsv-history-anomaly.is-error { color: var(--dsv-err-text); background: color-mix(in srgb, var(--dsv-err) 11%, transparent); }
.dsv-history-anomaly.is-warn { color: var(--dsv-warn-text); background: color-mix(in srgb, var(--dsv-warn) 11%, transparent); }
.dsv-history-toggle { flex: 0 0 auto; padding: 1px 7px !important; font-size: 10.5px !important; line-height: 1.55 !important; color: var(--dsv-fg2); background: transparent; border-color: transparent; white-space: nowrap; }
.dsv-history-toggle:hover, .dsv-history-toggle.is-open { color: var(--dsv-accent); background: color-mix(in srgb, var(--dsv-accent) 8%, transparent); }
.dsv-waypoint.is-history-expanded { margin-top: 0; }
.dsv-waypoint.is-history-expanded .dsv-waypoint-toggles .dsv-history-toggle { color: var(--dsv-accent); }

/* B2: visible stale waypoint notice (summary + completed result card; one per card). */
.dsv-stale-notice {
  margin: 6px 0 8px; padding: 6px 9px; border-radius: 8px;
  font-size: 11.5px; line-height: 1.55; font-weight: 560;
  color: var(--dsv-warn-text);
  background: color-mix(in srgb, var(--dsv-warn) 8%, var(--dsv-card));
  border: 1px solid color-mix(in srgb, var(--dsv-warn) 32%, var(--dsv-border));
  overflow-wrap: anywhere;
}
.dsv-judgment > .dsv-stale-notice { margin-top: 4px; }

/* C overview escape hatch: always visible/clickable inside the fixture header. */
.dsv-overview-return {
  flex: 0 0 auto; min-height: 26px; padding: 3px 9px !important;
  font-size: 11.5px !important; line-height: 1.5 !important; white-space: nowrap;
}
.dsv-overview-return:focus-visible { outline: 2px solid var(--dsv-accent); outline-offset: 2px; }
.dsv-turn-overview-head { position: relative; z-index: 1; }

/* §9.2 B — error-review cards, summary heading and evidence focus. Theme-token
   only; text-safe state colors; wraps anywhere so 320/400/520 never overflow. */
.dsv-error-heading {
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; min-width: 0;
  margin: 0 0 8px; padding: 6px 9px; border-radius: 9px;
  background: color-mix(in srgb, var(--dsv-err) 7%, var(--dsv-card));
  border: 1px solid color-mix(in srgb, var(--dsv-err) 24%, transparent);
  box-shadow: inset 2px 0 0 color-mix(in srgb, var(--dsv-err) 70%, transparent);
  color: var(--dsv-fg); font-size: 11.5px; line-height: 1.55; font-weight: 600;
  overflow-wrap: anywhere; white-space: normal;
}
.dsv-error-heading-text { min-width: 0; overflow-wrap: anywhere; }
.dsv-overlay-error-bar { padding: 0 18px 8px; flex: 0 0 auto; min-width: 0; }
.dsv-overlay-error-bar .dsv-error-heading { margin: 0; }
.dsv-error-review {
  display: flex; flex-direction: column; gap: 3px; min-width: 0; max-width: 100%;
  padding: 7px 9px; border-radius: 10px; color: var(--dsv-fg);
  background: var(--dsv-card);
  border-left: 2px solid color-mix(in srgb, var(--dsv-err) 62%, transparent);
  box-shadow: var(--dsv-shadow);
  overflow-wrap: anywhere;
}
.dsv-error-review.is-recovered { border-left-color: color-mix(in srgb, var(--dsv-ok) 62%, transparent); }
.dsv-error-review.is-selected { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dsv-accent) 52%, transparent), 0 0 0 3px color-mix(in srgb, var(--dsv-accent) 12%, transparent); }
.dsv-error-review.is-dim { opacity: .32; }
.dsv-error-node-card { display: flex; flex-direction: column; gap: 3px; min-width: 0; padding-bottom: 5px; }
.dsv-error-main {
  display: flex; flex-direction: column; align-items: stretch; gap: 2px; width: 100%; min-width: 0;
  margin: 0; padding: 0; border: 0; background: transparent; color: inherit;
  text-align: left; font: inherit; cursor: pointer;
}
.dsv-error-main.is-static { cursor: default; }
.dsv-error-title { display: block; min-width: 0; font-size: 12px; line-height: 1.45; font-weight: 650; color: var(--dsv-fg); overflow-wrap: anywhere; white-space: normal; }
.dsv-error-reason { display: block; min-width: 0; font-size: 11px; line-height: 1.5; color: var(--dsv-err-text); overflow-wrap: anywhere; white-space: normal; }
.dsv-error-review.is-recovered .dsv-error-reason { color: var(--dsv-ok-text); }
.dsv-error-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 8px; min-width: 0; margin-top: 1px; }
.dsv-error-meta { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 4px; flex: 1 1 auto; min-width: 0; font-size: 10.5px; line-height: 1.5; color: var(--dsv-fg2); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; white-space: normal; }
.dsv-error-state { font-weight: 650; color: var(--dsv-warn-text); }
.dsv-error-state.is-recovered, .dsv-error-review.is-recovered .dsv-error-state { color: var(--dsv-ok-text); }
.dsv-error-actions { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-left: auto; min-width: 0; max-width: 100%; }
.dsv-error-evidence {
  display: inline-flex; align-items: center; justify-content: center; min-height: 24px;
  padding: 2px 9px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--dsv-accent) 40%, var(--dsv-border));
  background: color-mix(in srgb, var(--dsv-accent) 7%, var(--dsv-card)); color: var(--dsv-fg);
  font-size: 10.5px; line-height: 1.45; font-weight: 600; cursor: pointer; white-space: nowrap;
}
.dsv-error-evidence:hover { background: color-mix(in srgb, var(--dsv-accent) 14%, var(--dsv-card)); border-color: var(--dsv-accent); }
.dsv-error-evidence.is-recovery { color: var(--dsv-ok-text); border-color: color-mix(in srgb, var(--dsv-ok) 42%, var(--dsv-border)); background: color-mix(in srgb, var(--dsv-ok) 8%, var(--dsv-card)); }
.dsv-error-more {
  align-self: flex-start; display: inline-flex; align-items: center; min-height: 24px;
  padding: 2px 7px; border: 0; border-radius: 6px; background: transparent;
  color: var(--dsv-accent); font-size: 10.5px; line-height: 1.5; font-weight: 600;
  text-align: left; cursor: pointer; overflow-wrap: anywhere; white-space: normal;
}
span.dsv-error-more { cursor: default; color: var(--dsv-fg2); }
button.dsv-error-more:hover { background: color-mix(in srgb, var(--dsv-accent) 8%, transparent); }
.dsv-error-extras { display: flex; flex-direction: column; gap: 4px; margin-top: 2px; min-width: 0; }
.dsv-error-review.is-extra { background: color-mix(in srgb, var(--dsv-card) 72%, transparent); box-shadow: none; }
.dsv-error-detail-list { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; min-width: 0; }
.dsv-error-detail-list .dsv-error-review { background: color-mix(in srgb, var(--dsv-card) 82%, transparent); box-shadow: none; }
.dsv-error-ai-hint { margin: 1px 0 0; padding: 3px 6px; border-radius: 6px; font-size: 10.5px; line-height: 1.5; color: var(--dsv-fg2); background: color-mix(in srgb, var(--dsv-accent) 6%, transparent); overflow-wrap: anywhere; white-space: normal; }
.dsv-error-ai-label { font-weight: 650; color: var(--dsv-fg); }
.dsv-fish-row.is-error-row { align-items: start; }
.dsv-fish-row.is-error-row > .dsv-fish-rail { padding-top: 10px; }

/* Canvas error cards: keep .dsv-node positioning/selection but compact lines.
   Title → turn/state/more → reason (reason clips first when the layout box is
   tight; the full reason + evidence live in the selected detail). */
.dsv-node.dsv-error-canvas {
  padding: 6px 8px; gap: 1px; overflow: hidden;
  background: var(--dsv-card); border-left: 3px solid color-mix(in srgb, var(--dsv-err) 62%, transparent);
  box-shadow: var(--dsv-shadow);
}
.dsv-node.dsv-error-canvas.is-recovered { border-left-color: color-mix(in srgb, var(--dsv-ok) 62%, transparent); }
.dsv-node.dsv-error-canvas.is-selected { box-shadow: 0 0 0 1.5px var(--dsv-accent), 0 0 0 4px color-mix(in srgb, var(--dsv-accent) 16%, transparent); }
.dsv-node.dsv-error-canvas .dsv-error-canvas-head { min-height: 0; gap: 3px; }
.dsv-node.dsv-error-canvas .dsv-error-title {
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  font-size: 11.5px; line-height: 1.34; font-weight: 650;
}
.dsv-node.dsv-error-canvas .dsv-error-meta { display: flex; flex-wrap: wrap; gap: 0 4px; font-size: 9.5px; line-height: 1.35; flex: 0 0 auto; }
.dsv-node.dsv-error-canvas .dsv-error-reason {
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  font-size: 10px; line-height: 1.33;
}
.dsv-node.dsv-error-canvas .dsv-error-state { font-weight: 650; }
.dsv-error-more-inline { color: var(--dsv-fg2); }

/* Evidence drawer direct-jump markers. */
.dsv-evidence-focus-flag { color: var(--dsv-accent); font-weight: 620; text-transform: none; letter-spacing: 0; }
.dsv-evidence-focus-tag { margin-left: 4px; font-size: 9.5px; line-height: 1.45; font-weight: 650; color: var(--dsv-accent); }
.dsv-evidence-focus-missing {
  margin: 0 0 9px; padding: 6px 9px; border-radius: 8px; font-size: 11px; line-height: 1.55;
  color: var(--dsv-warn-text); background: color-mix(in srgb, var(--dsv-warn) 9%, var(--dsv-card));
  border: 1px solid color-mix(in srgb, var(--dsv-warn) 32%, var(--dsv-border));
  overflow-wrap: anywhere; white-space: normal;
}
.dsv-tool.is-evidence-focus {
  background: color-mix(in srgb, var(--dsv-accent) 9%, transparent);
  box-shadow: inset 2px 0 0 var(--dsv-accent);
  border-radius: 8px; padding-left: 7px; padding-right: 5px;
}
.dsv-tool.is-evidence-related { background: color-mix(in srgb, var(--dsv-ok) 6%, transparent); border-radius: 8px; padding-left: 5px; padding-right: 4px; }
.dsv-error-item.is-error-focus { background: color-mix(in srgb, var(--dsv-err) 6%, transparent); border-radius: 6px; padding-left: 6px; padding-right: 4px; }

@keyframes dsv-spin { to { transform: rotate(360deg); } }
@keyframes dsv-breath { 0%, 100% { opacity: .45; transform: scale(.9); } 50% { opacity: 1; transform: scale(1); } }
@keyframes dsv-slide-in { from { transform: translateX(20px); opacity: .3; } to { transform: translateX(0); opacity: 1; } }
@keyframes dsv-sheet-up { from { transform: translate(-50%, 24px); opacity: .4; } to { transform: translate(-50%, 0); opacity: 1; } }
.dsv-error-detail-list .dsv-error-review[data-current-failure=true] {box-shadow:inset 0 0 0 1.5px var(--dsv-accent);}
.dsv-error-explain { display:block; margin-top:3px; color:var(--dsv-fg2); font-size:11px; line-height:1.45; }
.dsv-world .dsv-node .dsv-node-title, .dsv-world .dsv-node.dsv-error-canvas .dsv-error-title { font-size:var(--dsv-map-title-size,12px); line-height:1.27; }
.dsv-world .dsv-node .dsv-screen-status, .dsv-world .dsv-node.dsv-error-canvas .dsv-error-state { color:var(--dsv-fg); font-size:var(--dsv-map-status-size,11px); line-height:1.25; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; flex:none; }
.dsv-world .dsv-node .dsv-screen-status { display:block; }
.dsv-overlay-viewport[data-detail-density=compact] .dsv-node { justify-content:center; padding:5px 8px; gap:2px; }
.dsv-overlay-viewport[data-detail-density=compact] .dsv-anchor-node {padding:0;}
.dsv-overlay-viewport[data-detail-density=compact] .dsv-anchor-card {padding:5px 8px; gap:2px;}
.dsv-overlay-viewport[data-detail-density=compact] .dsv-node .dsv-node-title,.dsv-overlay-viewport[data-detail-density=compact] .dsv-node .dsv-error-title { -webkit-line-clamp:1; display:-webkit-box; -webkit-box-orient:vertical; overflow:hidden; text-overflow:ellipsis; overflow-wrap:anywhere; flex-shrink:0; }
.dsv-overlay-viewport[data-detail-density=compact] .dsv-world :is(.dsv-node-head,.dsv-node-meta,.dsv-node-facts,.dsv-node-badges,.dsv-node-substeps,.dsv-node-tools,.dsv-node-reason,.dsv-error-reason){display:none;}
.dsv-world .dsv-node:focus-visible { outline:3px solid var(--dsv-accent); outline-offset:2px; z-index:3; }
.dsv-overlay-viewport.is-overview .dsv-screen-status {display:none;}
.dsv-overlay-viewport .dsv-detail-card :is(.dsv-section-title,.dsv-error-title) { font-size:12px; }
@keyframes dsv-fade-in { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  .dsv-dot.is-live, .dsv-spinner, .dsv-evidence, .dsv-evidence.is-sheet, .dsv-overlay-root, .dsv-clear-backdrop { animation: none !important; }
  .dsv-scope *, .dsv-overlay-root *, .dsv-evidence-root * { transition: none !important; }
}
/* R11.4.2: turn chips speak 第 N 轮 + M 项; the summary names real selected
   turns; crosshair action is a separate sibling button. Theme tokens only. */
.dsv-scope-controls{display:grid;grid-template-columns:minmax(0,1fr);gap:1px;min-width:0;flex:0 0 auto;color:var(--dsv-fg);font-size:12px;--dsv-scope-fade-bg:var(--dsv-overlay)}
.dsv-fishbone-tab .dsv-scope-controls{--dsv-scope-fade-bg:var(--dsv-bg)}
.dsv-overlay-dialog>.dsv-scope-controls{padding:4px 12px 5px;background:var(--dsv-overlay)}
.dsv-scope-summary{display:flex;gap:3px 8px;align-items:center;min-height:24px;flex-wrap:wrap;min-width:0}
.dsv-scope-title{font-size:12.5px;font-weight:650;color:var(--dsv-fg);white-space:nowrap}
.dsv-scope-summary [data-turn-scope-summary]{overflow-wrap:anywhere;font-size:12.5px;line-height:1.4;color:var(--dsv-fg);font-variant-numeric:tabular-nums}
.dsv-scope-summary [data-turn-scope-reset]{margin-left:auto;min-height:28px;padding:2px 9px;font-size:12px;border:1px solid color-mix(in srgb,var(--dsv-fg) 24%,var(--dsv-card));background:transparent;color:var(--dsv-fg)}
.dsv-scope-summary [data-turn-scope-reset]:hover{background:color-mix(in srgb,var(--dsv-accent) 9%,var(--dsv-card))}
.dsv-scope-listing{position:relative;flex:0 0 auto}
.dsv-scope-listing>summary{cursor:pointer;font-size:12px;line-height:1.4;padding:3px 6px;border-radius:6px;color:var(--dsv-fg);border:1px dashed color-mix(in srgb,var(--dsv-fg) 38%,var(--dsv-card));list-style-position:inside}
.dsv-scope-listing>summary:hover{background:color-mix(in srgb,var(--dsv-accent) 9%,var(--dsv-card))}
.dsv-scope-listing-list{display:flex;flex-wrap:wrap;gap:3px 6px;list-style:none;margin:4px 0 0;padding:5px 7px;border:1px solid color-mix(in srgb,var(--dsv-fg) 26%,var(--dsv-card));border-radius:7px;background:var(--dsv-card);color:var(--dsv-fg);font-size:12px;line-height:1.5;max-height:120px;overflow:auto}
.dsv-scope-stripwrap{position:relative;min-width:0;max-width:100%}
.dsv-scope-controls .dsv-scope-strip{display:flex;flex-wrap:nowrap;align-items:center;max-width:100%;min-width:0;overflow-x:auto;overflow-y:hidden;gap:4px;padding:3px 4px 4px;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsv-fg) 32%,transparent) transparent;overscroll-behavior-x:contain;scroll-behavior:auto}
.dsv-scope-controls .dsv-scope-strip::-webkit-scrollbar{height:6px}
.dsv-scope-controls .dsv-scope-strip::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--dsv-fg) 28%,transparent);border-radius:999px}
.dsv-scope-controls .dsv-scope-strip::-webkit-scrollbar-track{background:transparent}
.dsv-scope-pair{display:inline-flex;align-items:center;flex:0 0 auto;gap:0}
.dsv-scope-strip button{flex:none;white-space:nowrap;font:inherit}
.dsv-turn-chip{display:inline-flex;align-items:center;gap:5px;min-height:32px;padding:3px 9px 3px 6px;border:1px solid color-mix(in srgb,var(--dsv-fg) 32%,var(--dsv-card));border-radius:8px;background:color-mix(in srgb,var(--dsv-card2) 46%,var(--dsv-card));color:var(--dsv-fg);font-size:13px;line-height:1.25;cursor:pointer;font-variant-numeric:tabular-nums;transition:background-color .12s ease,border-color .12s ease,color .12s ease}
.dsv-turn-chip:hover{background:color-mix(in srgb,var(--dsv-accent) 9%,var(--dsv-card));border-color:color-mix(in srgb,var(--dsv-fg) 48%,var(--dsv-card))}
.dsv-turn-chip.is-active{border-color:var(--dsv-accent);background:color-mix(in srgb,var(--dsv-accent) 13%,var(--dsv-card));box-shadow:inset 0 0 0 1px var(--dsv-accent);font-weight:650}
.dsv-turn-check{display:inline-grid;place-items:center;flex:0 0 14px;width:14px;height:14px;font-size:11px;line-height:1;color:var(--dsv-accent);font-weight:800}
.dsv-turn-chip-text{font-size:13px;line-height:1.25;white-space:nowrap}
.dsv-turn-chip-count{display:inline-flex;align-items:center;min-height:20px;padding:1px 6px;border-radius:999px;background:color-mix(in srgb,var(--dsv-fg) 9%,var(--dsv-card));color:var(--dsv-fg);font-size:12px;line-height:1.2;font-weight:550;white-space:nowrap;font-variant-numeric:tabular-nums;transition:background-color .12s ease}
.dsv-turn-chip.is-active .dsv-turn-chip-count{background:color-mix(in srgb,var(--dsv-accent) 20%,var(--dsv-card));color:var(--dsv-fg)}
.dsv-turn-here{display:inline-block;flex:0 0 6px;width:6px;height:6px;margin-inline-start:1px;border-radius:50%;background:var(--dsv-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsv-accent) 24%,var(--dsv-card));visibility:hidden}
.dsv-turn-chip.is-camera-here .dsv-turn-here{visibility:visible}
.dsv-scope-sep{display:inline-block;flex:0 0 1px;width:1px;height:22px;margin:0 3px;background:color-mix(in srgb,var(--dsv-fg) 32%,var(--dsv-card))}
.dsv-scope-locate{display:inline-grid;place-items:center;min-width:32px;min-height:32px;padding:0;border:1px solid color-mix(in srgb,var(--dsv-fg) 32%,var(--dsv-card));border-radius:8px;background:color-mix(in srgb,var(--dsv-card2) 46%,var(--dsv-card));color:var(--dsv-fg);cursor:pointer;transition:background-color .12s ease,border-color .12s ease,color .12s ease}
.dsv-scope-locate:hover{background:color-mix(in srgb,var(--dsv-accent) 10%,var(--dsv-card));border-color:var(--dsv-accent)}
.dsv-scope-locate svg{display:block;width:16px;height:16px}
.dsv-scope-strip button:focus-visible,.dsv-scope-empty button:focus-visible,.dsv-scope-notice button:focus-visible,.dsv-scope-listing>summary:focus-visible{outline:2px solid var(--dsv-accent);outline-offset:2px}
.dsv-scope-strip button:focus-visible{position:relative;z-index:2}
.dsv-scope-fade{position:absolute;top:0;bottom:0;width:22px;pointer-events:none;opacity:0;z-index:1}
.dsv-scope-fade.is-left{left:0;background:linear-gradient(to right,var(--dsv-scope-fade-bg,var(--dsv-overlay)),transparent)}
.dsv-scope-fade.is-right{right:0;background:linear-gradient(to left,var(--dsv-scope-fade-bg,var(--dsv-overlay)),transparent)}
.dsv-scope-stripwrap[data-scroll-left="true"] .dsv-scope-fade.is-left,.dsv-scope-stripwrap[data-scroll-right="true"] .dsv-scope-fade.is-right{opacity:1}
.dsv-scope-notes,.dsv-scope-notice,.dsv-scope-facts-note{font-size:11.5px;line-height:1.4;overflow-wrap:anywhere}
.dsv-scope-notes{display:flex;flex-wrap:wrap;align-items:center;column-gap:10px;row-gap:1px;min-height:15px}
.dsv-scope-legend{color:var(--dsv-fg)}
.dsv-scope-tip{display:inline-flex;align-items:center;padding:1px 6px;border-radius:6px;border:1px solid color-mix(in srgb,var(--dsv-accent) 48%,var(--dsv-card));background:color-mix(in srgb,var(--dsv-accent) 11%,var(--dsv-card));color:var(--dsv-fg);font-size:11.5px;line-height:1.4}
.dsv-scope-notice{display:flex;flex-wrap:wrap;align-items:center;gap:5px 8px;padding:5px 8px;border-radius:8px;background:color-mix(in srgb,var(--dsv-warn) 10%,var(--dsv-card));border:1px solid color-mix(in srgb,var(--dsv-warn) 46%,var(--dsv-card));color:var(--dsv-fg)}
.dsv-scope-notice [data-expand-for-locate]{min-height:30px}
.dsv-scope-empty{padding:12px;display:grid;gap:8px;justify-content:center;align-content:center}
.dsv-scope-empty-actions{display:flex;flex-wrap:wrap;gap:5px}
.dsv-overlay-empty.dsv-scope-empty{position:absolute;inset:0}
.dsv-scope-empty:focus-visible{outline:2px solid var(--dsv-accent);outline-offset:2px}
/* R11.4.2 fishbone tree: rows are the single roving tab stop; rows show focus. */
.dsv-fish-row[role="treeitem"]{outline:none;border-radius:10px}
.dsv-fish-row[role="treeitem"]:focus-visible{outline:2px solid var(--dsv-accent);outline-offset:2px}
.dsv-fish-row[role="treeitem"]:focus{scroll-margin-block:8px}

/* R11.1: a scoped, keyboard-first settings surface. Tokens inherit the DSH theme. */
.dsv-popover { left:8px; right:8px; padding:14px; border-radius:16px; border-color:var(--dsv-border); box-shadow:0 14px 38px color-mix(in srgb,var(--dsv-fg) 15%,transparent); height:min(68vh,572px); overflow-anchor:none; scrollbar-width:thin; scroll-padding-block:10px; }
.dsv-popover,.dsv-settings-global { --dsv-settings-ink:var(--dsv-fg); --dsv-settings-sub:var(--dsv-fg2); --dsv-settings-soft:color-mix(in srgb,var(--dsv-card2) 60%,var(--dsv-card)); --dsv-settings-active:color-mix(in srgb,var(--dsv-accent) 65%,var(--dsv-fg)); }
.dsv-settings-global.dsv-scope { height:auto; min-height:0; color:var(--dsv-fg); background:transparent; width:100%; min-width:0; }
.dsv-settings-head,.dsv-settings-titlewrap,.dsv-settings-topline,.dsv-settings-actions,.dsv-setting-origin-line,.dsv-setting-origin-actions{display:flex;align-items:center;min-width:0;gap:7px}
.dsv-settings-head {justify-content:space-between; margin-bottom:5px}
.dsv-settings-titlewrap{gap:8px}
.dsv-settings-head-icon,.dsv-settings-gicon{display:inline-grid;place-items:center;flex:none;color:var(--dsv-settings-sub)}
.dsv-settings-head-icon{width:28px;height:28px;border-radius:8px;background:var(--dsv-settings-soft);color:var(--dsv-settings-ink)}
.dsv-settings-head .dsv-pop-title{font-size:16px;font-weight:650;line-height:1.4;letter-spacing:-.015em;margin:0;color:var(--dsv-settings-ink)}
.dsv-settings-close{border:0;display:grid;place-items:center;cursor:pointer;width:30px;height:30px;border-radius:7px;color:var(--dsv-settings-sub);background:transparent}
.dsv-settings-close:hover,.dsv-settings-group>summary:hover{background:var(--dsv-settings-soft)}
.dsv-settings-context,.dsv-settings-note,.dsv-settings-receiver,.dsv-setting-origin-line,.dsv-settings-source,.dsv-model-result-id,.dsv-model-count{color:var(--dsv-settings-sub);font-size:12px;line-height:1.5;overflow-wrap:anywhere}
.dsv-settings-context{margin:0 0 11px}
.dsv-settings-main{min-width:0;overflow-wrap:anywhere}
.dsv-settings-main p,.dsv-settings-body p{margin:0}
.dsv-settings-overview{border:1px solid var(--dsv-hairline);border-radius:11px;background:var(--dsv-settings-soft);padding:10px 11px}
.dsv-settings-topline{align-items:flex-start;justify-content:space-between;column-gap:6px}
.dsv-settings-current-label{min-width:0}
.dsv-settings-eyebrow{display:block;line-height:1.4;font-size:12px;font-weight:550;color:var(--dsv-settings-sub)}
.dsv-settings-current{font-size:16px;font-weight:650;line-height:1.45;display:block;overflow-wrap:anywhere;color:var(--dsv-settings-ink)}
.dsv-settings-tag{display:inline-flex;align-items:center;gap:4px;flex-shrink:0;font-size:11.5px;line-height:1.5;color:var(--dsv-settings-sub);border-radius:50px;padding:2px 5px;background:var(--dsv-card)}
.dsv-settings-dot{width:5px;height:5px;border-radius:50%;background:currentColor}
.dsv-settings-receiver{margin-top:4px}
.dsv-settings-overview-bottom {margin-top:7px;display:flex;align-items:start;flex-wrap:wrap;gap:2px 12px;font-size:12px;color:var(--dsv-settings-sub);line-height:1.5}
.dsv-settings-overview-bottom b {font-weight:570;color:var(--dsv-settings-ink)}
.dsv-setting-origin-line,.dsv-setting-origin-actions {align-items:center;flex-wrap:wrap;gap:4px 8px}
.dsv-setting-origin-line{margin-top:3px}
.dsv-setting-origin-line>span+span{border-inline-start:1px solid var(--dsv-border);padding-inline-start:8px;font-variant-numeric:tabular-nums}
.dsv-settings-import{appearance:none;cursor:pointer;min-height:36px;width:100%;display:flex;align-items:center;gap:8px;padding:6px 10px;margin:9px 0 6px;background:color-mix(in srgb,var(--dsv-accent) 13%,var(--dsv-card));border:1px solid color-mix(in srgb,var(--dsv-accent) 38%,var(--dsv-card));border-radius:8px;color:var(--dsv-settings-ink);font-weight:620!important}
.dsv-settings-import svg{color:var(--dsv-settings-active)}
.dsv-settings-import>span:last-child{margin-inline-start:auto}.dsv-settings-import:hover{background:color-mix(in srgb,var(--dsv-accent) 19%,var(--dsv-card))}.dsv-settings-import:disabled{opacity:.6;cursor:default}
.dsv-settings-group{border-bottom:1px solid var(--dsv-hairline);min-width:0;color:var(--dsv-settings-ink)}
.dsv-settings-group>summary{list-style:none;cursor:pointer;min-height:38px;display:flex;align-items:center;gap:8px;padding:5px 3px;border-radius:5px}
.dsv-settings-group>summary::marker,.dsv-settings-group>summary::-webkit-details-marker{display:none;content:''}
.dsv-settings-gicon{width:18px}.dsv-settings-group-title{min-width:0;font-size:13px;line-height:1.45;font-weight:600}
.dsv-settings-group-value{font-size:11.5px;line-height:1.45;color:var(--dsv-settings-sub);margin-inline-start:auto;overflow-wrap:anywhere}
.dsv-settings-chevron{color:var(--dsv-settings-sub);display:flex;align-items:center;flex:none;margin-inline-start:auto}.dsv-settings-group-value+.dsv-settings-chevron{margin-inline-start:0}
.dsv-settings-chevron svg {width:12px;height:12px}.dsv-settings-group[open]>summary .dsv-settings-chevron{transform:rotate(90deg)}
.dsv-settings-body{display:grid;gap:9px;min-width:0;padding:3px 2px 13px}
.dsv-settings-group[open]>.dsv-settings-body{animation:none}
.dsv-settings-body .dsv-settings-group{border-bottom:0;border-block-start:1px solid var(--dsv-hairline)}.dsv-settings-body .dsv-settings-group .dsv-settings-group-title{font-size:12px}
.dsv-settings-field {display:grid;gap:4px;font-size:12.5px;line-height:1.5;font-weight:570;color:var(--dsv-settings-ink);min-width:0;max-width:100%}
.dsv-settings-field>input,.dsv-settings-field>.dsv-select {box-sizing:border-box;display:block;width:100%;max-width:100%;min-width:0;border:1px solid var(--dsv-border);border-radius:7px;padding:6px 8px;min-height:32px;color:var(--dsv-settings-ink);background:var(--dsv-bg);font:inherit;font-weight:400}
.dsv-settings-field>input::placeholder{color:var(--dsv-settings-sub);opacity:1}
.dsv-settings-body .dsv-btn{min-height:30px;white-space:normal;border-color:var(--dsv-hairline);border-radius:7px;height:auto}
.dsv-settings-body .dsv-btn.is-quiet{border-color:transparent}.dsv-settings-actions{flex-wrap:wrap}
.dsv-settings-secondary{justify-self:start}.dsv-settings-subhead{color:var(--dsv-settings-ink);font-size:13px;font-weight:600}
.dsv-model-results{display:grid;gap:3px;max-height:198px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;min-width:0;padding:2px;border:1px solid var(--dsv-border);border-radius:8px}
.dsv-model-result{width:100%;display:flex;align-items:center;gap:5px;padding:6px 7px;background:transparent;border:1px solid transparent;border-radius:5px;text-align:start;cursor:pointer;min-height:36px;color:var(--dsv-settings-ink)}
.dsv-model-result:hover{background:var(--dsv-settings-soft)}.dsv-model-result[aria-pressed=true]{border-color:var(--dsv-settings-active);background:color-mix(in srgb,var(--dsv-accent) 10%,var(--dsv-card))}
.dsv-model-result-words{display:grid;gap:1px;min-width:0;flex:1}.dsv-model-result-name{font-size:13px;line-height:1.4;font-weight:600;overflow-wrap:anywhere}
.dsv-model-choice{width:15px;height:15px;display:grid;place-content:center;flex:none;border-radius:50%;border:1px solid var(--dsv-border);color:var(--dsv-settings-active);font-size:11px}.dsv-model-result[aria-pressed=true] .dsv-model-choice{border-color:currentColor}
.dsv-source-action{padding:1px 2px;border:0;background:transparent;color:var(--dsv-settings-active)!important;text-decoration:underline;text-underline-offset:2px;font-size:12px!important;min-height:24px;cursor:pointer}
.dsv-settings-reset,.dsv-settings-notice,.dsv-settings-alert,.dsv-settings-confirm,.dsv-settings-apply{display:grid;gap:6px;padding:9px 10px;border-radius:8px;overflow-wrap:anywhere;font-size:12.5px;line-height:1.5}
.dsv-settings-reset{justify-items:start;padding-inline:0}.dsv-settings-notice,.dsv-settings-confirm{background:var(--dsv-settings-soft)}.dsv-settings-apply{background:color-mix(in srgb,var(--dsv-accent) 8%,var(--dsv-card));border:1px solid var(--dsv-hairline)}
.dsv-settings-alert{color:var(--dsv-fg);background:color-mix(in srgb,var(--dsv-warn) 9%,var(--dsv-card));border-inline-start:3px solid var(--dsv-warn);margin:6px 0}
.dsv-settings-apply>.dsv-btn,.dsv-settings-reset>.dsv-btn {justify-self:start}
.dsv-inline-details>summary,.dsv-usage-detail>summary{cursor:pointer;color:var(--dsv-settings-ink);font-weight:550;font-size:12.5px}.dsv-inline-details[open]>summary,.dsv-usage-detail[open]>summary{margin-bottom:5px}
.dsv-usage-summary{display:grid;gap:5px}.dsv-usage-kpis{display:flex;flex-wrap:wrap;gap:4px 10px}.dsv-usage-detail{border-block-start:1px solid var(--dsv-hairline);padding-block-start:7px;margin-block-start:3px}
.dsv-popover :is(summary,button,input,select):focus-visible,.dsv-settings-global :is(summary,button,input,select):focus-visible{outline:2px solid var(--dsv-accent);outline-offset:1px}
@keyframes dsv-settings-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:translateY(0)}}
@media (prefers-reduced-motion: reduce){.dsv-popover,.dsv-settings-group[open]>.dsv-settings-body{animation:none!important;transition:none!important}}
@media (forced-colors: active) {.dsv-settings-import,.dsv-settings-overview,.dsv-model-result[aria-pressed=true]{border:1px solid ButtonText}.dsv-source-action{text-decoration:underline}}


/* R11.2: settings sections remain anchored and visibly distinct. The selected
   section's content does not compete with its shell for a second opacity fade. */
.dsv-popover [data-dsv-settings-tail]{height:0;pointer-events:none}
.dsv-settings-group{border:1px solid color-mix(in srgb,var(--dsv-fg) 16%,var(--dsv-card));border-radius:10px;margin-top:6px;background:var(--dsv-card);min-width:0}
.dsv-settings-group>summary{min-height:42px;padding:6px 9px;gap:9px;border-radius:9px;background:color-mix(in srgb,var(--dsv-fg) 3%,var(--dsv-card))}
.dsv-settings-group[open]{border-color:color-mix(in srgb,var(--dsv-fg) 25%,var(--dsv-card))}
.dsv-settings-group[open]>summary{border-radius:9px 9px 0 0;background:color-mix(in srgb,var(--dsv-fg) 7%,var(--dsv-card));box-shadow:inset 3px 0 0 var(--dsv-settings-active)}
.dsv-settings-group-title{font-size:13px;font-weight:650}
.dsv-settings-gicon{width:25px;height:25px;border-radius:6px;background:var(--dsv-settings-soft);color:var(--dsv-fg)}
.dsv-settings-group[open]>.dsv-settings-body{padding:11px 10px 12px;gap:9px;border-top:1px solid var(--dsv-hairline)}
.dsv-settings-body .dsv-settings-group{margin-top:2px;border:1px solid var(--dsv-hairline);background:transparent}
.dsv-settings-body .dsv-settings-group>summary{min-height:32px;padding:3px 6px;background:transparent}
.dsv-settings-body .dsv-settings-group[open]>summary{box-shadow:none}.dsv-settings-body .dsv-settings-group .dsv-settings-gicon{width:18px;height:18px;background:transparent}
.dsv-settings-group[data-settings-group="verification"]{margin-top:10px}
@media (forced-colors:active){.dsv-settings-group,.dsv-settings-group[open]{border-color:ButtonText}.dsv-settings-group[open]>summary{border-inline-start:3px solid Highlight}}


${R113_NAV_CSS}
${R113_MAP_CSS}
${LANE_CSS}
${PLAYBACK_CSS}
/* R11.4.8: summary mode, effective-state facts and capability evidence. */
.dsv-mode-group{border:0;margin:0;padding:0;min-width:0;display:grid;gap:5px}
.dsv-mode-group>legend{font-size:12.5px;line-height:1.5;font-weight:570;color:var(--dsv-settings-ink);padding:0;margin:0 0 4px}
.dsv-mode-options{display:grid;gap:5px;min-width:0}
.dsv-mode-option{display:flex;align-items:flex-start;gap:8px;min-width:0;padding:7px 9px;border:1px solid var(--dsv-border);border-radius:8px;background:var(--dsv-card);color:var(--dsv-settings-ink);cursor:pointer}
.dsv-mode-option:hover{background:var(--dsv-settings-soft)}
.dsv-mode-option:has(input:checked){border-color:var(--dsv-settings-active);background:color-mix(in srgb,var(--dsv-accent) 9%,var(--dsv-card))}
.dsv-mode-option:has(input:focus-visible){outline:2px solid var(--dsv-accent);outline-offset:1px}
.dsv-mode-option:has(input:disabled){cursor:default;opacity:.72}
.dsv-mode-option>input{flex:none;width:16px;height:16px;margin:1px 0 0;accent-color:var(--dsv-accent)}
.dsv-mode-option-body{display:grid;gap:2px;min-width:0;flex:1}
.dsv-mode-option-title{display:block;font-size:12.5px;line-height:1.45;font-weight:620;color:var(--dsv-settings-ink);overflow-wrap:anywhere}
.dsv-mode-option-desc{display:block;font-size:11.5px;line-height:1.55;color:var(--dsv-settings-sub);overflow-wrap:anywhere}
.dsv-mode-boundary{display:block;margin-top:3px;padding-top:4px;border-top:1px dashed var(--dsv-hairline);font-size:11.5px;line-height:1.55;color:var(--dsv-settings-sub);overflow-wrap:anywhere}
.dsv-actual-facts{display:grid;gap:3px;min-width:0;margin-top:7px;padding-top:7px;border-top:1px solid var(--dsv-hairline)}
.dsv-actual-heading{font-size:11.5px;font-weight:650;line-height:1.45;letter-spacing:.01em;color:var(--dsv-settings-ink)}
.dsv-actual-row{display:block;min-width:0;font-size:12px;line-height:1.55;color:var(--dsv-settings-sub);overflow-wrap:anywhere}
.dsv-actual-row b{font-weight:570;color:var(--dsv-settings-ink)}
.dsv-actual-note{display:inline;font-size:11.5px;line-height:1.55;color:var(--dsv-settings-sub);overflow-wrap:anywhere}
.dsv-actual-row .dsv-actual-note{margin-inline-start:4px}
.dsv-actual-degraded{display:block;padding:4px 7px;border-radius:6px;background:color-mix(in srgb,var(--dsv-warn) 9%,var(--dsv-card));border-inline-start:2px solid var(--dsv-warn);color:var(--dsv-fg)}
.dsv-capability{display:grid;gap:7px;min-width:0;padding:9px 10px;border:1px solid var(--dsv-hairline);border-radius:9px;background:var(--dsv-settings-soft)}
.dsv-capability[data-state="stale"]{border-color:color-mix(in srgb,var(--dsv-warn) 46%,var(--dsv-border));background:color-mix(in srgb,var(--dsv-warn) 7%,var(--dsv-card))}
.dsv-capability[data-state="error"]{border-color:color-mix(in srgb,var(--dsv-warn) 46%,var(--dsv-border))}
.dsv-capability-head{display:flex;flex-wrap:wrap;align-items:center;gap:4px 7px;min-width:0}
.dsv-capability-title{font-size:12.5px;line-height:1.45;font-weight:650;color:var(--dsv-settings-ink)}
.dsv-capability-tag{display:inline-block;max-width:100%;padding:1px 7px;border-radius:50px;border:1px solid var(--dsv-hairline);background:var(--dsv-card);color:var(--dsv-settings-sub);font-size:11px;line-height:1.5;overflow-wrap:anywhere}
.dsv-capability-tag-line{margin:0;font-size:11.5px;line-height:1.55;font-weight:570;color:var(--dsv-settings-ink);overflow-wrap:anywhere}
.dsv-capability-summary{margin:0;font-size:12.5px;line-height:1.55;color:var(--dsv-settings-ink);overflow-wrap:anywhere}
.dsv-capability-rows{display:grid;gap:3px;margin:0;padding:0;min-width:0}
.dsv-capability-row{display:flex;flex-wrap:wrap;align-items:baseline;gap:1px 8px;min-width:0;margin:0;font-size:12px;line-height:1.5}
.dsv-capability-row dt{flex:0 0 auto;margin:0;color:var(--dsv-settings-sub);font-weight:400}
.dsv-capability-row dd{flex:1 1 auto;min-width:0;margin:0;color:var(--dsv-settings-ink);font-weight:570;overflow-wrap:anywhere}
.dsv-capability-row.is-recommendation{padding:5px 7px;border:1px solid var(--dsv-hairline);border-radius:7px;background:var(--dsv-card)}
.dsv-capability-row.is-recommendation dt{font-weight:550}
.dsv-capability-row[data-tone="muted"] dd{color:var(--dsv-settings-sub)}
.dsv-capability-note{margin:0;font-size:11.5px;line-height:1.55;color:var(--dsv-settings-sub);overflow-wrap:anywhere}
.dsv-capability-stale{display:grid;gap:3px;min-width:0;font-size:12px;line-height:1.55;color:var(--dsv-fg);overflow-wrap:anywhere}
.dsv-capability-details{display:grid;gap:5px;min-width:0;padding-top:3px;border-top:1px dashed var(--dsv-hairline);font-size:12px;line-height:1.55;color:var(--dsv-settings-sub);overflow-wrap:anywhere}
.dsv-capability-detail-list{display:grid;gap:3px;margin:2px 0 0;padding-inline-start:16px;font-size:11.5px;line-height:1.55;color:var(--dsv-settings-sub);overflow-wrap:anywhere}
.dsv-capability .dsv-settings-alert{margin:0}
@media (forced-colors: active){.dsv-mode-option,.dsv-capability,.dsv-capability-row.is-recommendation{border-color:ButtonText}}
${SETTINGS_NAV_CSS}
${R12_TASK_CSS}

.dsv-evidence-root .dsv-evidence.is-sheet{top:48px;bottom:12px;left:50%;height:auto;width:min(1080px,calc(100% - 28px));transform:translateX(-50%);border-radius:12px;border:1px solid var(--dsv-border2);animation:none}


.dsv-history-summary .dsv-history-conclusion{white-space:normal;overflow-wrap:anywhere;flex-basis:100%;font-size:13px;line-height:1.55}
.dsv-f5-archived{flex-basis:100%;color:var(--dsv-fg2);font-size:12px;line-height:1.6}
.dsv-f5-archived button{white-space:normal;text-align:start;display:block;overflow-wrap:anywhere}

${READING_MOTION}
`

export function installStyles(): () => void {
  if (typeof document === 'undefined') return () => {}
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null
  if (!el) { el = document.createElement('style'); el.id = STYLE_ID; document.head.appendChild(el) }
  el.textContent = VOYAGER_CSS
  return () => { /* style stays idempotent; removed only if still ours at unload */ }
}
