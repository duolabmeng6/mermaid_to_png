import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

// Mermaid ships the Langium parser as one prebundled module. Keep it lazy
// and budget it separately without relaxing the limit for other JS chunks.
function diagramAssets(): Plugin {
  return {
    name: 'diagram-assets',
    apply: 'build',
    transformIndexHtml(html, { bundle }) {
      const tags = []
      for (const chunk of Object.values(bundle ?? {})) {
        if (chunk.type !== 'chunk') continue
        const parser = chunk.moduleIds.some(id => id.includes('/@mermaid-js/parser/dist/'))
        const elk = chunk.moduleIds.some(id => id.includes('/elkjs/lib/elk-worker.min.js'))
        const limit = elk ? 1600 : parser && chunk.moduleIds.length === 1 ? 670 : 500
        if (chunk.code.length > limit * 1000) throw new Error(`${chunk.fileName} exceeds ${limit} kB`)
        if (parser && html.includes(chunk.fileName)) throw new Error('Mermaid parser must remain lazy')
        if (elk && (!chunk.isDynamicEntry || html.includes(chunk.fileName))) throw new Error('ELK must remain lazy')
        // Start loading the default chart and its layout during HTML parsing.
        if (chunk.name !== 'mermaid-default' || html.includes(chunk.fileName)) continue
        tags.push({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: '', href: './' + chunk.fileName } })
      }
      return tags
    },
  }
}
export default defineConfig(({ mode }) => ({
  base: mode === 'production' ? '/mermaid_to_png/' : '/',
  plugins: [vue(), mode !== 'offline' && diagramAssets()],
  build: {
    // Keep the editor entry under budget without changing the standalone HTML.
    rolldownOptions: mode === 'offline' ? {} : {
      output: {
        codeSplitting: {
          groups: [
            { name: 'icons', test: /\/@lucide\/|vite\/preload-helper\.js$/ },
            // Merge the static dependencies of the default Mermaid 13 pipeline.
            // Other diagrams, hand-drawn styling and the ELK worker stay lazy.
            {
              name: 'mermaid-default',
              test: id => /\/(?:mermaid|@mermaid-js\/(?:diagram-flowchart|layout-elk))\/dist\/index\.js$/.test(id)
                || /\/@mermaid-js\/core\/dist\/(?:layout\/(?:tree\/)?index|theme\/specs\/base)\.js$/.test(id),
            },
          ],
        },
      },
    },
    chunkSizeWarningLimit: 670,
    // Keep the original quick picks in one chunk and defer the large case collection.
    assetsInlineLimit: file => file.includes('/assets/examples/') ? !file.includes('/cn-') : undefined,
  },
}))
