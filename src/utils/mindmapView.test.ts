import { describe, expect, it } from 'vitest'
import { expandAllMindmapBranches, getMindmapFoldedCounts, getMindmapNodeStructure, toggleMindmapBranch } from './editMindmapNode'
import { hasStableMindmapOrder, persistMindmapEdit, revealMindmapNode } from './mindmapView'

const source = 'mindmap\n 根\n  甲\n   甲一\n    主管复核\n  乙\n   主管复核\n  丙'
const fold = (text: string, ...indices: number[]) => indices.reduce((s, i) => toggleMindmapBranch(s, i)!, text)
const shared = fold(source, 4, 2, 1)

describe('脑图临时视图', () => {
  it('按完整树序号逐层展开命中路径，保留不相关的折叠节点', () => {
    expect(revealMindmapNode(shared, 3)).toEqual({ source: fold(source, 4), id: 'node_3' })
    expect(revealMindmapNode(shared, 5)).toEqual({ source: fold(source, 2, 1), id: 'node_3' })
    expect(revealMindmapNode(shared, 6)).toEqual({ source: shared, id: 'node_3' })
    expect(revealMindmapNode(shared, 7)).toBeNull()
  })
  it('仅改名保留序号，换序、删除和改变父级后不能依赖序号', () => {
    const original = getMindmapNodeStructure(source)
    const stable = (text: string) => hasStableMindmapOrder(original, getMindmapNodeStructure(text))
    expect(stable(source.replace('甲一', '甲二'))).toBe(true)
    expect(stable(source.replace('  乙', '  丁').replace('  丙', '  乙'))).toBe(false)
    expect(stable(source.replace('   甲一\n', ''))).toBe(false)
    expect(stable(source.replace('  丙', '   丙'))).toBe(false)
  })
  it('删除折叠分支后，原序号下的其他分支不会被误折叠', () => {
    const withoutA = source.slice(0, source.indexOf('  甲')) + source.slice(source.indexOf('  乙'))
    expect(persistMindmapEdit(fold(source, 1), withoutA)).toBe(withoutA)
    expect(persistMindmapEdit(shared, withoutA)).toBe(fold(withoutA, 1))
  })
  it('在本机折叠后改名，写回的源码仍完整', () => {
    expect(persistMindmapEdit(source, shared.replace('丙', '新组'))).toBe(source.replace('丙', '新组'))
  })
  it('在临时展开的分支下修改，写回时保留原来的共享折叠层级', () => {
    const edit = source.replace('主管复核', '总监复核')
    expect(persistMindmapEdit(shared, edit)).toBe(fold(edit, 4, 2, 1))
    const insert = source.replace('  甲\n', '  丁\n  甲\n')
    const result = persistMindmapEdit(shared, insert)!
    expect(expandAllMindmapBranches(result)).toBe(insert)
    expect([...getMindmapFoldedCounts(result).keys()]).toEqual([2, 3])
  })
})
