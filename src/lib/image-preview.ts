import * as cheerio from 'cheerio';
import {publicUrl} from '@/lib/public-fetch';

// Publisher metadata first, then explicitly designated property/hero galleries.
export function previewImageUrls(html:string,base:string){
 const $=cheerio.load(html),found:string[]=[];
 const add=(value:unknown)=>{
  if(found.length>=4||typeof value!=='string'||!value.trim())return;
  try{const u=publicUrl(new URL(value,base).href);if(!/(?:^|[\/_.-])(?:logo|favicon|sprite|placeholder|dummy|icon)(?:[\/_.-]|\d|$)/i.test(u.pathname)&&!found.includes(u.href))found.push(u.href);}catch{/* Ignore unusable source metadata. */}
 };
 $('meta[property="og:image"],meta[property="og:image:url"],meta[name="twitter:image"],meta[property="twitter:image"]').each((_,el)=>add($(el).attr('content')));
 const image=(value:unknown)=>{if(Array.isArray(value))value.forEach(image);else if(value&&typeof value==='object'){const v=value as Record<string,unknown>;add(v.contentUrl||v.url);}else add(value);};
 const visit=(value:unknown)=>{
  if(Array.isArray(value)){value.forEach(visit);return;}
  if(!value||typeof value!=='object')return;const v=value as Record<string,unknown>;
  const types=Array.isArray(v['@type'])?v['@type']:[v['@type']];
  if(types.some(t=>typeof t==='string'&&/^(Hotel|LodgingBusiness|VacationRental|Accommodation|Apartment|House|Restaurant|FoodEstablishment|TouristAttraction|TouristTrip|TouristDestination|Product|Place|ImageObject)$/.test(t)))image(v['@type']==='ImageObject'?v:v.image||v.photo);
  if(v['@graph'])visit(v['@graph']);if(v.mainEntity)visit(v.mainEntity);
 };
 $('script[type="application/ld+json"]').each((_,el)=>{try{visit(JSON.parse($(el).text()));}catch{/* Invalid structured data is optional. */}});
 // Revolution Slider's slide backgrounds are content; its overlay layers can be decorations.
 $('rs-module rs-slide > img.rev-slidebg').each((_,el)=>{
  add($(el).attr('data-lazyload')||$(el).attr('data-src')||$(el).attr('src'));
 });
 // Some hotel galleries declare URLs in script data rather than image elements.
 // Read only quoted literals from that gallery; never execute the page's JavaScript.
 $('.hotel-gallery-container script').each((_,el)=>{
  if(found.length>=4)return false;
  const script=$(el).text(),list=/\b([\w$]+)\.images\s*=\s*\[([\s\S]*?)\]\s*;/.exec(script);
  if(!list)return;
  const variable=list[1].replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const sizes=new RegExp(`\\b${variable}\\.sizes\\s*=\\s*\\{([^}]+)\\}`).exec(script)?.[1];
  const size=sizes?/\blarge\s*:\s*"(\d{2,4}x)"/.exec(sizes)?.[1]:undefined;
  for(const match of list[2].matchAll(/\burl\s*:\s*("(?:\\.|[^"\\])*")\s*[,}]/g)){
   try{
    let value=JSON.parse(match[1]) as string;
    if(value.includes('{SIZE}')){if(!size)continue;value=value.replaceAll('{SIZE}',size);}
    if(/[{}]/.test(value))continue;
    add(value.replaceAll('&amp;','&'));
   }catch{/* Ignore malformed/dynamic entries without guessing their URL. */}
  }
 });
 return found.slice(0,4);
}
export function usablePreviewSize(width?:number,height?:number){return Boolean(width&&height&&width>=320&&height>=220&&width/height>=.65&&width/height<=3);}
