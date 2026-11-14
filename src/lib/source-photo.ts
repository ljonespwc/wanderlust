import sharp from 'sharp';
import {publicGet} from './public-fetch';
import {previewImageUrls,usablePreviewSize} from './image-preview';

// Applied to the initial URL AND every redirect, before any request is sent.
// Grounded source redirects remain usable; Maps/Places photo services do not.
export function assertSourcePhotoUrl(url:URL) {
 const host=url.hostname.toLowerCase().replace(/\.$/,'');
 if(/(^|\.)(google\.[a-z.]+|googleapis\.com|googleusercontent\.com|gstatic\.com)$/.test(host))throw new Error('Google photos are not used for source previews.');
}

export async function loadSourcePhoto(url:string):Promise<{bytes:Buffer;source:string}|null> {
 if(!url)return null;
 try {
  const page=await publicGet(url,4_000_000,0,assertSourcePhotoUrl);
  if(!page.type.includes('text/html'))return null;
  for(const imageUrl of previewImageUrls(page.bytes.toString('utf8'),page.url).slice(0,2)) {
   try {
    const photo=await publicGet(imageUrl,12_000_000,0,assertSourcePhotoUrl);
    if(!photo.type.startsWith('image/'))continue;
    const meta=await sharp(photo.bytes,{limitInputPixels:40_000_000}).metadata();
    if(usablePreviewSize(meta.width,meta.height))return {bytes:photo.bytes,source:page.url};
   }catch{/* A blocked or unusable source image falls back to category artwork. */}
  }
 }catch{/* Source previews are optional; never hold up the research results. */}
 return null;
}
