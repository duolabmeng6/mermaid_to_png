import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { gallery } from './src/data/gallery.ts'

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
    transformIndexHtml(html, { bundle }) {
      const tags = []
      for (const chunk of Object.values(bundle ?? {})) {
        if (chunk.type !== 'chunk') continue
        if (chunk.moduleIds.some(id => /\/(elkjs|@mermaid-js\/layout-elk|dagre-d3-es)\//.test(id)))
          throw new Error('Unexpected secondary layout dependency in ' + chunk.fileName)
        if (chunk.code.length > 500_000) throw new Error(chunk.fileName + ' exceeds 500 kB')
        // Start loading the default chart and its layout during HTML parsing.
        if (chunk.name !== 'mermaid-default' || html.includes(chunk.fileName)) continue
        tags.push({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: '', href: './' + chunk.fileName } })
      }
      return tags
    },
  }
}
export default defineConfig(({ mode }) => ({
  // Painting the quick-examples count must not fetch the whole catalog.
  define: { 'import.meta.env.STUDIO_GALLERY_COUNT': gallery.length },
  base: mode === 'production' ? '/mermaid_to_png/' : '/',
  plugins: [vue(), svgRegistry, mode !== 'offline' && diagramAssets()],
  build: {
    // Keep the editor entry under budget without changing the standalone HTML.
    rolldownOptions: mode === 'offline' ? {} : {
      output: {
        codeSplitting: {
          groups: [
            { name: 'icons', test: /\/@lucide\/|vite\/preload-helper\.js$/ },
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
    // Keep the original quick picks in one chunk and defer the large case collection.
    assetsInlineLimit: file => file.includes('/assets/examples/') ? !file.includes('/cn-') : undefined,
  },
}))
