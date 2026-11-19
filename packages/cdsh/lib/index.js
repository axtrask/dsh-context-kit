/**
 * cdsh v0.3.0 — host half.
 *
 * Every bit of visual work happens in the browser half (./client.js):
 *   - region -> theme resolution and CSS emission,
 *   - region-scoped <style> injection under data-plugin ownership,
 *   - the settings panel.
 *
 * The host half exists so the loader row resolves and mounts, and so this
 * row's `config` reaches the page as window.__CDSH_CONFIG__. That is the only
 * supported way to tune the browser half from cordis.patch.yml without a
 * rebuild:
 *
 *   - id: cdsh
 *     config:
 *       motion:                    # legacy flat-flow timing layer
 *         enabled: true            # false disables that layer
 *         diagnostics: false       # true writes <html> diagnostics (debug only)
 *         syncMs: 90               # label refresh interval, small transcripts
 *         syncSlowMs: 600          # label refresh interval, large transcripts
 *         largeFlowCells: 80       # transcript size that switches to syncSlowMs
 *         morphCooldownMs: 260     # per-cell quiet period between morphs
 *         morphMaxConcurrent: 12   # concurrent geometry transitions
 *       toolMotion:                # live grouped-process grid + motion adapter
 *         enabled: true            # false installs no observer at all
 *         animate: true            # false = grid + clocks, zero layout reads
 *         offscreen: true          # skip offscreen flows (long-session fix)
 *         timeLabels: true         # paint the recorded completion clock
 *         timeSource: true         # subscribe to the projection for clocks
 *         maxAnimations: 24        # per-flush animation budget, 0 = unlimited
 *
 * Values are validated against a whitelist of keys and primitive types, so a
 * typo is dropped instead of breaking the page.
 */
export const name = "cdsh"

const MOTION_KEYS = ["enabled", "diagnostics", "syncMs", "syncSlowMs", "largeFlowCells", "morphCooldownMs", "morphMaxConcurrent"]
const TOOL_MOTION_KEYS = ["enabled", "animate", "offscreen", "timeLabels", "timeSource", "maxAnimations"]
const CONFIG_SECTIONS = [["motion", MOTION_KEYS], ["toolMotion", TOOL_MOTION_KEYS]]

/** Keep only the primitive tunables the browser half understands. */
function pickSection(config, name, keys) {
  const source = config !== null && typeof config === "object" && config[name] !== null && typeof config[name] === "object" ? config[name] : null
  if (source === null) return null
  const out = {}
  let count = 0
  for (const key of keys) {
    const value = source[key]
    if (typeof value === "boolean") { out[key] = value; count += 1 }
    else if (typeof value === "number" && Number.isFinite(value)) { out[key] = value; count += 1 }
  }
  return count === 0 ? null : out
}

/** Assemble the whitelisted sections, dropping empty ones. */
function pickConfig(config) {
  const payload = {}
  let sections = 0
  for (const entry of CONFIG_SECTIONS) {
    const picked = pickSection(config, entry[0], entry[1])
    if (picked !== null) { payload[entry[0]] = picked; sections += 1 }
  }
  return sections === 0 ? null : payload
}

/** One script tag, placed as early in <head> as the document allows. */
function injectionTag(payload) {
  return "<script>window.__CDSH_CONFIG__=Object.assign(window.__CDSH_CONFIG__||{}," + JSON.stringify(payload) + ")</script>"
}

function injectIntoIndex(html, tag) {
  if (typeof html !== "string") return html
  const head = html.search(/<head[^>]*>/i)
  if (head < 0) return tag + html
  const close = html.indexOf(">", head)
  if (close < 0) return tag + html
  return html.slice(0, close + 1) + tag + html.slice(close + 1)
}

export function apply(ctx, config) {
  // No config: nothing to forward, and no host surface is touched.
  const payload = pickConfig(config)
  if (payload === null) return
  const server = ctx && (ctx.webServer || (typeof ctx.get === "function" ? ctx.get("webServer") : undefined))
  if (!server || typeof server.tapIndex !== "function") return
  const tag = injectionTag(payload)
  const off = server.tapIndex(function (html) {
    try { return injectIntoIndex(html, tag) } catch (error) { return html }
  })
  if (typeof off === "function" && ctx && typeof ctx.effect === "function") ctx.effect(function () { return off })
}
