import type { SystemConfig } from './davSettings'

export const CONFIG_LINK_KEY = 'mermaid-image-studio:config-sync:v1'
export interface ConfigLink {
  account: string
  automatic: boolean
  includeKey: boolean
  last?: { local: string; remote: string; at: number }
}

// A browser's AI profile is shared across documents. Only one destination may
// be armed at a time, even when other tabs have a different WebDAV connection.
export function configLink(account: string): ConfigLink {
  const initial = { account, automatic: false, includeKey: false }
  try {
    const stored = JSON.parse(localStorage.getItem(CONFIG_LINK_KEY) ?? 'null')
    if (!account || stored?.account !== account) return initial
    const { last } = stored
    return {
      account, automatic: stored.automatic === true, includeKey: stored.includeKey === true,
      last: last && /^[0-9a-f]{64}$/.test(last.local) && /^[0-9a-f]{64}$/.test(last.remote) &&
        Number.isSafeInteger(last.at) ? { local: last.local, remote: last.remote, at: last.at } : undefined,
    }
  } catch { return initial }
}

export function configPlan(link: ConfigLink, local: string, remote?: string) {
  if (!remote) return link.last ? 'missing' : 'upload'
  if (local === remote) return 'equal'
  if (!link.last) return 'choose'
  const changed = link.last.local !== local
  if (link.last.remote !== remote) return changed ? 'conflict' : 'download'
  return changed ? 'upload' : 'equal'
}

// Never silently erase a saved service or key, or route future prompts to a
// different endpoint. The user can still approve these changes in settings.
export function requiresReview(action: 'upload' | 'download', local: SystemConfig, remote: SystemConfig) {
  const here = local.assistant
  const there = remote.assistant
  if (action === 'upload') return !!there && (!here || !!there.apiKey && !here.apiKey)
  return here?.base !== there?.base || !!here?.apiKey && !there?.apiKey
}
