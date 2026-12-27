import {tenantRoute,requireAdmin} from '@/lib/server/platform';
import {manageTokens} from '@/lib/server/mailbox';
import {readers} from '@/lib/server/outlook';

export const POST=tenantRoute(async request=>{
  await requireAdmin(request);
  const input=await request.json();
  const data=await (['issue','revoke','tokens'].includes(input.action)?manageTokens(input):readers(input));
  return Response.json(data,{headers:{'Cache-Control':'private, no-store'}});
});
