import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CURRENT_USER_ID,
  seedActivity,
  seedExpenses,
  seedGroups,
  seedNotifications,
  seedPaymentIntents,
  seedProfile,
  seedSettlements,
  seedUsers,
} from "../data/mockData";
import { api, clearToken, getToken, setToken } from "../lib/api";
import {
  addRecurrence,
  checkoutUrlFor,
  formatMoney,
  STATE_SIZE_LIMIT_BYTES,
  todayISO,
} from "../lib/format";

const AppContext = createContext(null);

const THEME_KEY = "splitink.theme";
const THEMES = new Set(["light", "dark", "system"]);
const STATE_KEY = "splitink.state.v3";
const DIRTY_KEY = "splitink.sync.dirty";
const DIRTY_MESSAGE =
  "This device has unsynced changes. Open account and sync before switching devices.";
const STATE_VERSION = 3;
const STORED_ARRAYS = [
  "groups",
  "expenses",
  "settlements",
  "activity",
  "notifications",
  "paymentIntents",
];

const readStoredTheme = () => {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    return THEMES.has(stored) ? stored : "system";
  } catch {
    return "system";
  }
};

const readSyncDirty = () => {
  try {
    return window.localStorage.getItem(DIRTY_KEY) === "1";
  } catch {
    return false;
  }
};

const markSyncDirty = () => {
  try {
    window.localStorage.setItem(DIRTY_KEY, "1");
  } catch {
    // Memory state still works when storage is unavailable.
  }
};

const clearSyncDirty = () => {
  try {
    window.localStorage.removeItem(DIRTY_KEY);
  } catch {
    // Memory state still works when storage is unavailable.
  }
};

const clone = (value) => JSON.parse(JSON.stringify(value));

const isValidRecords = (value) =>
  Array.isArray(value) &&
  value.every(
    (item) =>
      item &&
      typeof item === "object" &&
      !Array.isArray(item) &&
      typeof item.id === "string",
  );

const seedState = () => ({
  groups: clone(seedGroups),
  expenses: clone(seedExpenses),
  settlements: clone(seedSettlements),
  activity: clone(seedActivity),
  notifications: clone(seedNotifications),
  paymentIntents: clone(seedPaymentIntents),
  profile: { ...clone(seedProfile), currency: "PHP" },
});

/** Read version 3 once. Any malformed field sends the whole payload back to seed. */
const readStoredState = () => {
  const fallback = seedState();
  try {
    const raw = window.localStorage.getItem(STATE_KEY);
    if (!raw) return fallback;

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return fallback;
    }
    if (parsed.version !== STATE_VERSION) return fallback;
    if (!STORED_ARRAYS.every((key) => isValidRecords(parsed[key]))) {
      return fallback;
    }
    if (
      !parsed.profile ||
      typeof parsed.profile !== "object" ||
      Array.isArray(parsed.profile)
    ) {
      return fallback;
    }

    return {
      groups: parsed.groups,
      expenses: parsed.expenses,
      settlements: parsed.settlements,
      activity: parsed.activity,
      notifications: parsed.notifications,
      paymentIntents: parsed.paymentIntents,
      profile: { ...fallback.profile, ...parsed.profile, currency: "PHP" },
    };
  } catch {
    return fallback;
  }
};

