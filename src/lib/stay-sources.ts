import * as cheerio from 'cheerio';
import {publicGet,publicUrl} from '@/lib/public-fetch';
import type {Details,Source} from './types';

type Page = {source:Source;names:string[];text:string};
type FetchPage = (url:string,maxBytes?:number)=>Promise<{url:string;type:string;bytes:Buffer}>;
type StayCandidate = {title:string;category:string;url:string;reason:string;gaps:string;details:Details;sources:Source[];existingIdeaId?:string|null};
const normalized=(s:string)=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();

// Locale, tracking, and date parameters must not turn one property into two ideas.
export function propertyKey(value:string){
 try{
  const u=publicUrl(value),host=u.hostname.toLowerCase().replace(/^www\./,'');
  const room=u.pathname.match(/^\/rooms\/(\d+)/);
  if(/(^|\.)airbnb\.[a-z.]+$/.test(host)&&room)return `airbnb:${room[1]}`;
  if(/(^|\.)vrbo\.com$/.test(host)){const listing=u.pathname.match(/\/(\d+(?:ha|vb)?)(?:\/|$)/);if(listing)return `vrbo:${listing[1]}`;}
  const keys=['id','propertyId','property_id','listingId','listing_id'].flatMap(k=>u.searchParams.has(k)?[[k,u.searchParams.get(k)!]]:[]);
  return `${host}${u.pathname.replace(/\/+$/,'')||'/'}${keys.length?'?'+new URLSearchParams(keys).toString():''}`;
 }catch{return '';}
}

function readPage(fetched:Awaited<ReturnType<FetchPage>>):Page|null{
 if(!/text\/html|application\/xhtml\+xml/i.test(fetched.type))return null;
 const $=cheerio.load(fetched.bytes.toString('utf8'));
 const names=[$('h1').first().text(),$('meta[property="og:title"]').attr('content')||'',$('title').text()].map(s=>s.replace(/\s+/g,' ').trim()).filter(Boolean);
 if(!names.length||names.some(n=>/access denied|just a moment|captcha|verify you are human/i.test(n)))return null;
 let url=fetched.url;
 const canonical=$('link[rel="canonical"]').attr('href');
 if(canonical){try{const next=publicUrl(new URL(canonical,url).href);if(next.hostname===new URL(url).hostname)url=next.href;}catch{/* Keep the safely fetched URL. */}}
 $('script,style,nav,footer,header,noscript').remove();
 return {source:{title:names[0].slice(0,200),url},names,text:($('main').first().text()||$('body').text()).replace(/\s+/g,' ').trim().slice(0,4000)};
}

// Generic search/category pages are not evidence for a named property. Require
// the property's full name, allowing only the host site's title suffix.
export function matchesProperty(title:string,names:string[]){
 const wanted=normalized(title);
 if(wanted.split(' ').length<2)return false;
 return names.some(name=>name.split(/\s+[|–—]\s+|\s+-\s+(?=apartments? for rent|vacation rental|airbnb|vrbo|booking\.com|acme house)/i)
  .some(part=>normalized(part)===wanted));
}

export async function checkStaySources(sources:Source[],excluded:Source[],signal:AbortSignal,fetchPage:FetchPage=publicGet){
 const cache=new Map<string,Promise<Page|null>>();
 const read=(url:string)=>{
  if(!cache.has(url))cache.set(url,(async()=>{
   signal.throwIfAborted();
   try{publicUrl(url);const page=readPage(await fetchPage(url,4_000_000));signal.throwIfAborted();return page;}
   catch(error){if(signal.aborted)throw error;return null;}
  })());
  return cache.get(url)!;
 };
 const blocked=new Set(excluded.map(s=>propertyKey(s.url)).filter(Boolean));
 // Resolve prior Google grounding links too, otherwise a new wrapper bypasses
 // deduplication. Direct saved property URLs need no extra request.
 const redirects=excluded.filter(s=>{try{return new URL(s.url).hostname==='vertexaisearch.cloud.google.com';}catch{return false;}}).slice(0,20);
 const pages=new Map<number,Page>();
 const tasks=[...sources.slice(0,12).map((s,index)=>async()=>{const page=await read(s.url);if(page)pages.set(index,page);}),
  ...redirects.map(s=>async()=>{const page=await read(s.url);if(page)blocked.add(propertyKey(page.source.url));})];
 for(let n=0;n<tasks.length;n+=4){signal.throwIfAborted();await Promise.all(tasks.slice(n,n+4).map(task=>task()));}
 return {pages,blocked};
}

// A public listing page is not a dated checkout quote. Keep all money, minimum
// stay, cancellation, and availability claims out of discovery results. People
// can add a checked quote through the ordinary editable practical details.
const quoteClaim=/[$€£¥]|\b(?:CAD|USD|EUR|GBP|AUD|NZD|budget|afford\w*|cheap\w*|expensiv\w*|pric\w*|cost\w*|rate[sd]?|fees?|tax(?:es)?|deals?|value|savings?|available|availability|bookable|vacan\w*|minimum|maximum|nightly|nights?|cancell\w*|refund\w*|reservation|short[- ]term|short stays?|weekly|monthly)\b/i;
export function stayDiscoveryCopy(value:string){
 return value.split(/(?<=[.!?])\s+|\n+/).filter(sentence=>!quoteClaim.test(sentence)).join(' ').trim();
}

export function verifiedStays<T extends StayCandidate>(candidates:T[],checks:Awaited<ReturnType<typeof checkStaySources>>){
 const used=new Set(checks.blocked),kept:T[]=[];
 for(const c of candidates){
  if(c.category!=='stay'||c.existingIdeaId){kept.push(c);continue;}
  const page=[...checks.pages.values()].find(p=>c.sources.some(s=>propertyKey(s.url)===propertyKey(p.source.url))&&matchesProperty(c.title,p.names));
  if(!page)continue;
  const key=propertyKey(page.source.url);if(!key||used.has(key))continue;used.add(key);
  const reason=stayDiscoveryCopy(c.reason)||'A stay to consider. Take a look at the property’s photos and details.';
  // Discovery has no checkout evidence. Do not retain model-generated details
  // that could look like a verified quote or minimum-stay policy.
  const details:Details={};
  for(const key of ['planTime','beforeBookedIdeaId'])if(c.details[key]!==undefined)details[key]=c.details[key];
  kept.push({...c,url:page.source.url,sources:[{...page.source,title:c.title}],reason,details,
   gaps:[stayDiscoveryCopy(c.gaps),'Price and availability for your dates still need checking.'].filter(Boolean).join(' ')});
 }
 return kept;
}
