import { website } from '@/lib/server/hosts';
import { notFound } from 'next/navigation';
import TokenInbox from '@/apps/inbox/TokenInbox';
import { Brand } from '@/apps/Workspace';

export default async function Outlook() {
  const site=await website();
  if (!site.features?.outlook) notFound();
  return <main className="tm-inbox"><header className="tm-bar"><Brand/><a href="/" className="tm-secondary">TMail</a></header>
    <div className="container py-4" style={{maxWidth:720}}><h1 className="h3 fw-bold">Outlook Reader</h1><TokenInbox reader/></div></main>;
}
