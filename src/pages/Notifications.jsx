import { useMemo } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  HandCoins,
  MessageCircle,
  ReceiptText,
  UserPlus,
  Users,
} from "lucide-react";
import {
  Avatar,
  Button,
  Count,
  EmptyState,
  Sheet,
  Tabs,
  TabList,
  Tab,
  TabPanel,
  Tag,
  toast,
} from "@plop-ui/react";
import { useApp } from "../context/AppContext";
import { getNotificationText } from "../lib/describe";
import { formatDateTime, relativeTime } from "../lib/format";
import PageHeader from "../components/ui/PageHeader";

const TYPE_META = {
  invite: { icon: UserPlus, fill: "var(--plop-mustard)", label: "Invitation" },
  group: { icon: Users, fill: "var(--plop-mustard)", label: "Group" },
  member: { icon: UserPlus, fill: "var(--plop-periwinkle)", label: "Membership" },
  comment: { icon: MessageCircle, fill: "var(--plop-periwinkle)", label: "Comment" },
  expense: { icon: ReceiptText, fill: "var(--plop-mint)", label: "Expense" },
  settlement: { icon: HandCoins, fill: "var(--plop-bubblegum)", label: "Settlement" },
};

export default function Notifications() {
  const {
    notifications,
    groups,
    users,
    expenses,
    currentUserId,
    money,
    unreadCount,
    markNotificationRead,
    markAllNotificationsRead,
  } = useApp();

  const visible = useMemo(
    () =>
      notifications
        .filter(
          (notification) =>
            !notification.targetUserId ||
            notification.targetUserId === currentUserId,
        )
        .slice()
        .sort((a, b) => new Date(b.date) - new Date(a.date)),
    [currentUserId, notifications],
  );
  const ctx = useMemo(
    () => ({ users, groups, expenses, currentUserId, money }),
    [currentUserId, expenses, groups, money, users],
  );
  const unread = visible.filter((notification) => !notification.read);

  return (
    <>
      <PageHeader
        eyebrow="Inbox"
        title="Notifications"
        description="New bills, comments and payments, all in one pile."
        actions={
          <Button
            variant="plain"
            iconLeft={<Check size={17} />}
            onClick={() => {
              markAllNotificationsRead();
              toast.success("All notifications marked as read");
            }}
            disabled={unreadCount === 0}
          >
            Mark all read
          </Button>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-2.5">
        <Tag tone={unreadCount ? "tomato" : "mint"} tilt={-1}>
          {unreadCount ? `${unreadCount} unread` : "All caught up"}
        </Tag>
      </div>

      <Tabs defaultValue="all">
        <TabList label="Notification filters">
          <Tab
            value="all"
            badge={unreadCount ? <Count size="sm" label={`${unreadCount} unread`}>{unreadCount}</Count> : undefined}
          >
            All
          </Tab>
          <Tab value="unread">Unread</Tab>
        </TabList>

        <TabPanel value="all">
          <NotificationList
            notifications={visible}
            ctx={ctx}
            onMarkRead={markNotificationRead}
          />
        </TabPanel>

        <TabPanel value="unread">
          <NotificationList
            notifications={unread}
            ctx={ctx}
            onMarkRead={markNotificationRead}
            emptyText="Nothing unread. The paper tray is empty."
          />
        </TabPanel>
      </Tabs>
    </>
  );
}

function NotificationList({ notifications, ctx, onMarkRead, emptyText }) {
  if (!notifications.length) {
    return (
      <div className="paper-ink rounded-[16px] border-[2.5px] border-ink bg-[var(--plop-paper)] p-6">
        <EmptyState>{emptyText || "No notifications here yet."}</EmptyState>
      </div>
    );
  }

  return (
    <Sheet tape="none" className="sheet-compact">
      <ul className="grid list-none gap-0 p-0">
        {notifications.map((notification) => {
          const meta = TYPE_META[notification.type] || TYPE_META.expense;
          const Icon = meta.icon;
          const actor = ctx.users.find((user) => user.id === notification.actorId);
          const group = ctx.groups.find((item) => item.id === notification.groupId);

          return (
            <li
              key={notification.id}
              className={[
                "flex flex-wrap items-start gap-3 border-b-2 border-dashed border-[var(--plop-periwinkle)] px-2 py-4 first:pt-1 last:border-0 last:pb-1",
                notification.read ? "" : "bg-[rgba(246,196,69,0.13)]",
              ].join(" ")}
            >
              <span
                className="grid h-10 w-10 shrink-0 place-items-center border-[2.5px] border-ink paper-ink"
                style={{
                  background: meta.fill,
                  borderRadius: "13px 10px 15px 9px",
                }}
                aria-hidden="true"
              >
                <Icon size={19} strokeWidth={2.2} />
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Tag tone={notification.read ? "periwinkle" : "tomato"} tilt={-1}>
                    {meta.label}
                  </Tag>
                  {!notification.read ? (
                    <span className="paper-soft text-[10px] font-bold uppercase tracking-wide">
                      New
                    </span>
                  ) : null}
                </div>

                <p className="paper-ink mt-1.5 text-[14px] leading-snug">
                  {getNotificationText(notification, ctx)}
                </p>

                <div className="paper-soft mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                  <span title={formatDateTime(notification.date)}>
                    {relativeTime(notification.date)}
                  </span>
                  {group ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <Link
                        to={`/groups/${group.id}`}
                        className="font-bold underline decoration-dotted underline-offset-2"
                      >
                        {group.emoji} {group.name}
                      </Link>
                    </>
                  ) : null}
                  {notification.expenseId ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <Link
                        to={`/expenses/${notification.expenseId}`}
                        className="font-bold underline decoration-dotted underline-offset-2"
                      >
                        View expense
                      </Link>
                    </>
                  ) : null}
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {!notification.read ? (
                    <Button
                      variant="plain"
                      size="sm"
                      iconLeft={<Check size={15} />}
                      onClick={() => onMarkRead(notification.id)}
                    >
                      Mark read
                    </Button>
                  ) : null}
                </div>
              </div>

              <Avatar name={actor?.name || "SplitInk"} size="sm" />
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
