import { defineConfig } from 'wxt';

/**
 * The break card's font files, copied as-is into fonts/. They can't be imported: standalone
 * scripts are built in library mode, which inlines every import as base64 into the script.
 */
export const OVERLAY_FONTS = [
  'fraunces-latin-opsz-normal',
  'fraunces-latin-opsz-italic',
  'fraunces-vietnamese-opsz-normal',
  'fraunces-vietnamese-opsz-italic',
  'be-vietnam-pro-latin-400-normal',
  'be-vietnam-pro-latin-500-normal',
  'be-vietnam-pro-latin-600-normal',
  'be-vietnam-pro-vietnamese-400-normal',
  'be-vietnam-pro-vietnamese-500-normal',
  'be-vietnam-pro-vietnamese-600-normal',
];

/**
 * Public key that pins the extension ID for unpacked/dev builds, so the OAuth redirect URL
 * (https://<id>.chromiumapp.org/) stays stable. The Chrome Web Store assigns its own ID and
 * rejects this field, so store builds (`npm run zip`) leave it out.
 */
const DEV_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAnrvgdzynAaoJgDIXOmPwOWnN+EHCyX/8WqK9qxHgs6++3vLwtxkGlusceCL34xYXrQYAOSPum00hENniMUox0qegFl1Rm0HiK0HIV6MMsgs/AkSomyz5LITrp8aZucFFSdsM4E1ua3rixQI14LhwVJSDFDGt7XAJyH1q+t+i71pK+XWXnmjF4NdWvUjNcgE7vJjYT2cZnGpvsObaBUY9lHflurd3xB8mCFx+EwvjOOcE+10vhclIKkPReMggdgyhBGG++SgTzQZi7mQrzK2tUuhB4WW5XQ+5W1jri4veILUgvBzBoyIH2JyFSUsm+XuviXqcOwIMeGYrddH+IaIMnQIDAQAB';

/**
 * Set by `npm run zip` (scripts/zip-store.mjs). Not a WXT mode: WXT sets NODE_ENV to the
 * mode's name, and anything but "production" ships Preact's and the JSX transform's
 * development code.
 */
const STORE = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.VB_STORE === '1';

export default defineConfig({
  srcDir: 'src',
  // Store builds go to their own folder: .output/chrome-mv3 is the one loaded unpacked.
  ...(STORE ? { outDirTemplate: '{{browser}}-mv{{manifestVersion}}-store' } : {}),
  publicDir: 'public',
  modules: ['@wxt-dev/module-react'],
  manifest: ({ mode }) => ({
    name: '__MSG_extName__',
    short_name: 'VocabBreak',
    description: '__MSG_extDescription__',
    default_locale: 'en',
    minimum_chrome_version: '116',
    permissions: ['storage', 'unlimitedStorage', 'alarms', 'scripting', 'contextMenus', 'identity'],
    optional_host_permissions: ['*://*/*'],
    // The break card's fonts. A dynamic URL (new every session) so sites can't fingerprint
    // the extension by requesting a fixed path.
    web_accessible_resources: [{ resources: ['fonts/*.woff2'], matches: ['<all_urls>'], use_dynamic_url: true }],
    action: { default_title: 'VocabBreak' },
    ...(STORE ? {} : { key: DEV_KEY }),
    // The end-to-end test can't click Chrome's permission prompt, so its build is pre-granted
    // the one site it uses. Never shipped.
    ...(mode === 'e2e' ? { host_permissions: ['*://quiz.test/*'] } : {}),
  }),
  // Preact's compatibility layer stands in for React: same components and hooks, ~200 KB
  // less code in the break card, popup and app. Types still come from @types/react.
  vite: () => ({
    resolve: {
      alias: [
        { find: /^react\/jsx-runtime$/, replacement: 'preact/jsx-runtime' },
        { find: /^react\/jsx-dev-runtime$/, replacement: 'preact/jsx-dev-runtime' },
        { find: /^react-dom\/client$/, replacement: 'preact/compat/client' },
        { find: /^react-dom$/, replacement: 'preact/compat' },
        { find: /^react$/, replacement: 'preact/compat' },
      ],
    },
  }),
  hooks: {
    'build:publicAssets': (wxt, files) => {
      for (const name of OVERLAY_FONTS) {
        const pkg = name.startsWith('fraunces') ? '@fontsource-variable/fraunces' : '@fontsource/be-vietnam-pro';
        files.push({ absoluteSrc: `${wxt.config.root}/node_modules/${pkg}/files/${name}.woff2`, relativeDest: `fonts/${name}.woff2` });
      }
    },
  },
  zip: {
    artifactTemplate: 'vocabbreak-{{version}}-chrome.zip',
  },
});
