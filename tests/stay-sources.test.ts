import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkStaySources,matchesProperty,propertyKey,verifiedStays} from '../src/lib/stay-sources';

const controller=()=>new AbortController();
const page=(url:string,name:string,text='A kitchen and a private patio. This individual property has a living room and a quiet garden beside the main entrance.')=>({url,type:'text/html',bytes:Buffer.from(`<html><head><title>${name} | Acme House Company</title></head><body><h1>${name}</h1><p>${text}</p></body></html>`)});
const candidate=(title:string,url:string)=>({title,url,category:'stay',location:'Palm Springs',reason:'A characterful condo with a kitchen. It fits the CAD400 budget and is available for eleven nights.',gaps:'A seven-night minimum applies.',details:{price:'300',currency:'CAD',priceBasis:'per night',minimumStay:'7 nights'},sources:[{title,url}],existingIdeaId:null});

test('property identity ignores tracking, dates, and Airbnb locale but not listing IDs',()=>{
 assert.equal(propertyKey('https://www.airbnb.ca/rooms/123?check_in=2027-01-04'),propertyKey('https://www.airbnb.com/rooms/123?source=search'));
 assert.notEqual(propertyKey('https://www.airbnb.com/rooms/123'),propertyKey('https://www.airbnb.com/rooms/456'));
 assert.notEqual(propertyKey('https://example.com/property?id=123'),propertyKey('https://example.com/property?id=456'));
 assert.equal(propertyKey('http://127.0.0.1/stay'),'');
});

test('full property identity rejects the actual wrong-property regression',()=>{
 assert.equal(matchesProperty('Racquet Club Garden Villas Unit 114',['Under the Palms | Vacation Rental']),false);
 assert.equal(matchesProperty('Modernist Condo at Racquet Club Colony',['MidMod Racquet Club Villa - Apartments for Rent in Palm Springs, California, United States - Airbnb']),false);
 assert.equal(matchesProperty('MidMod Racquet Club Villa',['MidMod Racquet Club Villa - Apartments for Rent in Palm Springs, California, United States - Airbnb']),true);
 assert.equal(matchesProperty('Villa',['Villa']),false);
});

test('resolved pages reject mismatches, duplicate saved listings, and duplicate result wrappers',async()=>{
 const sources=[{title:'wrong',url:'https://example.com/redirect-wrong'},{title:'saved',url:'https://example.com/redirect-saved'},{title:'new',url:'https://example.com/redirect-new'},{title:'new again',url:'https://example.com/redirect-new-again'}];
 const checks=await checkStaySources(sources,[{title:'Already saved',url:'https://www.airbnb.ca/rooms/123?adults=2'}],controller().signal,async url=>{
  if(url.endsWith('wrong'))return page('https://example.com/under-the-palms','Under the Palms');
  if(url.endsWith('saved'))return page('https://www.airbnb.com/rooms/123','MidMod Racquet Club Villa');
  return page('https://example.com/mesquite-s119','Mesquite S119');
 });
 const values=[candidate('Racquet Club Garden Villas Unit 114',checks.pages.get(0)!.source.url),candidate('MidMod Racquet Club Villa',checks.pages.get(1)!.source.url),candidate('Mesquite S119',checks.pages.get(2)!.source.url),candidate('Mesquite S119',checks.pages.get(3)!.source.url)];
 const result=verifiedStays(values,checks);
 assert.equal(result.length,1);assert.equal(result[0].title,'Mesquite S119');
 assert.equal(result[0].url,'https://example.com/mesquite-s119');
 assert.deepEqual(result[0].details,{});
 assert.equal(result[0].reason,'A characterful condo with a kitchen.');
 assert.equal(result[0].gaps,'Price and availability for your dates still need checking.');
});