const makeId = (prefix) =>
  `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

const snapshotState = (state) => ({
  version: STATE_VERSION,
  groups: state.groups,
  expenses: state.expenses,
  settlements: state.settlements,
  activity: state.activity,
  notifications: state.notifications,
  paymentIntents: state.paymentIntents,
  profile: { ...state.profile, currency: "PHP" },
});

/** Server payloads get the same guard as localStorage payloads. */
const normalizeRemoteState = (state) => {
  if (!state || typeof state !== "object" || Array.isArray(state)) {
    return null;
  }
  if (!STORED_ARRAYS.every((key) => isValidRecords(state[key]))) return null;
  if (!state.profile || typeof state.profile !== "object") return null;

  const fallback = seedState();
  return {
    groups: state.groups,
    expenses: state.expenses,
    settlements: state.settlements,
    activity: state.activity,
    notifications: state.notifications,
    paymentIntents: state.paymentIntents,
    profile: { ...fallback.profile, ...state.profile, currency: "PHP" },
  };
};

export function AppProvider({ children }) {
  const [initialState] = useState(readStoredState);
  const [users] = useState(seedUsers);
  const [theme, setThemeState] = useState(readStoredTheme);
  const [groups, setGroups] = useState(initialState.groups);
  const [expenses, setExpenses] = useState(initialState.expenses);
  const [settlements, setSettlements] = useState(initialState.settlements);
  const [activity, setActivity] = useState(initialState.activity);
  const [notifications, setNotifications] = useState(
    initialState.notifications,
  );
  const [paymentIntents, setPaymentIntents] = useState(
    initialState.paymentIntents,
  );
  const [profile, setProfile] = useState(initialState.profile);
  const [undo, setUndo] = useState(null);
  const [storageError, setStorageError] = useState(null);
  const [auth, setAuth] = useState(() => ({
    mode: getToken() ? "cloud" : "local",
    status: getToken() ? "loading" : "ready",
    user: null,
    error: null,
  }));
  const remotePayloadRef = useRef(null);
  const previousPayloadRef = useRef(null);
  const syncGenerationRef = useRef(0);

  const currentUserId = profile.id || CURRENT_USER_ID;

  useEffect(() => {
    const state = snapshotState({
      groups,
      expenses,
      settlements,
      activity,
      notifications,
      paymentIntents,
      profile,
    });

    let payload;
    try {
      payload = JSON.stringify(state);
    } catch {
      markSyncDirty();
      setStorageError(
        "Changes are kept in memory only. This device could not save them.",
      );
      return undefined;
    }

    if (payload.length > STATE_SIZE_LIMIT_BYTES) {
      markSyncDirty();
      setStorageError(
        "Storage limit reached. Remove a receipt photo to save changes on this device.",
      );
      return undefined;
    }

    try {
      window.localStorage.setItem(STATE_KEY, payload);
      setStorageError(null);
    } catch {
      markSyncDirty();
      setStorageError(
        "Changes are kept in memory only. This device could not save them.",
      );
    }

    if (remotePayloadRef.current === payload) {
      remotePayloadRef.current = null;
      clearSyncDirty();
      return undefined;
    }

    const previousPayload = previousPayloadRef.current;
    previousPayloadRef.current = payload;
    const canCloudSync =
      auth.mode === "cloud" && auth.status === "ready" && Boolean(getToken());

    // Invalidate in-flight PUTs before early returns. An unsaved edit must win.
    if (previousPayload !== null && previousPayload !== payload) {
      markSyncDirty();
      syncGenerationRef.current += 1;
    }
    const generation = syncGenerationRef.current;

    if (!canCloudSync) return undefined;

    const timer = window.setTimeout(() => {
      api
        .putState(state)
        .then(() => {
          if (syncGenerationRef.current !== generation) return;
          clearSyncDirty();
          setAuth((previous) =>
            previous.status === "error"
              ? { ...previous, status: "ready", error: null }
              : previous,
          );
        })
        .catch((error) => {
          if (syncGenerationRef.current !== generation) return;
          markSyncDirty();
          setAuth((previous) => ({
            ...previous,
            status: "error",
            error: error.message,
          }));
        });
    }, 600);

    return () => window.clearTimeout(timer);
  }, [
    activity,
    auth.mode,
    auth.status,
    expenses,
    groups,
    notifications,
    paymentIntents,
    profile,
    settlements,
  ]);

  const currentUser = useMemo(
    () =>
      users.find((user) => user.id === currentUserId) ?? {
        id: currentUserId,
        name: profile.name,
        email: profile.email,
      },
    [currentUserId, profile.email, profile.name, users],
  );

  const groupsForUser = useMemo(
    () =>
      groups.filter((group) => group.memberIds.includes(currentUserId)),
    [currentUserId, groups],
  );

  const isForCurrentUser = useCallback(
    (notification) =>
      !notification.targetUserId || notification.targetUserId === currentUserId,
    [currentUserId],
  );

  const unreadCount = useMemo(
    () =>
      notifications.filter(
        (notification) => !notification.read && isForCurrentUser(notification),
      ).length,
    [isForCurrentUser, notifications],
  );

  const money = useCallback(
    (value, options) => formatMoney(value, profile.currency, options),
    [profile.currency],
  );

  const getUser = useCallback(
    (userId) => users.find((user) => user.id === userId),
    [users],
  );

  const applyRemoteState = useCallback((next) => {
    syncGenerationRef.current += 1;
    const payload = JSON.stringify(snapshotState(next));
    remotePayloadRef.current = payload;
    previousPayloadRef.current = payload;
    setGroups(next.groups);
    setExpenses(next.expenses);
    setSettlements(next.settlements);
    setActivity(next.activity);
    setNotifications(next.notifications);
    setPaymentIntents(next.paymentIntents);
    setProfile(next.profile);
    setUndo(null);
    clearSyncDirty();
  }, []);

  const applyIntentUpdates = useCallback((remoteIntents) => {
    if (!Array.isArray(remoteIntents)) return;
    setPaymentIntents((previous) => {
      const byId = new Map(previous.map((intent) => [intent.id, intent]));
      let changed = false;

      remoteIntents.forEach((remote) => {
        if (!remote || typeof remote.id !== "string") return;
        const local = byId.get(remote.id);
        if (!local) {
          byId.set(remote.id, remote);
          changed = true;
          return;
        }
        // A local terminal result wins. Never regress paid to pending.
        if (
          local.status === "paid" ||
          local.status === "cancelled" ||
          remote.status === "pending"
        ) {
          return;
        }
        const differs =
          remote.status !== local.status ||
          remote.confirmedAt !== local.confirmedAt ||
          remote.cancelledAt !== local.cancelledAt;
        if (differs) {
          byId.set(remote.id, { ...local, ...remote });
          changed = true;
        }
      });

      return changed ? Array.from(byId.values()) : previous;
    });
  }, []);

  useEffect(() => {
    if (!getToken()) return undefined;
    let active = true;

    api
      .me()
      .then(({ user }) => {
        if (!active) return null;
        if (readSyncDirty()) {
          setAuth({
            mode: "cloud",
            status: "error",
            user,
            error: DIRTY_MESSAGE,
          });
          return null;
        }
        return Promise.all([api.getState(), api.listIntents()]).then(
          ([state, intents]) => ({ user, state, intents: intents.intents }),
        );
      })
      .then((result) => {
        if (!active || !result) return;
        const normalized = normalizeRemoteState(result.state);
        if (normalized) applyRemoteState(normalized);
        applyIntentUpdates(result.intents);
        setAuth({
          mode: "cloud",
          status: "ready",
          user: result.user,
          error: null,
        });
      })
      .catch((error) => {
        if (!active) return;
        setAuth({
          mode: "cloud",
          status: "error",
          user: null,
          error: error.message,
        });
      });

    return () => {
      active = false;
    };
  }, [applyIntentUpdates, applyRemoteState]);

  useEffect(() => {
    if (auth.mode !== "cloud" || auth.status !== "ready" || !getToken()) {
      return undefined;
    }
    let active = true;

    const pullIntents = () => {
      api
        .listIntents()
        .then(({ intents }) => {
          if (active) applyIntentUpdates(intents);
        })
        .catch(() => {
          // Intent refresh is optional; local state still works offline.
        });
    };

    pullIntents();
    const timer = window.setInterval(pullIntents, 30000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [applyIntentUpdates, auth.mode, auth.status]);

  const enterCloud = useCallback(
    (data, { uploadLocal = false } = {}) => {
      if (!uploadLocal && readSyncDirty()) {
        throw new Error(DIRTY_MESSAGE);
      }

      setToken(data.token);
      const normalized = normalizeRemoteState(data.state) ?? seedState();
      applyRemoteState(normalized);
      setAuth({
        mode: "cloud",
        status: "ready",
        user: data.user,
        error: null,
      });
      return data.user;
    },
    [applyRemoteState],
  );

  const login = useCallback(
    async (email, password) => {
      const data = await api.login({ email, password });
      return enterCloud(data);
    },
    [enterCloud],
  );

  const register = useCallback(
    async (email, password, name) => {
      const data = await api.register({
        email,
        password,
        name,
        state: snapshotState({
          groups,
          expenses,
          settlements,
          activity,
          notifications,
          paymentIntents,
          profile,
        }),
      });
      return enterCloud(data, { uploadLocal: true });
    },
    [
      activity,
      enterCloud,
      expenses,
      groups,
      notifications,
      paymentIntents,
      profile,
      settlements,
    ],
  );

  const logout = useCallback(() => {
    clearToken();
    setAuth({ mode: "local", status: "ready", user: null, error: null });
  }, []);

  const syncNow = useCallback(async () => {
    if (!getToken()) {
      setAuth({ mode: "local", status: "ready", user: null, error: null });
      return null;
    }

    const state = snapshotState({
      groups,
      expenses,
      settlements,
      activity,
      notifications,
      paymentIntents,
      profile,
    });

    try {
      await api.putState(state);
      const existing = await api.listIntents();
      const remoteById = new Map(
        (existing.intents ?? []).map((intent) => [intent.id, intent]),
      );
      for (const intent of paymentIntents) {
        const remoteIntent = remoteById.get(intent.id);
        if (!remoteIntent) {
          await api.createIntent(intent);
          if (intent.status === "paid") {
            await api.confirmIntent(intent.id);
          }
        } else if (
          intent.status === "paid" &&
          remoteIntent.status !== "paid"
        ) {
          await api.confirmIntent(intent.id);
        }
      }
      const [remote, intents] = await Promise.all([
        api.getState(),
        api.listIntents(),
      ]);
      const normalized = normalizeRemoteState(remote);
      if (!normalized) throw new Error("Server state is invalid");
      applyRemoteState(normalized);
      applyIntentUpdates(intents.intents);
      setAuth((previous) => ({
        ...previous,
        mode: "cloud",
        status: "ready",
        error: null,
      }));
      return normalized;
    } catch (error) {
      setAuth((previous) => ({
        ...previous,
        mode: "cloud",
        status: "error",
        error: error.message,
      }));
      throw error;
    }
  }, [
    activity,
    applyIntentUpdates,
    applyRemoteState,
    expenses,
    groups,
    notifications,
    paymentIntents,
    profile,
    settlements,
  ]);

  const addActivity = useCallback((entry) => {
    setActivity((previous) => [
      {
        ...entry,
        id: makeId("a"),
        date: new Date().toISOString(),
      },
      ...previous,
    ]);
  }, []);

  /** One structured notification per recipient. Current user never gets one. */
  const notifyUsers = useCallback(
    (userIds, notification) => {
      const recipients = Array.from(new Set(userIds)).filter(
        (userId) => userId && userId !== currentUserId,
      );
      if (!recipients.length) return;

      const stamp = notification.date ?? new Date().toISOString();
      setNotifications((previous) => [
        ...recipients.map((userId) => ({
          ...notification,
          id: makeId("n"),
          targetUserId: userId,
          actorId: currentUserId,
          date: stamp,
          read: false,
        })),
        ...previous,
      ]);
    },
    [currentUserId],
  );

  const notifyGroup = useCallback(
    (groupId, notification, excludeIds = []) => {
      const group = groups.find((item) => item.id === groupId);
      if (!group) return;
      const excluded = new Set(excludeIds);
      const recipients = (group.memberIds ?? []).filter(
        (userId) => !excluded.has(userId),
      );
      notifyUsers(recipients, { ...notification, groupId });
    },
    [groups, notifyUsers],
  );

  const createGroup = useCallback(
    (input) => {
      const now = new Date().toISOString();
      const memberIds = [currentUserId];
      const pendingMemberIds = Array.from(
        new Set(
          (input.memberIds ?? []).filter(
            (userId) => userId && userId !== currentUserId,
          ),
        ),
      );
      const group = {
        id: makeId("g"),
        name: input.name.trim(),
        emoji: input.emoji || "🧾",
        category: input.category || "Other",
        tone: input.tone || "mint",
        description: input.description?.trim() || "",
        memberIds,
        pendingMemberIds,
        formerMemberIds: [],
        createdAt: now,
      };

      setGroups((previous) => [group, ...previous]);
      addActivity({
        groupId: group.id,
        userId: currentUserId,
        type: "group_created",
      });
      notifyUsers(pendingMemberIds, {
        type: "invite",
        groupId: group.id,
        inviteStatus: "pending",
        date: now,
      });
      return group;
    },
    [addActivity, currentUserId, notifyUsers],
  );

  const deleteGroup = useCallback(
    (groupId) => {
      const group = groups.find((item) => item.id === groupId);
      if (!group) return null;

      const payload = {
        kind: "group",
        group,
        expenses: expenses.filter((expense) => expense.groupId === groupId),
        settlements: settlements.filter(
          (settlement) => settlement.groupId === groupId,
        ),
        activity: activity.filter((entry) => entry.groupId === groupId),
        notifications: notifications.filter(
          (notification) => notification.groupId === groupId,
        ),
      };

      setGroups((previous) => previous.filter((item) => item.id !== groupId));
      setExpenses((previous) =>
        previous.filter((expense) => expense.groupId !== groupId),
      );
      setSettlements((previous) =>
        previous.filter((settlement) => settlement.groupId !== groupId),
      );
      setActivity((previous) =>
        previous.filter((entry) => entry.groupId !== groupId),
      );
      setNotifications((previous) =>
        previous.filter((notification) => notification.groupId !== groupId),
      );
      setUndo({
        message: `Deleted "${group.name}"`,
        payload,
      });
      return group;
    },
    [activity, expenses, groups, notifications, settlements],
  );

  const updateGroup = useCallback((groupId, input) => {
    const patch = input ?? {};
    let updated = null;
    setGroups((previous) =>
      previous.map((group) => {
        if (group.id !== groupId) return group;
        updated = {
          ...group,
          ...patch,
          id: group.id,
          createdAt: group.createdAt,
          memberIds: group.memberIds,
          pendingMemberIds: group.pendingMemberIds ?? [],
          formerMemberIds: group.formerMemberIds ?? [],
          name: (patch.name ?? group.name).trim(),
          description: (patch.description ?? group.description ?? "").trim(),
        };
        return updated;
      }),
    );
    return updated;
  }, []);

  const addGroupMember = useCallback(
    (groupId, userId) => {
      const group = groups.find((item) => item.id === groupId);
      if (!group || group.memberIds.includes(userId)) return null;

      setGroups((previous) =>
        previous.map((item) => {
          if (item.id !== groupId || item.memberIds.includes(userId)) {
            return item;
          }
          return {
            ...item,
            memberIds: [...item.memberIds, userId],
            formerMemberIds: (item.formerMemberIds ?? []).filter(
              (id) => id !== userId,
            ),
          };
        }),
      );

      addActivity({
        groupId,
        userId: currentUserId,
        type: "member_joined",
        targetUserId: userId,
      });
      notifyGroup(groupId, {
        type: "member",
        actorId: currentUserId,
        targetUserId: userId,
      });
      return userId;
    },
    [addActivity, currentUserId, groups, notifyGroup],
  );

  const removeGroupMember = useCallback(
    (groupId, userId) => {
      const group = groups.find((item) => item.id === groupId);
      if (!group || !group.memberIds.includes(userId)) return null;

      const memberIds = [...group.memberIds];
      const formerMemberIds = [...(group.formerMemberIds ?? [])];

      setGroups((previous) =>
        previous.map((item) =>
          item.id === groupId
            ? {
                ...item,
                memberIds: item.memberIds.filter((id) => id !== userId),
                formerMemberIds: Array.from(
                  new Set([...(item.formerMemberIds ?? []), userId]),
                ),
              }
            : item,
        ),
      );

      addActivity({
        groupId,
        userId: currentUserId,
        type: "member_left",
        targetUserId: userId,
        removedUserId: userId,
      });
      const notification = {
        type: "member",
        actorId: currentUserId,
        targetUserId: userId,
        removedUserId: userId,
      };
      notifyGroup(groupId, notification, [userId]);
      notifyUsers([userId], notification);
      setUndo({
        message: `Removed ${getUser(userId)?.name ?? "a member"} from ${group.name}`,
        payload: {
          kind: "member",
          groupId,
          userId,
          memberIds,
          formerMemberIds,
        },
      });
      return userId;
    },
    [addActivity, currentUserId, getUser, groups, notifyGroup, notifyUsers],
  );

  const restoreGroupMember = useCallback(
    (groupId, userId) => {
      const group = groups.find((item) => item.id === groupId);
      if (!group || !(group.formerMemberIds ?? []).includes(userId)) {
        return null;
      }

      setGroups((previous) =>
        previous.map((item) =>
          item.id === groupId
            ? {
                ...item,
                memberIds: Array.from(new Set([...item.memberIds, userId])),
                formerMemberIds: (item.formerMemberIds ?? []).filter(
                  (id) => id !== userId,
                ),
              }
            : item,
        ),
      );
      addActivity({
        groupId,
        userId: currentUserId,
        type: "member_joined",
        targetUserId: userId,
      });
      notifyGroup(groupId, {
        type: "member",
        actorId: currentUserId,
        targetUserId: userId,
      });
      return userId;
    },
    [addActivity, currentUserId, groups, notifyGroup],
  );

  const addExpense = useCallback(
    (input) => {
      const now = new Date().toISOString();
      const expense = {
        ...input,
        id: makeId("e"),
        title: (input.title ?? "").trim(),
        amount: Number(input.amount),
        category: input.category || "Other",
        date: input.date,
        paidBy: input.paidBy,
        splitType: input.splitType,
        participants: input.participants ?? [],
        notes: input.notes?.trim() || "",
        tax: Number(input.tax) || 0,
        tip: Number(input.tip) || 0,
        recurrence: input.recurrence || "none",
        receipt: input.receipt ?? null,
        comments: [],
        createdAt: now,
      };

      setExpenses((previous) => [expense, ...previous]);
      addActivity({
        groupId: expense.groupId,
        userId: currentUserId,
        type: "expense_added",
        expenseId: expense.id,
        title: expense.title,
      });
      notifyGroup(expense.groupId, {
        type: "expense",
        verb: "added",
        actorId: currentUserId,
        expenseId: expense.id,
        title: expense.title,
        amount: expense.amount,
        date: now,
      });
      return expense;
    },
    [addActivity, currentUserId, notifyGroup],
  );

  const updateExpense = useCallback(
    (expenseId, input) => {
      const existing = expenses.find((expense) => expense.id === expenseId);
      if (!existing) return null;

      const patch = input ?? {};
      const updated = {
        ...existing,
        ...patch,
        id: existing.id,
        groupId: patch.groupId ?? existing.groupId,
        title: (patch.title ?? existing.title).trim(),
        amount: Number(patch.amount ?? existing.amount),
        category: patch.category ?? existing.category,
        date: patch.date ?? existing.date,
        paidBy: patch.paidBy ?? existing.paidBy,
        splitType: patch.splitType ?? existing.splitType,
        participants: patch.participants ?? existing.participants,
        notes: (patch.notes ?? existing.notes ?? "").trim(),
        tax: Number(patch.tax ?? existing.tax) || 0,
        tip: Number(patch.tip ?? existing.tip) || 0,
        recurrence: patch.recurrence ?? existing.recurrence ?? "none",
        receipt: patch.receipt ?? existing.receipt ?? null,
        comments: existing.comments,
        createdAt: existing.createdAt,
      };

      setExpenses((previous) =>
        previous.map((expense) =>
          expense.id === expenseId ? updated : expense,
        ),
      );
      addActivity({
        groupId: updated.groupId,
        userId: currentUserId,
        type: "expense_edited",
        expenseId,
        title: updated.title,
      });
      notifyGroup(updated.groupId, {
        type: "expense",
        verb: "edited",
        actorId: currentUserId,
        expenseId,
        title: updated.title,
        amount: updated.amount,
      });
      return updated;
    },
    [addActivity, currentUserId, expenses, notifyGroup],
  );

  const deleteExpense = useCallback(
    (expenseId) => {
      const removed = expenses.find((expense) => expense.id === expenseId);
      if (!removed) return null;

      const removedNotifications = notifications.filter(
        (notification) => notification.expenseId === expenseId,
      );
      setExpenses((previous) =>
        previous.filter((expense) => expense.id !== expenseId),
      );
      setNotifications((previous) =>
        previous.filter((notification) => notification.expenseId !== expenseId),
      );
      addActivity({
        groupId: removed.groupId,
        userId: currentUserId,
        type: "expense_deleted",
        expenseId: removed.id,
        title: removed.title,
      });
      notifyGroup(removed.groupId, {
        type: "expense",
        verb: "removed",
        actorId: currentUserId,
        title: removed.title,
        amount: removed.amount,
      });
      setUndo({
        message: `Deleted "${removed.title}"`,
        payload: {
          kind: "expense",
          expense: removed,
          notifications: removedNotifications,
        },
      });
      return removed;
    },
    [addActivity, currentUserId, expenses, notifications, notifyGroup],
  );

  const addComment = useCallback(
    (expenseId, text) => {
      const trimmed = text.trim();
      if (!trimmed) return null;

      const expense = expenses.find((item) => item.id === expenseId);
      if (!expense) return null;

      const newComment = {
        id: makeId("c"),
        userId: currentUserId,
        text: trimmed,
        date: new Date().toISOString(),
      };

      setExpenses((previous) =>
        previous.map((item) =>
          item.id === expenseId
            ? { ...item, comments: [...(item.comments ?? []), newComment] }
            : item,
        ),
      );
      addActivity({
        groupId: expense.groupId,
        userId: currentUserId,
        type: "comment",
        expenseId,
        title: expense.title,
      });
      notifyGroup(expense.groupId, {
        type: "comment",
        actorId: currentUserId,
        expenseId,
        title: expense.title,
      });
      return newComment;
    },
    [addActivity, currentUserId, expenses, notifyGroup],
  );

  const updateComment = useCallback(
    (expenseId, commentId, text) => {
      const trimmed = text.trim();
      if (!trimmed) return null;

      const expense = expenses.find((item) => item.id === expenseId);
      if (!expense) return null;
      const existing = (expense.comments ?? []).find(
        (comment) => comment.id === commentId,
      );
      if (!existing) return null;

      const updated = { ...existing, text: trimmed };
      setExpenses((previous) =>
        previous.map((item) =>
          item.id === expenseId
            ? {
                ...item,
                comments: (item.comments ?? []).map((comment) =>
                  comment.id === commentId ? updated : comment,
                ),
              }
            : item,
        ),
      );
      addActivity({
        groupId: expense.groupId,
        userId: currentUserId,
        type: "comment_edited",
        expenseId,
        title: expense.title,
      });
      notifyGroup(expense.groupId, {
        type: "comment",
        verb: "edited",
        actorId: currentUserId,
        expenseId,
        title: expense.title,
      });
      return updated;
    },
    [addActivity, currentUserId, expenses, notifyGroup],
  );

  const deleteComment = useCallback(
    (expenseId, commentId) => {
      const expense = expenses.find((item) => item.id === expenseId);
      if (!expense) return null;
      const removed = (expense.comments ?? []).find(
        (comment) => comment.id === commentId,
      );
      if (!removed) return null;

      setExpenses((previous) =>
        previous.map((item) =>
          item.id === expenseId
            ? {
                ...item,
                comments: (item.comments ?? []).filter(
                  (comment) => comment.id !== commentId,
                ),
              }
            : item,
        ),
      );
      addActivity({
        groupId: expense.groupId,
        userId: currentUserId,
        type: "comment_deleted",
        expenseId,
        title: expense.title,
      });
      notifyGroup(expense.groupId, {
        type: "comment",
        verb: "removed",
        actorId: currentUserId,
        expenseId,
        title: expense.title,
      });
      return removed;
    },
    [addActivity, currentUserId, expenses, notifyGroup],
  );

  const recordSettlement = useCallback(
    (input) => {
      const settlement = {
        ...input,
        id: makeId("s"),
        groupId: input.groupId,
        from: input.from,
        to: input.to,
        amount: Number(input.amount),
        date: input.date,
        method: input.method || "Bank transfer",
        note: input.note?.trim() || "",
      };

      setSettlements((previous) => [settlement, ...previous]);
      addActivity({
        groupId: settlement.groupId,
        userId: currentUserId,
        type: "settlement",
        settlementId: settlement.id,
        from: settlement.from,
        to: settlement.to,
        amount: settlement.amount,
      });
      notifyGroup(settlement.groupId, {
        type: "settlement",
        verb: "added",
        settlementId: settlement.id,
        actorId: currentUserId,
        from: settlement.from,
        to: settlement.to,
        amount: settlement.amount,
      });

      const fromName = users.find((user) => user.id === settlement.from)?.name;
      const toName = users.find((user) => user.id === settlement.to)?.name;
      return { settlement, fromName, toName };
    },
    [addActivity, currentUserId, notifyGroup, users],
  );

  const updateSettlement = useCallback(
    (settlementId, input) => {
      const existing = settlements.find(
        (settlement) => settlement.id === settlementId,
      );
      if (!existing) return null;

      const patch = input ?? {};
      const updated = {
        ...existing,
        ...patch,
        id: existing.id,
        groupId: existing.groupId,
        from: patch.from ?? existing.from,
        to: patch.to ?? existing.to,
        amount: Number(patch.amount ?? existing.amount),
        date: patch.date ?? existing.date,
        method: patch.method ?? existing.method,
        note: (patch.note ?? existing.note ?? "").trim(),
      };

      setSettlements((previous) =>
        previous.map((settlement) =>
          settlement.id === settlementId ? updated : settlement,
        ),
      );
      addActivity({
        groupId: updated.groupId,
        userId: currentUserId,
        type: "settlement_edited",
        settlementId: updated.id,
        from: updated.from,
        to: updated.to,
        amount: updated.amount,
      });
      notifyGroup(updated.groupId, {
        type: "settlement",
        verb: "edited",
        settlementId: updated.id,
        actorId: currentUserId,
        from: updated.from,
        to: updated.to,
        amount: updated.amount,
      });
      return updated;
    },
    [addActivity, currentUserId, notifyGroup, settlements],
  );

  const deleteSettlement = useCallback(
    (settlementId) => {
      const removed = settlements.find(
        (settlement) => settlement.id === settlementId,
      );
      if (!removed) return null;

      const removedNotifications = notifications.filter(
        (notification) => notification.settlementId === settlementId,
      );
      setSettlements((previous) =>
        previous.filter((settlement) => settlement.id !== settlementId),
      );
      setNotifications((previous) =>
        previous.filter(
          (notification) => notification.settlementId !== settlementId,
        ),
      );
      addActivity({
        groupId: removed.groupId,
        userId: currentUserId,
        type: "settlement_deleted",
        settlementId,
        from: removed.from,
        to: removed.to,
        amount: removed.amount,
      });
      notifyGroup(removed.groupId, {
        type: "settlement",
        verb: "removed",
        settlementId,
        actorId: currentUserId,
        from: removed.from,
        to: removed.to,
        amount: removed.amount,
      });
      setUndo({
        message: `Deleted the payment of ${money(removed.amount)}`,
        payload: {
          kind: "settlement",
          settlement: removed,
          notifications: removedNotifications,
        },
      });
      return removed;
    },
    [
      addActivity,
      currentUserId,
      money,
      notifyGroup,
      notifications,
      settlements,
    ],
  );

  const createNextOccurrence = useCallback(
    (expenseId) => {
      const existing = expenses.find((expense) => expense.id === expenseId);
      if (!existing || !existing.recurrence || existing.recurrence === "none") {
        return null;
      }

      const nextDate = addRecurrence(existing.date, existing.recurrence);
      const duplicate = expenses.some(
        (expense) =>
          expense.sourceExpenseId === existing.id && expense.date === nextDate,
      );
      if (duplicate) return null;

      const now = new Date().toISOString();
      const created = {
        ...existing,
        id: makeId("e"),
        sourceExpenseId: existing.id,
        date: nextDate,
        createdAt: now,
        comments: [],
      };

      setExpenses((previous) => [created, ...previous]);
      addActivity({
        groupId: created.groupId,
        userId: currentUserId,
        type: "expense_added",
        expenseId: created.id,
        title: created.title,
      });
      notifyGroup(created.groupId, {
        type: "expense",
        verb: "added",
        actorId: currentUserId,
        expenseId: created.id,
        title: created.title,
        amount: created.amount,
        date: now,
      });
      return created;
    },
    [addActivity, currentUserId, expenses, notifyGroup],
  );

  const createPaymentIntent = useCallback((input) => {
    const id = makeId("p");
    const method = input.method || "GCash";
    const intent = {
      id,
      groupId: input.groupId,
      from: input.from,
      to: input.to,
      amount: Number(input.amount),
      method,
      note: (input.note ?? "").trim(),
      status: "pending",
      checkoutUrl: checkoutUrlFor(method),
      reference: `SPI-${id}`,
      createdAt: new Date().toISOString(),
      confirmedAt: null,
      settlementId: null,
    };

    setPaymentIntents((previous) => [intent, ...previous]);
    api.createIntent(intent).catch(() => {
      // Device-only state still works when the payment API is offline.
    });
    return intent;
  }, []);

  const confirmPaymentIntent = useCallback(
    (intentId) => {
      const intent = paymentIntents.find((item) => item.id === intentId);
      if (!intent || intent.status === "paid") return intent ?? null;

      const result = recordSettlement({
        groupId: intent.groupId,
        from: intent.from,
        to: intent.to,
        amount: intent.amount,
        date: todayISO(),
        method: intent.method,
        note: intent.note || `${intent.method} payment request`,
      });

      const updated = {
        ...intent,
        status: "paid",
        confirmedAt: new Date().toISOString(),
        settlementId: result?.settlement?.id ?? null,
      };
      setPaymentIntents((previous) =>
        previous.map((item) => (item.id === intentId ? updated : item)),
      );
      api.confirmIntent(intentId).catch(() => {
        // Device-only state still works when the payment API is offline.
      });
      return updated;
    },
    [paymentIntents, recordSettlement],
  );

  const markNotificationRead = useCallback(
    (notificationId) => {
      setNotifications((previous) =>
        previous.map((notification) =>
          notification.id === notificationId && isForCurrentUser(notification)
            ? { ...notification, read: true }
            : notification,
        ),
      );
    },
    [isForCurrentUser],
  );

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((previous) =>
      previous.map((notification) =>
        isForCurrentUser(notification)
          ? { ...notification, read: true }
          : notification,
      ),
    );
  }, [isForCurrentUser]);

  const respondToInvitation = useCallback(
    (notificationId, accept) => {
      const notification = notifications.find(
        (item) => item.id === notificationId,
      );
      if (!notification) return;

      if (notification.groupId) {
        setGroups((previous) =>
          previous.map((group) => {
            if (group.id !== notification.groupId) return group;
            const pendingMemberIds = (group.pendingMemberIds ?? []).filter(
              (id) => id !== currentUserId,
            );
            if (!accept) return { ...group, pendingMemberIds };
            return {
              ...group,
              memberIds: Array.from(
                new Set([...group.memberIds, currentUserId]),
              ),
              pendingMemberIds,
              formerMemberIds: (group.formerMemberIds ?? []).filter(
                (id) => id !== currentUserId,
              ),
            };
          }),
        );

        if (accept) {
          addActivity({
            groupId: notification.groupId,
            userId: currentUserId,
            type: "member_joined",
            targetUserId: currentUserId,
          });
          notifyGroup(notification.groupId, {
            type: "member",
            actorId: currentUserId,
            targetUserId: currentUserId,
          });
        }
      }

      setNotifications((previous) =>
        previous.map((item) =>
          item.id === notificationId
            ? {
                ...item,
                read: true,
                inviteStatus: accept ? "accepted" : "declined",
              }
            : item,
        ),
      );
    },
    [addActivity, currentUserId, notifyGroup, notifications],
  );

  const updateProfile = useCallback((updates) => {
    setProfile((previous) => ({
      ...previous,
      ...updates,
      currency: "PHP",
    }));
  }, []);

  const setTheme = useCallback((nextTheme) => {
    const next = THEMES.has(nextTheme) ? nextTheme : "system";
    setThemeState(next);
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      // Theme still applies for this session when storage is unavailable.
    }
  }, []);

  const resetDemo = useCallback(() => {
    const fresh = seedState();
    syncGenerationRef.current += 1;
    if (auth.mode === "cloud") logout();
    const freshPayload = JSON.stringify(snapshotState(fresh));
    remotePayloadRef.current = freshPayload;
    previousPayloadRef.current = freshPayload;
    clearSyncDirty();
    try {
      window.localStorage.removeItem(STATE_KEY);
    } catch {
      // In-memory reset still works when storage is unavailable.
    }
    setGroups(fresh.groups);
    setExpenses(fresh.expenses);
    setSettlements(fresh.settlements);
    setActivity(fresh.activity);
    setNotifications(fresh.notifications);
    setPaymentIntents(fresh.paymentIntents);
    setProfile(fresh.profile);
    setUndo(null);
    setStorageError(null);
  }, [auth.mode, logout]);

  const undoDelete = useCallback(() => {
    const payload = undo?.payload;
    if (!payload) return;

    switch (payload.kind) {
      case "group":
        setGroups((previous) => [
          payload.group,
          ...previous.filter((group) => group.id !== payload.group.id),
        ]);
        setExpenses((previous) => [
          ...payload.expenses,
          ...previous.filter(
            (expense) =>
              !payload.expenses.some((item) => item.id === expense.id),
          ),
        ]);
        setSettlements((previous) => [
          ...payload.settlements,
          ...previous.filter(
            (settlement) =>
              !payload.settlements.some((item) => item.id === settlement.id),
          ),
        ]);
        setActivity((previous) => [
          ...payload.activity,
          ...previous.filter(
            (entry) => !payload.activity.some((item) => item.id === entry.id),
          ),
        ]);
        setNotifications((previous) => [
          ...payload.notifications,
          ...previous.filter(
            (notification) =>
              !payload.notifications.some(
                (item) => item.id === notification.id,
              ),
          ),
        ]);
        break;
      case "expense": {
        const restoredIds = new Set(
          payload.notifications.map((notification) => notification.id),
        );
        setExpenses((previous) => [
          payload.expense,
          ...previous.filter(
            (expense) => expense.id !== payload.expense.id,
          ),
        ]);
        setActivity((previous) =>
          previous.filter(
            (entry) =>
              !(
                entry.type === "expense_deleted" &&
                entry.expenseId === payload.expense.id
              ),
          ),
        );
        setNotifications((previous) => [
          ...payload.notifications,
          ...previous.filter(
            (notification) =>
              !restoredIds.has(notification.id) &&
              !(
                notification.type === "expense" &&
                notification.verb === "removed" &&
                notification.expenseId === payload.expense.id
              ),
          ),
        ]);
        break;
      }
      case "settlement": {
        const restoredIds = new Set(
          (payload.notifications ?? []).map((notification) => notification.id),
        );
        setSettlements((previous) => [
          payload.settlement,
          ...previous.filter(
            (settlement) => settlement.id !== payload.settlement.id,
          ),
        ]);
        setActivity((previous) =>
          previous.filter(
            (entry) =>
              !(
                entry.type === "settlement_deleted" &&
                entry.settlementId === payload.settlement.id
              ),
          ),
        );
        setNotifications((previous) => [
          ...(payload.notifications ?? []),
          ...previous.filter(
            (notification) =>
              !restoredIds.has(notification.id) &&
              !(
                notification.type === "settlement" &&
                notification.verb === "removed" &&
                notification.settlementId === payload.settlement.id
              ),
          ),
        ]);
        break;
      }
      case "member":
        setGroups((previous) =>
          previous.map((group) => {
            if (group.id !== payload.groupId) return group;
            const currentFormer = group.formerMemberIds ?? [];
            const restored = (payload.memberIds ?? []).filter(
              (id) => id === payload.userId || !currentFormer.includes(id),
            );
            const added = group.memberIds.filter(
              (id) => !restored.includes(id),
            );
            const memberIds = Array.from(
              new Set([...restored, ...added, payload.userId]),
            );
            const formerMemberIds = Array.from(
              new Set([...(group.formerMemberIds ?? []), ...(payload.formerMemberIds ?? [])]),
            ).filter((id) => !memberIds.includes(id));
            return { ...group, memberIds, formerMemberIds };
          }),
        );
        setActivity((previous) =>
          previous.filter(
            (entry) =>
              !(
                entry.type === "member_left" &&
                entry.groupId === payload.groupId &&
                entry.removedUserId === payload.userId
              ),
          ),
        );
        setNotifications((previous) =>
          previous.filter(
            (notification) =>
              !(
                notification.type === "member" &&
                notification.groupId === payload.groupId &&
                notification.removedUserId === payload.userId
              ),
          ),
        );
        break;
      default:
        break;
    }
    setUndo(null);
  }, [undo]);

  const dismissUndo = useCallback(() => {
    setUndo(null);
  }, []);

  const value = useMemo(
    () => ({
      users,
      theme,
      setTheme,
      groups,
      groupsForUser,
      expenses,
      settlements,
      activity,
      notifications,
      paymentIntents,
      unreadCount,
      profile,
      currentUser,
      currentUserId,
      money,
      getUser,
      createGroup,
      deleteGroup,
      updateGroup,
      addGroupMember,
      removeGroupMember,
      restoreGroupMember,
      addExpense,
      updateExpense,
      deleteExpense,
      addComment,
      updateComment,
      deleteComment,
      recordSettlement,
      updateSettlement,
      deleteSettlement,
      createNextOccurrence,
      createPaymentIntent,
      confirmPaymentIntent,
      auth,
      login,
      register,
      logout,
      syncNow,
      markNotificationRead,
      markAllNotificationsRead,
      respondToInvitation,
      updateProfile,
      resetDemo,
      undo,
      undoDelete,
      dismissUndo,
      storageError,
    }),
    [
      activity,
      addComment,
      addExpense,
      addGroupMember,
      auth,
      confirmPaymentIntent,
      createGroup,
      createNextOccurrence,
      createPaymentIntent,
      currentUser,
      currentUserId,
      deleteComment,
      deleteExpense,
      deleteGroup,
      deleteSettlement,
      dismissUndo,
      expenses,
      getUser,
      groups,
      groupsForUser,
      login,
      logout,
      markAllNotificationsRead,
      markNotificationRead,
      money,
      notifications,
      paymentIntents,
      profile,
      recordSettlement,
      register,
      removeGroupMember,
      resetDemo,
      respondToInvitation,
      restoreGroupMember,
      syncNow,
      setTheme,
      settlements,
      storageError,
      theme,
      undo,
      undoDelete,
      unreadCount,
      updateComment,
      updateExpense,
      updateGroup,
      updateProfile,
      updateSettlement,
      users,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error("useApp must be used inside AppProvider");
  }
  return context;
}
