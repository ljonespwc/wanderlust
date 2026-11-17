import {PublicShell} from '@/components/marketing/PublicChrome';
import {ContactForm} from '@/components/marketing/ContactForm';
export const metadata={title:'Contact · Wanderlust',robots:{index:true,follow:true}};
export default function Page(){return <PublicShell><div className="hp-contact"><header><h1>Say hello. <em>Ask anything.</em></h1><p className="hp-lede">Questions, ideas, something that’s broken, a trip you’re proud of. It all lands in the same inbox, and I read every message.</p><div className="hp-me"><div className="hp-avatar"><img src="/homepage/lance.webp" alt="Lance" width={88} height={88}/></div><p><b>Lance</b>Made Wanderlust. Answers the mail.</p></div></header><ContactForm/></div></PublicShell>;}
