import {getCloudflareContext} from '@opennextjs/cloudflare';
import type {ImagesBinding,R2Bucket} from '@cloudflare/workers-types';

export type MediaBindings={IMAGES:ImagesBinding;UPLOADS:R2Bucket};
export const mediaBindings=()=>getCloudflareContext().env as unknown as MediaBindings;
