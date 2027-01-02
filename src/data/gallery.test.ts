import { expect, it } from 'vitest'
import { chineseExamples } from './chineseExamples'
import { gallery } from './gallery'
import { isDiagramSource } from '../utils/mermaidSourceLines'
import { extractMermaidBlocks } from '../utils/extractMermaidBlocks'

it('keeps Live examples unique by type and title with matching previews', () => {
  expect(Number(import.meta.env.STUDIO_GALLERY_COUNT)).toBe(gallery.length)
  expect(chineseExamples).toHaveLength(83)
  expect(new Set(chineseExamples.map(c => c.category)).size).toBe(35)
  expect(new Set(chineseExamples.map(c => c.category + '/' + c.title)).size).toBe(83)
  const images = import.meta.glob('../assets/examples/*.webp')
  expect(new Set(gallery.map(c => c.id)).size).toBe(gallery.length)
  for (const item of gallery) {
    expect(images['../assets/examples/' + item.id + '.webp'], item.name).toBeDefined()
    const blocks = extractMermaidBlocks(item.code)
    expect(blocks.length, item.name).toBeGreaterThan(0)
    for (const { code } of blocks) expect(isDiagramSource(code), item.name).toBe(true)
  }
})
