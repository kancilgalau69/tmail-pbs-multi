import { tenantRoute,hostOf,origin,HttpError } from '@/lib/server/platform';
import { mailbox } from '@/lib/server/mailbox';

export const POST=tenantRoute(async request=>{
  if (request.headers.get('origin')!==origin(hostOf(request.headers)) || !request.headers.get('content-type')?.startsWith('application/json')) throw new HttpError(403,'Origin tidak sesuai');
  return mailbox(request);
});
