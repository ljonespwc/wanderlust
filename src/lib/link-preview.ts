import {HttpError} from './auth';
import {load} from 'cheerio';
import sharp from 'sharp';
import {publicGet,publicUrl} from './public-fetch';
import {previewImageUrls,usablePreviewSize} from './image-preview';
import {photoToken,imageDigest} from './photo-tokens';
import type {Category} from './types';
import type {FoundPhoto} from './photo-types';

export type LinkPreview={url:string;title:string;description:string;category?:Category;photo?:FoundPhoto;message?:string};
export function linkMetadata(html:string,url:string):Omit<LinkPreview,'photo'>{
 const $=load(html),clean=(value:string)=>value.replace(/\s+/g,' ').trim();
 const meta=(key:string)=>clean($(`meta[property="${key}"],meta[name="${key}"]`).first().attr('content')||'');
 const title=(meta('og:title')||meta('twitter:title')||clean($('title').first().text())).slice(0,160);
 const description=(meta('og:description')||meta('description')||meta('twitter:description')).slice(0,700);
 const host=new URL(url).hostname;
 // These identify lodging links, never availability or a reservation.
 const stay=/(^|\.)(airbnb\.[a-z.]+|vrbo\.com|booking\.com)$/.test(host);
 return {url,title,description,...(stay?{category:'stay' as const}:{})};
}
export async function previewLink(url:string,user:string,tripId:string):Promise<LinkPreview>{
 try{publicUrl(url);}catch{throw new HttpError('Use a public http or https link.');}
 try{
  const page=await publicGet(url,4_000_000);
  if(!page.type.includes('text/html'))throw new Error('No page preview');
  const html=page.bytes.toString('utf8'),result:LinkPreview=linkMetadata(html,url);
  if(/^(access denied|just a moment|attention required|robot check|captcha|log ?in|sign ?in|redirecting|page not found|404|error)/i.test(result.title))throw new Error('Page unavailable');
  for(const image of previewImageUrls(html,page.url).slice(0,2)){
   try{
    const file=await publicGet(image,12_000_000);if(!file.type.startsWith('image/'))continue;
    const pipeline=sharp(file.bytes,{limitInputPixels:40_000_000}),meta=await pipeline.metadata();
    if(!usablePreviewSize(meta.width,meta.height))continue;
    const bytes=await pipeline.rotate().resize(600,400,{fit:'inside',withoutEnlargement:true}).webp({quality:75}).toBuffer();
    result.photo={token:photoToken({user,kind:'idea',tripId,url:file.url,source:page.url,title:result.title||hostName(url),digest:imageDigest(file.bytes)}),preview:'data:image/webp;base64,'+bytes.toString('base64'),title:result.title||hostName(url),source:page.url};break;
   }catch{/* A missing photo should never block saving a link. */}
  }
  return result.title||result.photo?result:{...result,message:'No preview here. You can still save the link.'};
 }catch{return {...linkMetadata('',url),message:'This site won’t share a preview. Add a name and save the link.'};}
}
function hostName(url:string){return new URL(url).hostname.replace(/^www\./,'');}
