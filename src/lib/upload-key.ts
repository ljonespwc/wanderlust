// Stored upload names are opaque file names, never paths or public URLs.
export function uploadKey(key:string){
  if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/.test(key)||key.includes('..'))throw new Error('Invalid upload name.');
  return key;
}
