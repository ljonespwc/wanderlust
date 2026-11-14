import type {IdeaDraft} from './types';
import type {LinkPreview} from './link-preview';

// Website metadata fills missing basics; it never replaces a person's choices
// or establishes practical facts, availability, or booking status.
export function linkImport(form:IdeaDraft,preview:LinkPreview,hasPhoto:boolean){
 const fields:Partial<Pick<IdeaDraft,'title'|'url'|'note'|'category'>>={};
 if((!form.title.trim()||/^https?:\/\//i.test(form.title.trim()))&&preview.title.trim()&&preview.title!==form.title)fields.title=preview.title;
 if(!form.url.trim()&&preview.url)fields.url=preview.url;
 if(!form.note.trim()&&preview.description.trim())fields.note=preview.description;
 if(form.category==='other'&&preview.category&&preview.category!=='other')fields.category=preview.category;
 const photo=!hasPhoto?preview.photo:undefined;
 return {fields,photo,changed:Object.keys(fields).length>0||Boolean(photo)};
}
