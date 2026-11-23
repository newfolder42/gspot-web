"use server";

import { getNotificationsForUser, markNotificationSeen, markNotificationUnseen, markAllNotificationsSeen } from "@/lib/notifications";
import { normalizeDetails, NotificationType } from "@/types/notification";

export async function loadNotifications(userId: number, limit = 10, offset = 0): Promise<NotificationType[]> {
  try {
    const rows = await getNotificationsForUser(userId, limit, offset);

    const mapped = rows.map((row) => {
      const type = row.type as 'gps-guess' | 'connection-created-gps-post' | 'gps-post-failed' | 'user-started-following' | 'user-achievement-achieved' | 'post-comment-created';
      const details = normalizeDetails(row.details);

      const notif: NotificationType = {
        id: String(row.id),
        type,
        user: {
          userId: row.userId,
          alias: row.userAlias || "User",
        },
        timestamp: (row.updatedAt ?? row.createdAt ?? new Date()).toISOString(),
        seen: row.seen === 1,
        details,
      };

      return notif;
    });

    return mapped;
  }
  catch {
    return [];
  }
}

export async function markAsRead(userId: number, notificationId: string): Promise<{ ok: boolean }> {
  try {
    const success = await markNotificationSeen(Number(notificationId), userId);
    return { ok: success };
  }
  catch {
    return { ok: false };
  }
}

export async function markAsUnread(userId: number, notificationId: string): Promise<{ ok: boolean }> {
  try {
    const success = await markNotificationUnseen(Number(notificationId), userId);
    return { ok: success };
  }
  catch {
    return { ok: false };
  }
}

export async function markAllAsRead(userId: number): Promise<{ ok: boolean }> {
  try {
    const success = await markAllNotificationsSeen(userId);
    return { ok: success };
  }
  catch {
    return { ok: false };
  }
}
