(() => {
  const CONFIG_KEY = "lagerklar_supabase_config";
  const HOUSEHOLD_KEY = "lagerklar_household_id";
  const ACTIVE_HOUSEHOLD_KEY = "lagerklar_active_household_id";
  const DELETIONS_KEY_PREFIX = "lagerklar_sync_deletions_";

  const DEFAULT_CONFIG = {
    url: "https://jwqtljsbobvuvwusjxtb.supabase.co",
    anonKey: "sb_publishable_k4lj7CaQ10LwFro9WuTGnw_csOroX9-"
  };
  const AUTH_REDIRECT_URL = "https://gonggongdk.github.io/Lagerklar/";

  function isPasswordRecoveryRedirect() {
    const hashParams = new URLSearchParams(window.location.hash.slice(1));
    const searchParams = new URLSearchParams(window.location.search);
    return hashParams.get("type") === "recovery" || searchParams.get("type") === "recovery";
  }

  function normalizeSupabaseUrl(value) {
    const trimmed = String(value || "").trim().replace(/\/$/, "");
    try {
      const parsed = new URL(trimmed);
      const restIndex = parsed.pathname.indexOf("/rest/v1");
      if (restIndex >= 0) parsed.pathname = parsed.pathname.slice(0, restIndex);
      parsed.pathname = parsed.pathname.replace(/\/$/, "");
      return parsed.origin;
    } catch (_) {
      return trimmed.replace(/\/rest\/v1.*$/i, "").replace(/\/$/, "");
    }
  }

  const state = {
    client: null,
    user: null,
    householdId: localStorage.getItem(HOUSEHOLD_KEY),
    inviteCode: null,
    syncing: false,
    syncRequested: false,
    channel: null,
    channelHouseholdId: null,
    syncTimer: null,
    retryTimer: null,
    retryAttempt: 0,
    showSyncOverlay: false,
    reconnectSyncPending: !navigator.onLine,
    passwordRecovery: isPasswordRecoveryRedirect(),
    lastSyncedAt: null
  };
  let householdTask = null;

  function readConfig() {
    try {
      const stored = JSON.parse(localStorage.getItem(CONFIG_KEY) || "null");
      if (stored?.url && stored?.anonKey) {
        return { ...stored, url: normalizeSupabaseUrl(stored.url) };
      }
    } catch (_) {}
    return DEFAULT_CONFIG;
  }

  function saveConfig(config) {
    localStorage.setItem(CONFIG_KEY, JSON.stringify({
      url: normalizeSupabaseUrl(config.url),
      anonKey: String(config.anonKey).trim()
    }));
  }

  function notify(message, type = "info") {
    window.dispatchEvent(new CustomEvent("lagerklar:cloud-status", { detail: { message, type } }));
  }

  function dispatchSyncState(syncState, message) {
    window.dispatchEvent(new CustomEvent("lagerklar:sync-state", {
      detail: { state: syncState, message }
    }));
  }

  function dispatchSyncStatus(status, message) {
    window.dispatchEvent(new CustomEvent("lagerklar:sync-status", {
      detail: { status, message }
    }));
  }

  function scheduleSyncRetry() {
    clearTimeout(state.retryTimer);
    const delay = Math.min(30000, 1000 * (2 ** state.retryAttempt));
    state.retryAttempt = Math.min(state.retryAttempt + 1, 5);
    state.retryTimer = setTimeout(() => {
      state.retryTimer = null;
      syncAll();
    }, delay);
  }

  function stableStringify(value) {
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
    if (value && typeof value === "object") {
      return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
    }
    return JSON.stringify(value);
  }

  function sameValue(left, right) {
    return stableStringify(left) === stableStringify(right);
  }

  function readPendingDeletions(householdId) {
    const stored = localStorage.getItem(`${DELETIONS_KEY_PREFIX}${householdId}`);
    if (!stored) return { inventory: [], shopping: [] };
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed?.inventory) || !Array.isArray(parsed?.shopping)) {
      throw new Error("Lokale slettekø har et ugyldigt format");
    }
    return {
      inventory: [...new Set(parsed.inventory.map(String))],
      shopping: [...new Set(parsed.shopping.map(String))]
    };
  }

  function recordLocalDeletions(deletions) {
    if (!Array.isArray(deletions?.inventory) || !Array.isArray(deletions?.shopping)) {
      throw new Error("Lokale sletninger har et ugyldigt format");
    }
    const householdId = localStorage.getItem(ACTIVE_HOUSEHOLD_KEY);
    if (!householdId) return;
    const pending = readPendingDeletions(householdId);
    for (const collection of ["inventory", "shopping"]) {
      pending[collection] = [...new Set([...pending[collection], ...deletions[collection].map(String)])];
    }
    localStorage.setItem(`${DELETIONS_KEY_PREFIX}${householdId}`, JSON.stringify(pending));
  }

  function clearProcessedDeletions(householdId, processed) {
    const key = `${DELETIONS_KEY_PREFIX}${householdId}`;
    const pending = readPendingDeletions(householdId);
    for (const collection of ["inventory", "shopping"]) {
      const completed = new Set(processed[collection]);
      pending[collection] = pending[collection].filter(id => !completed.has(id));
    }
    if (pending.inventory.length || pending.shopping.length) {
      localStorage.setItem(key, JSON.stringify(pending));
    } else {
      localStorage.removeItem(key);
    }
  }

  function mergeThreeWay(baseline, local, remote) {
    if (sameValue(local, baseline)) return remote;
    if (sameValue(remote, baseline)) return local;
    if (local && remote && typeof local === "object" && typeof remote === "object" &&
        !Array.isArray(local) && !Array.isArray(remote)) {
      const merged = {};
      const keys = new Set([
        ...Object.keys(baseline || {}),
        ...Object.keys(local),
        ...Object.keys(remote)
      ]);
      for (const key of keys) {
        const value = mergeThreeWay(baseline?.[key], local[key], remote[key]);
        if (value !== undefined) merged[key] = value;
      }
      return merged;
    }
    return local;
  }

  function mapItems(items) {
    return Object.fromEntries(items.map(item => [String(item.id), item]));
  }

  function reconcileItems(
    baseline,
    localItems,
    remoteItems,
    hasBaseline,
    pendingDeletes = new Set(),
    remoteDeletes = new Set()
  ) {
    const local = mapItems(localItems);
    const remote = mapItems(remoteItems);
    const base = hasBaseline ? baseline : {};
    const resolved = {};
    const upserts = [];
    const deletes = [];
    const ids = new Set([
      ...Object.keys(base),
      ...Object.keys(local),
      ...Object.keys(remote),
      ...pendingDeletes,
      ...remoteDeletes
    ]);

    for (const id of ids) {
      if (remoteDeletes.has(id)) continue;

      if (pendingDeletes.has(id)) {
        const data = remote[id] ?? base[id] ?? local[id];
        if (data !== undefined) deletes.push({ id, data });
        continue;
      }

      const localChanged = hasBaseline && local[id] !== undefined && !sameValue(local[id], base[id]);
      const remoteChanged = hasBaseline && !sameValue(remote[id], base[id]);

      if (!hasBaseline) {
        const chosen = remote[id] ?? local[id];
        if (chosen !== undefined) resolved[id] = chosen;
        if (remote[id] === undefined && local[id] !== undefined) upserts.push(local[id]);
      } else if (localChanged) {
        const value = remoteChanged
          ? mergeThreeWay(base[id], local[id], remote[id])
          : local[id];
        resolved[id] = value;
        if (!sameValue(value, remote[id])) upserts.push(value);
      } else if (remoteChanged) {
        if (remote[id] !== undefined) {
          resolved[id] = remote[id];
        } else {
          const value = local[id] ?? base[id];
          if (value !== undefined) {
            resolved[id] = value;
            upserts.push(value);
          }
        }
      } else if (local[id] !== undefined || remote[id] !== undefined) {
        resolved[id] = local[id] ?? remote[id];
      }
    }

    return { items: Object.values(resolved), upserts, deletes };
  }

  function reconcileValue(baseline, local, remote, hasBaseline) {
    if (!hasBaseline) {
      return { value: remote ?? local, push: remote == null && local != null };
    }

    const localChanged = !sameValue(local, baseline);
    const remoteChanged = !sameValue(remote, baseline);
    if (localChanged) {
      const value = remoteChanged ? mergeThreeWay(baseline, local, remote) : local;
      return { value, push: !sameValue(value, remote) };
    }
    if (remoteChanged) return { value: remote, push: false };
    return { value: local ?? remote, push: false };
  }

  function getLocalState() {
    return {
      inventory: JSON.parse(localStorage.getItem("lagerklar_inventory") || "[]"),
      locations: JSON.parse(localStorage.getItem("lagerklar_locations") || "null"),
      shopping: JSON.parse(localStorage.getItem("lagerklar_shopping") || "[]"),
      prepper: JSON.parse(localStorage.getItem("lagerklar_prepper") || "null")
    };
  }

  function snapshotState(data) {
    return {
      version: 1,
      inventory: mapItems(data.inventory),
      locations: data.locations,
      shopping: mapItems(data.shopping),
      prepper: data.prepper
    };
  }

  function isCurrentHousehold(householdId, userId) {
    return state.householdId === householdId && state.user?.id === userId;
  }

  function saveLocalState(data) {
    localStorage.setItem("lagerklar_inventory", JSON.stringify(data.inventory));
    if (data.locations != null) localStorage.setItem("lagerklar_locations", JSON.stringify(data.locations));
    localStorage.setItem("lagerklar_shopping", JSON.stringify(data.shopping));
    if (data.prepper != null) localStorage.setItem("lagerklar_prepper", JSON.stringify(data.prepper));
    window.dispatchEvent(new Event("lagerklar:data-synced"));
  }

  function switchLocalHousehold(householdId) {
    const activeHouseholdId = localStorage.getItem(ACTIVE_HOUSEHOLD_KEY);
    if (activeHouseholdId === householdId) return;

    if (activeHouseholdId) {
      localStorage.setItem(
        `lagerklar_household_data_${activeHouseholdId}`,
        JSON.stringify(getLocalState())
      );
      const saved = localStorage.getItem(`lagerklar_household_data_${householdId}`);
      const nextState = saved
        ? JSON.parse(saved)
        : {
            inventory: [],
            locations: {},
            shopping: [],
            prepper: { adults: 2, children: 0, days: 3, checked: {} }
          };
      saveLocalState(nextState);
    }

    localStorage.setItem(ACTIVE_HOUSEHOLD_KEY, householdId);
  }

  async function connectHousehold() {
    if (householdTask) return householdTask;
    householdTask = (async () => {
      const householdId = await ensureHousehold();
      if (!householdId) {
        updateStatus(false);
        return;
      }
      switchLocalHousehold(householdId);
      await loadInviteCode();
      updateStatus(true);
      await subscribeToChanges();
      const blocking = state.reconnectSyncPending && navigator.onLine;
      if (blocking) state.reconnectSyncPending = false;
      await syncAll({ blocking });
    })();
    try {
      await householdTask;
    } finally {
      householdTask = null;
    }
  }

  async function stopRealtime() {
    if (!state.channel) return;
    const channel = state.channel;
    state.channel = null;
    state.channelHouseholdId = null;
    const result = await state.client.removeChannel(channel);
    if (result !== "ok") notify("Kunne ikke lukke live-synkroniseringen", "warning");
  }

  async function subscribeToChanges() {
    if (!state.client || !state.householdId || typeof state.client.channel !== "function") return;
    if (state.channelHouseholdId === state.householdId) return;

    if (state.channel) await stopRealtime();

    const householdId = state.householdId;
    const channel = state.client.channel(`lagerklar-household-${householdId}`);
    for (const table of ["inventory_items", "location_sets", "shopping_items", "household_settings"]) {
      channel.on("postgres_changes", {
        event: "*",
        schema: "public",
        table,
        filter: `household_id=eq.${householdId}`
      }, () => {
        clearTimeout(state.syncTimer);
        state.syncTimer = setTimeout(() => syncAll(), 250);
      });
    }
    state.channel = channel;
    state.channelHouseholdId = householdId;
    channel.subscribe((status) => {
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        notify("Live-synkronisering kunne ikke startes. Brug manuel synkronisering eller prøv igen senere.", "warning");
      }
    });
  }

  async function initialize() {
    const config = readConfig();
    const supabaseLibrary = globalThis.supabase || window.supabase;
    const createClient = supabaseLibrary?.createClient;

    if (!config?.url || !config?.anonKey || !createClient) {
      notify("Supabase-klienten er ikke indlæst", "warning");
      updateStatus(false);
      return false;
    }

    try {
      state.client = createClient(config.url, config.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });

      if (!state.client?.auth) {
        throw new Error("Autentiseringsmodulet blev ikke indlæst");
      }

      const { data: sessionData } = await state.client.auth.getSession();
      state.user = sessionData?.session?.user ?? null;

      state.client.auth.onAuthStateChange((authEvent, session) => {
        if (authEvent === "PASSWORD_RECOVERY") state.passwordRecovery = true;
        state.user = session?.user ?? null;
        if (state.user) {
          if (state.passwordRecovery) {
            window.dispatchEvent(new Event("lagerklar:password-recovery"));
            updateStatus(false);
            return;
          }
          setTimeout(() => {
            connectHousehold().catch(error => {
              notify("Kunne ikke klargøre husstanden: " + error.message, "danger");
              updateStatus(false);
            });
          }, 0);
        } else {
          state.inviteCode = null;
          clearTimeout(state.retryTimer);
          state.retryTimer = null;
          state.retryAttempt = 0;
          state.showSyncOverlay = false;
          dispatchSyncState("cancelled", "");
          stopRealtime().catch(error => notify("Kunne ikke lukke live-synkroniseringen: " + error.message, "warning"));
          updateStatus(false);
        }
      });

      updateStatus(false);
      if (state.user && !state.passwordRecovery) await connectHousehold();
      if (state.passwordRecovery) window.dispatchEvent(new Event("lagerklar:password-recovery"));
      return true;
    } catch (error) {
      notify("Fejl under initialisering: " + error.message, "danger");
      updateStatus(false);
      return false;
    }
  }

  function updateStatus(connected) {
    const badge = document.getElementById("cloudStateBadge");
    if (badge) {
      badge.textContent = connected ? "Forbundet" : "Ikke forbundet";
      badge.className = `status-pill ${connected ? "" : "warning"}`;
    }
    const householdCode = document.getElementById("householdCode");
    if (householdCode) householdCode.textContent = state.inviteCode || (connected ? "Henter kode…" : "Log ind for at se kode");

    window.dispatchEvent(new CustomEvent("lagerklar:cloud-status", {
      detail: {
        message: connected ? "Forbundet med skyen" : "Lokal tilstand",
        type: connected ? "info" : "warning",
        connected
      }
    }));
  }

  async function ensureHousehold() {
    if (!state.user || !state.client) return null;

    if (state.householdId) {
      const { data: membership, error } = await state.client
        .from("household_members")
        .select("household_id")
        .eq("household_id", state.householdId)
        .eq("user_id", state.user.id)
        .maybeSingle();
      if (error) throw error;
      if (membership) return state.householdId;
    }

    const { data: membership, error: membershipError } = await state.client
      .from("household_members")
      .select("household_id")
      .eq("user_id", state.user.id)
      .limit(1)
      .maybeSingle();
    if (membershipError) throw membershipError;

    if (membership?.household_id) {
      state.householdId = membership.household_id;
      localStorage.setItem(HOUSEHOLD_KEY, state.householdId);
      return state.householdId;
    }

    const name = state.user.user_metadata?.household_name || "Mit hjem";
    const { data: householdId, error } = await state.client.rpc("create_household_for_current_user", {
      p_name: name
    });

    if (error) {
      notify("Kunne ikke oprette husstanden: " + error.message, "danger");
      return null;
    }
    if (typeof householdId !== "string") {
      notify("Supabase returnerede ikke et husstands-id", "danger");
      return null;
    }

    state.householdId = householdId;
    localStorage.setItem(HOUSEHOLD_KEY, householdId);
    return householdId;
  }

  async function getAuthClient() {
    if (!state.client) {
      const initialized = await initialize();
      if (!initialized || !state.client) {
        throw new Error("Skyforbindelsen kunne ikke startes");
      }
    }
    if (!state.client.auth) throw new Error("Autentisering er ikke tilgængelig");
    return state.client.auth;
  }

  async function signInWithPassword(email, password) {
    try {
      const auth = await getAuthClient();
      if (typeof auth.signInWithPassword !== "function") {
        throw new Error("Login med adgangskode er ikke tilgængeligt");
      }
      return await auth.signInWithPassword({
        email: String(email).trim().toLowerCase(),
        password
      });
    } catch (error) {
      return { error };
    }
  }

  async function signUp(email, password) {
    try {
      const auth = await getAuthClient();
      if (typeof auth.signUp !== "function") {
        throw new Error("Kontooprettelse er ikke tilgængelig");
      }
      return await auth.signUp({
        email: String(email).trim().toLowerCase(),
        password,
        options: { emailRedirectTo: AUTH_REDIRECT_URL }
      });
    } catch (error) {
      return { error };
    }
  }

  async function sendPasswordReset(email) {
    try {
      const auth = await getAuthClient();
      if (typeof auth.resetPasswordForEmail !== "function") {
        throw new Error("Nulstilling af adgangskode er ikke tilgængelig");
      }
      return await auth.resetPasswordForEmail(String(email).trim().toLowerCase(), {
        redirectTo: `${AUTH_REDIRECT_URL}?type=recovery`
      });
    } catch (error) {
      return { error };
    }
  }

  async function updatePassword(password) {
    if (!state.passwordRecovery || !state.user || !state.client) {
      return { error: new Error("Åbn først linket til nulstilling af adgangskode") };
    }
    try {
      const { data, error } = await state.client.auth.updateUser({ password });
      if (error) return { error };
      state.passwordRecovery = false;
      window.history.replaceState(null, document.title, window.location.pathname);
      window.dispatchEvent(new Event("lagerklar:password-recovery"));
      connectHousehold().catch(error => {
        notify("Adgangskoden blev ændret, men husstanden kunne ikke indlæses: " + error.message, "danger");
      });
      return { data };
    } catch (error) {
      return { error };
    }
  }

  async function signIn(email) {
    const normalizedEmail = String(email).trim().toLowerCase();

    if (!state.client) {
      const initialized = await initialize();
      if (!initialized || !state.client) {
        return { error: new Error("Skyforbindelsen kunne ikke startes") };
      }
    }

    if (typeof state.client?.auth?.signInWithOtp === "function") {
      const request = state.client.auth.signInWithOtp({
        email: normalizedEmail,
        options: {
          emailRedirectTo: AUTH_REDIRECT_URL,
          shouldCreateUser: true
        }
      });

      const timeout = new Promise((resolve) => {
        setTimeout(() => resolve({ error: new Error("Supabase svarede ikke inden for 15 sekunder") }), 15000);
      });

      return Promise.race([request, timeout]);
    }

    try {
      const config = readConfig();
      const response = await fetch(`${config.url}/auth/v1/otp`, {
        method: "POST",
        headers: {
          "apikey": config.anonKey,
          "Authorization": `Bearer ${config.anonKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          email: normalizedEmail,
          create_user: true,
          redirect_to: AUTH_REDIRECT_URL
        })
      });

      if (!response.ok) {
        const body = await response.text();
        return { error: new Error(body || `Loginfejl (${response.status})`) };
      }
      return { data: {}, error: null };
    } catch (error) {
      return { error };
    }
  }

  async function signOut() {
    clearTimeout(state.retryTimer);
    state.retryTimer = null;
    state.retryAttempt = 0;
    state.passwordRecovery = false;
    state.lastSyncedAt = null;
    await stopRealtime();
    if (state.client) await state.client.auth.signOut();
    state.user = null;
    state.inviteCode = null;
    updateStatus(false);
  }

  function clearLocalData() {
    const keysToRemove = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key?.startsWith("lagerklar_") && key !== CONFIG_KEY) keysToRemove.push(key);
    }
    keysToRemove.forEach(key => localStorage.removeItem(key));
    state.householdId = null;
    state.inviteCode = null;
    state.lastSyncedAt = null;
    state.passwordRecovery = false;
    updateStatus(false);
    dispatchSyncStatus("local", "Data gemmes lokalt på denne enhed.");
    window.dispatchEvent(new Event("lagerklar:data-cleared"));
  }

  async function deleteAccount() {
    if (!state.client || !state.user) return { error: new Error("Du skal være logget ind for at slette kontoen") };
    if (state.syncing) return { error: new Error("Vent på, at synkroniseringen er færdig, før kontoen slettes") };

    let response;
    try {
      response = await state.client.functions.invoke("delete-account");
    } catch (error) {
      return { error };
    }
    if (response.error) return { error: response.error };

    clearTimeout(state.retryTimer);
    clearTimeout(state.syncTimer);
    state.retryTimer = null;
    state.syncTimer = null;
    let cleanupWarning = null;
    try {
      await stopRealtime();
    } catch (error) {
      cleanupWarning = error.message;
    }
    try {
      const { error } = await state.client.auth.signOut({ scope: "local" });
      if (error) cleanupWarning = error.message;
    } catch (error) {
      cleanupWarning = error.message;
    }
    state.user = null;
    state.householdId = null;
    state.inviteCode = null;
    clearLocalData();
    return {
      data: response.data,
      warning: cleanupWarning || (response.data?.cleanupPending ? "Husstandens tomme data kræver oprydning." : null)
    };
  }

  async function prepareHouseholdReplacement() {
    if (!state.client || !state.user || !state.householdId || !navigator.onLine) {
      throw new Error("Husstandens data skal være online og forbundet før gendannelse");
    }
    if (state.syncing) throw new Error("Vent på, at synkroniseringen er færdig, før du gendanner");

    const householdId = state.householdId;
    const userId = state.user.id;
    const [inventoryResult, locationsResult, shoppingResult, settingsResult] = await Promise.all([
      state.client.from("inventory_items").select("id,data").eq("household_id", householdId),
      state.client.from("location_sets").select("data").eq("household_id", householdId).maybeSingle(),
      state.client.from("shopping_items").select("id,data").eq("household_id", householdId),
      state.client.from("household_settings").select("data").eq("household_id", householdId).maybeSingle()
    ]);
    for (const result of [inventoryResult, locationsResult, shoppingResult, settingsResult]) {
      if (result.error) throw result.error;
    }
    if (!isCurrentHousehold(householdId, userId)) {
      throw new Error("Den aktive husstand blev ændret. Prøv igen");
    }

    const inventoryRows = (inventoryResult.data || []).filter(row => row.data?._deleted !== true);
    const shoppingRows = (shoppingResult.data || []).filter(row => row.data?._deleted !== true);
    const currentData = {
      inventory: inventoryRows.map(row => ({ ...(row.data || {}), id: row.data?.id ?? row.id })),
      locations: locationsResult.data?.data ?? null,
      shopping: shoppingRows.map(row => ({ ...(row.data || {}), id: row.data?.id ?? row.id })),
      prepper: settingsResult.data?.data ?? null
    };

    recordLocalDeletions({
      inventory: inventoryRows.map(row => String(row.id)),
      shopping: shoppingRows.map(row => String(row.id))
    });
    localStorage.setItem(
      `lagerklar_sync_snapshot_${householdId}`,
      JSON.stringify(snapshotState(currentData))
    );
  }

  async function syncAll({ blocking = false } = {}) {
    if (!state.client || !state.user || !state.householdId) return;
    dispatchSyncStatus("syncing", "Synkroniserer lageret…");
    if (blocking) {
      state.showSyncOverlay = true;
      dispatchSyncState("syncing", "Kontrollerer og synkroniserer dine ændringer…");
    }
    if (state.syncing) {
      state.syncRequested = true;
      return;
    }
    const householdId = state.householdId;
    const userId = state.user.id;
    state.syncing = true;
    const badge = document.getElementById("cloudStateBadge");
    if (badge) badge.textContent = "Synkroniserer…";
    notify("Synkroniserer lager, lokationer, indkøbsliste og prepper-indstillinger…", "info");
    let syncSucceeded = false;
    let syncFailure = null;

    try {
      const [inventoryResult, locationsResult, shoppingResult, settingsResult] = await Promise.all([
        state.client.from("inventory_items").select("id,data").eq("household_id", householdId),
        state.client.from("location_sets").select("data").eq("household_id", householdId).maybeSingle(),
        state.client.from("shopping_items").select("id,data").eq("household_id", householdId),
        state.client.from("household_settings").select("data").eq("household_id", householdId).maybeSingle()
      ]);
      for (const result of [inventoryResult, locationsResult, shoppingResult, settingsResult]) {
        if (result.error) throw result.error;
      }
      if (!isCurrentHousehold(householdId, userId)) return;

      const local = getLocalState();
      if (!Array.isArray(local.inventory) || !Array.isArray(local.shopping)) {
        throw new Error("Lokale lager- eller indkøbsdata har et ugyldigt format");
      }
      const inventoryRows = inventoryResult.data || [];
      const shoppingRows = shoppingResult.data || [];
      const remoteInventoryDeletes = new Set(
        inventoryRows.filter(row => row.data?._deleted === true).map(row => String(row.id))
      );
      const remoteShoppingDeletes = new Set(
        shoppingRows.filter(row => row.data?._deleted === true).map(row => String(row.id))
      );
      const remote = {
        inventory: inventoryRows.filter(row => row.data?._deleted !== true).map(row => ({
          ...(row.data || {}),
          id: row.data?.id ?? row.id
        })),
        locations: locationsResult.data?.data ?? null,
        shopping: shoppingRows.filter(row => row.data?._deleted !== true).map(row => ({
          ...(row.data || {}),
          id: row.data?.id ?? row.id
        })),
        prepper: settingsResult.data?.data ?? null
      };
      const snapshotKey = `lagerklar_sync_snapshot_${householdId}`;
      const storedSnapshot = localStorage.getItem(snapshotKey);
      const baseline = storedSnapshot ? JSON.parse(storedSnapshot) : null;
      const hasBaseline = Boolean(baseline?.version === 1);
      const pendingDeletions = readPendingDeletions(householdId);
      const inventory = reconcileItems(
        baseline?.inventory,
        local.inventory,
        remote.inventory,
        hasBaseline,
        new Set(pendingDeletions.inventory),
        remoteInventoryDeletes
      );
      const shopping = reconcileItems(
        baseline?.shopping,
        local.shopping,
        remote.shopping,
        hasBaseline,
        new Set(pendingDeletions.shopping),
        remoteShoppingDeletes
      );
      const locations = reconcileValue(baseline?.locations, local.locations, remote.locations, hasBaseline);
      const prepper = reconcileValue(baseline?.prepper, local.prepper, remote.prepper, hasBaseline);
      const resolved = {
        inventory: inventory.items,
        locations: locations.value,
        shopping: shopping.items,
        prepper: prepper.value
      };
      if (!isCurrentHousehold(householdId, userId)) return;
      saveLocalState(resolved);

      if (!(await applyItemChanges("inventory_items", inventory, householdId, userId))) return;
      if (!(await applyItemChanges("shopping_items", shopping, householdId, userId))) return;
      if (!isCurrentHousehold(householdId, userId)) return;
      if (locations.push && locations.value != null) {
        const { error } = await state.client.from("location_sets").upsert({
          household_id: householdId,
          data: locations.value,
          updated_at: new Date().toISOString()
        });
        if (error) throw error;
      }
      if (!isCurrentHousehold(householdId, userId)) return;
      if (prepper.push && prepper.value != null) {
        const { error } = await state.client.from("household_settings").upsert({
          household_id: householdId,
          data: prepper.value,
          updated_at: new Date().toISOString()
        });
        if (error) throw error;
      }

      if (!isCurrentHousehold(householdId, userId)) return;
      localStorage.setItem(snapshotKey, JSON.stringify(snapshotState(resolved)));
      clearProcessedDeletions(householdId, pendingDeletions);
      clearTimeout(state.retryTimer);
      state.retryTimer = null;
      state.retryAttempt = 0;
      state.lastSyncedAt = new Date().toISOString();
      updateStatus(true);
      if (badge) badge.textContent = "Synkroniseret";
      dispatchSyncStatus("synced", "Synkronisering bekræftet.");
      notify("Lager, lokationer, indkøbsliste og prepper-indstillinger er synkroniseret", "success");
      syncSucceeded = true;
    } catch (error) {
      if (!isCurrentHousehold(householdId, userId)) return;
      syncFailure = error;
      console.error(error);
      if (badge) badge.textContent = "Synkronisering fejlede";
      dispatchSyncStatus("failed", "Synkronisering fejlede. Dine lokale data er bevaret, og vi prøver igen.");
      notify("Synkronisering mislykkedes: " + error.message, "danger");
      if (isCurrentHousehold(householdId, userId)) scheduleSyncRetry();
    } finally {
      state.syncing = false;
      if (state.syncRequested) {
        state.syncRequested = false;
        setTimeout(() => syncAll({ blocking: state.showSyncOverlay }), 0);
        return;
      }
      if (state.showSyncOverlay) {
        state.showSyncOverlay = false;
        if (syncSucceeded) {
          dispatchSyncState("synced", "Dine ændringer er bekræftet online.");
        } else if (syncFailure) {
          dispatchSyncState("failed", "Synkronisering kunne ikke bekræftes. Dine lokale data er bevaret, og vi prøver igen.");
        } else {
          dispatchSyncState("failed", "Synkroniseringen blev afbrudt. Dine lokale data er bevaret.");
        }
      }
    }
  }

  async function applyItemChanges(table, changes, householdId, userId) {
    if (!isCurrentHousehold(householdId, userId)) return false;
    if (changes.upserts.length) {
      const { error } = await state.client.from(table).upsert(
        changes.upserts.map(item => ({
          id: String(item.id),
          household_id: householdId,
          data: item,
          updated_at: new Date().toISOString()
        }))
      );
      if (error) throw error;
    }
    if (!isCurrentHousehold(householdId, userId)) return false;
    if (changes.deletes.length) {
      const { error } = await state.client.from(table).upsert(
        changes.deletes.map(({ id, data }) => ({
          id: String(id),
          household_id: householdId,
          data: { ...data, id: String(id), _deleted: true },
          updated_at: new Date().toISOString()
        }))
      );
      if (error) throw error;
    }
    return isCurrentHousehold(householdId, userId);
  }

  async function loadInviteCode() {
    if (!state.client || !state.householdId) return { error: new Error("Ingen husstand er valgt") };
    const { data, error } = await state.client
      .from("households")
      .select("invite_code")
      .eq("id", state.householdId)
      .maybeSingle();

    if (error) {
      notify("Kunne ikke hente familiekoden: " + error.message, "danger");
      return { error };
    }
    if (!data?.invite_code) {
      const message = "Ingen familiekode blev fundet. Kontrollér Supabase-opsætningen.";
      notify(message, "warning");
      return { error: new Error(message) };
    }

    state.inviteCode = data.invite_code;
    const householdCode = document.getElementById("householdCode");
    if (householdCode) householdCode.textContent = state.inviteCode;
    return { inviteCode: state.inviteCode };
  }

  async function joinHousehold(inviteCode) {
    if (!state.client || !state.user) return { error: new Error("Du skal være logget ind") };
    const { data, error } = await state.client.rpc("join_household_by_invite", {
      p_invite_code: String(inviteCode).trim()
    });
    if (error) return { error: new Error(error.message) };

    // Supabase RPC returnerer SQL-funktionens uuid direkte som en streng.
    const joinedHouseholdId = typeof data === "string" ? data : data?.household_id;
    if (!joinedHouseholdId) return { error: new Error("Supabase returnerede ikke en husstands-id") };

    if (state.householdId !== joinedHouseholdId) state.lastSyncedAt = null;
    switchLocalHousehold(joinedHouseholdId);
    state.householdId = joinedHouseholdId;
    state.inviteCode = null;
    localStorage.setItem(HOUSEHOLD_KEY, state.householdId);
    await loadInviteCode();
    updateStatus(true);
    await subscribeToChanges();
    notify("Du er blevet medlem af husstanden", "success");
    await syncAll();
    return { householdId: state.householdId };
  }

  window.LagerklarCloud = {
    initialize,
    signIn,
    signInWithPassword,
    signUp,
    sendPasswordReset,
    updatePassword,
    deleteAccount,
    clearLocalData,
    signOut,
    syncAll,
    recordLocalDeletions,
    prepareHouseholdReplacement,
    loadInviteCode,
    joinHousehold,
    getConfig: readConfig,
    getUser: () => state.user,
    getHouseholdId: () => state.householdId,
    getInviteCode: () => state.inviteCode,
    getLastSyncedAt: () => state.lastSyncedAt,
    isSyncing: () => state.syncing,
    isPasswordRecovery: () => state.passwordRecovery,
    isConnected: () => Boolean(state.user && state.householdId)
  };
  window.LagerklarCloud.ready = initialize();

  window.lagerklarSync = {
    initialize,
    signIn,
    signOut,
    syncAll,
    loadInviteCode,
    joinHousehold,
    get isConnected() {
      return Boolean(state.user && state.householdId);
    }
  };

  window.addEventListener("online", () => {
    state.retryAttempt = 0;
    dispatchSyncStatus("syncing", "Forbindelsen er tilbage. Synkroniserer…");
    if (state.user && state.householdId) {
      state.reconnectSyncPending = false;
      syncAll({ blocking: true });
    } else {
      state.reconnectSyncPending = true;
      dispatchSyncStatus("local", "Online igen. Dine lokale data er stadig kun på denne enhed, indtil du logger ind.");
    }
  });
  window.addEventListener("offline", () => {
    state.reconnectSyncPending = true;
    dispatchSyncStatus("offline", "Offline — ændringer gemmes lokalt og synkroniseres, når forbindelsen er tilbage.");
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      if (state.reconnectSyncPending && navigator.onLine) {
        state.reconnectSyncPending = false;
        syncAll({ blocking: true });
      } else {
        syncAll();
      }
    }
  });
})();
