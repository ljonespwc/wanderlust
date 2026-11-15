export function avatarFilename(image:unknown):string|null {
  if(typeof image!=='string')return null;
  const match=/^\/api\/avatar\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.exec(image);
  return match?`avatar-${match[1]}.webp`:null;
}
