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
  createEmptyState,
  isLegacyDemoGroupId,
  LOCAL_USER_ID,
  profileToUser,
} from "../data/initialState";
import { watchGroups } from "../lib/live";
import { mergeGroup } from "../lib/merge";
import { toast } from "@plop-ui/react";
import { api, clearToken, getToken, setToken } from "../lib/api";
import {
  addRecurrence,
  checkoutUrlFor,
  formatMoney,
  STATE_SIZE_LIMIT_BYTES,
  todayISO,
} from "../lib/format";
import { notificationForActivity } from "../lib/notifications";

const AppContext = createContext(null);

const THEME_KEY = "splitink.theme";
const THEMES = new Set(["light", "dark", "amoled", "system"]);
const STATE_KEY = "splitink.state.v3";
const DIRTY_KEY = "splitink.sync.dirty";
const GROUP_DIRTY_KEY = "splitink.sync.groups.dirty";
const NOTIFICATIONS_SINCE_KEY = "splitink.notifications.since.";
export const DIRTY_MESSAGE =
  "This device has unsynced changes. Sign in and sync, or discard the local changes to continue.";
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

const BASE_KEY = "spliceit.pending.bases";
const readGroupDirty = () => {
  try {
    return window.localStorage.getItem(GROUP_DIRTY_KEY) === "1";
  } catch {
    return false;
  }
};

const markGroupDirty = () => {
  try {
    window.localStorage.setItem(GROUP_DIRTY_KEY, "1");
  } catch {
    // Memory state still works when storage is unavailable.
  }
};

const clearGroupDirty = () => {
  try {
    window.localStorage.removeItem(GROUP_DIRTY_KEY);
    window.sessionStorage.removeItem(BASE_KEY);
  } catch {
    // Memory state still works when storage is unavailable.
  }
};

const readNotificationsSince = (userId) => {
  if (!userId) return "";
  try {
    return window.localStorage.getItem(`${NOTIFICATIONS_SINCE_KEY}${userId}`) ?? "";
  } catch {
    return "";
  }
};

const markNotificationsReset = (userId, since) => {
  if (!userId) return;
  try {
    window.localStorage.setItem(
      `${NOTIFICATIONS_SINCE_KEY}${userId}`,
      since || new Date().toISOString(),
    );
  } catch {
    // Activity-derived notifications still work without storage.
  }
};

const isValidRecords = (value) =>
  Array.isArray(value) &&
  value.every(
    (item) =>
      item &&
      typeof item === "object" &&
      !Array.isArray(item) &&
      typeof item.id === "string",
  );

const hasLegacyDemoGroups = (groups) =>
  Array.isArray(groups) &&
  groups.some((group) => isLegacyDemoGroupId(group?.id));

