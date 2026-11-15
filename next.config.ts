import type { NextConfig } from 'next';
import path from 'node:path';
const config: NextConfig = {
  poweredByHeader: false,
  distDir: process.env.WANDERLUST_BUILD_DIR || '.next',
  serverExternalPackages: ['better-sqlite3'],
  async headers() { return [{ source: '/:path*', headers: [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'same-origin' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' }
  ] }, ...['/trip/:path*','/api/trip-page/:path*','/auth/:path*','/api/auth/:path*','/api/email-auth','/join'].map(source=>({source,headers:[{key:'Referrer-Policy',value:'no-referrer'},{key:'X-Robots-Tag',value:'noindex, nofollow, noarchive'},{key:'Cache-Control',value:'private, no-store'}]})), {source:'/sw.js',headers:[{key:'Cache-Control',value:'no-cache, no-store, must-revalidate'},{key:'Service-Worker-Allowed',value:'/'}]}]; }
};
if(process.env.WANDERLUST_CLOUDFLARE_BUILD==='1')config.webpack=(build,{webpack})=>{
  // Replace before Next's TypeScript paths plugin resolves @/* to local files.
  build.plugins.push(new webpack.NormalModuleReplacementPlugin(/^@\/lib\/(image-tools|uploads|public-fetch|auth-database|sql|app-state-reader)$/, (resource:{request:string})=>{
    resource.request=path.resolve(`src/lib/cloudflare/${resource.request.slice('@/lib/'.length)}.ts`);
  }));
  return build;
};
export default config;
