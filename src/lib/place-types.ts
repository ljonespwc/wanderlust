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
// Restaurant prefixes and accents can differ between the website and map listing.
export function restaurantName(value:string){return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/^(?:restaurante|restaurant)\s+/,'').replace(/[^a-z0-9]/g,'');}

export function mapSearchQuery(idea:{title:string;location:string;category:string}){
 const broad=['activity','hike','tour','other'].includes(idea.category);
 return (broad&&idea.location?idea.location:[idea.title,idea.location].filter(Boolean).join(' ')).slice(0,400);
}
