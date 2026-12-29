export const LOCAL_USER_ID = "local-device";

const DEFAULT_PREFERENCES = {
  currency: "PHP",
  surface: "poster",
  notifyExpenses: true,
  notifyComments: true,
  notifySettlements: true,
  weeklySummary: false,
};

/**
 * A brand-new account has no groups, bills, payments or notifications.
 * The profile is the only identity carried into the fresh state.
 */
export const createEmptyState = (profile = {}) => ({
  groups: [],
  expenses: [],
  settlements: [],
  activity: [],
  notifications: [],
  paymentIntents: [],
  profile: {
    id: LOCAL_USER_ID,
    name: "You",
    email: "",
    ...DEFAULT_PREFERENCES,
    ...profile,
    currency: "PHP",
  },
});

export const profileToUser = (profile) => ({
  id: profile?.id || LOCAL_USER_ID,
  name: profile?.name || "You",
  avatar: profile?.avatar || "",
  email: profile?.email || "",
});

// Old demo groups shipped by earlier builds. Treat them as stale local data.
export const LEGACY_DEMO_GROUP_IDS = new Set(["g1", "g2", "g3", "g4", "g5"]);

export const isLegacyDemoGroupId = (value) =>
  typeof value === "string" && LEGACY_DEMO_GROUP_IDS.has(value);
