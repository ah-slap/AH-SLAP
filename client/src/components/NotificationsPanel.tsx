import { useEffect, useState } from 'react';
import {
  fetchNotifications,
  markNotificationRead,
  type NotificationDto,
} from '../services/notificationsApi';

export default function NotificationsPanel() {
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [markingId, setMarkingId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchNotifications();
        if (!cancelled) {
          setNotifications(data);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load notifications.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleMarkRead = async (id: number) => {
    setMarkingId(id);
    setError(null);
    try {
      const updated = await markNotificationRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: updated.isRead } : n))
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to mark notification as read.'
      );
    } finally {
      setMarkingId(null);
    }
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <section className="notifications-panel" aria-labelledby="notifications-heading">
      <div className="notifications-header">
        <h2 id="notifications-heading">Notifications</h2>
        <span className="unread-badge" aria-label={`${unreadCount} unread notifications`}>
          {unreadCount} unread
        </span>
      </div>

      {error && (
        <div role="alert" className="error-banner">
          {error}
        </div>
      )}

      {loading ? (
        <p>Loading notifications...</p>
      ) : notifications.length === 0 ? (
        <p>No notifications yet.</p>
      ) : (
        <ul className="notifications-list">
          {notifications.map((item) => (
            <li
              key={item.id}
              className={`notification-item ${item.isRead ? '' : 'notification-unread'}`}
            >
              <div className="notification-body">
                <p className="notification-message">{item.message}</p>
                <span className="notification-date">
                  {new Date(item.createdAt).toLocaleString()}
                </span>
              </div>
              {!item.isRead && (
                <button
                  type="button"
                  className="secondary-btn"
                  disabled={markingId === item.id}
                  onClick={() => void handleMarkRead(item.id)}
                >
                  {markingId === item.id ? 'Saving...' : 'Mark as read'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
