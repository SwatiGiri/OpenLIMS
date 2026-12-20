import { readFile, writeFile } from 'node:fs/promises'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { createServer } from 'vite'

// Render the default homepage as static HTML for crawlers and first paint.
// The alternative layouts are available only on the development server.
const vite = await createServer({
  configFile: 'vite.site.config.ts',
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: 'custom',
})
try {
  const { Site } = await vite.ssrLoadModule('../src/landing/site.tsx')
  const page = renderToString(createElement(Site))
  const file = 'site-dist/index.html'
  const html = await readFile(file, 'utf8')
  await writeFile(
    file,
    html.replace(
      '<div id="root"></div>',
      () => '<div id="root">' + page + '</div>',
    ),
  )
} finally {
  await vite.close()
}
