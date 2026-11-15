import sharp from 'sharp';

export type ImageSize = {width:number;height:number;quality:number;cover?:boolean};
export const imageMetadata = (bytes:Buffer) => sharp(bytes,{limitInputPixels:40_000_000}).metadata();
export const imageWebp = (bytes:Buffer,size:ImageSize) => sharp(bytes,{limitInputPixels:40_000_000})
  .rotate().resize(size.width,size.height,{fit:size.cover?'cover':'inside',position:'centre',withoutEnlargement:!size.cover})
  .webp({quality:size.quality}).toBuffer();
