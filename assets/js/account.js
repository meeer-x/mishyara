import { getSupabaseClient } from "./supabase-client.js";

const BOOKMARK_KEY = "mishyara.bookmarks.v1";
const PRODUCTION_SITE_URL = "https://mishyara.netlify.app";
const listeners = new Set();
let client;
let initialization;
let pendingSync;
let accountState = {
  status: "loading",
  configured: false,
  user: null,
  recovery: false,
  syncing: false,
  error: ""
};

function emit() {
  const snapshot = getAccountState();
  for (const listener of listeners) listener(snapshot);
  window.dispatchEvent(new CustomEvent("mishyara:saved-references-changed"));
}

function normalizeSavedReference(item) {
  if (!item || typeof item.id !== "string" || typeof item.label !== "string" ||
      !["quran", "hadith"].includes(item.type)) return null;
  return {
    id: item.id,
    type: item.type,
    label: item.label,
    sourceUrl: typeof item.sourceUrl === "string" ? item.sourceUrl : null,
    savedAt: typeof item.savedAt === "string" ? item.savedAt : new Date().toISOString()
  };
}

export function getSavedReferences() {
  try {
    const items = JSON.parse(localStorage.getItem(BOOKMARK_KEY) || "[]");
    return Array.isArray(items)
      ? items.map(normalizeSavedReference).filter(Boolean).slice(0, 250)
      : [];
  } catch (error) {
    console.error("Could not read saved references.", error);
    return [];
  }
}

function storeSavedReferences(items) {
  const normalized = items.map(normalizeSavedReference).filter(Boolean).slice(0, 250);
  localStorage.setItem(BOOKMARK_KEY, JSON.stringify(normalized));
  emit();
  return normalized;
}

export function getAccountState() {
  return { ...accountState };
}

export function subscribeAccount(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setAccountState(changes) {
  accountState = { ...accountState, ...changes };
  emit();
}

function cloudRows(items) {
  return items.map((item) => ({
    id: item.id,
    user_id: accountState.user.id,
    type: item.type,
    label: item.label,
    source_url: item.sourceUrl || null,
    saved_at: item.savedAt
  }));
}

async function performSync() {
  if (!client || !accountState.user) return;
  setAccountState({ syncing: true, error: "" });
  try {
    const { data, error } = await client
      .from("saved_references")
      .select("id,type,label,source_url,saved_at")
      .eq("user_id", accountState.user.id)
      .order("saved_at", { ascending: false })
      .limit(250);
    if (error) throw error;

    const remoteItems = (data || []).map((row) => normalizeSavedReference({
      id: row.id,
      type: row.type,
      label: row.label,
      sourceUrl: row.source_url,
      savedAt: row.saved_at
    })).filter(Boolean);
    const localItems = getSavedReferences();
    const merged = new Map(remoteItems.map((item) => [item.id, item]));
    for (const item of localItems) merged.set(item.id, item);
    const savedItems = [...merged.values()]
      .sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))
      .slice(0, 250);

    if (localItems.length) {
      const { error: upsertError } = await client
        .from("saved_references")
        .upsert(cloudRows(localItems), { onConflict: "user_id,id" });
      if (upsertError) throw upsertError;
    }
    storeSavedReferences(savedItems);
    setAccountState({ syncing: false, error: "" });
  } catch (error) {
    setAccountState({
      syncing: false,
      error: `Cloud sync failed. Your device saves are unchanged. ${error.message || "Try again later."}`
    });
    throw error;
  }
}

export function syncSavedReferences() {
  if (pendingSync) return pendingSync;
  pendingSync = performSync().finally(() => {
    pendingSync = null;
  });
  return pendingSync;
}

export async function initializeAccount() {
  if (initialization) return initialization;
  initialization = (async () => {
    try {
      client = await getSupabaseClient();
      accountState = {
        ...accountState,
        status: "loading",
        configured: true,
      };
      client.auth.onAuthStateChange((event, session) => {
        accountState = {
          ...accountState,
          status: session?.user ? "signed-in" : "signed-out",
          user: session?.user || null,
          recovery: event === "PASSWORD_RECOVERY",
          error: ""
        };
        emit();
        if (event === "PASSWORD_RECOVERY" && location.hash !== "#profile") {
          location.hash = "#profile";
        }
        if (event === "SIGNED_IN" && session?.user) {
          setTimeout(() => syncSavedReferences().catch((syncError) =>
            console.error("Could not sync saved references after sign-in.", syncError)
          ), 0);
        }
      });
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      accountState = {
        ...accountState,
        status: data.session?.user ? "signed-in" : "signed-out",
        configured: true,
        user: data.session?.user || null,
        syncing: false,
        error: ""
      };
      emit();
      if (accountState.user) {
        try {
          await syncSavedReferences();
        } catch (syncError) {
          console.error("Could not sync saved references during account initialization.", syncError);
        }
      }
    } catch (error) {
      console.error("Could not initialize account authentication.", error);
      accountState = {
        status: error.status === 503 ? "unconfigured" : "unavailable",
        configured: false,
        user: null,
        syncing: false,
        error: error.message || "Authentication is unavailable."
      };
      emit();
    }
    return getAccountState();
  })();
  return initialization;
}

