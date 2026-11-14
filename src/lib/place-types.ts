export type Coordinates = {lat:number;lng:number};
export type Dining = {area:string;day_id?:string;idea_id?:string;near?:Coordinates};
export type Place = {
 id:string;name:string;address:string;location?:Coordinates;mapsUrl:string;website?:string;
 isArea?:boolean;rating?:number;reviewCount?:number;price?:string;openNow?:boolean;hours?:string[];
 photo?:{name:string;url?:string;authors:{name:string;url?:string}[]};
 reviews?:{text:string;author:string;url:string;rating?:number;date?:string}[];
};
export type RouteLeg = {from:string;to:string;minutes:number;metres:number};
export type TripRoute = {path:Coordinates[];legs:RouteLeg[]};
export function isMapIdea(idea:{category:string}){return idea.category!=='flight'&&idea.category!=='train';}
export const placeIdPattern=/^[A-Za-z0-9_-]{10,200}$/;
export function savedPlaceId(details:Record<string,unknown>):string|undefined {
 const value=details._placeId;return typeof value==='string'&&placeIdPattern.test(value)?value:undefined;
}
// Keep word boundaries for location-qualified names; accents and punctuation
// alone should not prevent a match (for example "Rooster & the Pig").
function nameWords(value:string){return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[&+]/g,' and ').replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim().replace(/^(?:restaurante|restaurant)\s+/,'');}
export function restaurantName(value:string){return nameWords(value).replace(/ /g,'');}
const addressAliases:Record<string,string>={street:'st',avenue:'ave',road:'rd',drive:'dr',boulevard:'blvd',lane:'ln',court:'ct',highway:'hwy',north:'n',south:'s',east:'e',west:'w'};
function addressWords(value:string){return nameWords(value).split(' ').map(word=>addressAliases[word]||word).join(' ');}
function streetAddress(value:string){const address=addressWords(value);return /\b\d+[a-z]?\b/i.test(value.split(',')[0])&&address.split(' ').length>=4?address:undefined;}
function qualifiedName(a:string,b:string,address:string){
 const [short,long]=a.length<=b.length?[a,b]:[b,a];
 if(short.length<3)return false;
 const extra=long.startsWith(short+' ')?long.slice(short.length+1):long.endsWith(' '+short)?long.slice(0,-short.length-1):'';
 return Boolean(extra)&&extra.split(' ').every(word=>['restaurant','restaurante','cafe'].includes(word)||(' '+address+' ').includes(' '+word+' '));
}
export function matchRestaurant<T extends Pick<Place,'name'|'address'>>(idea:{title:string;location:string},places:T[]):T|undefined {
 const name=nameWords(idea.title),address=streetAddress(idea.location);
 if(!name)return undefined;
 const matches=places.filter(place=>{
  const otherName=nameWords(place.name),otherAddress=streetAddress(place.address);
  if(!otherName)return false;
  // Google commonly appends a postcode or country to the same street address.
  const sameAddress=Boolean(address&&otherAddress&&(address===otherAddress||address.startsWith(otherAddress+' ')||otherAddress.startsWith(address+' ')));
  if(restaurantName(name)===restaurantName(otherName))return !address||!otherAddress||sameAddress;
  return sameAddress&&qualifiedName(name,otherName,addressWords(place.address));
 });
 // Never pick the first of several plausible restaurants or branches.
 return matches.length===1?matches[0]:undefined;
}

export function mapSearchQuery(idea:{title:string;location:string;category:string}){
 const broad=['activity','hike','tour','other'].includes(idea.category);
 return (broad&&idea.location?idea.location:[idea.title,idea.location].filter(Boolean).join(' ')).slice(0,400);
}
