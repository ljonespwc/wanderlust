import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import type {ImagesBinding,R2Bucket} from '@cloudflare/workers-types';
import sharp from 'sharp';
import {imageMetadata,imageWebp} from '../src/lib/cloudflare/image-tools';
import {readUpload,writeUpload,deleteUpload} from '../src/lib/cloudflare/uploads';

test('private R2 uploads round-trip, refuse overwrites, and reject path traversal',async()=>{
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-11-14',script:'export default {fetch(){return new Response("local test")}}',r2Buckets:['UPLOADS']}));
  try{
    const bucket=await runtime.getR2Bucket('UPLOADS') as unknown as R2Bucket;
    const photo=Buffer.from([0,1,2,255]);
    await writeUpload('photo.webp',photo,bucket);
    assert.deepEqual(await readUpload('photo.webp',bucket),photo);
    assert.equal((await bucket.head('photo.webp'))?.httpMetadata?.cacheControl,'private, no-store');
    await assert.rejects(writeUpload('photo.webp',Buffer.from('replacement'),bucket),/already exists/);
    assert.deepEqual(await readUpload('photo.webp',bucket),photo);
    for(const key of ['../secret','a/b.webp','/etc/passwd','https://example.com/a.webp','a\\b.webp','..','']){
      await assert.rejects(readUpload(key,bucket),/Invalid upload/);
      await assert.rejects(writeUpload(key,photo,bucket),/Invalid upload/);
      assert.throws(()=>deleteUpload(key,bucket),/Invalid upload/);
    }
    await deleteUpload('photo.webp',bucket);
    await assert.rejects(readUpload('photo.webp',bucket),/not found/);
  }finally{await runtime.dispose();}
});

test('Images binding accepts private bytes, produces metadata-free WebP and rejects invalid input',async()=>{
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-11-14',script:'export default {fetch(){return new Response("local test")}}',images:{binding:'IMAGES'}}));
  try{
    const images=await runtime.getImagesBinding('IMAGES') as unknown as ImagesBinding;
    const photo=await sharp({create:{width:1000,height:700,channels:3,background:'#7954f5'}}).jpeg().withMetadata().toBuffer();
    const info=await imageMetadata(photo,images);
    assert.equal(info.width,1000);assert.equal(info.height,700);assert.equal(info.format,'jpeg');
    const encoded=await imageWebp(photo,{width:512,height:512,cover:true,quality:85},images);
    const output=await sharp(encoded).metadata();
    assert.equal(output.format,'webp');assert.equal(output.width,512);assert.equal(output.height,512);
    assert.equal(output.exif,undefined);assert.equal(output.xmp,undefined);
    await assert.rejects(imageMetadata(Buffer.from('not an image'),images));
    await assert.rejects(imageMetadata(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'),images),/dimensions/);
    await assert.rejects(imageMetadata(Buffer.alloc(12_000_001),images),/12 MB/);
    // Local Images emulation cannot establish crop/orientation/quality fidelity.
    // Those remain a real-service staging acceptance check before cutover.
  }finally{await runtime.dispose();}
});
