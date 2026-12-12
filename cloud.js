(() => {
  const CONFIG_KEY = "lagerklar_supabase_config";
  const HOUSEHOLD_KEY = "lagerklar_household_id";

  const state = {
    client: null,
    user: null,
    householdId: localStorage.getItem(HOUSEHOLD_KEY),
    inviteCode: null,
    syncing: false
  };

  function readConfig() {
    try { return JSON.parse(localStorage.getItem(CONFIG_KEY) || "null"); }
    catch (_) { return null; }
  }

  function saveConfig(config) {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  }

  function notify(message, type = "info") {
    window.dispatchEvent(new CustomEvent("lagerklar:cloud-status", { detail: { message, type } }));
  }

  async function initialize() {
    const config = readConfig();
    if (!config?.url || !config?.anonKey || !window.supabase?.createClient) {
      notify("Cloud-sync er endnu ikke konfigureret", "warning");
      updateStatus(false);
      return false;
    }

    state.client = window.supabase.createClient(config.url, config.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });

    const { data: sessionData } = await state.client.auth.getSession();
    state.user = sessionData?.session?.user ?? null;

    state.client.auth.onAuthStateChange((_event, session) => {
      state.user = session?.user ?? null;
      if (state.user) ensureHousehold().then(() => { subscribeToChanges(); syncAll(); });
      else updateStatus(false);
    });

    updateStatus(Boolean(state.user));
    if (state.user) {
      await ensureHousehold();
      subscribeToChanges();
      await syncAll();
    }
    return true;
  }

  function updateStatus(connected) {
    const badge = document.getElementById("cloudStateBadge");
    if (badge) {
      badge.textContent = connected ? "Synkroniseret" : "Ikke forbundet";
      badge.className = `status-pill ${connected ? "" : "warning"}`;
    }
    const householdCode = document.getElementById("householdCode");
    if (householdCode) householdCode.textContent = state.inviteCode || state.householdId || "Log ind for at se kode";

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

    await state.client.from("household_members").insert({
      household_id: household.id,
      user_id: state.user.id,
      role: "owner"
    });

    state.householdId = household.id;
    localStorage.setItem(HOUSEHOLD_KEY, household.id);
    return household.id;
  }

  async function signIn(email) {
    if (!state.client) return { error: new Error("Supabase er ikke konfigureret") };
    return state.client.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.href }
    });
  }

  async function signOut() {
    if (state.client) await state.client.auth.signOut();
    state.user = null;
    updateStatus(false);
  }

  async function syncAll() {
    if (!state.client || !state.user || !state.householdId || state.syncing) return;
    state.syncing = true;
    notify("Synkroniserer…", "info");

    try {
      await pushInventory();
      await pushLocations();
      await pushShopping();
      await pullAll();
      updateStatus(true);
      notify("Alt lager er synkroniseret", "success");
    } catch (error) {
      console.error(error);
      notify("Synkronisering mislykkedes", "danger");
      updateStatus(true);
    } finally {
      state.syncing = false;
    }
  }

  async function pushInventory() {
    const inventory = JSON.parse(localStorage.getItem("lagerklar_inventory") || "[]");
    if (!Array.isArray(inventory)) return;

    if (inventory.length) {
      await state.client.from("inventory_items").upsert(
        inventory.map(item => ({
          id: String(item.id),
          household_id: state.householdId,
          data: item,
          updated_at: new Date().toISOString()
        }))
      );
    }

    const { data: cloudRows } = await state.client
      .from("inventory_items")
      .select("id")
      .eq("household_id", state.householdId);

    const localIds = new Set(inventory.map(item => String(item.id)));
    const staleIds = (cloudRows || []).map(row => row.id).filter(id => !localIds.has(String(id)));
    if (staleIds.length) {
      await state.client.from("inventory_items").delete().in("id", staleIds);
    }
  }

  async function pushLocations() {
    const locations = JSON.parse(localStorage.getItem("lagerklar_locations") || "null");
    if (!locations) return;
    await state.client.from("location_sets").upsert({
      household_id: state.householdId,
      data: locations,
      updated_at: new Date().toISOString()
    });
  }

  async function pushShopping() {
    const shopping = JSON.parse(localStorage.getItem("lagerklar_shopping") || "[]");
    if (!Array.isArray(shopping)) return;

    if (shopping.length) {
      await state.client.from("shopping_items").upsert(
        shopping.map(item => ({
          id: String(item.id),
          household_id: state.householdId,
          data: item,
          updated_at: new Date().toISOString()
        }))
      );
    }

    const { data: cloudRows } = await state.client
      .from("shopping_items")
      .select("id")
      .eq("household_id", state.householdId);

    const localIds = new Set(shopping.map(item => String(item.id)));
    const staleIds = (cloudRows || []).map(row => row.id).filter(id => !localIds.has(String(id)));
    if (staleIds.length) {
      await state.client.from("shopping_items").delete().in("id", staleIds);
    }
  }

  async function pullAll() {
    const [inventoryResult, locationsResult, shoppingResult] = await Promise.all([
      state.client.from("inventory_items").select("id,data").eq("household_id", state.householdId),
      state.client.from("location_sets").select("data").eq("household_id", state.householdId).maybeSingle(),
      state.client.from("shopping_items").select("id,data").eq("household_id", state.householdId)
    ]);

    if (inventoryResult.data) {
      localStorage.setItem("lagerklar_inventory", JSON.stringify(inventoryResult.data.map(row => row.data)));
    }
    if (locationsResult.data?.data) {
      localStorage.setItem("lagerklar_locations", JSON.stringify(locationsResult.data.data));
    }
    if (shoppingResult.data) {
      localStorage.setItem("lagerklar_shopping", JSON.stringify(shoppingResult.data.map(row => row.data)));
    }
    window.dispatchEvent(new Event("lagerklar:data-synced"));
  }

  async function loadInviteCode() {
    if (!state.client || !state.householdId) return;
    const { data } = await state.client
      .from("households")
      .select("invite_code")
      .eq("id", state.householdId)
      .maybeSingle();
    if (data?.invite_code) {
      state.inviteCode = data.invite_code;
      const householdCode = document.getElementById("householdCode");
      if (householdCode) householdCode.textContent = state.inviteCode;
    }
  }

  async function joinHousehold(inviteCode) {
    if (!state.client || !state.user) return { error: new Error("Du skal være logget ind") };
    const { data, error } = await state.client.rpc("join_household_by_invite", {
      p_invite_code: String(inviteCode).trim()
    });
    if (error) return { error };
    state.householdId = data;
    localStorage.setItem(HOUSEHOLD_KEY, data);
    await loadInviteCode();
    await syncAll();
    return { data };
  }

  function subscribeToChanges() {
    if (!state.client || !state.householdId) return;

    state.client
      .channel(`lagerklar-${state.householdId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "inventory_items", filter: `household_id=eq.${state.householdId}` }, () => pullAll())
      .on("postgres_changes", { event: "*", schema: "public", table: "shopping_items", filter: `household_id=eq.${state.householdId}` }, () => pullAll())
      .on("postgres_changes", { event: "*", schema: "public", table: "location_sets", filter: `household_id=eq.${state.householdId}` }, () => pullAll())
      .subscribe();
  }

  window.LagerklarCloud = {
    initialize,
    signIn,
    signOut,
    syncAll,
    joinHousehold,
    isConfigured: () => Boolean(readConfig()?.url && readConfig()?.anonKey),
    isConnected: () => Boolean(state.user),
    saveConfig,
    getConfig: readConfig,
    getUser: () => state.user,
    getHouseholdId: () => state.householdId
  };

  window.addEventListener("load", () => {
    initialize();
    subscribeToChanges();
  });
})();
