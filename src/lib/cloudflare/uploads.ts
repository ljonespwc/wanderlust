import type {R2Bucket} from '@cloudflare/workers-types';
import {uploadKey} from '../upload-key';
import {mediaBindings} from './bindings';

// The bucket has no public endpoint. Existing application routes authorize
// every read; storing an object never grants access to it.
export async function readUpload(key:string,bucket:R2Bucket=mediaBindings().UPLOADS){
  const object=await bucket.get(uploadKey(key));
  if(!object)throw new Error('Photo not found.');
  return Buffer.from(await object.arrayBuffer());
}
export async function writeUpload(key:string,bytes:Buffer,bucket:R2Bucket=mediaBindings().UPLOADS){
  const object=await bucket.put(uploadKey(key),new Uint8Array(bytes),{
    onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'image/webp',cacheControl:'private, no-store'}
  });
  if(!object)throw new Error('An upload with this name already exists.');
}
export const deleteUpload=(key:string,bucket:R2Bucket=mediaBindings().UPLOADS)=>bucket.delete(uploadKey(key));
