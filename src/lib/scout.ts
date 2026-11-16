import {isLoved,isPassed} from './companion-types';
import {categoryLabels,type Category,type Idea,type DayItem} from './types';

export type ScoutScope={category:Category|'all';area:string;origin?:string;near?:{lat:number;lng:number}};
export type ScoutForm=ScoutScope&{brief:string;selected:string[]};
export const scoutLabels={all:'Open to ideas',...categoryLabels};
export const scoutActions={all:'Find ideas',stay:'Find stays',flight:'Find flights',train:'Find trains',activity:'Find activities',tour:'Find tours',hike:'Find hikes',food:'Find places to eat',other:'Find ideas'};
export const scoutExamples={all:'For example, coastal walks, small museums, and places to try local food.',stay:'For example, a quiet condo with a pool, within walking distance of restaurants.',flight:'One stop at most, with time to make the connection.',train:'A train between cities.',activity:'For example, art museums or gardens for a relaxed afternoon.',tour:'For example, a small-group food tour with a local guide.',hike:'For example, a scenic two-hour walk. Nothing too steep.',food:'For example, a casual seafood lunch with outdoor seating.',other:'For example, a local market or a great little bookshop.'};
export function isScoutArrangement(idea:Idea){
 if(['flight','train'].includes(idea.category)||(idea.category==='stay'&&Boolean(idea.booked)))return true;
 // Only clear transport arrangements, not scenic rides, tours, or the whole Other category.
 return ['other','activity'].includes(idea.category)&&/\b(?:airport[ -]+(?:transfer|shuttle)s?|(?:car|vehicle)[ -]+(?:rental|hire)|rental[ -]+(?:car|vehicle))\b/i.test(idea.title);
}
export function scoutChoices(ideas:Idea[],category:ScoutScope['category']){
 const matching=ideas.filter(i=>!isPassed(i)&&!isScoutArrangement(i)&&(category==='all'||i.category===category));
 return {loved:matching.filter(i=>isLoved(i)),others:matching.filter(i=>!isLoved(i))};
}
export function scoutInitial(destination:string):ScoutForm{
 const area=!/[·;\n]|\s[\/&→]\s/.test(destination)&&destination.split(',').length<=2?destination:'';
 return {category:'all',area,origin:'',brief:'',selected:[]};
}
export function scoutSelection(ideas:Idea[],category:ScoutScope['category'],ids:string[]){return [...new Set(ids)].filter(id=>ideas.some(i=>i.id===id&&!isPassed(i)&&!isScoutArrangement(i)&&(category==='all'||i.category===category))).slice(0,20);}
export function scoutArrangements(ideas:Idea[],dayItems:DayItem[]){
 // Supply useful logistics without sending booking references or private confirmation notes.
 const fields=new Set(['trainnumber','operator','flightnumber','airline','origin','destination','airports','departure','arrival','departurezone','arrivalzone','stops','duration','address','dates','nights','checkindate','checkoutdate','checkintime','checkouttime','pickuplocation','dropofflocation','pickupdate','dropoffdate','pickuptime','dropofftime','starttime','route']);
 return ideas.filter(i=>!isPassed(i)&&isScoutArrangement(i)).map(i=>({
  id:i.id,title:i.title,category:i.category,location:i.location,booked:Boolean(i.booked),
  details:Object.fromEntries(Object.entries(i.details).filter(([key])=>fields.has(key.toLowerCase().replace(/[ _-]/g,'')))),
  planned:dayItems.filter(d=>d.idea_id===i.id).map(({day_id,timing})=>({day_id,timing}))
 }));
}
export function scoutBrief(scope:ScoutScope,brief:string,compare=false){
 const title=compare?'Compare these saved ideas':scoutActions[scope.category];
 return `${title}${scope.category==='flight'&&scope.origin?` from ${scope.origin}`:''}${scope.area?`${scope.category==='flight'?' to':' in'} ${scope.area}`:''}.${brief.trim()?` ${brief.trim()}`:''}`;
}
export function scoutInstructions(scope:ScoutScope|undefined,kind:string){
 if(!scope)return '';
 return `SCOUT SEARCH: Use the category and flight origin in scout. The latest explicit location in Request overrides scout.area, saved stops and previous results; use scout.area only when Request gives no location. ${scope.category==='all'?'Different categories are welcome.':`Return only candidates with category ${scope.category}.`} ${kind==='compare'?'Compare only the selected saved ideas; return no candidates. Do not find alternatives.':'Find new possibilities. Selected ideas are references for inspiration, not items to return or edit. Never repeat a saved idea from savedIdeas, including renamed versions of the same place. If no ideas are selected, use the request and confirmed shared preferences without assuming that saved ideas are endorsements.'} Background arrangements supply arrival/departure times, accommodation bases, and transport logistics, not endorsements or comparison choices. Work around booked commitments and relevant planned times. Unbooked arrangements are tentative, not confirmed bookings; saved times are not newly verified. Stay in the resolved area; for flights use the requested origin and destination. Use the trip dates without claiming verified availability. Explain why each suggestion fits, using sourced evidence.`;
}
const titleKey=(value:string)=>value.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function linkKey(value:string){try{const u=new URL(value);for(const key of [...u.searchParams.keys()])if(/^utm_|^(fbclid|gclid)$/.test(key))u.searchParams.delete(key);u.searchParams.sort();return u.hostname.replace(/^www\./,'')+u.pathname.replace(/\/$/,'')+u.search;}catch{return '';}}
export function filterScoutCandidates<T extends {title:string;category:Category;url:string}>(candidates:T[],scope:ScoutScope|undefined,kind:string,saved:Pick<Idea,'title'|'category'|'url'>[]):T[]{
 if(kind==='compare')return [];
 if(!scope)return candidates;
 const seen=new Set<string>();
 return candidates.filter(c=>{
  const name=titleKey(c.title),link=linkKey(c.url);
  if(scope.category!=='all'&&c.category!==scope.category||seen.has(name)||saved.some(i=>titleKey(i.title)===name||(link&&linkKey(i.url)===link)))return false;
  seen.add(name);return true;
 });
}
