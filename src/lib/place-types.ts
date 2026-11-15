import {HttpError} from './errors';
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
export function validPlaceId(value:unknown){if(typeof value!=='string'||!placeIdPattern.test(value))throw new HttpError('Choose a place from the results.');return value;}
export function savedPlaceId(details:Record<string,unknown>):string|undefined {
 const value=details._placeId;return typeof value==='string'&&placeIdPattern.test(value)?value:undefined;
}
export function clearMapMatch(details:Record<string,unknown>){
 for(const key of ['_placeId','_pinKind','_pinLookupKey','_pinLookupStatus','_pinLookupAt'])delete details[key];
}
export function mapIdentityChanged(before:{title:string;category:string;location:string;url:string;details:Record<string,unknown>},after:typeof before){
 return before.title!==after.title||before.category!==after.category||before.location!==after.location||before.url!==after.url||before.details.address!==after.details.address;
}
// Keep word boundaries for location-qualified names; accents and punctuation
// alone should not prevent a match (for example "Rooster & the Pig").
function nameWords(value:string){return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[&+]/g,' and ').replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim().replace(/^(?:restaurante|restaurant)\s+/,'');}
export function restaurantName(value:string){return nameWords(value).replace(/ /g,'');}
const addressAliases:Record<string,string>={street:'st',avenue:'ave',road:'rd',drive:'dr',boulevard:'blvd',lane:'ln',court:'ct',highway:'hwy',parkway:'pkwy',north:'n',south:'s',east:'e',west:'w'};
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

type MapIdea={title:string;location:string;category:string;details?:Record<string,unknown>};
// Broad outings and multi-stop addresses still need a person to choose a spot.
// A street number, a name, and one matching venue are deliberately required.
export function mapAddress(idea:MapIdea){
 if(!isMapIdea(idea)||!nameWords(idea.title))return '';
 const location=streetAddress(idea.location),detailAddress=streetAddress(String(idea.details?.address||''));
 if(location&&detailAddress&&!(location===detailAddress||location.startsWith(detailAddress+' ')||detailAddress.startsWith(location+' ')))return '';
 const address=String(idea.details?.address||idea.location).trim();
 return !/[;&→\n]|\s(?:and|to)\s/i.test(address)&&streetAddress(address)?address:'';
}
export function matchMapPlace(idea:MapIdea,places:Place[]):Place|undefined {
 const address=streetAddress(mapAddress(idea));if(!address)return undefined;
 // Hotel operators sometimes prefix the property with "Brand at ...".
 // Compare the complete property name, not fuzzy shared words or substrings.
 const names=(value:string)=>{
  const name=nameWords(value).replace(/^the /,'');
  const property=idea.category==='stay'?name.match(/^.+ at (?:the )?(.+)$/)?.[1]:undefined;
  return property&&property.split(' ').length>=3?[name,property]:[name];
 };
 const ideaNames=names(idea.title);
 const matches=places.filter(place=>{
  const otherAddress=streetAddress(place.address);
  if(place.isArea||!place.location||!Number.isFinite(place.location.lat)||!Number.isFinite(place.location.lng)||Math.abs(place.location.lat)>90||Math.abs(place.location.lng)>180)return false;
  if(!otherAddress||!(address===otherAddress||address.startsWith(otherAddress+' ')||otherAddress.startsWith(address+' ')))return false;
  return ideaNames.some(name=>names(place.name).some(other=>name===other||qualifiedName(name,other,addressWords(place.address))));
 });
 return matches.length===1?matches[0]:undefined;
}

export function mapSearchQuery(idea:{title:string;location:string;category:string}){
 const broad=['activity','hike','tour','other'].includes(idea.category);
 return (broad&&idea.location&&!mapAddress(idea)?idea.location:[idea.title,idea.location].filter(Boolean).join(' ')).slice(0,400);
}
