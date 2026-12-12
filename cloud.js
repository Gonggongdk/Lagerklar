(() => {
  const CONFIG_KEY = "lagerklar_supabase_config";
  const HOUSEHOLD_KEY = "lagerklar_household_id";

  const DEFAULT_CONFIG = {
    url: "https://jwqtljsbobvuvwusjxtb.supabase.co",
    anonKey: "sb_publishable_k4lj7CaQ10LwFro9WuTGnw_csOroX9-"
  };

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
    syncing: false
  };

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

      state.client.auth.onAuthStateChange((_event, session) => {
        state.user = session?.user ?? null;
        if (state.user) {
          ensureHousehold().then(async () => {
            await loadInviteCode();
            subscribeToChanges();
            await syncAll();
          });
        } else {
          state.inviteCode = null;
          updateStatus(false);
        }
      });

      updateStatus(Boolean(state.user));
      if (state.user) {
        await ensureHousehold();
        await loadInviteCode();
        subscribeToChanges();
        await syncAll();
      }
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
      badge.textContent = connected ? "Synkroniseret" : "Ikke forbundet";
      badge.className = `status-pill ${connected ? "" : "warning"}`;
    }
    const householdCode = document.getElementById("householdCode");
    if (householdCode) householdCode.textContent = state.inviteCode || (connected ? "Henter kode…" : "Log ind for at se kode");

    window.dispatchEvent(new CustomEvent("lagerklar:cloud-status", {
      detail: {
        message: connected ? "Synkroniseret med skyen" : "Lokal tilstand",
        type: connected ? "success" : "warning",
        connected
      }
    }));
  }

  async function ensureHousehold() {
    if (!state.user || !state.client) return null;

    if (state.householdId) {
      const { data: membership } = await state.client
        .from("household_members")
        .select("household_id")
        .eq("household_id", state.householdId)
        .eq("user_id", state.user.id)
        .maybeSingle();
      if (membership) return state.householdId;
    }

    const { data: membership } = await state.client
      .from("household_members")
      .select("household_id")
      .eq("user_id", state.user.id)
      .limit(1)
      .maybeSingle();

    if (membership?.household_id) {
      state.householdId = membership.household_id;
      localStorage.setItem(HOUSEHOLD_KEY, state.householdId);
      return state.householdId;
    }

    const name = state.user.user_metadata?.household_name || "Mit hjem";
    const { data: household, error } = await state.client
      .from("households")
      .insert({ name })
      .select("id")
      .single();

    if (error) {
      notify("Kunne ikke oprette husstanden: " + error.message, "danger");
      return null;
    }

    const { error: memberError } = await state.client.from("household_members").insert({
      household_id: household.id,
      user_id: state.user.id,
      role: "owner"
    });
    if (memberError) {
      notify("Kunne ikke tilføje dig til husstanden: " + memberError.message, "danger");
      return null;
    }

    state.householdId = household.id;
    localStorage.setItem(HOUSEHOLD_KEY, household.id);
    return household.id;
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
          emailRedirectTo: "https://gonggongdk.github.io/Lagerklar/",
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
          redirect_to: "https://gonggongdk.github.io/Lagerklar/"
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
    if (state.client) await state.client.auth.signOut();
    state.user = null;
    state.householdId = null;
    state.inviteCode = null;
    localStorage.removeItem(HOUSEHOLD_KEY);
    updateStatus(false);
  }

  async function syncAll() {
    if (!state.client || !state.user || !state.householdId || state.syncing) return;
    state.syncing = true;
    const badge = document.getElementById("cloudStateBadge");
    if (badge) badge.textContent = "Synkroniserer…";
    notify("Synkroniserer lager, lokationer og indkøbsliste…", "info");

    try {
      await pullAll();
      await pushInventory();
      await pushLocations();
      await pushShopping();
      await pullAll();
      updateStatus(true);
      notify("Lager, lokationer og indkøbsliste er synkroniseret", "success");
    } catch (error) {
      console.error(error);
      if (badge) badge.textContent = "Synkronisering fejlede";
      notify("Synkronisering mislykkedes: " + error.message, "danger");
    } finally {
      state.syncing = false;
    }
  }

  async function pushInventory() {
    const inventory = JSON.parse(localStorage.getItem("lagerklar_inventory") || "[]");
    if (!Array.isArray(inventory)) return;

    if (inventory.length) {
      const { error } = await state.client.from("inventory_items").upsert(
        inventory.map(item => ({
          id: String(item.id),
          household_id: state.householdId,
          data: item,
          updated_at: new Date().toISOString()
        }))
      );
      if (error) throw error;
    }

    const { data: cloudRows, error } = await state.client
      .from("inventory_items")
      .select("id")
      .eq("household_id", state.householdId);
    if (error) throw error;

    const localIds = new Set(inventory.map(item => String(item.id)));
    const staleIds = (cloudRows || []).map(row => row.id).filter(id => !localIds.has(String(id)));
    if (staleIds.length) {
      const { error: deleteError } = await state.client.from("inventory_items").delete().in("id", staleIds);
      if (deleteError) throw deleteError;
    }
  }

  async function pushLocations() {
    const locations = JSON.parse(localStorage.getItem("lagerklar_locations") || "null");
    if (!locations) return;
    const { error } = await state.client.from("location_sets").upsert({
      household_id: state.householdId,
      data: locations,
      updated_at: new Date().toISOString()
    });
    if (error) throw error;
  }

  async function pushShopping() {
    const shopping = JSON.parse(localStorage.getItem("lagerklar_shopping") || "[]");
    if (!Array.isArray(shopping)) return;

    if (shopping.length) {
      const { error } = await state.client.from("shopping_items").upsert(
        shopping.map(item => ({
          id: String(item.id),
          household_id: state.householdId,
          data: item,
          updated_at: new Date().toISOString()
        }))
      );
      if (error) throw error;
    }

    const { data: cloudRows, error } = await state.client
      .from("shopping_items")
      .select("id")
      .eq("household_id", state.householdId);
    if (error) throw error;

    const localIds = new Set(shopping.map(item => String(item.id)));
    const staleIds = (cloudRows || []).map(row => row.id).filter(id => !localIds.has(String(id)));
    if (staleIds.length) {
      const { error: deleteError } = await state.client.from("shopping_items").delete().in("id", staleIds);
      if (deleteError) throw deleteError;
    }
  }

  async function pullAll() {
    const [inventoryResult, locationsResult, shoppingResult] = await Promise.all([
      state.client.from("inventory_items").select("id,data").eq("household_id", state.householdId),
      state.client.from("location_sets").select("data").eq("household_id", state.householdId).maybeSingle(),
      state.client.from("shopping_items").select("id,data").eq("household_id", state.householdId)
    ]);
    for (const result of [inventoryResult, locationsResult, shoppingResult]) {
      if (result.error) throw result.error;
    }

    if (inventoryResult.data?.length) {
      localStorage.setItem("lagerklar_inventory", JSON.stringify(inventoryResult.data.map(row => row.data)));
    }
    if (locationsResult.data?.data) {
      localStorage.setItem("lagerklar_locations", JSON.stringify(locationsResult.data.data));
    }
    if (shoppingResult.data?.length) {
      localStorage.setItem("lagerklar_shopping", JSON.stringify(shoppingResult.data.map(row => row.data)));
    }
    window.dispatchEvent(new Event("lagerklar:data-synced"));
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

    state.householdId = joinedHouseholdId;
    state.inviteCode = null;
    localStorage.setItem(HOUSEHOLD_KEY, state.householdId);
    await loadInviteCode();
    notify("Du er blevet medlem af husstanden", "success");
    await syncAll();
    return { householdId: state.householdId };
  }

  window.LagerklarCloud = {
    initialize,
    signIn,
    signOut,
    syncAll,
    loadInviteCode,
    joinHousehold,
    getConfig: readConfig,
    getUser: () => state.user,
    getHouseholdId: () => state.householdId,
    getInviteCode: () => state.inviteCode,
    isConnected: () => Boolean(state.user && state.householdId)
  };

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

  initialize();
})();
