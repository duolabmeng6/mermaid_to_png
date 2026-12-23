import type { MermaidConfig } from 'mermaid'

import { diagramHeader } from './mermaidSourceLines'

function preamble(source: string) {
  return source.slice(0, diagramHeader(source)?.start ?? 0).replace(/^\s*%%(?!\{).*$/gm, '')
}

export function sourceLook(source: string) {
  return preamble(source).match(/(?:^|[,{\s])["']?look["']?\s*:\s*["']?(classic|handDrawn)\b/m)?.[1]
}

export function sourceEngine(source: string) {
  return preamble(source).match(/(?:^|[,{\s])["']?layout["']?\s*:\s*["']?([\w.-]+)/m)?.[1]
}

export const appearanceLimits = {
  width: [40, 2000],
  padding: [0, 100],
  fontSize: [10, 48],
  nodeSpacing: [10, 300],
  rankSpacing: [10, 300],
} as const

export type NodeSizing = Record<keyof typeof appearanceLimits, number | null> & {
  look?: 'handDrawn'
  /** Preserve legacy documents on round trip. No renderer selection. */
  engine?: 'elk'
}

const measures = Object.keys(appearanceLimits) as (keyof typeof appearanceLimits)[]

export function readDiagramAppearance(value: unknown): NodeSizing {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const settings = {} as NodeSizing
  for (const key of measures) {
    const n = source[key], [min, max] = appearanceLimits[key]
    settings[key] = typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max ? n : null
  }
  if (source.look === 'handDrawn') settings.look = source.look
  if (source.engine === 'elk') settings.engine = source.engine
  return settings
}

// The renderer has already taken a validated snapshot. Keep null fields out of
// Mermaid so an unset override does not mask a diagram's own configuration.
export function getAppearanceConfig({ width, fontSize, padding, nodeSpacing, rankSpacing }: NodeSizing): MermaidConfig {
  const inset = padding === null ? {} : { padding }
  return {
    ...(fontSize && { fontSize, themeVariables: { fontSize: fontSize + 'px' } }),
    flowchart: {
      ...inset, ...(width && { wrappingWidth: width }),
      ...(nodeSpacing && { nodeSpacing }), ...(rankSpacing && { rankSpacing }),
    },
    mindmap: { ...inset, ...(width && { maxNodeWidth: width }) },
  }
}
