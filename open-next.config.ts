import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

// No ISR in this app: every admin page is dynamic (cookies), only `/` is
// prerendered, so serving prerendered pages from static assets is enough.
export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
});
