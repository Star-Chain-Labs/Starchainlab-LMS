import {route} from '@/lib/server/auth';
import {sheetTabs,importSheet} from '@/lib/server/sheet-import';
export const dynamic='force-dynamic';export const runtime='nodejs';export const maxDuration=60;
export const GET=route(({url})=>sheetTabs(url.searchParams.get('link')),{role:'admin'});
export const POST=route(({body})=>importSheet(body),{role:'admin'});
