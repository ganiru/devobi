import path from 'path';
import { spawnSync } from 'child_process';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Emits static HTML per route after the bundle is written.
 *
 * Runs as a separate `tsx` process rather than inside the Vite plugin hook:
 * the SSR entry needs React + the component tree compiled for Node, which is a
 * different target from the client bundle. It is still the same `seo/` source,
 * so prerendered output and runtime output cannot drift.
 *
 * The SSR entry is compiled with `vite build --ssr` first (see closeBundle):
 * the tree imports `prompts/system-prompt.txt?raw`, which tsx cannot load, so
 * the prerenderer imports the Vite-built bundle from `dist-ssr/ssr.js`.
 */
function prerenderPlugin(): Plugin {
  // Set from configResolved: during `vite build --ssr` this plugin must stay
  // quiet, otherwise it would re-enter itself (the SSR build is a build too).
  let isSsrBuild = false;
  return {
    name: 'devobi-prerender',
    apply: 'build',
    configResolved(config) {
      isSsrBuild = Boolean(config.build.ssr);
    },
    closeBundle() {
      if (isSsrBuild) return;
      // The SSR entry cannot be rendered straight from source with tsx: the
      // component tree imports `prompts/system-prompt.txt?raw`, and tsx parses
      // that text file as JavaScript ("Unexpected identifier 'are'"). Building
      // the entry with Vite first inlines the text (and drops the CSS), so the
      // prerenderer can import the plain-JS bundle instead. See seo/prerender.ts.
      const ssrBuild = spawnSync(
        process.execPath,
        [
          path.resolve(__dirname, 'node_modules/vite/bin/vite.js'),
          'build',
          '--ssr',
          'seo/ssr.tsx',
          '--outDir',
          'dist-ssr',
          '--emptyOutDir',
        ],
        { stdio: 'inherit', cwd: __dirname },
      );
      if (ssrBuild.status !== 0) {
        this.error(`SSR bundle build failed with exit code ${ssrBuild.status}`);
      }
      const outDir = path.resolve(__dirname, 'dist');
      const result = spawnSync(
        process.execPath,
        [path.resolve(__dirname, 'node_modules/tsx/dist/cli.mjs'), 'scripts/prerender.ts', outDir],
        { stdio: 'inherit', cwd: __dirname },
      );
      if (result.status !== 0) {
        this.error(`prerender step failed with exit code ${result.status}`);
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    server: {
      port: 5173,
      host: '0.0.0.0',
      proxy: {
        '/api': 'http://localhost:3001'
      }
    },
    plugins: [
      react(),
      prerenderPlugin(),
      {
        name: 'survey-redirect',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            if (req.url === '/survey') {
              res.writeHead(301, { Location: 'https://forms.gle/vg4MozP4P4skYwSr6' });
              res.end();
              return;
            }
            next();
          });
        }
      }
    ],
    define: {
      'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
      'process.env.CALENDLY_URL': JSON.stringify(env.CALENDLY_URL),
      'process.env.VAPI_PUBLIC_KEY': JSON.stringify(env.VAPI_PUBLIC_KEY),
      'process.env.RECAPTCHA_KEY': JSON.stringify(env.RECAPTCHA_KEY),
      // Server-only secrets (AUTH_HEADER, N8N_WEBHOOK_SECRET, TURNSTILE_SECRET_KEY)
      // are deliberately NOT defined here: anything listed in `define` is baked
      // into the public bundle, which is how the webhook secret leaked before.
      'process.env.TURNSTILE_SITE_KEY': JSON.stringify(env.TURNSTILE_SITE_KEY)
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      }
    }
  };
});
