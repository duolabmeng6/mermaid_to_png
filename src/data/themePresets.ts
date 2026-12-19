import type { MermaidBuiltInTheme, MermaidTheme, MermaidThemePreset } from '../types/diagram'

export const themeGroupLabels: Record<MermaidThemePreset['group'], string> = {
  classic: '官方经典',
  modern: '官方现代',
  color: '官方多彩',
  custom: '精选配色',
}

function builtIn(
  id: MermaidBuiltInTheme,
  name: string,
  description: string,
  group: Exclude<MermaidThemePreset['group'], 'custom'>,
  palette: MermaidThemePreset['palette'],
  backgroundColor = '#ffffff',
): MermaidThemePreset {
  return { id, name, description, group, mermaidTheme: id, backgroundColor, palette }
}

// Mermaid mindmaps repeat the same six pairs across twelve color slots.
const blueScale = ['#dbeafe', '#ccfbf1', '#e0e7ff', '#e0f2fe', '#ede9fe', '#dcfce7']
const blueLabels = ['#172554', '#134e4a', '#312e81', '#0c4a6e', '#4c1d95', '#14532d']
function mindmapColors(key: string, colors: string[]) {
  return Object.fromEntries(Array.from({ length: 12 }, (_, i) => [key + i, colors[i % colors.length]]))
}

export const mermaidThemePresets: readonly MermaidThemePreset[] = [
  builtIn('default', '经典紫', 'Mermaid 默认的柔和紫色风格', 'classic', ['#ECECFF', '#ffffde', '#333333']),
  builtIn('base', '米白纸张', '温和的纸张质感，适合文档配图', 'classic', ['#fff4dd', '#f2ffdd', '#0b0b0b'], '#f4f4f4'),
  builtIn('neutral', '黑白极简', '低干扰灰阶，适合正式文档', 'classic', ['#eeeeee', '#fbfbfb', '#666666']),
  builtIn('forest', '森林绿', '清新的自然绿色层次', 'classic', ['#cde498', '#cdffb2', '#321b67']),
  builtIn('dark', '深夜黑', '经典深色主题，适合暗色演示', 'classic', ['#1f2020', '#484949', '#e0dfdf'], '#333333'),
  builtIn('neo', 'Neo 浅色', 'Mermaid 新版现代浅色风格', 'modern', ['#cccccc', '#7373ef', '#000000']),
  builtIn('neo-dark', 'Neo 深色', '现代深色界面与高对比连线', 'modern', ['#1f2020', '#444b4b', '#cccccc'], '#333333'),
  builtIn('redux', 'Redux 浅色', '规整克制的编辑器式浅色主题', 'modern', ['#cccccc', '#F9F9FB', '#28253D']),
  builtIn('redux-dark', 'Redux 深色', '沉稳的编辑器式深色主题', 'modern', ['#1f2020', '#1E1A2E', '#cccccc'], '#333333'),
  builtIn('redux-color', 'Redux 多彩', '浅色背景下的多节点彩色区分', 'color', ['#f4a8ff', '#46ecd5', '#ffb86a']),
  builtIn('redux-dark-color', 'Redux 多彩深色', '深色背景下的明亮彩色节点', 'color', ['#f4a8ff', '#46ecd5', '#ffb86a'], '#333333'),
  custom('business-blue', '商务蓝', '清晰专业，适合流程与方案汇报', {
    background: '#f8fafc', primary: '#dbeafe', secondary: '#e0f2fe', tertiary: '#eef2ff',
    border: '#2563eb', text: '#172554', line: '#475569', cluster: '#f1f5f9',
  }, { ...mindmapColors('cScale', blueScale), ...mindmapColors('cScaleLabel', blueLabels) }),
  custom('twilight-violet', '暮光紫', '柔和紫罗兰，适合产品与创意图表', {
    background: '#faf7ff', primary: '#ede9fe', secondary: '#fae8ff', tertiary: '#f3e8ff',
    border: '#7c3aed', text: '#3b0764', line: '#6b7280', cluster: '#f5f3ff',
  }),
  custom('mint-green', '薄荷青', '轻盈清爽，适合业务流与状态图', {
    background: '#f7fffc', primary: '#d1fae5', secondary: '#cffafe', tertiary: '#ecfdf5',
    border: '#059669', text: '#064e3b', line: '#475569', cluster: '#ecfdf5',
  }),
  custom('sunset-orange', '暖阳橙', '温暖醒目，适合重点路径与决策图', {
    background: '#fffaf5', primary: '#ffedd5', secondary: '#fef3c7', tertiary: '#fff7ed',
    border: '#ea580c', text: '#7c2d12', line: '#57534e', cluster: '#fff7ed',
  }),
]

const presetsById = new Map(mermaidThemePresets.map((preset) => [preset.id, preset]))
const darkThemeIds = new Set<MermaidTheme>([
  'dark',
  'neo-dark',
  'redux-dark',
  'redux-dark-color',
])

export function getThemePreset(theme: MermaidTheme): MermaidThemePreset {
  return presetsById.get(theme) ?? mermaidThemePresets[0]
}

export function isMermaidTheme(value: unknown): value is MermaidTheme {
  return typeof value === 'string' && presetsById.has(value as MermaidTheme)
}

export function isDarkMermaidTheme(theme: MermaidTheme): boolean {
  return darkThemeIds.has(theme)
}

function custom(
  id: Exclude<MermaidTheme, MermaidBuiltInTheme>,
  name: string,
  description: string,
  colors: {
    background: string
    primary: string
    secondary: string
    tertiary: string
    border: string
    text: string
    line: string
    cluster: string
  },
  extra?: MermaidThemePreset['themeVariables'],
): MermaidThemePreset {
  const themeVariables = {
    background: colors.background,
    primaryColor: colors.primary,
    secondaryColor: colors.secondary,
    tertiaryColor: colors.tertiary,
    primaryBorderColor: colors.border,
    secondaryBorderColor: colors.border,
    tertiaryBorderColor: colors.border,
    primaryTextColor: colors.text,
    secondaryTextColor: colors.text,
    tertiaryTextColor: colors.text,
    textColor: colors.text,
    nodeTextColor: colors.text,
    lineColor: colors.line,
    arrowheadColor: colors.line,
    defaultLinkColor: colors.line,
    clusterBkg: colors.cluster,
    clusterBorder: colors.border,
    titleColor: colors.text,
    edgeLabelBackground: colors.background,
    mainBkg: colors.primary,
    nodeBorder: colors.border,
    ...extra,
  }
  return {
    id, name, description, group: 'custom', mermaidTheme: 'base', backgroundColor: colors.background,
    palette: [colors.primary, colors.secondary, colors.border], themeVariables,
  }
}
