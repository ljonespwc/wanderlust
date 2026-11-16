import {imageMetadata} from '@/lib/image-tools';
import {publicGet} from '@/lib/public-fetch';
import {previewImageUrls,usablePreviewSize} from './image-preview';

// Applied to the initial URL AND every redirect, before any request is sent.
// Grounded source redirects remain usable; Maps/Places photo services do not.
export function assertSourcePhotoUrl(url:URL) {
 const host=url.hostname.toLowerCase().replace(/\.$/,'');
 if(url.protocol==='https:'&&['vertexaisearch.cloud.google.com','vertexaisearch.cloud.google'].includes(host)&&url.pathname.startsWith('/grounding-api-redirect/')&&url.pathname.length>'/grounding-api-redirect/'.length)return;
 if(host==='vertexaisearch.cloud.google'||/(^|\.)(google\.[a-z.]+|googleapis\.com|googleusercontent\.com|gstatic\.com)$/.test(host))throw new Error('Google photos are not used for source previews.');
}

export async function loadSourcePhoto(url:string,get=publicGet):Promise<{bytes:Buffer;source:string}|null> {
 if(!url)return null;
 try{assertSourcePhotoUrl(new URL(url));}catch{return null;}
 let failure:unknown;
 {
  const page=await get(url,4_000_000,0,assertSourcePhotoUrl);
  if(!page.type.includes('text/html'))return null;
  for(const imageUrl of previewImageUrls(page.bytes.toString('utf8'),page.url).slice(0,2)) {
   try {
    const photo=await get(imageUrl,12_000_000,0,assertSourcePhotoUrl);
    if(!photo.type.startsWith('image/'))continue;
    const meta=await imageMetadata(photo.bytes);
    if(usablePreviewSize(meta.width,meta.height))return {bytes:photo.bytes,source:page.url};
   }catch(error){failure=error;}
  }
 }
 if(failure)throw failure;
 return null;
}
