import * as cheerio from 'cheerio';
import {publicUrl} from '@/lib/public-fetch';
import {previewImageUrls} from './image-preview';

// Photo picking can inspect galleries; automatic link previews remain metadata-only.
export function galleryImages(html:string,base:string){
 const $=cheerio.load(html),found:{url:string;evidence:string}[]=[],seen=new Set<string>();
 const add=(value:string|undefined,evidence='')=>{
  if(!value)return;
  try{
   const u=publicUrl(new URL(value,base).href);
   if(/(?:^|[\/_.-])(?:logo|favicon|sprite|placeholder|icon|avatar|advert|banner-ad)(?:[\/_.-]|\d|$)/i.test(u.pathname)||/\.svg$/i.test(u.pathname))return;
   const key=new URL(u);for(const name of ['w','h','width','height','fit','crop','quality','q','auto','format','fm'])key.searchParams.delete(name);
   if(seen.has(key.href))return;seen.add(key.href);found.push({url:u.href,evidence:evidence.replace(/\s+/g,' ').trim().slice(0,500)});
  }catch{/* Only public, fetchable image URLs. */}
 };
 for(const url of previewImageUrls(html,base))add(url,'Publisher preview');
 $('nav,header,footer,aside,script,style,[role="navigation"],[role="banner"],[role="contentinfo"],.advertisement,.social-share').remove();
 const main=$('main,article,[role="main"]'),scope=main.length?main:$('body');
 scope.find('img').each((_,el)=>{
  const img=$(el),width=Number(img.attr('width')),height=Number(img.attr('height'));
  if((width>0&&width<160)||(height>0&&height<100))return;
  const srcset=img.attr('data-srcset')||img.attr('srcset')||img.closest('picture').find('source').first().attr('srcset');
  const largest=srcset?.split(',').map(v=>{const [url,size]=v.trim().split(/\s+/);return {url,size:parseFloat(size)||1};}).sort((a,b)=>b.size-a.size)[0]?.url;
  const link=img.closest('a').attr('href'),full=link&&/\.(?:jpe?g|png|webp|avif)(?:\?|$)/i.test(link)?link:undefined;
  add(full||largest||img.attr('data-src')||img.attr('data-lazy-src')||img.attr('data-original')||img.attr('src'),[img.attr('alt'),img.closest('figure').find('figcaption').text()].filter(Boolean).join(' — '));
 });
 return found.slice(0,10);
}

export async function boundedMap<T,R>(items:T[],limit:number,run:(item:T)=>Promise<R>){
 const results:PromiseSettledResult<R>[]=new Array(items.length);let next=0;
 await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
  while(next<items.length){const index=next++;try{results[index]={status:'fulfilled',value:await run(items[index])};}catch(reason){results[index]={status:'rejected',reason};}}
 }));
 return results.flatMap(r=>r.status==='fulfilled'?[r.value]:[]);
}

export async function collectPhotoChoices<T extends {digest:string},R extends T>(options:{gather:(round:number)=>Promise<T[]>;rank:(images:T[])=>Promise<R[]>;signal:AbortSignal}){
 let selected:R[]=[];const seen=new Set<string>();
 for(let round=0;round<2&&!options.signal.aborted;round++){
  try{
   const fresh=(await options.gather(round)).filter(image=>{if(seen.has(image.digest))return false;seen.add(image.digest);return true;});
   if(!fresh.length)continue;
   const ranked=await options.rank([...selected,...fresh].slice(0,24));
   // A failed or sparse second pass must not discard already verified choices.
   selected=[...ranked,...selected].filter((image,index,all)=>all.findIndex(i=>i.digest===image.digest)===index).slice(0,5);
  }catch(error){if(!selected.length)throw error;}
  if(selected.length>=3)break;
 }
 return selected;
}
