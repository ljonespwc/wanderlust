export type PhotoContext={kind:'idea'|'trip';tripId?:string;ideaId?:string;title:string;location?:string;tripDestination?:string;url?:string;note?:string;category?:string};
export type FoundPhoto={token:string;preview:string;title:string;source:string};
export function hasPhotoSubject(context:{title:string;url?:string}){
 if(/^https?:\/\/\S+/i.test(context.url?.trim()||context.title.trim()))return true;
 const title=context.title.trim();
 return Boolean(title)&&!/^(?:(?:a|an|some|the)\s+)?(?:idea|museum|restaurant|hotel|condo|stay|hike|walk|tour|activity|flight|food|other|a photo worth keeping)[.!?]*$/i.test(title);
}
