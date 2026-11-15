import type {ImagesBinding} from '@cloudflare/workers-types';
import type {ImageSize} from '../image-tools';
import {mediaBindings} from './bindings';

// Workers and lib.dom describe the same web stream with different type libs.
const stream=(bytes:Buffer)=>new Response(new Uint8Array(bytes)).body! as unknown as Parameters<ImagesBinding['input']>[0];
export async function imageMetadata(bytes:Buffer,images:ImagesBinding=mediaBindings().IMAGES){
  if(bytes.length>12_000_000)throw new Error('Image exceeds the 12 MB limit.');
  const info=await images.info(stream(bytes));
  if(!('width' in info)||!('height' in info)||info.width<1||info.height<1||info.width*info.height>40_000_000)throw new Error('Unsupported image dimensions.');
  return {...info,format:info.format.replace(/^image\//,'')};
}
export async function imageWebp(bytes:Buffer,size:ImageSize,images:ImagesBinding=mediaBindings().IMAGES){
  await imageMetadata(bytes,images);
  // WebP output strips EXIF/location metadata. Images applies EXIF orientation
  // automatically; scale-down preserves aspect ratio without enlarging photos.
  const output=await images.input(stream(bytes)).transform({width:size.width,height:size.height,fit:size.cover?'cover':'scale-down',gravity:'center'})
    .output({format:'image/webp',quality:size.quality,anim:false});
  return Buffer.from(await output.response().arrayBuffer());
}