function requireClient() {
  if (!client) throw new Error("Online sign-in is not configured. Contact the site administrator.");
  return client;
}

export function validateUsername(value) {
  const username = String(value ?? "").trim();
  return /^[a-zA-Z0-9_]{3,24}$/.test(username)
    ? username
    : null;
}

export function getEmailRedirectUrl(currentLocation = globalThis.location) {
  if (!currentLocation?.origin || ["localhost", "127.0.0.1", "::1"].includes(currentLocation.hostname)) {
    return PRODUCTION_SITE_URL;
  }
  return currentLocation.origin;
}

export async function signIn(email, password) {
  const authClient = requireClient();
  const { error } = await authClient.auth.signInWithPassword({ email, password });
  if (error) throw error;
  await syncSavedReferences();
}

export async function signUp(email, password, username) {
  const authClient = requireClient();
  const validUsername = validateUsername(username);
  if (!validUsername) throw new Error("Username must be 3–24 characters using only letters, numbers, and underscores.");
  const { data, error } = await authClient.auth.signUp({
    email,
    password,
    options: {
      data: { username: validUsername },
      emailRedirectTo: getEmailRedirectUrl()
    }
  });
  if (error) throw error;
  if (data.session) await syncSavedReferences();
  return Boolean(data.session);
}

export async function updateUsername(username) {
  const authClient = requireClient();
  const validUsername = validateUsername(username);
  if (!validUsername) throw new Error("Username must be 3–24 characters using only letters, numbers, and underscores.");
  const { data, error } = await authClient.auth.updateUser({
    data: { ...accountState.user?.user_metadata, username: validUsername }
  });
  if (error) throw error;
  if (data.user) setAccountState({ user: data.user });
}

export async function sendPasswordReset(email) {
  const authClient = requireClient();
  const { error } = await authClient.auth.resetPasswordForEmail(email, {
    redirectTo: location.origin
  });
  if (error) throw error;
}

export async function updatePassword(password) {
  const authClient = requireClient();
  const { error } = await authClient.auth.updateUser({ password });
  if (error) throw error;
  setAccountState({ recovery: false, error: "" });
}

export async function signOut() {
  const authClient = requireClient();
  const { error } = await authClient.auth.signOut();
  if (error) throw error;
}

export async function toggleSavedReference(item) {
  const saved = normalizeSavedReference(item);
  if (!saved) throw new Error("This saved reference is not valid.");
  const items = getSavedReferences();
  const existing = items.findIndex((entry) => entry.id === saved.id);

  if (existing >= 0) {
    if (client && accountState.user) {
      const { error } = await client.from("saved_references")
        .delete()
        .eq("user_id", accountState.user.id)
        .eq("id", saved.id);
      if (error) throw error;
    }
    items.splice(existing, 1);
    storeSavedReferences(items);
    return { saved: false, cloudSynced: Boolean(client && accountState.user) };
  }

  if (items.length >= 250) throw new Error("This device's saved-reference limit has been reached.");
  saved.savedAt = new Date().toISOString();
  items.unshift(saved);
  storeSavedReferences(items);

  if (client && accountState.user) {
    const { error } = await client.from("saved_references")
      .upsert(cloudRows([saved]), { onConflict: "user_id,id" });
    if (error) {
      setAccountState({ error: `Saved on this device, but cloud sync failed: ${error.message}` });
      return { saved: true, cloudSynced: false, error };
    }
  }
  return { saved: true, cloudSynced: Boolean(client && accountState.user) };
}

export async function removeSavedReference(id) {
  if (client && accountState.user) {
    const { error } = await client.from("saved_references")
      .delete()
      .eq("user_id", accountState.user.id)
      .eq("id", id);
    if (error) throw error;
  }
  storeSavedReferences(getSavedReferences().filter((item) => item.id !== id));
}
