import { website } from '@/lib/server/hosts';
import Inbox from '@tmail/inbox';

function decodeAlias(value) {
  try { return decodeURIComponent(value).toLowerCase(); }
  catch { return ''; }
}

export default async function Alias({params}) {
  const site=await website();
  const {alias}=await params;
  return <Inbox outlook={!!site.features?.outlook} initialAlias={decodeAlias(alias)}/>;
}
