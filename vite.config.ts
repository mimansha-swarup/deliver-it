import react from '@vitejs/plugin-react'
import wasmModule from 'vite-plugin-wasm'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { gzipSync } from 'node:zlib'
import { defineConfig, type PluginOption } from 'vite'

/**
 * Writes a gzipped copy of each map file beside it in the build (`.geojson.gz`), which the game
 * fetches and unpacks itself (src/game/packedData.ts): 14.7 MB of map is 1 MB gzipped, and not
 * every host compresses a .geojson on the way.
 */
function packMapData(): PluginOption {
  let outDir = 'dist'
  return {
    name: 'pack-map-data',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir
    },
    closeBundle() {
      const folder = join(outDir, 'data')
      // The map's files, and the planned city made from them (src/world/planBake.ts).
      for (const name of readdirSync(folder).filter((file) => file.endsWith('.geojson') || file.endsWith('.json'))) {
        writeFileSync(join(folder, `${name}.gz`), gzipSync(readFileSync(join(folder, name)), { level: 9 }))
      }
    },
  }
}

/**
 * Starts the game's first downloads from the page itself, side by side, instead of one after another.
 *
 * As built, the page loads its small entry script, which asks for the game's script (0.8 MB), which
 * once running asks for the map (1 MB), and after that the physics engine's script and then its
 * .wasm (1 MB): four round trips in a row before the city can be planned, each waiting on the last
 * (about a second of a first visit on a good connection). With these links the browser asks for all
 * of them as it reads the page. The game's own requests then find them already there.
 *
 * The physics engine is asked for at low priority: planning needs it only near its end, seconds
 * after it needs the map, so on a slow connection it mustn't hold the map up.
 */
function preloadFirstFiles(): PluginOption {
  return {
    name: 'preload-first-files',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, context) {
        const files = Object.values(context.bundle ?? {})
        const chunk = (name: string) => files.find((file) => file.type === 'chunk' && file.name === name)?.fileName
        const wasm = files.find((file) => file.type === 'asset' && /rapier.*\.wasm$/.test(file.fileName))?.fileName
        const app = chunk('App')
        const rapier = files.find((file) => file.type === 'chunk' && file.fileName.includes('rapier'))?.fileName
        const link = (attrs: Record<string, string | boolean>) => ({ tag: 'link', attrs, injectTo: 'head' as const })
        return [
          ...(app ? [link({ rel: 'modulepreload', href: `/${app}`, crossorigin: true })] : []),
          // The map's files, gzipped (packMapData): fetched by src/game/packedData.ts under these same addresses.
          ...['hsr-compact', 'hsr-extra-buildings', 'hsr-extra-worship', 'hsr-barriers', 'hsr-transit'].map((name) =>
            link({ rel: 'preload', as: 'fetch', href: `/data/${name}.geojson.gz`, crossorigin: true }),
          ),
          // The planned city (src/world/planBake.ts), when there is one.
          ...(existsSync('public/data/hsr-plan.json') ? [link({ rel: 'preload', as: 'fetch', href: '/data/hsr-plan.json.gz', crossorigin: true })] : []),
          ...(rapier ? [link({ rel: 'modulepreload', href: `/${rapier}`, crossorigin: true, fetchpriority: 'low' })] : []),
          ...(wasm ? [link({ rel: 'preload', as: 'fetch', type: 'application/wasm', href: `/${wasm}`, crossorigin: true, fetchpriority: 'low' })] : []),
        ]
      },
    },
  }
}

/**
 * A fingerprint of everything the first steps of planning the city read (src/world/planBake.ts): the
 * source files they're written in, and every file those import, and the map's files. The planned
 * result shipped with the game is used only when it was made with the same fingerprint; any change
 * to them and the game plans those steps itself again, as before, until scripts/bake_plan.mjs is run.
 */
function planSourceHash(): string {
  // Each planned step's own file and what it imports; World.tsx, which gives them what they read and runs them in order, by its own text alone.
  const roots = ['src/world/buildingSetback.ts', 'src/world/infillPlots.ts', 'src/world/streetPresets.ts', 'src/world/mapData.ts', 'src/world/collision.ts', 'src/world/restricted.ts', 'src/world/planBake.ts']
  const seen = new Set<string>()
  const hash = createHash('sha256')
  const visit = (file: string) => {
    if (seen.has(file) || !existsSync(file)) return
    seen.add(file)
    const text = readFileSync(file, 'utf8')
    // By its path in the project, not on this machine: a build elsewhere (Netlify's) must make the same fingerprint.
    hash.update(relative(process.cwd(), file).split(sep).join('/')).update(text)
    for (const [, from] of text.matchAll(/from '(\.{1,2}\/[^']+)'/g)) {
      const base = resolve(dirname(file), from)
      for (const candidate of [`${base}.ts`, `${base}.tsx`, base]) if (existsSync(candidate) && !candidate.endsWith('.json')) visit(candidate)
    }
  }
  for (const root of roots) visit(resolve(root))
  hash.update(readFileSync('src/world/World.tsx', 'utf8'))
  for (const name of readdirSync('public/data').filter((file) => file.endsWith('.geojson')).sort()) hash.update(name).update(readFileSync(join('public/data', name)))
  return hash.digest('hex').slice(0, 16)
}

/** vite-plugin-wasm's types describe its CommonJS build; in its ES build, used here, the default export is the plugin. */
const wasm = wasmModule as unknown as () => PluginOption

// https://vite.dev/config/
const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }

export default defineConfig({
  // The game's version, shown on the title screen (src/game/brand.ts).
  define: { __APP_VERSION__: JSON.stringify(version), __PLAN_HASH__: JSON.stringify(planSourceHash()) },
  // Rapier's standard build imports its .wasm file directly (src/physics/rapier.ts).
  plugins: [react(), wasm(), packMapData(), preloadFirstFiles()],
})
