import { website } from '@/lib/server/hosts';
import Inbox from '@tmail/inbox';

export default async function Alias({params}) {
  const site=await website();
  const {alias}=await params;
  return <Inbox outlook={!!site.features?.outlook} initialAlias={alias.replace(/%40/gi,'@').toLowerCase()}/>;
}
