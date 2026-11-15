import {getCloudflareContext} from '@opennextjs/cloudflare';
import {AsyncLocalStorage} from 'node:async_hooks';
import type {D1Database,ImagesBinding,R2Bucket} from '@cloudflare/workers-types';

export type MediaBindings={IMAGES:ImagesBinding;UPLOADS:R2Bucket};
// Queue/cron events have no Next.js request context. Keep their bindings scoped
// to the invocation, so overlapping events cannot overwrite one another.
const background=new AsyncLocalStorage<Record<string,unknown>>();
export const withBackgroundBindings=<T>(env:Record<string,unknown>,fn:()=>T):T=>background.run(env,fn);
const bindings=()=>background.getStore()??getCloudflareContext().env;
export const mediaBindings=()=>bindings() as unknown as MediaBindings;
export const databaseBinding=()=>(bindings() as unknown as {DB:D1Database}).DB;
