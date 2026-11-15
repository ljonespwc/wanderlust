import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {previewImageUrls,usablePreviewSize} from '../src/lib/image-preview';
import {checkedPhotoName,placePhoto,photoBytes} from '../src/lib/places';
import {closeDb} from '../src/lib/db';
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-idea-photos-'));
process.env.WANDERLUST_DATA_DIR=directory;process.env.GOOGLE_MAPS_SERVER_KEY='test-only-never-sent';process.env.BETTER_AUTH_SECRET='isolated-image-test-not-production-secret';
await import('../scripts/migrate');

test('preview images use publisher metadata and skip logos, unsafe URLs, and duplicates',()=>{
 const html='<meta property="og:image" content="/logo.png"><meta property="og:image" content="/patio.jpg"><meta name="twitter:image" content="https://example.com/patio.jpg"><meta name="twitter:image" content="http://127.0.0.1/secret.jpg"><meta name="twitter:image" content="/terrace.jpg"><img src="/random-ad.jpg">';
 assert.deepEqual(previewImageUrls(html,'https://example.com/stay'),['https://example.com/patio.jpg','https://example.com/terrace.jpg']);
});
test('structured property photos are supported without taking organisation logos or unrelated page images',()=>{
 const html=`<script type="application/ld+json">${JSON.stringify({'@graph':[{'@type':'Organization',image:'/brand.jpg'},{'@type':'VacationRental',image:[{'@type':'ImageObject',contentUrl:'/pool.jpg'},'/room.jpg']}]})}</script><script type="application/ld+json">invalid</script>`;
 assert.deepEqual(previewImageUrls(html,'https://example.com/stay'),['https://example.com/pool.jpg','https://example.com/room.jpg']);
});
test('lazy-loaded hero slide photos are found without importing decorative layers or unrelated ads',()=>{
 const html=`<img src="/ad.jpg"><rs-module><rs-slides>
  <rs-slide><img class="rev-slidebg" src="/dummy.png" data-lazyload="//example.com/Whaler-Slide.jpg"></rs-slide>
  <rs-slide><img class="rev-slidebg" src="/dummy.png" data-lazyload="/Whaler-Slide.jpg"></rs-slide>
  <rs-slide><img class="rev-slidebg" data-src="/pool.jpg"></rs-slide>
  <rs-slide><img class="rev-slidebg" src="/dummy.png"></rs-slide>
  </rs-slides><rs-layer><img src="/frame.png"></rs-layer></rs-module>`;
 assert.deepEqual(previewImageUrls(html,'https://example.com/stay'),['https://example.com/Whaler-Slide.jpg','https://example.com/pool.jpg']);
});
test('script-defined hotel galleries use their declared size and decode URLs without executing scripts',()=>{
 const html=`<img src="/promotion.jpg"><script>const unrelated={}; unrelated.images=[{url:"/advert.jpg"}];</script>
  <div class="hotel-gallery-container"><div id="hotelGallery"></div><script>
   const dataGalleryhotelGallery={};
   dataGalleryhotelGallery.images=[{url:"/.imaging/{SIZE}/Honua-Kai-&amp;-Spa-Pool.jpg",altText:"Pool"},{url:"/aerial.jpg",altText:"Aerial"}];
   dataGalleryhotelGallery.sizes={small:"300x",large:"800x",xlarge:"1200x"};
   throw new Error('This must never execute');
  </script></div>`;
 assert.deepEqual(previewImageUrls(html,'https://example.com/hotel'),['https://example.com/.imaging/800x/Honua-Kai-&-Spa-Pool.jpg','https://example.com/aerial.jpg']);
});
test('gallery fallbacks preserve metadata priority, enforce the bound, and reject unsafe or incomplete URLs',()=>{
 const gallery=`<div class="hotel-gallery-container"><script>g.images=[
  {url:"http://127.0.0.1/private.jpg"},{url:"/logo.png"},{url:"/unknown/{SIZE}/pool.jpg"},
  {url:location.href},{url:"/pool.jpg"},{url:"/room.jpg"},{url:"/garden.jpg"},{url:"/beach.jpg"}
 ]; other.sizes={large:"800x"};</script></div>`;
 assert.deepEqual(previewImageUrls('<meta property="og:image" content="/chosen.jpg">'+gallery,'https://example.com/hotel'),['https://example.com/chosen.jpg','https://example.com/pool.jpg','https://example.com/room.jpg','https://example.com/garden.jpg']);
});
test('tiny images, banners and very narrow images are not treated as useful card photos',()=>{
 assert.equal(usablePreviewSize(1200,800),true);assert.equal(usablePreviewSize(800,1000),true);
 assert.equal(usablePreviewSize(180,180),false);assert.equal(usablePreviewSize(1500,240),false);assert.equal(usablePreviewSize(400,1000),false);assert.equal(usablePreviewSize(),false);
});
const id='ChIJ3Y6dteNkJA0R0h7Eo919-Go',photo=`places/${id}/photos/Example-photo_123`;
test('photo references must belong to the saved place and cannot inject paths or queries',()=>{
 assert.equal(checkedPhotoName(id,photo),photo);
 for(const value of [`places/ChIJdifferent12345/photos/photo`,`${photo}/other`,`${photo}?key=bad`,`${photo}%2Fother`,'https://elsewhere.invalid/photo',`places/${id}/photos/`])assert.throws(()=>checkedPhotoName(id,value),/this place/);
});
test('photo metadata stays in the free ID-only field tier and the image fetch keeps that exact photo and author pairing',async()=>{
 const original=global.fetch,calls:string[]=[];
 try{
  global.fetch=async(input,init)=>{calls.push(String(input));const headers=init?.headers as Record<string,string>;assert.equal(headers['X-Goog-Api-Key'],'test-only-never-sent');assert.equal(String(input).includes('test-only'),false);assert.equal(init?.cache,'no-store');
   if(calls.length===1){assert.equal(headers['X-Goog-FieldMask'],'id,photos');return Response.json({id,photos:[{name:photo,authorAttributions:[{displayName:'Actual photographer',uri:'https://example.com/photographer'}]}]});}
   assert.equal(String(input),`https://places.googleapis.com/v1/${photo}/media?maxWidthPx=900`);return new Response(new Uint8Array([1,2,3]),{headers:{'content-type':'image/jpeg'}});
  };
  const p=await placePhoto(id);assert.equal(p.photo!.authors[0].name,'Actual photographer');
  const image=await photoBytes(id,p.photo!.name);assert.equal(image.type,'image/jpeg');assert.equal(calls.length,2);
  await assert.rejects(()=>photoBytes(id,'places/ChIJdifferent12345/photos/photo'),/this place/);assert.equal(calls.length,2);
 }finally{global.fetch=original;}
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
