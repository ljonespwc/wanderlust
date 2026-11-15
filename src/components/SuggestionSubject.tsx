export function SuggestionSubject({value,onChange}:{value:string;onChange:(value:string)=>void}){
 return <label>Is this still the same place?<select required value={value} onChange={e=>onChange(e.target.value)}><option value="">Choose one</option><option value="same">Yes — just editing the details</option><option value="different">No — a different place</option></select>{value==='different'?<span>The old place’s photo and research won’t carry over.</span>:null}</label>;
}
