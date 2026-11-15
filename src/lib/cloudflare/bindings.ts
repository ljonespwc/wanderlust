import {getCloudflareContext} from '@opennextjs/cloudflare';
import type {D1Database,ImagesBinding,R2Bucket} from '@cloudflare/workers-types';

export type MediaBindings={IMAGES:ImagesBinding;UPLOADS:R2Bucket};
export const mediaBindings=()=>getCloudflareContext().env as unknown as MediaBindings;
export const databaseBinding=()=>(getCloudflareContext().env as unknown as {DB:D1Database}).DB;
