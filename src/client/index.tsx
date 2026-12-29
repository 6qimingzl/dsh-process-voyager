import * as React from 'react'
import * as ReactDOM from 'react-dom'
import {bindLiveReadingRenderer} from './useLiveReadingGrant.ts'
import { LOCALE_NS, LOCALE_DICTS } from './locale.ts'
import { installStyles, STYLE_ID } from './styles.ts'
import { initRuntime, PROCESS_KIND } from './runtime.ts'
import { ProcessSidebar } from './components/ProcessSidebar.tsx'
import { GlobalSettingsPage } from './components/GlobalSettingsPage.tsx'
import { StatusCapsule } from './components/StatusCapsule.tsx'

export const inject = ['slots', 'locale']

export function apply(ctx: any): void {
  // The same host renderer already provides our evidence and panorama portals.
  bindLiveReadingRenderer(ReactDOM)
  initRuntime(ctx)
  ctx.effect(() => {
    const cleanup = installStyles()
    return () => {
      try { cleanup?.() } catch { /* ignore */ }
      const el = document.getElementById(STYLE_ID)
      if (el && el.parentNode) el.parentNode.removeChild(el)
    }
  }, 'dsh-process-voyager: styles')

  if (ctx.locale && typeof ctx.locale.register === 'function') {
    try {
      ctx.effect(() => ctx.locale.register(LOCALE_NS, LOCALE_DICTS), 'dsh-process-voyager: locale dictionaries')
    } catch (e) { console.warn('[dsh-process-voyager] locale registration failed', e) }
  }
  const bound = typeof ctx.locale?.bind === 'function' ? ctx.locale.bind(LOCALE_NS) : ((key: string) => key)
  const t = (key: string): string => {
    let value: unknown
    try { value = bound(key) } catch { /* fall through */ }
    if (typeof value === 'string' && value && value !== key) return value
    return LOCALE_DICTS.zh[key] ?? key
  }

  // Official rc.2 root-list seam, projected both by Settings and the plugin inspector.
  // The owner slot provides close(), not a session or proof of access. Registration has no I/O.
  try {
    ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
      name: 'settings.section', id: PROCESS_KIND, order: 65, label: () => t('global.nav'),
    }, (props: {close?: () => void} = {}) => React.createElement(GlobalSettingsPage, {close: props.close, t}))),
    'dsh-process-voyager: native settings section')
  } catch (e) { console.warn('[dsh-process-voyager] register settings section failed', e) }

  // Primary workspace: an extension tab in the built-in right sidebar.
  const sidebarHandle = ctx.inject(['sidebarRightTabs'], (scoped: any) => {
    const disposers: Array<() => void> = []
    const remember = (d: unknown) => { if (typeof d === 'function') disposers.push(d as () => void) }
    try {
      remember(scoped.sidebarRightTabs.register({
        id: PROCESS_KIND,
        kind: PROCESS_KIND,
        title: () => t('tab.title'),
        guide: [{ id: PROCESS_KIND, order: 32, title: () => t('tab.title'), description: () => t('tab.guide') }],
      }))
      remember(scoped.slots.inject('sidebar.right.pane.tab', () => scoped.slots.register({
        name: 'sidebar.right.pane.tab', key: PROCESS_KIND, locale: LOCALE_NS,
      }, (props: any) => {
        const sid = props?.sessionId ?? props?.session?.id
        return sid ? React.createElement(ProcessSidebar, { sessionId: String(sid), t }) : null
      })))
      remember(scoped.slots.inject('sidebar.right.pane.tab.title', () => scoped.slots.register({
        name: 'sidebar.right.pane.tab.title', key: PROCESS_KIND, locale: LOCALE_NS,
      }, () => React.createElement('span', null, t('tab.title')))))
    } catch (e) {
      console.warn('[dsh-process-voyager] register sidebar tab failed', e)
      for (const d of disposers) { try { d() } catch { /* ignore */ } }
      return () => {}
    }
    return () => { for (const d of disposers.reverse()) { try { d() } catch { /* ignore */ } } }
  })
  ctx.effect(() => () => {
    try {
      if (typeof sidebarHandle === 'function') (sidebarHandle as () => void)()
      else if (sidebarHandle && typeof sidebarHandle.dispose === 'function') sidebarHandle.dispose()
    } catch { /* ignore */ }
  }, 'dsh-process-voyager: sidebar registration')

  // Lightweight session header status capsule (additive, title-adjacent).
  try {
    ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
      name: 'conversation.session.header.actions', id: 'voyager-status', order: 35, locale: LOCALE_NS,
      label: () => t('tab.title'),
    }, (props: any) => {
      const sid = props?.sessionId ?? props?.session?.id
      return sid ? React.createElement(StatusCapsule, { sessionId: String(sid), t }) : null
    })), 'dsh-process-voyager: header capsule')
  } catch (e) { console.warn('[dsh-process-voyager] register header capsule failed', e) }
}
