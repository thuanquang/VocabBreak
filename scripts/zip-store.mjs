#!/usr/bin/env node
// Builds the Chrome Web Store package: a production build without the dev `key`, in
// .output/chrome-mv3-store, zipped to .output/vocabbreak-<version>-chrome.zip.
import { spawnSync } from 'node:child_process';

const r = spawnSync('npx', ['wxt', 'zip'], { stdio: 'inherit', shell: true, env: { ...process.env, VB_STORE: '1' } });
process.exit(r.status ?? 1);
