import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { gallery, initialPreviews } from './src/data/gallery.ts'

const quickImages = gallery.slice(0, initialPreviews).map(item => '/' + item.id + '.webp')

// The editor, its exports and thumbnails all consume SVG. Let Mermaid 13
// infer SVG-only formats from its existing registry, keeping every diagram.
const svgRegistry: Plugin = {
  name: 'studio-svg-registry',
  apply: 'build',
  transform: {
    filter: { id: /\/mermaid\/dist\/generated\/registry\.gen\.js$/ },
    handler(code) { return code.replace(/^ +loadAscii: textLoader\(.+\),\r?\n/gm, '') },
  },
  generateBundle(_, bundle) {
    for (const file of Object.values(bundle)) {
      if (file.type === 'chunk' && file.moduleIds.some(id => id.includes('/mermaid/dist/ascii/')))
        throw new Error('Unexpected Mermaid character renderer in ' + file.fileName)
    }
  },
}

function diagramAssets(): Plugin {
  return {
    name: 'diagram-assets',
    apply: 'build',
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue
        if (chunk.moduleIds.some(id => /\/(elkjs|@mermaid-js\/layout-elk|dagre-d3-es)\//.test(id)))
          throw new Error('Unexpected secondary layout dependency in ' + chunk.fileName)
        if (chunk.code.length > 500_000) throw new Error(chunk.fileName + ' exceeds 500 kB')
      }
    },
  }
}
export default defineConfig(({ mode }) => ({
  // Painting the quick-examples count must not fetch the whole catalog.
  // The studio and Lucide use setup(). Omit the unused Options API from both editions.
  define: { __VUE_OPTIONS_API__: false, 'import.meta.env.STUDIO_GALLERY_COUNT': gallery.length },
  base: mode === 'production' ? '/mermaid_to_png/' : '/',
  plugins: [vue(), svgRegistry, mode !== 'offline' && diagramAssets()],
  build: {
    // Supported desktop browsers preload native modules. Start from the workspace itself.
    modulePreload: { polyfill: false },
    // Keep the editor entry under budget without changing the standalone HTML.
    rolldownOptions: mode === 'offline' ? {} : {
      output: {
        codeSplitting: {
          groups: [
            // Keep Vue and compression shared with optional tools. A separate
            // group keeps the dynamic import helper out of the engine.
            { name: 'runtime', test: /\/(@vue|fflate)\/|vite\/preload-helper\.js$/, priority: 30 },
            { name: 'workspace', test: /\/src\/(?:App\.vue|main\.ts)|\/index\.html$/, priority: 20 },
            // Merge the static dependencies of the default Mermaid 13 pipeline.
            // Other diagrams and hand-drawn styling stay lazy.
            {
              name: 'mermaid-default',
              test: id => id.endsWith('/src/utils/mermaidEngine.ts')
                || /\/(?:mermaid|@mermaid-js\/diagram-flowchart)\/dist\/index\.js$/.test(id)
                || /\/@mermaid-js\/core\/dist\/(?:layout\/(?:tree\/)?index|theme\/specs\/base)\.js$/.test(id),
            },
          ],
        },
      },
    },
    // Bundle the first screen. Other thumbnails can be cached independently.
    assetsInlineLimit: file => file.includes('/assets/examples/') ? quickImages.some(path => file.endsWith(path)) : undefined,
  },
}))
