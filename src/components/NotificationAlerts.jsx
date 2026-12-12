import { useEffect, useMemo, useRef } from "react";
import { toast } from "@plop-ui/react";
import { useApp } from "../context/AppContext";
import { getNotificationText } from "../lib/describe";

/**
 * Announces notifications that arrive while the app is open: an in-app toast,
 * a document title count, and a system notification when the tab is hidden.
 * Existing unread items are adopted as the baseline so opening the app does
 * not replay old events.
 */
export default function NotificationAlerts() {
  const {
    notifications,
    isForCurrentUser,
    unreadCount,
    users,
    groups,
    expenses,
    currentUserId,
    money,
  } = useApp();

  const unread = useMemo(
    () =>
      notifications.filter(
        (notification) => !notification.read && isForCurrentUser(notification),
      ),
    [isForCurrentUser, notifications],
  );

  const ctx = useMemo(
    () => ({ users, groups, expenses, currentUserId, money }),
    [currentUserId, expenses, groups, money, users],
  );

  const unreadRef = useRef(unread);
  unreadRef.current = unread;
  const knownRef = useRef(null);

  useEffect(() => {
    // Let the first cloud sync land before arming alerts.
    const timer = window.setTimeout(() => {
      knownRef.current = new Set(unreadRef.current.map((item) => item.id));
    }, 2500);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    document.title = unreadCount ? `(${unreadCount}) SplitInk` : "SplitInk";
    return () => {
      document.title = "SplitInk";
    };
  }, [unreadCount]);

  useEffect(() => {
    if (!knownRef.current) return;
    const fresh = unread.filter((item) => !knownRef.current.has(item.id));
    knownRef.current = new Set(unread.map((item) => item.id));
    if (!fresh.length) return;

    const latest = fresh[0];
    const text = getNotificationText(latest, ctx);
    if (!text) return;

    toast(fresh.length > 1 ? `${text} +${fresh.length - 1} more` : text, {
      buddy: true,
    });

    if (
      document.visibilityState !== "visible" &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted"
    ) {
      try {
        new Notification("SplitInk", {
          body: text,
          tag: latest.id,
          icon: "/icon-192.png",
        });
      } catch {
        // A blocked or unsupported Notification constructor is not fatal.
      }
    }
  }, [ctx, unread]);

  return null;
}
