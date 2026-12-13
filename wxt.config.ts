import { defineConfig } from 'wxt';

/**
 * Public key that pins the extension ID for unpacked/dev builds, so the OAuth redirect URL
 * (https://<id>.chromiumapp.org/) stays stable. The Chrome Web Store assigns its own ID and
 * rejects this field, so store builds (`npm run zip`, mode "store") leave it out.
 */
const DEV_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAnrvgdzynAaoJgDIXOmPwOWnN+EHCyX/8WqK9qxHgs6++3vLwtxkGlusceCL34xYXrQYAOSPum00hENniMUox0qegFl1Rm0HiK0HIV6MMsgs/AkSomyz5LITrp8aZucFFSdsM4E1ua3rixQI14LhwVJSDFDGt7XAJyH1q+t+i71pK+XWXnmjF4NdWvUjNcgE7vJjYT2cZnGpvsObaBUY9lHflurd3xB8mCFx+EwvjOOcE+10vhclIKkPReMggdgyhBGG++SgTzQZi7mQrzK2tUuhB4WW5XQ+5W1jri4veILUgvBzBoyIH2JyFSUsm+XuviXqcOwIMeGYrddH+IaIMnQIDAQAB';

export default defineConfig({
  srcDir: 'src',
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
    action: { default_title: 'VocabBreak' },
    ...(mode === 'store' ? {} : { key: DEV_KEY }),
    // The end-to-end test can't click Chrome's permission prompt, so its build is pre-granted
    // the one site it uses. Never shipped.
    ...(mode === 'e2e' ? { host_permissions: ['*://quiz.test/*'] } : {}),
  }),
  zip: {
    artifactTemplate: 'vocabbreak-{{version}}-chrome.zip',
  },
});
