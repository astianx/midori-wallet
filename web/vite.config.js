import { sentryVitePlugin } from '@sentry/vite-plugin';
import { FRONT_DSN, sentryOrigin, clientRelease } from '../packages/telemetry/index.js';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { ViteEjsPlugin } from 'vite-plugin-ejs';
import { ViteMinifyPlugin } from 'vite-plugin-minify';
import basicSsl from '@vitejs/plugin-basic-ssl';
import fs from 'node:fs';
import path from 'path';
import { fileURLToPath } from 'node:url';
import { resolveBuildUrls } from '../config/environment.js';
import svgLoader from 'vite-svg-loader';
import vue from '@vitejs/plugin-vue';
import { defineConfig, loadEnv } from 'vite';
import { fiatCheckoutOrigins } from '../config/ramp-checkout.js';



export default defineConfig(({ mode, command }) => {
  const isHttps = process.argv.includes('--https');
  const directory = fileURLToPath(new URL('.', import.meta.url));
  const development = { ...loadEnv(mode, path.resolve(directory, '..'), ''), ...loadEnv(mode, directory, ''), ...process.env };
  const native = ['phonegap', 'electron'].includes(development.VITE_BUILD_TYPE);
  const { siteUrl, apiOrigin: configuredApi } = resolveBuildUrls(development, { native, release: native && development.MIDORI_BUILD_PROFILE === 'release' });
  const version = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
  const env = { VITE_BUILD_TYPE:'web', VITE_PLATFORM:'web', VITE_DISTRIBUTION:'web', VITE_VERSION:version, ...Object.fromEntries(Object.entries(development).filter(([key]) => key.startsWith('VITE_'))), VITE_SITE_URL: siteUrl, VITE_API_ORIGIN: configuredApi, VITE_API_CSP: configuredApi || development.VITE_API_CSP || '' };
  const sentryCsp = env.VITE_SENTRY_ENABLED === 'false' ? '' : sentryOrigin(env.VITE_SENTRY_DSN || FRONT_DSN);
  const uploadSourcemaps = Boolean(development.SENTRY_AUTH_TOKEN && development.SENTRY_ORG && development.SENTRY_PROJECT);
  const base = native ? '/' : development.BASE_URL || (command === 'build' ? new URL(siteUrl).pathname : '/');
  const apiOrigin = development.MIDORI_DEV_API_ORIGIN || env.VITE_API_ORIGIN;
  if (apiOrigin && !['http:', 'https:'].includes(new URL(apiOrigin).protocol)) throw new Error('Invalid API origin');
  return {
    cacheDir: process.env.MIDORI_VITE_CACHE_DIR || 'node_modules/.vite',
    resolve: { dedupe: ['vue', 'vue-router', 'vue-i18n'], alias: [{ find: '@midori/wallet-core', replacement: path.resolve('../packages/wallet-core/src/index.js') }, ...['buffer', 'global', 'process'].map(name => ({ find: `vite-plugin-node-polyfills/shims/${name}`, replacement: path.resolve(`node_modules/vite-plugin-node-polyfills/shims/${name}/dist/index.js`) }))] },
    server: {
      host: development.MIDORI_DEV_HOST || '127.0.0.1',
      port: Number(development.MIDORI_DEV_PORT || 5173),
      fs: { allow: [path.resolve('..')] },
      open: false,
      strictPort: true,
      proxy: {
        ...(apiOrigin ? { '/api': { target: apiOrigin, headers: isHttps ? { 'X-Forwarded-Proto': 'https' } : {} } } : {}),
      },
    },
    base,
    define: Object.fromEntries(Object.entries(env).map(([key, value]) => [`import.meta.env.${key}`, JSON.stringify(value)])),
    plugins: [
      { name: "midori-polyfill-shims", resolveId(id) { const name = /^vite-plugin-node-polyfills\/shims\/(buffer|global|process)$/.exec(id)?.[1]; return name ? path.resolve(directory, `node_modules/vite-plugin-node-polyfills/shims/${name}/dist/index.js`) : null; } },
      nodePolyfills({ include: ['buffer','events','process','stream','util'] }),
      {
        name: 'midori-crypto-polyfill-policy',
        generateBundle(_options, bundle) {
          for (const chunk of Object.values(bundle)) {
            if (chunk.type !== 'chunk') continue;
            for (const [id, info] of Object.entries(chunk.modules)) {
              if (info.renderedLength > 0 && /[/\\]node_modules[/\\](elliptic|crypto-browserify)[/\\]/.test(id)) throw new Error('Legacy crypto polyfill must not be included in a wallet bundle');
            }
          }
        },
      },

      vue({
        template: {
          compilerOptions: {
            nodeTransforms: [bem],
          },
        },
      }),
      svgLoader({ svgo: false }),
      sfcAutoName(),
      { name:'midori-build-info', generateBundle() { this.emitFile({ type:'asset', fileName:'build-info.json', source:JSON.stringify({ product:'Midori Wallet', version:env.VITE_VERSION, target:env.VITE_BUILD_TYPE || 'web', platform:env.VITE_PLATFORM || 'web', basePath:base, node:process.version, commit:process.env.GITHUB_SHA || 'local', published:false },null,2) }); } },
      ViteEjsPlugin({ env, sentryCsp, checkoutFrames: [...fiatCheckoutOrigins, 'https://web-api-v2.changelly.com', 'https://global-stg.transak.com'].join(' ') }),
      ViteMinifyPlugin(),
      ...(isHttps ? [basicSsl()] : []),
      sentryVitePlugin({
        org: development.SENTRY_ORG,
        project: development.SENTRY_PROJECT,
        authToken: development.SENTRY_AUTH_TOKEN,
        telemetry: false,
        disable: !uploadSourcemaps,
        release: { name: clientRelease(env), inject: false },
        sourcemaps: { filesToDeleteAfterUpload: path.resolve(directory, outDir(env.VITE_BUILD_TYPE), '**/*.map') },
      }),
    ],
    build: {
      target: 'es2022',
      minify: true,
      outDir: outDir(env.VITE_BUILD_TYPE),
      emptyOutDir: true,
      sourcemap: uploadSourcemaps ? 'hidden' : false,
      rollupOptions: {
        input: inputs(env.VITE_BUILD_TYPE),
        preserveEntrySignatures: env.VITE_BUILD_TYPE === 'electron' ? 'exports-only' : undefined,
        output: {
          entryFileNames(info) {
            if (info.name === 'variables') {
              return 'variables.js';
            }
            if (info.name === 'schemes') {
              return 'schemes.js';
            }
            return 'assets/js/[name]-[hash].js';
          },
          chunkFileNames(info) {
            const defaultName = 'assets/js/[name]-[hash].js';
            if (/src\/lib\/i18n\/messages\/[a-z-]+\.json/.test(info.facadeModuleId)) {
              const match = /messages\/([a-z-]+).json/.exec(info.facadeModuleId);
              return `assets/js/i18n/${match[1]}-[hash].js`;
            }
            if (info.name === 'index') {
              const id = info.facadeModuleId || info.moduleIds[0];
              const match = /node_modules\/((@[^/]*\/)?[^/]*)\//.exec(id);
              if (!match) return defaultName;
              return `assets/js/${match[1]}-[hash].js`;
            }
            return defaultName;
          },
          assetFileNames({ name }) {
            let dir = '';
            if (/\.css$/.test(name)) dir = 'css/';
            if (/\.wasm$/.test(name)) dir = 'wasm/';
            if (/\.svg$/.test(name)) dir = 'img/';
            return `assets/${dir}[name]-[hash][extname]`;
          },
        },
      },
    },
    css: {
      preprocessorOptions: {
        scss: {
          additionalData: (content, filename) => {
            const kebab = kebabanize(filename);
            const str = `
              @import "${path.resolve('src/assets/styles/mixins').split(path.sep).join('/')}";
              $filename: "${kebab}";
            `;
            return str + content;
          },
        },
      },
    },
  };
});