test('unavailable, oversized, bot-blocked, and unverified sources cannot produce confirmed stays',async()=>{
 const sources=[{title:'Blocked',url:'https://example.com/blocked'},{title:'Unavailable',url:'https://example.com/unavailable'}];
 const checks=await checkStaySources(sources,[],controller().signal,async url=>{if(url.endsWith('blocked'))return page(url,'Just a moment');throw new Error('Too large or unavailable');});
 const activity={...candidate('A walk','https://example.com/walk'),category:'hike'};
 assert.deepEqual(verifiedStays([candidate('Blocked Villa',sources[0].url),candidate('Unavailable Villa',sources[1].url),activity],checks),[activity]);
});

test('a dismissed grounding redirect still excludes its canonical property',async()=>{
 const current={title:'Cedar House',url:'https://example.com/cedar-house'};
 const checks=await checkStaySources([current],[{title:'Different label',url:'https://vertexaisearch.cloud.google.com/grounding-api-redirect/old'}],controller().signal,async()=>page(current.url,current.title));
 assert.deepEqual(verifiedStays([candidate(current.title,current.url)],checks),[]);
});

test('stay checks respect cancellation rather than converting it into empty results',async()=>{
 const abort=controller();abort.abort();
 await assert.rejects(checkStaySources([{title:'A place',url:'https://example.com'}],[],abort.signal),{name:'AbortError'});
});

test('lodging checks preserve proposed day placement and leave saved ideas alone',async()=>{
 const url='https://example.com/cedar-house',c=candidate('Cedar House',url);
 const checks=await checkStaySources(c.sources,[],controller().signal,async()=>page(url,c.title));
 const planned={...c,details:{...c.details,planTime:'Afternoon',beforeBookedIdeaId:'booked-stop'}};
 const result=verifiedStays([planned],checks);
 assert.deepEqual(result[0].details,{planTime:'Afternoon',beforeBookedIdeaId:'booked-stop'});
 const saved={...c,existingIdeaId:'saved-stay'};
 assert.deepEqual(verifiedStays([saved],{pages:new Map(),blocked:new Set([propertyKey(url)])}),[saved]);
});

test('property names allow website decorations and Unicode without accepting other branches or guide headings',()=>{
 for(const name of ['Cedar Hotel Tokyo - Official Website','Welcome to Cedar Hotel Tokyo','Cedar Hotel Tokyo【公式サイト】'])assert.equal(matchesProperty('Cedar Hotel Tokyo',[name]),true);
 assert.equal(matchesProperty('東京ホテル',['東京ホテル | 公式サイト']),true);
 assert.equal(matchesProperty('Shibuya',['Shibuya']),false);
 for(const name of ['Cedar Hotel Kyoto','Cedar Hotel Tokyo Annex','Best hotels in Tokyo including Cedar Hotel Tokyo','Cedar Hotel Tokyo Unit 114'])assert.equal(matchesProperty('Cedar Hotel Tokyo',[name]),false);
});

test('a single structured hotel identifies a page but multi-property lists and bot pages do not',async()=>{
 const url='https://example.com/cedar',c=candidate('Cedar Hotel Tokyo',url);
 const read=async(markup:unknown,title='Welcome to our hotel')=>checkStaySources(c.sources,[],controller().signal,async()=>({url,type:'text/html',bytes:Buffer.from(`<title>${title}</title><script type="application/ld+json">${JSON.stringify(markup)}</script><body><h1>${title}</h1><p>${'A pool, restaurant and rooms beside the station. '.repeat(4)}</p></body>`)}));
 const hotel={'@type':'Hotel',name:c.title};
 assert.equal(verifiedStays([c],await read({'@graph':[{'@type':'WebPage'},hotel]})).length,1);
 for(const value of [[hotel,{'@type':'Hotel',name:'Other Hotel'}],{'@type':'ItemList',itemListElement:[hotel]},[{'@type':'CollectionPage'},hotel]])assert.equal(verifiedStays([c],await read(value)).length,0);
 assert.equal(verifiedStays([c],await read(hotel,"Making sure you're not a bot!")).length,0);
});
