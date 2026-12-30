import { getAuthHeaders } from './api';

export type NotificationType = 'join_request' | 'join_decision' | 'general';

export interface NotificationDto {
  id: number;
  userId: number;
  membershipId: number | null;
  type: NotificationType;
  message: string;
  isRead: boolean;
  createdAt: string;
}

async function extractErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error || fallback;
  } catch {
    return fallback;
  }
}

export async function fetchNotifications(): Promise<NotificationDto[]> {
  const res = await fetch('/api/notifications', {
    headers: {
      ...getAuthHeaders(),
    },
  });

  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Failed to load notifications.'));
  }

  return (await res.json()) as NotificationDto[];
}

export async function markNotificationRead(id: number): Promise<NotificationDto> {
  const res = await fetch(`/api/notifications/${id}/read`, {
    method: 'PATCH',
    headers: {
      ...getAuthHeaders(),
    },
  });

  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Failed to mark notification as read.'));
  }

  return (await res.json()) as NotificationDto;
}