function kebabanize(componentPath) {
  return path.basename(componentPath, '.vue').replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

function bem(node, context) {
  if (!node.props) return;
  const kebab = kebabanize(context.selfName);
  node.props.forEach((prop) => {
    if (prop.name === 'class') {
      prop.value.content = prop.value.content.replace(/&/g, kebab);
    }
    if (prop.name === 'bind' && prop.arg?.content === 'class') {
      if (prop.exp.children) {
        prop.exp.children = prop.exp.children.map((child) => {
          if (typeof child === 'string') {
            child = child.replace(/&([-_])/g, `${kebab}$1`);
          }
          return child;
        });
      }
      if (prop.exp.content) {
        prop.exp.content = prop.exp.content.replace(/&/g, kebab);
      }
    }
  });
}

function sfcAutoName() {
  return {
    name: 'sfc-auto-name',
    enforce: 'pre',
    transform(code, id) {
      if (!/\.vue$/.test(id)) return;
      const name = path.basename(id, '.vue');
      return {
        code: code.replace(/(export default \{)/, `$1 name: '${name}',`),
        map: null,
      };
    },
  };
}

function outDir(buildType) {
  switch (buildType) {
    case 'electron':
      return '../electron/dist';
    case 'phonegap':
      return '../phonegap/build/www';
    default:
      return '../server/dist';
  }
}

function inputs(buildType) {
  const inputs = {
    main: './index.html',
  };
  if (buildType === 'web') {
    // Authentication pages are introduced with the Midori API in F2.
  }
  if (buildType === 'electron') {
    inputs['variables'] = './src/variables.js';
    inputs['schemes'] = './src/lib/schemes.js';
  }
  return inputs;
}
