declare const __DSV_BUILD_ID__:string
export const BUILD_ID=typeof __DSV_BUILD_ID__==='string'?__DSV_BUILD_ID__:'R12-unbuilt'

/** Accepted public build diagnostics, never arbitrary host-provided text. */
export function validBuildIdentity(value:unknown,allowDev=BUILD_ID.startsWith('R12-dev-')):value is string{return typeof value==='string'&&(/^R[0-9]{1,3}(?:\.[0-9]{1,3}){0,3}-[0-9a-f]{16}$/.test(value)||(allowDev&&/^R12-dev-[0-9a-f]{16}$/.test(value)))}
