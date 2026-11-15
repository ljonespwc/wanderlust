import type {PushKey} from '../push-values';
// Production values are Worker secrets. No development filesystem is consulted.
export function pushKey():PushKey|null{
  const publicKey=process.env.WANDERLUST_PUSH_PUBLIC_KEY,privateKey=process.env.WANDERLUST_PUSH_PRIVATE_KEY,subject=process.env.WANDERLUST_PUSH_SUBJECT;
  return publicKey&&privateKey&&subject?{publicKey,privateKey,subject}:null;
}
