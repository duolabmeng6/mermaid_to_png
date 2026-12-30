import { computed, shallowReactive, watch } from 'vue'
import { displayName, isLibraryName, type DavEntry } from '../utils/davEndpoint'
import type { WorkDocument } from '../utils/workDocuments'
import type { useDavDirectory } from './useDavDirectory'

// The path is the sync identity. Titles come from local associations or from
// files explicitly read in this session, never a GET for every picker row.
export function useDavTitles(directory: ReturnType<typeof useDavDirectory>, byName: (name: string) => WorkDocument | undefined) {
  const cache = shallowReactive(new Map<string, { entry: DavEntry; title: string }>())
  watch(directory.connection, () => cache.clear(), { flush: 'sync' })
  watch(directory.entries, entries => {
    const files = new Map(entries.map(entry => [entry.name, entry]))
    for (const [name, { entry }] of cache) {
      const next = files.get(name)
      if (!next || (!entry.etag ? entry !== next : entry.etag !== next.etag)) cache.delete(name)
    }
  }, { flush: 'sync' })
  function remember(entry: DavEntry, title: string) {
    if (directory.entries.value.includes(entry)) cache.set(entry.name, { entry, title })
  }
  function known(item: DavEntry) {
    return byName(item.name)?.title ?? cache.get(item.name)?.title
  }
  const title = (item: DavEntry) => known(item) ?? displayName(item)
  const alias = (item: DavEntry) => title(item) !== displayName(item) ? displayName(item) : ''
  const matches = (item: DavEntry, key: string) => item.name.toLowerCase().includes(key) ||
    !!known(item)?.toLowerCase().includes(key)
  const unknown = computed(() => directory.entries.value.filter(item => !isLibraryName(item.name) && !known(item)))
  return { remember, title, alias, matches, unknown }
}
