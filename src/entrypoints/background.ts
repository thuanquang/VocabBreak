import { startBackground } from '@/background/index';

// A classic (non-module) worker: WXT bundles it as one self-contained file. Extension
// service workers forbid dynamic import(), which ts-fsrs uses to load its algorithm, so
// everything has to be inlined up front.
export default defineBackground({
  main() {
    startBackground();
  },
});
