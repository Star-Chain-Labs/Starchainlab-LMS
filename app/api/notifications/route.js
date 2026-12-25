import { route } from "@/lib/server/auth";
import {
  listNotifications,
  markRead,
  dismissNotifications,
  setNotifRetentionDays,
  deleteNotificationsPermanent,
} from "@/lib/server/calls";
import { syncBankAlertEmails } from "@/lib/server/bank-mail";
import { syncGmailNotifications } from "@/lib/server/gmail";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const GET = route(async ({ user, url }) => {
  const all = url.searchParams.get("all") === "1";
  await Promise.all([
    syncBankAlertEmails().catch(() => {}),
    syncGmailNotifications(user.id).catch(() => {}),
  ]);
  return listNotifications(user, { all });
});
export const POST = route(({ user, body }) => {
  if (body?.action === "retention")
    return setNotifRetentionDays(user.id, body.days);
  if (body?.action === "deleteSelected")
    return deleteNotificationsPermanent(user, { ids: body.ids });
  if (body?.action === "deleteAll")
    return deleteNotificationsPermanent(user, { all: true });
  if (body?.action === "markRead")
    return markRead(user, { id: body.id, ids: body.ids, unread: false });
  if (body?.action === "markUnread")
    return markRead(user, { id: body.id, ids: body.ids, unread: true });
  return markRead(user, { id: body?.id || "" });
});
export const DELETE = route(({ user, url }) =>
  dismissNotifications(user, url.searchParams.get("id") || ""),
);