/** Read version 3 once. Any malformed field falls back to a fresh state. */
const readStoredState = () => {
  const fallback = createEmptyState();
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
    if (hasLegacyDemoGroups(parsed.groups)) {
      const clean = stripLegacyDemo(parsed);
      return {
        groups: clean.groups,
        expenses: clean.expenses,
        settlements: clean.settlements,
        activity: clean.activity,
        notifications: clean.notifications,
        paymentIntents: clean.paymentIntents,
        profile: { ...fallback.profile, ...clean.profile, currency: "PHP" },
      };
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

const buildGroupDocs = (groups, expenses, settlements, activity) =>
  groups.map((group) => ({
    group,
    expenses: expenses.filter((item) => item.groupId === group.id),
    settlements: settlements.filter((item) => item.groupId === group.id),
    activity: activity.filter((item) => item.groupId === group.id),
  }));

const normalizeGroupDoc = (value) => {
  if (!value || typeof value !== "object" || !value.group) return null;
  const group = value.group;
  if (typeof group.id !== "string") return null;
  return {
    group: {
      ...group,
      memberIds: Array.isArray(group.memberIds) ? group.memberIds : [],
      pendingMemberIds: Array.isArray(group.pendingMemberIds)
        ? group.pendingMemberIds
        : [],
      formerMemberIds: Array.isArray(group.formerMemberIds)
        ? group.formerMemberIds
        : [],
    },
    expenses: Array.isArray(value.expenses) ? value.expenses : [],
    settlements: Array.isArray(value.settlements) ? value.settlements : [],
    activity: Array.isArray(value.activity) ? value.activity : [],
  };
};

const normalizeUsers = (incoming) => {
  if (!Array.isArray(incoming) || !incoming.length) return null;
  const byId = new Map();
  for (const user of incoming) {
    if (!user || typeof user.id !== "string") continue;
    byId.set(user.id, {
      id: user.id,
      name: user.name || "Friend",
      avatar: user.avatar || "",
      email: user.email || "",
    });
  }
  return byId.size ? Array.from(byId.values()) : null;
};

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

/** Private cloud snapshot. Shared group data lives in its own API. */
const privateSnapshot = (state) => ({
  ...snapshotState(state),
  groups: [],
  expenses: [],
  settlements: [],
  activity: [],
});

const stripLegacyDemo = (state) => {
  if (!hasLegacyDemoGroups(state.groups)) return state;
  const legacyIds = new Set(
    state.groups
      .filter((group) => isLegacyDemoGroupId(group?.id))
      .map((group) => group.id),
  );
  return {
    ...state,
    groups: state.groups.filter((group) => !legacyIds.has(group.id)),
    expenses: state.expenses.filter((item) => !legacyIds.has(item.groupId)),
    settlements: state.settlements.filter(
      (item) => !legacyIds.has(item.groupId),
    ),
    activity: state.activity.filter((item) => !legacyIds.has(item.groupId)),
    notifications: state.notifications.filter(
      (item) => !legacyIds.has(item.groupId),
    ),
  };
};

/** Server payloads get the same guard as localStorage payloads. */
const normalizeRemoteState = (state) => {
  if (!state || typeof state !== "object" || Array.isArray(state)) {
    return null;
  }
  if (!STORED_ARRAYS.every((key) => isValidRecords(state[key]))) return null;
  if (!state.profile || typeof state.profile !== "object") return null;

  const clean = stripLegacyDemo(state);
  const fallback = createEmptyState();
  return {
    groups: clean.groups,
    expenses: clean.expenses,
    settlements: clean.settlements,
    activity: clean.activity,
    notifications: clean.notifications,
    paymentIntents: clean.paymentIntents,
    profile: { ...fallback.profile, ...clean.profile, currency: "PHP" },
  };
};

export function AppProvider({ children }) {
  const [initialState] = useState(readStoredState);
  const [users, setUsers] = useState(() => [
    profileToUser(initialState.profile),
  ]);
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
  const [bootAttempt, setBootAttempt] = useState(0);
  const remotePayloadRef = useRef(null);
  const previousPayloadRef = useRef(null);
  const syncGenerationRef = useRef(0);
  const groupFingerprintsRef = useRef(new Map());
  const groupsPulledRef = useRef(false);
  const groupPushPromiseRef = useRef(null);
  const groupPullPromiseRef = useRef(null);
  const groupSyncGenerationRef = useRef(0);
  const latestGroupDocsRef = useRef({ groups, expenses, settlements, activity });

  const currentUserId = profile.id || LOCAL_USER_ID;

  useEffect(() => {
    latestGroupDocsRef.current = {
      groups,
      expenses,
      settlements,
      activity,
    };
  }, [activity, expenses, groups, settlements]);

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
    const cloudState = privateSnapshot(state);

    let localPayload;
    let payload;
    try {
      localPayload = JSON.stringify(state);
      payload = JSON.stringify(cloudState);
    } catch {
      markSyncDirty();
      setStorageError(
        "Changes are kept in memory only. This device could not save them.",
      );
      return undefined;
    }

    if (localPayload.length > STATE_SIZE_LIMIT_BYTES) {
      markSyncDirty();
      setStorageError(
        "Storage limit reached. Remove a receipt photo to save changes on this device.",
      );
      return undefined;
    }

    try {
      window.localStorage.setItem(STATE_KEY, localPayload);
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
        .putState(cloudState)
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
        avatar: profile.avatar,
        email: profile.email,
      },
    [currentUserId, profile.email, profile.name, profile.avatar, users],
  );

  const groupsForUser = useMemo(
    () =>
      groups.filter((group) => group.memberIds.includes(currentUserId)),
    [currentUserId, groups],
  );

  const isForCurrentUser = useCallback(
    (notification) => {
      if (!notification) return false;
      if (notification.forUserId) return notification.forUserId === currentUserId;
      return (
        !notification.targetUserId || notification.targetUserId === currentUserId
      );
    },
    [currentUserId],
  );

  const unreadCount = useMemo(
    () =>
      notifications.filter(
        (notification) => !notification.read && isForCurrentUser(notification),
      ).length,
    [isForCurrentUser, notifications],
  );

  /**
   * Shared activity is the source of truth for other members' notifications.
   * A first cloud boot sets the baseline so old activity is not replayed.
   */
  useEffect(() => {
    if (!currentUserId || auth.mode !== "cloud") return;
    if (!readNotificationsSince(currentUserId)) {
      // Baseline on the newest server activity, not the device clock, so a
      // skewed phone does not drop notifications or replay old ones.
      const newest = activity.reduce((latest, entry) => {
        const date = typeof entry?.date === "string" ? entry.date : "";
        return date > latest ? date : latest;
      }, "");
      markNotificationsReset(currentUserId, newest || new Date().toISOString());
    }
  }, [activity, auth.mode, currentUserId]);

  /** Shared activity is the source of truth for other members' notifications. */
  useEffect(() => {
    if (!currentUserId) return;
    const since = readNotificationsSince(currentUserId);
    const additions = [];

    const wantsType = (type) => {
      if (type === "expense") return profile.notifyExpenses !== false;
      if (type === "comment") return profile.notifyComments !== false;
      if (type === "settlement") return profile.notifySettlements !== false;
      return true;
    };

    for (const entry of activity) {
      if (!entry || entry.userId === currentUserId) continue;
      if (since && entry.date && entry.date <= since) continue;
      if (entry.type === "reminder" && entry.targetUserId !== currentUserId) continue;
      const notification = notificationForActivity(entry);
      if (!notification || !wantsType(notification.type)) continue;
      additions.push({
        ...notification,
        date: notification.date ?? new Date().toISOString(),
        forUserId: currentUserId,
        read: false,
      });
    }

    if (!additions.length) return;

    setNotifications((previous) => {
      const known = new Set(previous.map((notification) => notification.id));
      const fresh = additions.filter(
        (notification) => !known.has(notification.id),
      );
      return fresh.length ? [...fresh, ...previous] : previous;
    });
  }, [
    activity,
    currentUserId,
    profile.notifyComments,
    profile.notifyExpenses,
    profile.notifySettlements,
  ]);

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
    const payload = JSON.stringify(privateSnapshot(next));
    remotePayloadRef.current = payload;
    previousPayloadRef.current = payload;
    setNotifications(next.notifications);
    setPaymentIntents(next.paymentIntents);
    setProfile(next.profile);
    setUndo(null);
    clearSyncDirty();
  }, []);

  const applyGroupIdentity = useCallback((remoteUsers, remoteProfile) => {
    const nextUsers = normalizeUsers(remoteUsers);
    if (nextUsers) setUsers(nextUsers);
    if (remoteProfile && typeof remoteProfile.id === "string") {
      setProfile((previous) => ({
        ...previous,
        id: remoteProfile.id,
        name: remoteProfile.name || previous.name,
        avatar: remoteProfile.avatar ?? previous.avatar,
        email: remoteProfile.email || previous.email,
        currency: "PHP",
      }));
    }
  }, []);

  /** Replace every shared group with the server copy. Cloud is the truth. */
  const applyGroupDocs = useCallback((docs, remoteUsers, remoteProfile) => {
    const list = (Array.isArray(docs) ? docs : [])
      .map(normalizeGroupDoc)
      .filter(Boolean)
      .filter((doc) => !isLegacyDemoGroupId(doc.group.id));
    const fingerprints = new Map();
    for (const doc of list) {
      fingerprints.set(doc.group.id, JSON.stringify(doc));
    }
    groupFingerprintsRef.current = fingerprints;
    groupsPulledRef.current = true;

    setGroups(list.map((doc) => doc.group));
    setExpenses(list.flatMap((doc) => doc.expenses));
    setSettlements(list.flatMap((doc) => doc.settlements));
    setActivity(list.flatMap((doc) => doc.activity));
    setUndo(null);
    applyGroupIdentity(remoteUsers, remoteProfile);
  }, [applyGroupIdentity]);

  /** Merge one server group into local state, keeping other groups intact. */
  const applySingleGroup = useCallback((doc, remoteUsers) => {
    const normalized = normalizeGroupDoc(doc);
    if (!normalized) return null;

    groupFingerprintsRef.current.set(
      normalized.group.id,
      JSON.stringify(normalized),
    );
    setGroups((previous) => [
      normalized.group,
      ...previous.filter((group) => group.id !== normalized.group.id),
    ]);
    setExpenses((previous) => [
      ...normalized.expenses,
      ...previous.filter((item) => item.groupId !== normalized.group.id),
    ]);
    setSettlements((previous) => [
      ...normalized.settlements,
      ...previous.filter((item) => item.groupId !== normalized.group.id),
    ]);
    setActivity((previous) => [
      ...normalized.activity,
      ...previous.filter((item) => item.groupId !== normalized.group.id),
    ]);
    const nextUsers = normalizeUsers(remoteUsers);
    if (nextUsers) setUsers(nextUsers);
    return normalized.group;
  }, []);

  const pullGroups = useCallback(async () => {
    if (
      !getToken() ||
      groupPushPromiseRef.current ||
      groupPullPromiseRef.current ||
      readGroupDirty()
    ) {
      return null;
    }
    const request = api.getGroups();
    groupPullPromiseRef.current = request;
    try {
      const data = await request;

      // A pull can resolve after the user added or edited an expense. The
      // server copy is older than the local doc in that window, so applying it
      // would delete the new bill. Wait for the push to land instead.
      const snapshot = latestGroupDocsRef.current;
      const localDocs = buildGroupDocs(
        snapshot.groups,
        snapshot.expenses,
        snapshot.settlements,
        snapshot.activity,
      );
      const localIds = new Set(localDocs.map((doc) => doc.group.id));
      const hasPendingLocal =
        localDocs.some(
          (doc) =>
            groupFingerprintsRef.current.get(doc.group.id) !==
            JSON.stringify(doc),
        ) ||
        Array.from(groupFingerprintsRef.current.keys()).some(
          (id) => !localIds.has(id),
        );
      if (hasPendingLocal) return data;

      applyGroupDocs(data.groups, data.users, data.profile);
      return data;
    } finally {
      if (groupPullPromiseRef.current === request) {
        groupPullPromiseRef.current = null;
      }
    }
  }, [applyGroupDocs]);

  const pushGroups = useCallback(async () => {
    if (!getToken()) return null;
    if (groupPushPromiseRef.current) return groupPushPromiseRef.current;

    const run = (async () => {
      const snapshot = latestGroupDocsRef.current;
      const docs = buildGroupDocs(
        snapshot.groups,
        snapshot.expenses,
        snapshot.settlements,
        snapshot.activity,
      );
      const fingerprints = groupFingerprintsRef.current;
      const changed = docs.filter(
        (doc) => fingerprints.get(doc.group.id) !== JSON.stringify(doc),
      );
      const currentIds = new Set(docs.map((doc) => doc.group.id));
      const deletedIds = Array.from(fingerprints.keys()).filter(
        (id) => !currentIds.has(id),
      );
      if (!changed.length && !deletedIds.length) {
        clearGroupDirty();
        return null;
      }

      const generation = groupSyncGenerationRef.current;
      markGroupDirty();
      const data = await api.putGroups({ groups: changed, deletedIds });
      if (groupSyncGenerationRef.current !== generation) return null;

      const savedById = new Map(
        (Array.isArray(data.groups) ? data.groups : [])
          .map(normalizeGroupDoc)
          .filter(Boolean)
          .map((doc) => [doc.group.id, doc]),
      );
      const conflictById = new Map(
        (Array.isArray(data.conflicts) ? data.conflicts : [])
          .map(normalizeGroupDoc)
          .filter(Boolean)
          .map((doc) => [doc.group.id, doc]),
      );
      const serverRemoved = new Set(
        (Array.isArray(data.deletedIds) ? data.deletedIds : []).filter(
          (id) => typeof id === "string",
        ),
      );
      const changedIds = new Set(changed.map((doc) => doc.group.id));
      const unconfirmed = new Set(
        Array.from(changedIds).filter(
          (id) =>
            !savedById.has(id) &&
            !conflictById.has(id) &&
            !serverRemoved.has(id),
        ),
      );

      const metadata = new Map();
      for (const doc of changed) {
        const saved = savedById.get(doc.group.id);
        if (!saved) continue;
        metadata.set(doc.group.id, {
          revision: saved.group.revision,
          joinCode: saved.group.joinCode ?? doc.group.joinCode,
        });
      }
      if (metadata.size) {
        setGroups((previous) =>
          previous.map((group) => {
            const meta = metadata.get(group.id);
            if (!meta) return group;
            if (
              group.revision === meta.revision &&
              group.joinCode === meta.joinCode
            ) {
              return group;
            }
            return { ...group, ...meta };
          }),
        );
      }

      const current = latestGroupDocsRef.current;
      const live = buildGroupDocs(current.groups, current.expenses, current.settlements, current.activity);
      for (const doc of conflictById.values()) {
        const local = live.find(item => item.group.id === doc.group.id);
        if (!local) continue;
        const base = JSON.parse(fingerprints.get(doc.group.id) ?? "null");
        const { result, overlap } = mergeGroup(base, local, doc);
        applySingleGroup(result, data.users);
        if (overlap) toast.error("Concurrent changes to the same record. Kept the server version. Check your changes.");
      }

      if (serverRemoved.size) {
        setGroups((previous) =>
          previous.filter((group) => !serverRemoved.has(group.id)),
        );
        setExpenses((previous) =>
          previous.filter((item) => !serverRemoved.has(item.groupId)),
        );
        setSettlements((previous) =>
          previous.filter((item) => !serverRemoved.has(item.groupId)),
        );
        setActivity((previous) =>
          previous.filter((item) => !serverRemoved.has(item.groupId)),
        );
      }

      const nextFingerprints = new Map();
      for (const doc of docs) {
        const id = doc.group.id;
        if (serverRemoved.has(id)) continue;
        const conflict = conflictById.get(id);
        if (conflict) {
          nextFingerprints.set(id, JSON.stringify(conflict));
          continue;
        }
        if (unconfirmed.has(id)) {
          if (fingerprints.has(id)) nextFingerprints.set(id, fingerprints.get(id));
          continue;
        }
        const meta = metadata.get(id);
        const group = meta ? { ...doc.group, ...meta } : doc.group;
        nextFingerprints.set(id, JSON.stringify({ ...doc, group }));
      }
      groupFingerprintsRef.current = nextFingerprints;

      const latestSnapshot = latestGroupDocsRef.current;
      const latestDocs = buildGroupDocs(
        latestSnapshot.groups,
        latestSnapshot.expenses,
        latestSnapshot.settlements,
        latestSnapshot.activity,
      ).map((doc) => {
        const meta = metadata.get(doc.group.id);
        return meta
          ? { ...doc, group: { ...doc.group, ...meta } }
          : doc;
      });
      const latestIds = new Set(latestDocs.map((doc) => doc.group.id));
      const hasMore =
        latestDocs.some(
          (doc) =>
            nextFingerprints.get(doc.group.id) !== JSON.stringify(doc),
        ) ||
        Array.from(nextFingerprints.keys()).some(
          (id) => !latestIds.has(id),
        );

      if (unconfirmed.size || hasMore) {
        markGroupDirty();
        window.setTimeout(() => {
          pushGroups().catch(() => {
            // The next edit or manual sync retries unsaved group changes.
          });
        }, 3000);
      } else {
        clearGroupDirty();
      }

      const nextUsers = normalizeUsers(data.users);
      if (nextUsers) setUsers(nextUsers);
      return data;
    })();

    groupPushPromiseRef.current = run;
    try {
      return await run;
    } finally {
      if (groupPushPromiseRef.current === run) {
        groupPushPromiseRef.current = null;
      }
    }
  }, [applySingleGroup]);

  const joinGroupByCode = useCallback(
    async (code) => {
      const data = await api.joinGroup(String(code || "").trim().toUpperCase());
      const joined = applySingleGroup(data.group, data.users);
      if (data.profile && typeof data.profile.id === "string") {
        setProfile((previous) => ({
          ...previous,
          id: data.profile.id,
          name: data.profile.name || previous.name,
          email: data.profile.email || previous.email,
          currency: "PHP",
        }));
      }
      return joined;
    },
    [applySingleGroup],
  );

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
      .then(async ({ user }) => {
        if (!active) return null;
        if ((readSyncDirty() || readGroupDirty()) && initialState.profile.id !== user.id) {
          setAuth({
            mode: "cloud",
            status: "error",
            user,
            error: DIRTY_MESSAGE,
          });
          return null;
        }
        if (readSyncDirty()) {
          await api.putState(privateSnapshot(initialState));
          if (!active) return null;
          clearSyncDirty();
        }
        if (readGroupDirty()) {
          const cached = JSON.parse(sessionStorage.getItem(BASE_KEY) || "null");
          if (cached?.owner === user.id) {
            const bases = new Map(cached.changed);
            const { groups, expenses, settlements, activity } = latestGroupDocsRef.current;
            for (const doc of buildGroupDocs(groups, expenses, settlements, activity)) {
              if (!bases.has(doc.group.id)) bases.set(doc.group.id, JSON.stringify(doc));
            }
            groupFingerprintsRef.current = bases;
          }
          await pushGroups();
          if (!active) return null;
          // A conflict schedules a rebased write after React applies the merge.
          if (readGroupDirty()) {
            await new Promise(resolve => setTimeout(resolve, 100));
            if (!active) return null;
            await pushGroups();
          }
          if (readGroupDirty()) throw new Error(DIRTY_MESSAGE);
        }
        const [state, intents, groups] = await Promise.all([
          api.getState(), api.listIntents(), api.getGroups(),
        ]);
        return { user, state, intents: intents.intents, groups };
      })
      .then((result) => {
        if (!active || !result) return;
        const account = result.groups?.profile ?? result.user;
        const normalized =
          normalizeRemoteState(result.state) ?? createEmptyState(account);
        normalized.profile = {
          ...normalized.profile,
          ...(account && typeof account === "object" ? account : {}),
          currency: "PHP",
        };
        applyRemoteState(normalized);
        applyGroupDocs(
          result.groups.groups,
          result.groups.users,
          result.groups.profile,
        );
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
        if (error?.status === 401) {
          clearToken();
          setAuth({
            mode: "local",
            status: "error",
            user: null,
            error: "Your session expired. Sign in again.",
          });
          return;
        }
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
  }, [
    applyGroupDocs,
    applyIntentUpdates,
    applyRemoteState,
    bootAttempt,
    initialState,
    pushGroups,
  ]);

  // Push changed shared groups after edits settle.
  useEffect(() => {
    if (auth.mode !== "cloud" || auth.status !== "ready" || !getToken()) {
      return undefined;
    }
    if (!groupsPulledRef.current) return undefined;

    // Preserve the common ancestor across a reload during the debounce window.
    const bases = groupFingerprintsRef.current;
    const docs = buildGroupDocs(groups, expenses, settlements, activity);
    const changed = docs.filter(doc => bases.get(doc.group.id) !== JSON.stringify(doc))
      .map(doc => [doc.group.id, bases.get(doc.group.id) ?? null]);
    const ids = new Set(groups.map(group => group.id));
    for (const [id, base] of bases) if (!ids.has(id)) changed.push([id, base]);
    if (changed.length) {
      markGroupDirty();
      try {
        sessionStorage.setItem(BASE_KEY, JSON.stringify({ owner: currentUserId, changed }));
      } catch {
        setStorageError("Keep this tab open until your group changes sync.");
      }
    }

    const timer = window.setTimeout(() => {
      pushGroups().catch((error) => {
        setAuth((previous) =>
          previous.status === "error"
            ? previous
            : { ...previous, status: "error", error: error.message },
        );
      });
    }, 700);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    auth.mode,
    auth.status,
    activity,
    expenses,
    groups,
    currentUserId,
    pushGroups,
    settlements,
  ]);

  // Pull shared groups on focus and while the app is visible. A 5 second
  // cadence keeps notifications close to real time without hammering Supabase.
  useEffect(() => {
    if (auth.mode !== "cloud" || auth.status !== "ready" || !getToken()) {
      return undefined;
    }
    let active = true;

    const refresh = () => {
      if (!active) return;
      // Keep pulling while the tab is hidden so background notifications can
      // still arrive. Browsers throttle timers on their own.
      pullGroups().catch(() => {
        // Shared refresh is optional; local state still works offline.
      });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") refresh();
    };

    const stopWatching = watchGroups(getToken(), refresh);
    const timer = window.setInterval(refresh, 5000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      active = false;
      stopWatching();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [auth.mode, auth.status, pullGroups]);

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
    async (data) => {
      if (readSyncDirty() || readGroupDirty()) throw new Error(DIRTY_MESSAGE);
      setToken(data.token);
      try {
        const account =
          data.profile && typeof data.profile === "object"
            ? data.profile
            : data.user;
        const normalized =
          normalizeRemoteState(data.state) ?? createEmptyState(account);
        normalized.profile = {
          ...normalized.profile,
          ...(account && typeof account === "object" ? account : {}),
          currency: "PHP",
        };
        applyRemoteState(normalized);
        const groupsData = await api.getGroups();
        applyGroupDocs(
          groupsData.groups,
          groupsData.users,
          groupsData.profile,
        );
        setAuth({
          mode: "cloud",
          status: "ready",
          user: data.user,
          error: null,
        });
        return data.user;
      } catch (error) {
        clearToken();
        setAuth({
          mode: "local",
          status: "ready",
          user: null,
          error: error.message,
        });
        throw error;
      }
    },
    [applyGroupDocs, applyRemoteState],
  );

  const login = useCallback(
    async (email, password) => {
      if (readSyncDirty() || readGroupDirty()) throw new Error(DIRTY_MESSAGE);
      const data = await api.login({ email, password });
      return enterCloud(data);
    },
    [enterCloud],
  );

  const startGoogleAuth = useCallback(async (origin) => {
    if (readSyncDirty() || readGroupDirty()) throw new Error(DIRTY_MESSAGE);
    const data = await api.oauthUrl(origin);
    if (!data?.url) {
      throw new Error("Google sign-in is not available right now.");
    }
    return data.url;
  }, []);

  const completeGoogleAuth = useCallback(
    async (accessToken, refreshToken) => {
      if (readSyncDirty() || readGroupDirty()) throw new Error(DIRTY_MESSAGE);
      const data = await api.oauthSession(accessToken, refreshToken);
      return enterCloud(data);
    },
    [enterCloud],
  );

  const register = useCallback(
    async (email, password, name) => {
      if (readSyncDirty() || readGroupDirty()) throw new Error(DIRTY_MESSAGE);
      const data = await api.register({ email, password, name });
      if (data?.verificationRequired) return data;
      return enterCloud(data);
    },
    [enterCloud],
  );

  const resendVerification = useCallback(
    async (email) => api.resendVerification({ email }),
    [],
  );

  const verifyEmail = useCallback(
    async (token) => api.verifyEmail(token),
    [],
  );

  const requestPasswordReset = useCallback(
    async (email) => api.requestPasswordReset({ email }),
    [],
  );

  const resetPassword = useCallback(
    async (input) => api.resetPassword(input),
    [],
  );

  const logout = useCallback(() => {
    navigator.serviceWorker?.getRegistration().then(reg=>reg?.pushManager?.getSubscription()).then(s=>s?.unsubscribe()).catch(()=>{});
    if (getToken() === "cookie") fetch("/api/auth/logout", {method:"POST",keepalive:true,headers:{"X-Spliceit":"1"}}).catch(() => {});
    clearToken();
    const fresh = createEmptyState();
    syncGenerationRef.current += 1;
    const payload = JSON.stringify(privateSnapshot(fresh));
    remotePayloadRef.current = payload;
    previousPayloadRef.current = payload;
    groupFingerprintsRef.current = new Map();
    groupsPulledRef.current = false;
    groupSyncGenerationRef.current += 1;
    groupPushPromiseRef.current = null;
    clearSyncDirty();
    clearGroupDirty();
    setUsers([profileToUser(fresh.profile)]);
    setGroups(fresh.groups);
    setExpenses(fresh.expenses);
    setSettlements(fresh.settlements);
    setActivity(fresh.activity);
    setNotifications(fresh.notifications);
    setPaymentIntents(fresh.paymentIntents);
    setProfile(fresh.profile);
    setUndo(null);
    setAuth({ mode: "local", status: "ready", user: null, error: null });
  }, []);

  const deleteAccount = useCallback(
    async (confirmation) => {
      await api.deleteAccount(currentUserId, confirmation);
      logout();
    },
    [currentUserId, logout],
  );

  const discardLocalChanges = useCallback(() => {
    logout();
    try {
      window.localStorage.removeItem(STATE_KEY);
    } catch {
      // In-memory reset still works when storage is unavailable.
    }
  }, [logout]);

  const retryAuth = useCallback(() => {
    setAuth((previous) => ({
      ...previous,
      status: getToken() ? "loading" : "ready",
      error: null,
    }));
    setBootAttempt((count) => count + 1);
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
      await api.putState(privateSnapshot(state));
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
      await pushGroups();
      if (readGroupDirty()) throw new Error(DIRTY_MESSAGE);
      const [remote, intents, groupsData] = await Promise.all([
        api.getState(),
        api.listIntents(),
        api.getGroups(),
      ]);
      const normalized = normalizeRemoteState(remote);
      if (!normalized) throw new Error("Server state is invalid");
      applyRemoteState(normalized);
      applyGroupDocs(groupsData.groups, groupsData.users, groupsData.profile);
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
    applyGroupDocs,
    applyIntentUpdates,
    applyRemoteState,
    expenses,
    groups,
    notifications,
    paymentIntents,
    profile,
    pushGroups,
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

  /**
   * Shared activity is synced to every member, so other members' notifications
   * are derived from it instead of being written into the actor's private state.
   */
  const notifyUsers = useCallback(() => {}, []);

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
      const invitedMemberIds = Array.from(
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
        memberIds: [currentUserId],
        pendingMemberIds: invitedMemberIds,
        createdBy: currentUserId,
        formerMemberIds: [],
        createdAt: now,
      };

      setGroups((previous) => [group, ...previous]);
      addActivity({
        groupId: group.id,
        userId: currentUserId,
        type: "group_created",
      });
      return group;
    },
    [addActivity, currentUserId],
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
    async (groupId, userId) => {
      const group = groups.find((item) => item.id === groupId);
      if (!group || group.memberIds.includes(userId)) return null;

      if (auth.mode === "cloud" && getToken()) {
        const member = { email: userId.trim() };
        if (!member.email) {
          throw new Error("Pick a registered Spliceit account first.");
        }
        await pushGroups();
        const data = await api.addGroupMember(groupId, member.email);
        applySingleGroup(data.group, data.users);
        return userId;
      }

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
    [
      addActivity,
      applySingleGroup,
      auth.mode,
      currentUserId,
      groups,
      notifyGroup,
      pushGroups,
      users,
    ],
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
        history:[{date:new Date().toISOString(),actor:currentUserId,title:existing.title,
          amount:existing.amount,paidBy:existing.paidBy,splitType:existing.splitType,participants:existing.participants},
          ...(existing.history ?? [])].slice(0,10),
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
        receipt: "receipt" in patch ? patch.receipt : existing.receipt,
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
      const wallet = ["GCash", "Maya"].includes(input.method);
      if (wallet && input.from !== currentUserId) throw new Error("Only the payer can submit a wallet payment.");
      const settlement = {
        ...input,
        ...(wallet ? { review: "pending" } : {}),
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
      if (!wallet) addActivity({
        groupId: settlement.groupId,
        userId: currentUserId,
        type: "settlement",
        settlementId: settlement.id,
        from: settlement.from,
        to: settlement.to,
        amount: settlement.amount,
      });
      if (!wallet) notifyGroup(settlement.groupId, {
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

  const setWalletCode = useCallback((groupId,method,file) => {
    setGroups(rows => rows.map(group => group.id !== groupId ? group : {
      ...group,wallets:{...group.wallets,[currentUserId]:{...group.wallets?.[currentUserId],[method]:file}},
    }));
  },[currentUserId]);

  const reviewPayment = useCallback((id, review) => {
    setSettlements(rows => rows.map(row =>
      row.id === id && row.review === "pending" &&
      (review === "cancelled" ? row.from : row.to) === currentUserId
        ? { ...row, review } : row));
  }, [currentUserId]);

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
      // The local record still works when the payment API is offline.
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
        // The local record still works when the payment API is offline.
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

  const updateProfile = useCallback(
    async (updates) => {
      const name =
        typeof updates?.name === "string" && updates.name.trim()
          ? updates.name.trim().slice(0, 40)
          : profile.name;
      const { email: _ignoredEmail, ...localUpdates } = updates ?? {};

      if (auth.mode === "cloud" && getToken()) {
        await api.updateProfile({ name, avatar: localUpdates.avatar });
      }

      setProfile((previous) => ({
        ...previous,
        ...localUpdates,
        name,
        email: previous.email,
        currency: "PHP",
      }));
      setUsers((previous) =>
        previous.map((user) =>
          user.id === currentUserId ? { ...user, name, avatar: localUpdates.avatar ?? user.avatar } : user,
        ),
      );
      return name;
    },
    [auth.mode, currentUserId, profile.name],
  );

  const setTheme = useCallback((nextTheme) => {
    const next = THEMES.has(nextTheme) ? nextTheme : "system";
    setThemeState(next);
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      // Theme still applies for this session when storage is unavailable.
    }
  }, []);

  const resetAccountData = useCallback(async () => {
    const identity = {
      id: profile.id,
      name: profile.name,
      email: profile.email,
    };
    const fresh = createEmptyState(identity);
    const isCloud = auth.mode === "cloud" && Boolean(getToken());

    syncGenerationRef.current += 1;
    markNotificationsReset(identity.id);
    const freshPayload = JSON.stringify(privateSnapshot(fresh));
    remotePayloadRef.current = freshPayload;
    previousPayloadRef.current = freshPayload;
    clearSyncDirty();
    try {
      window.localStorage.removeItem(STATE_KEY);
    } catch {
      // In-memory reset still works when storage is unavailable.
    }
    setNotifications(fresh.notifications);
    setPaymentIntents(fresh.paymentIntents);
    setProfile(fresh.profile);
    setUndo(null);
    setStorageError(null);

    if (isCloud) {
      // Shared groups belong to every member. Reset only private account data.
      await api.putState(privateSnapshot(fresh));
      return;
    }

    groupFingerprintsRef.current = new Map();
    groupsPulledRef.current = false;
    groupSyncGenerationRef.current += 1;
    groupPushPromiseRef.current = null;
    clearGroupDirty();
    setUsers([profileToUser(fresh.profile)]);
    setGroups(fresh.groups);
    setExpenses(fresh.expenses);
    setSettlements(fresh.settlements);
    setActivity(fresh.activity);
  }, [auth.mode, profile]);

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
      isForCurrentUser,
      joinGroupByCode,
      pullGroups,
      expenses,
      addActivity,
      setWalletCode,
      reviewPayment,
      walletPayments: settlements.filter(s => s.review),
      settlements: settlements.filter(s => !s.review || s.review === "confirmed"),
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
      startGoogleAuth,
      completeGoogleAuth,
      register,
      resendVerification,
      verifyEmail,
      requestPasswordReset,
      resetPassword,
      logout,
      deleteAccount,
      discardLocalChanges,
      retryAuth,
      syncNow,
      markNotificationRead,
      markAllNotificationsRead,
      updateProfile,
      resetAccountData,
      undo,
      undoDelete,
      dismissUndo,
      storageError,
    }),
    [
      activity,
      addComment,
      setWalletCode,
      reviewPayment,
      addExpense,
      addGroupMember,
      auth,
      confirmPaymentIntent,
      createGroup,
      createNextOccurrence,
      createPaymentIntent,
      currentUser,
      currentUserId,
      deleteAccount,
      deleteComment,
      deleteExpense,
      deleteGroup,
      deleteSettlement,
      discardLocalChanges,
      dismissUndo,
      expenses,
      getUser,
      groups,
      groupsForUser,
      isForCurrentUser,
      joinGroupByCode,
      login,
      completeGoogleAuth,
      startGoogleAuth,
      logout,
      markAllNotificationsRead,
      markNotificationRead,
      money,
      notifications,
      paymentIntents,
      profile,
      recordSettlement,
      register,
      requestPasswordReset,
      resetPassword,
      resendVerification,
      verifyEmail,
      removeGroupMember,
      resetAccountData,
      restoreGroupMember,
      retryAuth,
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
