import * as cheerio from 'cheerio';
import type {Source} from './types';

export function blockedResearchPage(title:string,text:string){
 return /just a moment|access denied|making sure you.re not a bot|verify (?:that )?you (?:are|.re) human|security verification|captcha/i.test(title+' '+text.slice(0,500));
}

// Only rank sources already attributed to this restaurant. Full-name matches
// avoid promoting a general area guide or another venue sharing one word.
export function restaurantSourceMatches(title:string,source:Source){
 const words=(value:string)=>value.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/&/g,' and ').replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 const name=words(title);if(!name)return false;
 if(words(source.title.split(/\||[–—]| - /)[0])===name)return true;
 try{return new URL(source.url).pathname.split('/').some(part=>words(decodeURIComponent(part))===name);}catch{return false;}
}

export const practicalInstructions=`For each suggested place, research practical basics as well as why it appeals. Prefer its official website, contact/visit page or official tourism listing. Record the facts and their supporting source together in your research so they can be carried into details. Look for address, what visitors can do there, published opening hours, contact information, and whether tickets, reservations or tastings are offered. For shops, distinguish buying bottles from a confirmed tasting experience; for museums, look for admission and visiting information; for restaurants, look for cuisine and booking information. Include the useful facts you can support even if prices, accessibility or other fields remain unknown. Do not leave all details empty just because some facts are missing. Do not turn assumptions or generic advice into facts: being a retail shop does not prove that reservations are unnecessary or tastings are free. An unmentioned service is not a confirmed absence: do not claim that tastings are unavailable just because no tasting information was found. Prefer the operator's published hours over conflicting directory hours; mention any unresolved conflict in gaps rather than blending schedules. Published regular hours are not a promise of opening on future trip dates; distinguish them from dated holiday hours. Put uncertainties in gaps, not in the factual details.`;

// Shops often put their address and hours in the footer. Keep it as evidence.
export function researchPage(page:{bytes:Buffer;type:string;url:string}){
 if(!/text\/html|application\/xhtml\+xml/i.test(page.type))return null;
 const $=cheerio.load(page.bytes.toString('utf8'));
 const title=$('title').text().replace(/\s+/g,' ').trim().slice(0,200);
 $('script,style,nav,noscript,svg,input,textarea,select,button').remove();
 const text=$('body').text().replace(/\s+/g,' ').trim();
 if(text.length<80||blockedResearchPage(title,text))return null;
 // Retain contact information at the end of larger catalogue pages as well.
 const excerpt=text.length>12000?text.slice(0,9000)+' … '+text.slice(-3000):text;
 return {source:{title:title||new URL(page.url).hostname,url:page.url},text:excerpt};
}
