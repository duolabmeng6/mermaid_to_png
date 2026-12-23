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

export interface NodeSizing {
  look?: 'handDrawn'
  /** Preserve legacy documents on round trip. No renderer selection. */
  engine?: 'elk'
  width: number | null
  padding: number | null
  fontSize: number | null
  nodeSpacing: number | null
  rankSpacing: number | null
}

export const appearanceLimits = {
  width: [40, 2000],
  padding: [0, 100],
  fontSize: [10, 48],
  nodeSpacing: [10, 300],
  rankSpacing: [10, 300],
} as const

export function readDiagramAppearance(value: unknown): NodeSizing {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const settings = Object.fromEntries(Object.entries(appearanceLimits).map(([key, [min, max]]) => {
    const number = source[key]
    return [key, typeof number === 'number' && Number.isFinite(number) &&
      Number.isInteger(number) && number >= min && number <= max ? number : null]
  })) as unknown as NodeSizing
  if (source.look === 'handDrawn') settings.look = source.look
  if (source.engine === 'elk') settings.engine = source.engine
  return settings
}

/** Only native Mermaid options; layout and label measurement remain Mermaid's responsibility. */
export function getAppearanceConfig(value: NodeSizing): MermaidConfig {
  const settings = readDiagramAppearance(value)
  return {
    ...(settings.fontSize !== null ? {
      fontSize: settings.fontSize,
      themeVariables: { fontSize: `${settings.fontSize}px` },
    } : {}),
    flowchart: {
      ...(settings.width !== null ? { wrappingWidth: settings.width } : {}),
      ...(settings.padding !== null ? { padding: settings.padding } : {}),
      ...(settings.nodeSpacing !== null ? { nodeSpacing: settings.nodeSpacing } : {}),
      ...(settings.rankSpacing !== null ? { rankSpacing: settings.rankSpacing } : {}),
    },
    mindmap: {
      ...(settings.width !== null ? { maxNodeWidth: settings.width } : {}),
      ...(settings.padding !== null ? { padding: settings.padding } : {}),
    },
  }
}
