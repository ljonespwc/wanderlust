import {defineCloudflareConfig} from '@opennextjs/cloudflare';

// Preserve the existing Next.js compiler and application routes. Runtime
// persistence/media conversion must pass before this build can be deployed.
const config = defineCloudflareConfig();
config.buildCommand = 'WANDERLUST_CLOUDFLARE_BUILD=1 npm run build -- --webpack';
export default config;
