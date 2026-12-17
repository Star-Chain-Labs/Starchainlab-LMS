import { route } from '@/lib/server/auth';
import { transcribeUpload } from '@/lib/server/calls';
import { ApiError } from '@/lib/server/util';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(async ({ req, user }) => {
  const fd = await req.formData().catch(() => null);
  if (!fd) throw new ApiError(400, 'Multipart form-data with an audio file is required');
  const file = fd.get('file');
  if (!file || typeof file.arrayBuffer !== 'function') {
    throw new ApiError(400, 'Please select an audio recording file');
  }
  const buf = Buffer.from(await file.arrayBuffer());
  if (!buf.length) throw new ApiError(400, 'Uploaded audio file is empty');
  if (buf.length > 25 * 1024 * 1024) throw new ApiError(413, 'Audio file too large (max 25 MB)');

  const leadId = String(fd.get('leadId') || '').trim();
  const mode = String(fd.get('mode') || 'transcribe').trim();
  const languageCode = String(fd.get('languageCode') || 'unknown').trim();
  const saveCall = fd.get('saveCall') === '1';
  const duration = Number(fd.get('duration') || 0) || 0;

  return transcribeUpload(user, {
    buf,
    name: file.name || 'call.webm',
    leadId,
    mode,
    languageCode,
    saveCall,
    duration,
    mime: file.type || 'audio/webm',
  });
});
