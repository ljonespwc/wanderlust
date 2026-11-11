import * as cheerio from 'cheerio';
import {publicUrl} from './public-fetch';

// Only publisher-designated preview/content images, never arbitrary page chrome.
export function previewImageUrls(html:string,base:string){
 const $=cheerio.load(html),found:string[]=[];
 const add=(value:unknown)=>{
  if(typeof value!=='string'||!value.trim())return;
  try{const u=publicUrl(new URL(value,base).href);if(!/(?:^|[\/_.-])(?:logo|favicon|sprite|placeholder|icon)(?:[\/_.-]|\d|$)/i.test(u.pathname)&&!found.includes(u.href))found.push(u.href);}catch{/* Ignore unusable source metadata. */}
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
 return found.slice(0,4);
}
export function usablePreviewSize(width?:number,height?:number){return Boolean(width&&height&&width>=320&&height>=220&&width/height>=.65&&width/height<=3);}
