const KEYS = {
  inventory: "lagerklar_inventory",
  locations: "lagerklar_locations",
  shopping: "lagerklar_shopping",
  prepper: "lagerklar_prepper",
  theme: "lagerklar_theme",
  firstRun: "lagerklar_first_run_choice",
  onboarding: "lagerklar_onboarding_dismissed"
};

const defaults = {
  "Kælder": { racks: { "Reol A": ["Hylde 1", "Hylde 2"] } },
  "Køkken": { racks: { "Skab 1": ["Hylde 1"] } },
  "Fryser": { racks: { "Fryser": ["Øverste", "Nederste"] } },
  "Køleskab": { racks: { "Køleskab": ["Hylde 1"] } }
};

const UNIT_OPTIONS = [
  { value: "stk", singular: "stk.", plural: "stk." },
  { value: "kg", singular: "kg", plural: "kg" },
  { value: "g", singular: "g", plural: "g" },
  { value: "l", singular: "l", plural: "l" },
  { value: "ml", singular: "ml", plural: "ml" },
  { value: "pakke", singular: "pakke", plural: "pakker" },
  { value: "pose", singular: "pose", plural: "poser" },
  { value: "dåse", singular: "dåse", plural: "dåser" },
  { value: "flaske", singular: "flaske", plural: "flasker" },
  { value: "æske", singular: "æske", plural: "æsker" },
  { value: "rulle", singular: "rulle", plural: "ruller" },
  { value: "portion", singular: "portion", plural: "portioner" }
];

function readJson(key, fallback) {
  try { const value = localStorage.getItem(key); return value ? JSON.parse(value) : fallback; }
  catch (_) { return fallback; }
}

function saveJson(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
function escapeHtml(value) { return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;"); }
function makeId() { return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
function getUnit(unit) { return UNIT_OPTIONS.find(option => option.value === unit) ?? UNIT_OPTIONS[0]; }
function formatQuantity(quantity, unit) {
  const formattedQuantity = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 3 }).format(Number(quantity) || 0);
  const unitOption = getUnit(unit);
  return `${formattedQuantity} ${Number(quantity) === 1 ? unitOption.singular : unitOption.plural}`;
}

let locations = readJson(KEYS.locations, null);
if (Array.isArray(locations)) {
  const converted = {};
  locations.forEach(name => converted[name] = { racks: { Standard: ["Plads 1"] } });
  locations = converted;
}
if (!locations || typeof locations !== "object") locations = JSON.parse(JSON.stringify(defaults));
Object.keys(locations).forEach(name => {
  if (!locations[name]?.racks || typeof locations[name].racks !== "object") locations[name] = { racks: { Standard: ["Plads 1"] } };
});

let inventory = readJson(KEYS.inventory, []);
if (!Array.isArray(inventory)) inventory = [];
inventory = inventory.filter(item => item && typeof item === "object").map(item => ({
  id: item.id ?? makeId(),
  name: String(item.name ?? "Unavngivet vare"),
  quantity: Math.max(0, Number(item.quantity) || 0),
  unit: getUnit(item.unit).value,
  price: Math.max(0, Number(item.price) || 0),
  expiry: item.expiry ?? "",
  category: item.category ?? "Andet",
  location: item.location ?? "",
  minimum: Math.max(0, Number(item.minimum) || 0),
  notes: item.notes ?? "",
  createdAt: item.createdAt ?? Date.now()
}));

let shopping = readJson(KEYS.shopping, []);
if (!Array.isArray(shopping)) shopping = [];
shopping = shopping.filter(item => item && typeof item === "object").map(item => ({
  id: item.id ?? makeId(),
  name: String(item.name ?? ""),
  quantity: Math.max(1, Number(item.quantity) || 1),
  unit: getUnit(item.unit).value,
  checked: Boolean(item.checked),
  sourceItemId: item.sourceItemId ?? null
})).filter(item => item.name);

let prepperState = readJson(KEYS.prepper, null);
if (!prepperState || typeof prepperState !== "object") {
  prepperState = { adults: 2, children: 0, days: 3, checked: {} };
}
prepperState.adults = Math.max(1, Number(prepperState.adults) || 2);
prepperState.children = Math.max(0, Number(prepperState.children) || 0);
prepperState.days = Math.max(1, Number(prepperState.days) || 3);
prepperState.checked = prepperState.checked && typeof prepperState.checked === "object" ? prepperState.checked : {};

const el = id => document.getElementById(id);

function saveAll() {
  const previousInventory = readJson(KEYS.inventory, inventory);
  const previousShopping = readJson(KEYS.shopping, shopping);
  if (saveAll.initialized) {
    const inventoryIds = new Set(inventory.map(item => String(item.id)));
    const shoppingIds = new Set(shopping.map(item => String(item.id)));
    const deletions = {
      inventory: previousInventory
        .filter(item => item?.id != null && !inventoryIds.has(String(item.id)))
        .map(item => String(item.id)),
      shopping: previousShopping
        .filter(item => item?.id != null && !shoppingIds.has(String(item.id)))
        .map(item => String(item.id))
    };
    if (deletions.inventory.length || deletions.shopping.length) {
      window.LagerklarCloud?.recordLocalDeletions?.(deletions);
    }
  }

  saveJson(KEYS.inventory, inventory);
  saveJson(KEYS.locations, locations);
  saveJson(KEYS.shopping, shopping);
  saveJson(KEYS.prepper, prepperState);
  saveAll.initialized = true;

  if (window.LagerklarCloud?.isConnected()) {
    window.dispatchEvent(new CustomEvent("lagerklar:sync-status", {
      detail: { status: "pending", message: "Ændringer afventer synkronisering." }
    }));
    clearTimeout(saveAll.cloudTimer);
    saveAll.cloudTimer = setTimeout(() => window.LagerklarCloud.syncAll(), 700);
  }
}

saveAll();

function updateOnboarding() {
  const card = el("onboardingCard");
  if (!card) return;
  const dismissed = localStorage.getItem(KEYS.onboarding) === "true";
  card.hidden = dismissed || inventory.length > 0 || shopping.length > 0;
}

function formatCurrency(value) {
  return new Intl.NumberFormat("da-DK", { style: "currency", currency: "DKK", maximumFractionDigits: 0 }).format(value);
}

function daysToExpiry(date) {
  if (!date) return 9999;
  const [year, month, day] = date.split("-").map(Number);
  const expiry = new Date(year, month - 1, day);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((expiry - today) / 86400000);
}

function expiryStatus(item) {
  if (!item.expiry) return { label: "Ingen dato", className: "" };
  const days = daysToExpiry(item.expiry);
  if (days < 0) return { label: "Udløbet", className: "danger" };
  if (days <= 14) return { label: `${days} dage`, className: "danger" };
  if (days <= 30) return { label: `${days} dage`, className: "warning" };
  return { label: `${days} dage`, className: "" };
}

function toast(message) {
  const node = el("toast"); node.textContent = message; node.classList.add("show");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => node.classList.remove("show"), 2600);
}

function switchView(viewName) {
  closeMobileMoreMenu();
  document.querySelectorAll(".view").forEach(view => view.classList.remove("active"));
  const target = el(`${viewName}View`); if (target) target.classList.add("active");
  document.querySelectorAll("[data-view]").forEach(button => button.classList.toggle("active", button.dataset.view === viewName));
  el("mobileMoreButton")?.classList.toggle("active", ["expiry", "locations", "cloud", "insights"].includes(viewName));

  const titles = {
    dashboard: ["Overblik", "Goddag"],
    inventory: ["Lager", "Alle produkter"],
    expiry: ["Udløb", "Brug først"],
    shopping: ["Indkøbsliste", "Hvad skal købes?"],
    locations: ["Lokationer", "Opbevaring"],
    cloud: ["Sky og familie", "Synkroniser dit hjem"],
    insights: ["Statistik", "Indsigt og beredskab"],
    prepper: ["Beredskab", "Minimumbeskyttet i 72 timer"]
  };
  const [eyebrow, title] = titles[viewName] ?? ["Overblik", "Forrådskammer"];
  el("viewEyebrow").textContent = eyebrow; el("viewTitle").textContent = title;
  window.scrollTo({ top: 0, behavior: "smooth" });
  render();
}

function closeMobileMoreMenu() {
  const panel = el("mobileMorePanel");
  const button = el("mobileMoreButton");
  if (panel) panel.hidden = true;
  button?.setAttribute("aria-expanded", "false");
}

function toggleMobileMoreMenu() {
  const panel = el("mobileMorePanel");
  const button = el("mobileMoreButton");
  if (!panel || !button) return;
  panel.hidden = !panel.hidden;
  button.setAttribute("aria-expanded", String(!panel.hidden));
}

function populateSelect(select, values, selectedValue) {
  if (!select) return;
  select.innerHTML = values.map(value => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join("");
  if (selectedValue && values.includes(selectedValue)) select.value = selectedValue;
}

function populateLocationControls() {
  const names = Object.keys(locations);
  populateSelect(el("storageLocation"), names, el("storageLocation")?.value);
  const storage = el("storageLocation")?.value || names[0];
  const racks = storage ? Object.keys(locations[storage]?.racks ?? {}) : [];
  populateSelect(el("rackLocation"), racks, el("rackLocation")?.value);
  const rack = el("rackLocation")?.value || racks[0];
  populateSelect(el("shelfLocation"), locations[storage]?.racks?.[rack] ?? [], el("shelfLocation")?.value);

  populateSelect(el("rackLocationSelect"), names, el("rackLocationSelect")?.value);
  populateSelect(el("shelfLocationSelect"), names, el("shelfLocationSelect")?.value);
  updateShelfRackSelect();
}

function updateRackSelect() {
  const storage = el("storageLocation")?.value;
  const racks = storage ? Object.keys(locations[storage]?.racks ?? {}) : [];
  populateSelect(el("rackLocation"), racks, racks[0]);
  updateShelfSelect();
}

function updateShelfSelect() {
  const storage = el("storageLocation")?.value;
  const rack = el("rackLocation")?.value;
  populateSelect(el("shelfLocation"), locations[storage]?.racks?.[rack] ?? [], null);
}

function updateShelfRackSelect() {
  const storage = el("shelfLocationSelect")?.value;
  const racks = storage ? Object.keys(locations[storage]?.racks ?? {}) : [];
  populateSelect(el("shelfRackSelect"), racks, el("shelfRackSelect")?.value);
}

function openItemModal(item = null) {
  el("itemModal").hidden = false;
  document.body.classList.add("modal-open");
  el("itemModalTitle").textContent = item ? "Rediger vare" : "Tilføj vare";
  el("editItemId").value = item?.id ?? "";
  el("itemName").value = item?.name ?? "";
  el("itemQuantity").value = item?.quantity ?? 1;
  el("itemUnit").value = getUnit(item?.unit).value;
  updateMinimumUnitLabel();
  el("itemPrice").value = item?.price ?? 0;
  el("itemCategory").value = item?.category ?? "Tørvarer";
  el("itemMinimum").value = item?.minimum ?? 0;
  el("itemExpiry").value = item?.expiry ?? "";
  el("itemNotes").value = item?.notes ?? "";

  populateLocationControls();
  if (item?.location) {
    const parts = item.location.split(" > ");
    if (parts[0]) { el("storageLocation").value = parts[0]; updateRackSelect(); }
    if (parts[1]) el("rackLocation").value = parts[1];
    updateShelfSelect();
    if (parts[2]) el("shelfLocation").value = parts[2];
  }
  if (window.matchMedia("(min-width: 561px)").matches) {
    setTimeout(() => el("itemName").focus(), 50);
  }
}

function closeItemModal() {
  el("itemModal").hidden = true;
  document.body.classList.remove("modal-open");
}

function updateMinimumUnitLabel() {
  el("itemMinimumLabel").textContent = `Minimumsbeholdning (${getUnit(el("itemUnit").value).singular})`;
}

el("itemForm").addEventListener("submit", event => {
  event.preventDefault();
  const id = el("editItemId").value;
  const name = el("itemName").value.trim();
  const quantity = Number(el("itemQuantity").value);
  if (!name || !Number.isFinite(quantity) || quantity <= 0) { toast("Kontrollér vareoplysningerne"); return; }

  const location = [el("storageLocation")?.value, el("rackLocation")?.value, el("shelfLocation")?.value].filter(Boolean).join(" > ");
  const item = {
    id: id || makeId(), name, quantity,
    unit: getUnit(el("itemUnit").value).value,
    price: Math.max(0, Number(el("itemPrice").value) || 0),
    category: el("itemCategory").value,
    minimum: Math.max(0, Number(el("itemMinimum").value) || 0),
    expiry: el("itemExpiry").value,
    location,
    notes: el("itemNotes").value.trim(),
    createdAt: id ? (inventory.find(entry => entry.id === id)?.createdAt ?? Date.now()) : Date.now()
  };

  if (id) inventory = inventory.map(entry => entry.id === id ? item : entry);
  else inventory.unshift(item);
  saveAll(); closeItemModal(); render(); toast(id ? "Varen blev opdateret" : "Varen blev tilføjet");
});

function changeQuantity(id, amount) {
  const item = inventory.find(entry => entry.id === id);
  if (!item) return;
  item.quantity = Math.max(0, item.quantity + amount);
  if (item.quantity === 0) {
    if (!confirm(`Fjern "${item.name}" fra lageret?`)) return;
    inventory = inventory.filter(entry => entry.id !== id);
  }
  saveAll(); render(); toast(amount > 0 ? "Beholdningen er øget" : "Beholdningen er reduceret");
}

function deleteItem(id) {
  const item = inventory.find(entry => entry.id === id);
  if (!item || !confirm(`Slet "${item.name}" permanent?`)) return;
  inventory = inventory.filter(entry => entry.id !== id); saveAll(); render(); toast("Varen blev slettet");
}

function renderDashboardAttention() {
  const attentionItems = inventory.map(item => {
    const days = item.expiry ? daysToExpiry(item.expiry) : null;
    const hasStock = item.quantity > 0;
    const expired = hasStock && days !== null && days < 0;
    const expiringSoon = hasStock && days !== null && days >= 0 && days <= 14;
    const lowStock = item.minimum > 0 && item.quantity <= item.minimum;
    if (!expired && !expiringSoon && !lowStock) return null;

    return {
      item,
      days,
      expired,
      expiringSoon,
      lowStock,
      priority: expired ? 0 : expiringSoon ? 1 : 2
    };
  }).filter(Boolean).sort((left, right) =>
    left.priority - right.priority ||
    (left.days ?? 9999) - (right.days ?? 9999) ||
    left.item.quantity - right.item.quantity
  );

  const panel = el("attentionPanel");
  panel.hidden = attentionItems.length === 0;
  if (!attentionItems.length) return;

  el("attentionSummary").textContent = attentionItems.length === 1
    ? "1 vare kræver opmærksomhed."
    : `${attentionItems.length} varer kræver opmærksomhed.`;
  el("attentionList").innerHTML = attentionItems.slice(0, 6).map(({ item, days, expired, expiringSoon, lowStock }) => {
    const tags = [];
    if (expired) {
      tags.push(`<span class="status-pill danger">Udløbet</span>`);
    } else if (expiringSoon) {
      const expiryLabel = days === 0 ? "Udløber i dag" : days === 1 ? "Udløber i morgen" : `Udløber om ${days} dage`;
      tags.push(`<span class="status-pill ${days <= 3 ? "danger" : "warning"}">${expiryLabel}</span>`);
    }
    if (lowStock) tags.push(`<span class="status-pill danger">Lav beholdning</span>`);

    const details = [];
    if (item.location) details.push(item.location);
    if (lowStock) details.push(`${formatQuantity(item.quantity, item.unit)} · minimum ${formatQuantity(item.minimum, item.unit)}`);
    const shoppingButton = lowStock
      ? `<button class="secondary-button" type="button" data-attention-shopping="${escapeHtml(item.id)}">Tilføj til indkøb</button>`
      : "";

    return `<article class="attention-row" role="listitem">
      <div class="attention-main">
        <div class="attention-title"><strong>${escapeHtml(item.name)}</strong>${tags.join("")}</div>
        <p class="attention-meta">${details.length ? details.map(escapeHtml).join(" · ") : "Tjek varen på lageret."}</p>
      </div>
      <div class="attention-actions">
        ${shoppingButton}
        <button class="secondary-button" type="button" data-attention-edit="${escapeHtml(item.id)}">Rediger</button>
      </div>
    </article>`;
  }).join("");
}

function renderDashboard() {
  const unitTotals = new Map();
  inventory.forEach(item => unitTotals.set(item.unit, (unitTotals.get(item.unit) ?? 0) + item.quantity));
  const totalUnits = [...unitTotals].map(([unit, quantity]) => formatQuantity(quantity, unit)).join(" · ");
  const totalValue = inventory.reduce((sum, item) => sum + item.quantity * item.price, 0);
  const expiring = inventory.filter(item => item.expiry && daysToExpiry(item.expiry) >= 0 && daysToExpiry(item.expiry) <= 30);
  const low = inventory.filter(item => item.quantity <= item.minimum);

  el("metricProducts").textContent = inventory.length;
  el("metricProductsSub").textContent = totalUnits || "Ingen beholdning";
  el("metricValue").textContent = formatCurrency(totalValue);
  el("metricExpiring").textContent = expiring.length;
  el("metricLow").textContent = low.length;
  renderDashboardAttention();

  const next = [...inventory].filter(item => item.expiry).sort((a,b) => a.expiry.localeCompare(b.expiry)).slice(0,5);
  el("dashboardExpiryList").innerHTML = next.length ? next.map(item => {
    const status = expiryStatus(item); const initial = escapeHtml(item.name.slice(0,1).toUpperCase());
    return `<div class="expiry-row"><div class="item-avatar">${initial}</div><div><p class="row-title">${escapeHtml(item.name)}</p><p class="row-meta">${escapeHtml(item.location || "Ingen lokation")}</p></div><span class="status-pill ${status.className}">${status.label}</span></div>`;
  }).join("") : `<div class="empty-state">Ingen varer har en udløbsdato.</div>`;

  renderCategoryChart();

  const recent = [...inventory].sort((a,b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)).slice(0,6);
  el("recentList").innerHTML = recent.length ? `<table class="product-table"><thead><tr><th>Produkt</th><th>Antal</th><th>Kategori</th><th>Lokation</th></tr></thead><tbody>${recent.map(item => `<tr><td><strong>${escapeHtml(item.name)}</strong></td><td>${formatQuantity(item.quantity, item.unit)}</td><td>${escapeHtml(item.category)}</td><td>${escapeHtml(item.location || "—")}</td></tr>`).join("")}</tbody></table>` : `<div class="empty-state">Lageret er tomt.</div>`;
}

function categoryTotals() {
  const totals = {};
  inventory.forEach(item => totals[item.category] = (totals[item.category] || 0) + 1);
  return Object.entries(totals).sort((a,b) => b[1] - a[1]);
}

function renderCategoryChart() {
  const totals = categoryTotals();
  if (!totals.length) { el("categoryChart").innerHTML = `<div class="empty-state">Ingen data endnu.</div>`; return; }
  const max = Math.max(...totals.map(([,count]) => count));
  el("categoryChart").innerHTML = totals.slice(0,6).map(([name,count]) => `<div class="category-bar-row"><span class="category-name">${escapeHtml(name)}</span><div class="category-track"><div class="category-fill" style="width:${Math.max(4, count/max*100)}%"></div></div><span class="category-count">${count}</span></div>`).join("");
}

function renderInventory() {
  const query = el("inventorySearch")?.value.trim().toLowerCase() ?? "";
  const category = el("categoryFilter")?.value ?? "";
  const location = el("locationFilter")?.value ?? "";
  let items = inventory.filter(item => {
    const text = `${item.name} ${item.category} ${item.location}`.toLowerCase();
    return (!query || text.includes(query)) && (!category || item.category === category) && (!location || item.location.startsWith(location));
  });

  const categories = [...new Set(inventory.map(item => item.category).filter(Boolean))].sort();
  populateSelect(el("categoryFilter"), categories, category);
  el("categoryFilter").insertAdjacentHTML("afterbegin", `<option value="">Alle kategorier</option>`);
  if (category) el("categoryFilter").value = category;

  const locationNames = Object.keys(locations);
  populateSelect(el("locationFilter"), locationNames, location);
  el("locationFilter").insertAdjacentHTML("afterbegin", `<option value="">Alle lokationer</option>`);
  if (location) el("locationFilter").value = location;

  if (!items.length) { el("inventoryList").innerHTML = `<div class="empty-state">${inventory.length ? "Ingen varer matcher dine filtre." : "Dit lager er tomt. Tilføj din første vare."}</div>`; return; }

  el("inventoryList").innerHTML = items.map(item => {
    const status = expiryStatus(item); const low = item.quantity <= item.minimum;
    return `<article class="inventory-row"><div class="item-avatar">${escapeHtml(item.name.slice(0,1).toUpperCase())}</div><div class="inventory-name"><strong>${escapeHtml(item.name)}</strong><span>${escapeHtml(item.category)}${item.notes ? ` · ${escapeHtml(item.notes)}` : ""}</span></div><div class="inventory-cell quantity-cell"><strong>${formatQuantity(item.quantity, item.unit)}</strong><span>${low ? "Lav beholdning" : "På lager"}</span></div><div class="inventory-cell"><strong>${formatCurrency(item.price * item.quantity)}</strong><span>${formatCurrency(item.price)} pr. ${getUnit(item.unit).singular}</span></div><div class="inventory-cell"><strong>${escapeHtml(item.location || "Ingen lokation")}</strong><span>Placering</span></div><div class="inventory-cell"><strong>${item.expiry ? escapeHtml(item.expiry) : "—"}</strong><span class="status-pill ${status.className}">${status.label}</span></div><div class="row-actions"><button class="quantity-button" type="button" data-action="minus" data-id="${escapeHtml(item.id)}" aria-label="Reducer">−</button><button class="quantity-button" type="button" data-action="plus" data-id="${escapeHtml(item.id)}" aria-label="Øg">＋</button><button class="row-menu" type="button" data-action="edit" data-id="${escapeHtml(item.id)}" aria-label="Rediger">•••</button></div></article>`;
  }).join("");
}

function renderExpiry() {
  const dated = inventory.filter(item => item.expiry);
  const expired = dated.filter(item => daysToExpiry(item.expiry) < 0);
  const soon = dated.filter(item => { const d = daysToExpiry(item.expiry); return d >= 0 && d <= 14; });
  const month = dated.filter(item => { const d = daysToExpiry(item.expiry); return d >= 0 && d <= 30; });
  el("expiredCount").textContent = expired.length; el("soonCount").textContent = soon.length; el("monthCount").textContent = month.length;

  const sorted = [...dated].sort((a,b) => a.expiry.localeCompare(b.expiry));
  el("expiryList").innerHTML = sorted.length ? sorted.map(item => {
    const status = expiryStatus(item);
    return `<div class="expiry-row"><div class="item-avatar">${escapeHtml(item.name.slice(0,1).toUpperCase())}</div><div><p class="row-title">${escapeHtml(item.name)}</p><p class="row-meta">${formatQuantity(item.quantity, item.unit)}</p></div><div class="expiry-location"><p class="row-meta">${escapeHtml(item.location || "Ingen lokation")}</p></div><div class="expiry-category"><span class="status-pill ${status.className}">${status.label}</span></div><button class="secondary-button" type="button" data-action="edit" data-id="${escapeHtml(item.id)}">Rediger</button></div>`;
  }).join("") : `<div class="empty-state">Tilføj udløbsdatoer for at bruge FEFO.</div>`;
}

function renderLocations() {
  el("locationOverview").innerHTML = Object.keys(locations).length ? Object.entries(locations).map(([name, storage]) => {
    const racks = Object.entries(storage.racks).map(([rack, shelves]) => {
      const encodedLocation = escapeHtml(name);
      const encodedRack = escapeHtml(rack);
      const shelfList = shelves.map(shelf => `<div class="location-shelf"><span>${escapeHtml(shelf)}</span><button type="button" class="location-delete-button" data-shelf-delete="${escapeHtml(shelf)}" data-location="${encodedLocation}" data-rack="${encodedRack}" aria-label="Slet hylde ${escapeHtml(shelf)}">Slet</button></div>`).join("");
      return `<div class="location-rack"><div class="location-rack-header"><strong>${encodedRack}</strong><button type="button" class="location-delete-button" data-rack-delete="${encodedRack}" data-location="${encodedLocation}">Slet reol</button></div><div class="location-shelves">${shelfList}</div></div>`;
    }).join("");
    return `<article class="location-card"><div class="location-card-header"><strong>${escapeHtml(name)}</strong><button type="button" data-location-delete="${escapeHtml(name)}">Slet</button></div><div class="location-racks">${racks}</div></article>`;
  }).join("") : `<div class="empty-state">Ingen lokationer registreret.</div>`;
}

function clearInventoryLocation(path, includeDescendants = false) {
  inventory.forEach(item => {
    if (item.location === path || (includeDescendants && typeof item.location === "string" && item.location.startsWith(`${path} > `))) {
      item.location = "";
    }
  });
}

function renderInsights() {
  const values = {};
  inventory.forEach(item => values[item.category] = (values[item.category] || 0) + item.quantity * item.price);
  const entries = Object.entries(values).sort((a,b) => b[1]-a[1]);
  const max = Math.max(1, ...entries.map(([,value]) => value));
  el("categoryValueChart").innerHTML = entries.length ? entries.map(([name,value]) => `<div class="value-row"><span>${escapeHtml(name)}</span><div class="value-track"><div class="value-fill" style="width:${value/max*100}%"></div></div><strong>${formatCurrency(value)}</strong></div>`).join("") : `<div class="empty-state">Ingen lagerværdier endnu.</div>`;
}

function calculatePrep() {
  const people = Math.max(1, Number(el("prepPeople").value) || 1);
  const days = Math.max(1, Number(el("prepDays").value) || 1);
  const unitsPerDay = Math.max(1, Number(el("prepUnits").value) || 1);
  const available = inventory
    .filter(item => !["kg", "g", "l", "ml"].includes(item.unit))
    .reduce((sum, item) => sum + item.quantity, 0);
  const estimated = Math.floor(available / (people * unitsPerDay));
  const coverage = Math.min(100, Math.round(estimated/days*100));
  const water = people * days * 3;
  el("prepResult").innerHTML = `<div class="prep-result-card"><article class="prep-stat"><span>Estimeret dækning</span><strong>${estimated} dage</strong></article><article class="prep-stat"><span>Vandbehov</span><strong>${water} liter</strong></article><article class="prep-stat"><span>Målopfyldelse</span><strong>${coverage}%</strong></article></div>`;
}

function renderLocationsFilters() {
  populateLocationControls();
  const categories = [...new Set(inventory.map(item => item.category).filter(Boolean))].sort();
  const oldCategory = el("categoryFilter")?.value ?? "";
  populateSelect(el("categoryFilter"), categories, oldCategory);
  el("categoryFilter").insertAdjacentHTML("afterbegin", `<option value="">Alle kategorier</option>`);
  if (oldCategory) el("categoryFilter").value = oldCategory;
}

function renderShopping() {
  const list = el("shoppingList");
  if (!shopping.length) {
    list.innerHTML = `<div class="empty-state">Indkøbslisten er tom.</div>`;
  } else {
    list.innerHTML = shopping.map(item => `
      <article class="shopping-row ${item.checked ? "checked" : ""}">
        <button class="shopping-check" type="button" data-shopping-toggle="${escapeHtml(item.id)}" aria-label="Markér som ${item.checked ? "ikke købt" : "købt"}">${item.checked ? "✓" : ""}</button>
        <div class="shopping-name"><strong>${escapeHtml(item.name)}</strong><span>${formatQuantity(item.quantity, item.unit)}</span></div>
        <button class="shopping-remove" type="button" data-shopping-remove="${escapeHtml(item.id)}" aria-label="Fjern vare">×</button>
      </article>
    `).join("");
  }

  const lowItems = inventory.filter(item => item.quantity <= item.minimum && item.minimum > 0)
    .map(item => ({ ...item, needed: Math.max(1, item.minimum - item.quantity + 1) }))
    .sort((a, b) => b.needed - a.needed);

  el("lowStockShoppingList").innerHTML = lowItems.length ? lowItems.map(item => `
    <article class="suggestion-row">
      <div><strong>${escapeHtml(item.name)}</strong><span>${formatQuantity(item.quantity, item.unit)} på lager · minimum ${formatQuantity(item.minimum, item.unit)}</span></div>
      <button class="quantity-button" type="button" data-shopping-add-source="${escapeHtml(item.id)}" aria-label="Tilføj ${escapeHtml(item.name)}">＋</button>
    </article>
  `).join("") : `<div class="empty-state">Ingen varer har lav beholdning.</div>`;
}

function addShoppingItem(name, quantity = 1, sourceItemId = null, unit = "stk") {
  const cleanName = String(name).trim();
  if (!cleanName) return;
  const itemUnit = getUnit(unit).value;
  const existing = shopping.find(item => item.sourceItemId === sourceItemId && sourceItemId);
  if (existing) {
    existing.quantity = Math.max(existing.quantity, Number(quantity) || 1);
    existing.unit = itemUnit;
  } else {
    shopping.unshift({ id: makeId(), name: cleanName, quantity: Math.max(1, Number(quantity) || 1), unit: itemUnit, checked: false, sourceItemId });
  }
  saveAll(); renderShopping(); toast("Tilføjet til indkøbslisten");
}

function updateCloudUi() {
  const cloud = window.LagerklarCloud;
  if (!cloud) return;

  const config = cloud.getConfig?.();
  const user = cloud.getUser?.();
  const loginForm = el("cloudLoginForm");
  const connectedActions = el("cloudConnectedActions");
  const inviteForm = el("householdInviteForm");
  const passwordResetForm = el("cloudPasswordResetForm");
  const continueWithoutAccount = el("continueWithoutAccount");
  const passwordRecovery = cloud.isPasswordRecovery?.() ?? false;

  if (loginForm) loginForm.hidden = !config?.url || Boolean(user);
  if (connectedActions) connectedActions.hidden = !user || passwordRecovery;
  if (inviteForm) inviteForm.hidden = !user || passwordRecovery;
  if (passwordResetForm) passwordResetForm.hidden = !passwordRecovery;
  if (continueWithoutAccount) continueWithoutAccount.hidden = !accountPromptPending || Boolean(user);
  if (el("cloudUserEmail")) el("cloudUserEmail").textContent = user?.email || "";
  if (el("householdCode")) {
    el("householdCode").textContent = cloud.getInviteCode?.() || (user ? "Henter kode…" : "Log ind for at se kode");
  }
  const deleteDataButton = el("deleteDataButton");
  if (deleteDataButton) deleteDataButton.textContent = user ? "Slet konto og data" : "Slet lokale data";
  updateSyncStatus();
  updateFirstRunGate();
}

let latestSyncStatus = null;
let cloudInitializationComplete = false;
let accountPromptPending = false;

function updateFirstRunGate() {
  const dialog = el("firstRunDialog");
  const cloud = window.LagerklarCloud;
  if (!dialog || !cloud) return;

  const user = cloud.getUser?.();
  if (user) {
    localStorage.setItem(KEYS.firstRun, "account");
    accountPromptPending = false;
  }

  const shouldShow = !user && cloudInitializationComplete &&
    !accountPromptPending && !localStorage.getItem(KEYS.firstRun);
  if (shouldShow && !dialog.open) dialog.showModal();
  else if (!shouldShow && dialog.open) dialog.close();
}

function chooseLocalMode() {
  localStorage.setItem(KEYS.firstRun, "local");
  accountPromptPending = false;
  el("continueWithoutAccount").hidden = true;
  if (el("firstRunDialog").open) el("firstRunDialog").close();
  switchView("dashboard");
}

function updateSyncStatus(detail = null) {
  const status = el("cloudSyncStatus");
  const cloud = window.LagerklarCloud;
  if (!status || !cloud) return;
  if (detail) latestSyncStatus = detail;

  const user = cloud.getUser?.();
  if (!navigator.onLine) {
    status.dataset.state = "offline";
    status.textContent = "Offline — ændringer gemmes lokalt og synkroniseres, når forbindelsen er tilbage.";
  } else if (!user) {
    latestSyncStatus = null;
    status.dataset.state = "local";
    status.textContent = "Data gemmes lokalt på denne enhed. Log ind for at synkronisere på tværs af enheder.";
  } else if (!cloud.isConnected?.()) {
    status.dataset.state = "syncing";
    status.textContent = "Forbinder til din husstand og henter lageret…";
  } else if (latestSyncStatus?.status === "syncing") {
    status.dataset.state = "syncing";
    status.textContent = latestSyncStatus.message || "Synkroniserer…";
  } else if (latestSyncStatus?.status === "pending") {
    status.dataset.state = "syncing";
    status.textContent = latestSyncStatus.message || "Ændringer afventer synkronisering.";
  } else if (latestSyncStatus?.status === "failed") {
    status.dataset.state = "failed";
    status.textContent = latestSyncStatus.message || "Synkronisering fejlede. Dine lokale data er bevaret.";
  } else {
    const lastSyncedAt = cloud.getLastSyncedAt?.();
    status.dataset.state = "synced";
    status.textContent = lastSyncedAt
      ? `Synkroniseret ${new Intl.DateTimeFormat("da-DK", { hour: "2-digit", minute: "2-digit" }).format(new Date(lastSyncedAt))}.`
      : "Konto forbundet. Afventer første bekræftede synkronisering.";
  }
}

function setCloudLoginStatus(message, type = "") {
  const status = el("cloudLoginStatus");
  if (!status) return;
  status.textContent = message;
  status.className = `cloud-login-status${type ? ` ${type}` : ""}`;
}

function isValidCloudEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim());
}

el("cloudLoginForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const email = el("cloudEmail").value.trim();
  const password = el("cloudPassword").value;
  const button = el("cloudPasswordLogin");
  el("cloudPassword").autocomplete = "current-password";
  if (!isValidCloudEmail(email)) {
    setCloudLoginStatus("Indtast en gyldig e-mailadresse.", "danger");
    el("cloudEmail").focus();
    return;
  }
  if (!password) {
    setCloudLoginStatus("Indtast din adgangskode.", "danger");
    el("cloudPassword").focus();
    return;
  }

  button.disabled = true;
  setCloudLoginStatus("Logger ind…");
  const result = await window.LagerklarCloud.signInWithPassword(email, password);
  button.disabled = false;
  if (result.error) {
    setCloudLoginStatus("Kunne ikke logge ind: " + result.error.message, "danger");
    return;
  }
  el("cloudPassword").value = "";
  setCloudLoginStatus("Logget ind. Dit lager synkroniseres…", "success");
  updateCloudUi();
});

el("cloudCreateAccount")?.addEventListener("click", async () => {
  const email = el("cloudEmail").value.trim();
  const password = el("cloudPassword").value;
  const button = el("cloudCreateAccount");
  el("cloudPassword").autocomplete = "new-password";
  if (!isValidCloudEmail(email)) {
    setCloudLoginStatus("Indtast en gyldig e-mailadresse.", "danger");
    el("cloudEmail").focus();
    return;
  }
  if (password.length < 8) {
    setCloudLoginStatus("Adgangskoden skal være mindst 8 tegn.", "danger");
    el("cloudPassword").focus();
    return;
  }

  button.disabled = true;
  setCloudLoginStatus("Opretter konto…");
  const result = await window.LagerklarCloud.signUp(email, password);
  button.disabled = false;
  if (result.error) {
    setCloudLoginStatus("Kunne ikke oprette konto: " + result.error.message, "danger");
    return;
  }

  el("cloudPassword").value = "";
  if (result.data?.session) {
    setCloudLoginStatus("Konto oprettet. Dit lager synkroniseres…", "success");
    updateCloudUi();
  } else {
    setCloudLoginStatus("Hvis e-mailbekræftelse er slået til, skal du bekræfte din adresse via linket i din indbakke.", "success");
  }
});

el("sendCloudLogin")?.addEventListener("click", async () => {
  const emailInput = el("cloudEmail");
  const email = emailInput.value.trim();
  const button = el("sendCloudLogin");

  if (!isValidCloudEmail(email)) {
    setCloudLoginStatus("Indtast en gyldig e-mailadresse.", "danger");
    emailInput.focus();
    return;
  }

  button.disabled = true;
  button.textContent = "Sender loginlink…";
  setCloudLoginStatus("Sender loginlink…");

  let result;
  try {
    result = await window.LagerklarCloud.signIn(email);
  } catch (error) {
    result = { error };
  }

  button.disabled = false;
  button.textContent = "Send loginlink i stedet";

  const { error } = result;
  if (error) {
    setCloudLoginStatus("Kunne ikke sende: " + error.message, "danger");
  } else {
    setCloudLoginStatus("Loginlink er sendt. Tjek indbakke og spamfolder — det kan tage op til nogle minutter.", "success");
  }
});

el("sendCloudPasswordReset")?.addEventListener("click", async () => {
  const email = el("cloudEmail").value.trim();
  const button = el("sendCloudPasswordReset");
  if (!isValidCloudEmail(email)) {
    setCloudLoginStatus("Indtast din e-mailadresse først.", "danger");
    el("cloudEmail").focus();
    return;
  }

  button.disabled = true;
  setCloudLoginStatus("Sender nulstillingslink…");
  const result = await window.LagerklarCloud.sendPasswordReset(email);
  button.disabled = false;
  if (result.error) {
    setCloudLoginStatus("Kunne ikke sende nulstillingslink: " + result.error.message, "danger");
    return;
  }
  setCloudLoginStatus("Hvis kontoen findes, er der sendt et link til nulstilling af adgangskoden.", "success");
});

el("saveCloudPassword")?.addEventListener("click", async () => {
  const password = el("cloudNewPassword").value;
  const confirmation = el("cloudNewPasswordConfirm").value;
  const status = el("cloudPasswordResetStatus");
  const button = el("saveCloudPassword");
  const showStatus = (message, type = "") => {
    status.textContent = message;
    status.className = `cloud-login-status${type ? ` ${type}` : ""}`;
  };

  if (password.length < 8) {
    showStatus("Adgangskoden skal være mindst 8 tegn.", "danger");
    el("cloudNewPassword").focus();
    return;
  }
  if (password !== confirmation) {
    showStatus("Adgangskoderne er ikke ens.", "danger");
    el("cloudNewPasswordConfirm").focus();
    return;
  }

  button.disabled = true;
  showStatus("Gemmer adgangskode…");
  const result = await window.LagerklarCloud.updatePassword(password);
  button.disabled = false;
  if (result.error) {
    showStatus("Kunne ikke ændre adgangskoden: " + result.error.message, "danger");
    return;
  }
  el("cloudNewPassword").value = "";
  el("cloudNewPasswordConfirm").value = "";
  toast("Adgangskoden er opdateret");
  updateCloudUi();
});

function setDataToolsStatus(message, type = "") {
  const status = el("dataToolsStatus");
  if (!status) return;
  status.textContent = message;
  status.className = `cloud-login-status${type ? ` ${type}` : ""}`;
}

let pendingBackup = null;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseBackup(raw) {
  let backup;
  try {
    backup = JSON.parse(raw);
  } catch {
    throw new Error("Filen indeholder ikke gyldig JSON.");
  }
  if (!isRecord(backup) || backup.app !== "lagerklar" || backup.formatVersion !== 1 || !isRecord(backup.data)) {
    throw new Error("Filen er ikke en understøttet Forrådskammer-backup.");
  }

  const data = backup.data;
  if (!Array.isArray(data.inventory) || !Array.isArray(data.shopping) || !isRecord(data.locations) || !isRecord(data.prepper)) {
    throw new Error("Backupfilen mangler lager-, lokations-, indkøbs- eller beredskabsdata.");
  }
  if (!Number.isFinite(Date.parse(backup.exportedAt))) {
    throw new Error("Backupfilens eksportdato er ugyldig.");
  }

  const inventoryIds = new Set();
  const restoredInventory = data.inventory.map(item => {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id || inventoryIds.has(item.id) ||
        typeof item.name !== "string" || !item.name.trim()) {
      throw new Error("Backupfilen indeholder en ugyldig eller gentaget vare.");
    }
    inventoryIds.add(item.id);
    const quantity = Number(item.quantity);
    const price = Number(item.price);
    const minimum = Number(item.minimum);
    const createdAt = Number(item.createdAt);
    const unit = item.unit ?? "stk";
    if (!UNIT_OPTIONS.some(option => option.value === unit)) {
      throw new Error(`Backupfilen indeholder en ugyldig enhed for "${item.name}".`);
    }
    if (![quantity, price, minimum, createdAt].every(Number.isFinite) || quantity < 0 || price < 0 || minimum < 0) {
      throw new Error(`Backupfilen indeholder ugyldige tal for "${item.name}".`);
    }
    if (["expiry", "category", "location", "notes"].some(key => item[key] !== undefined && typeof item[key] !== "string")) {
      throw new Error(`Backupfilen indeholder ugyldige oplysninger for "${item.name}".`);
    }
    return {
      id: item.id,
      name: item.name.trim(),
      quantity,
      unit,
      price,
      expiry: item.expiry ?? "",
      category: item.category ?? "Andet",
      location: item.location ?? "",
      minimum,
      notes: item.notes ?? "",
      createdAt
    };
  });

  const shoppingIds = new Set();
  const restoredShopping = data.shopping.map(item => {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id || shoppingIds.has(item.id) ||
        typeof item.name !== "string" || !item.name.trim() || typeof item.checked !== "boolean") {
      throw new Error("Backupfilen indeholder et ugyldigt eller gentaget indkøbspunkt.");
    }
    shoppingIds.add(item.id);
    const quantity = Number(item.quantity);
    const unit = item.unit ?? "stk";
    if (!UNIT_OPTIONS.some(option => option.value === unit) ||
        !Number.isFinite(quantity) || quantity < 1 ||
        (item.sourceItemId != null && typeof item.sourceItemId !== "string")) {
      throw new Error(`Backupfilen indeholder ugyldigt antal for "${item.name}".`);
    }
    return {
      id: item.id,
      name: item.name.trim(),
      quantity,
      unit,
      checked: item.checked,
      sourceItemId: item.sourceItemId ?? null
    };
  });

  const restoredLocations = {};
  for (const [locationName, location] of Object.entries(data.locations)) {
    if (!locationName.trim() || ["__proto__", "constructor", "prototype"].includes(locationName) ||
        !isRecord(location) || !isRecord(location.racks)) {
      throw new Error("Backupfilen indeholder en ugyldig lokation.");
    }
    restoredLocations[locationName] = { racks: {} };
    for (const [rackName, shelves] of Object.entries(location.racks)) {
      if (!rackName.trim() || ["__proto__", "constructor", "prototype"].includes(rackName) ||
          !Array.isArray(shelves) || shelves.some(shelf => typeof shelf !== "string")) {
        throw new Error(`Backupfilen indeholder en ugyldig reol under "${locationName}".`);
      }
      restoredLocations[locationName].racks[rackName] = [...shelves];
    }
  }

  const prepper = data.prepper;
  if (!Number.isFinite(Number(prepper.adults)) || Number(prepper.adults) < 1 ||
      !Number.isFinite(Number(prepper.children)) || Number(prepper.children) < 0 ||
      !Number.isFinite(Number(prepper.days)) || Number(prepper.days) < 1 || Number(prepper.days) > 14 ||
      !isRecord(prepper.checked) || Object.values(prepper.checked).some(value => typeof value !== "boolean")) {
    throw new Error("Backupfilen indeholder ugyldige beredskabsindstillinger.");
  }
  if (data.theme !== "light" && data.theme !== "dark") {
    throw new Error("Backupfilen indeholder et ugyldigt temavalg.");
  }

  return {
    exportedAt: new Date(backup.exportedAt),
    data: {
      inventory: restoredInventory,
      locations: restoredLocations,
      shopping: restoredShopping,
      prepper: {
        adults: Number(prepper.adults),
        children: Number(prepper.children),
        days: Number(prepper.days),
        checked: { ...prepper.checked }
      },
      theme: data.theme
    }
  };
}

el("exportBackup")?.addEventListener("click", () => {
  const backup = {
    app: "lagerklar",
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    data: {
      inventory,
      locations,
      shopping,
      prepper: prepperState,
      theme: document.body.classList.contains("dark") ? "dark" : "light"
    }
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `forraadskammer-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setDataToolsStatus("Fuld backup downloadet. Opbevar filen sikkert.", "success");
});

el("selectBackupFile")?.addEventListener("click", () => el("backupFileInput").click());
el("backupFileInput")?.addEventListener("change", async event => {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  pendingBackup = null;
  el("backupRestorePreview").hidden = true;
  if (file.size > 10 * 1024 * 1024) {
    setDataToolsStatus("Backupfilen er større end grænsen på 10 MB.", "danger");
    return;
  }

  try {
    pendingBackup = parseBackup(await file.text());
    const date = new Intl.DateTimeFormat("da-DK", { dateStyle: "long", timeStyle: "short" }).format(pendingBackup.exportedAt);
    const householdWarning = window.LagerklarCloud?.getUser?.()
      ? " Gendannelsen erstatter de fælles data for alle medlemmer af husstanden."
      : " Gendannelsen erstatter alle Forrådskammer-data på denne enhed.";
    const countLabel = (count, singular, plural) => `${count} ${count === 1 ? singular : plural}`;
    el("backupPreviewText").textContent =
      `Backup fra ${date}: ${countLabel(pendingBackup.data.inventory.length, "vare", "varer")}, ` +
      `${countLabel(Object.keys(pendingBackup.data.locations).length, "lokation", "lokationer")} og ` +
      `${countLabel(pendingBackup.data.shopping.length, "indkøbspunkt", "indkøbspunkter")}.${householdWarning}`;
    el("backupRestorePreview").hidden = false;
    setDataToolsStatus("Backupfilen er kontrolleret. Gennemgå indholdet før gendannelse.");
  } catch (error) {
    setDataToolsStatus("Kunne ikke læse backupfilen: " + error.message, "danger");
  }
});

el("cancelBackupRestore")?.addEventListener("click", () => {
  pendingBackup = null;
  el("backupRestorePreview").hidden = true;
  setDataToolsStatus("Gendannelse annulleret.");
});

el("confirmBackupRestore")?.addEventListener("click", async () => {
  if (!pendingBackup) return;
  const cloud = window.LagerklarCloud;
  const shared = Boolean(cloud?.getUser?.());
  if (shared && (!cloud.isConnected?.() || !cloud.getLastSyncedAt?.() || cloud.isSyncing?.())) {
    setDataToolsStatus("Vent, til husstandens data er synkroniseret, før du gendanner en backup.", "danger");
    return;
  }
  const confirmation = shared
    ? "Erstat hele husstandens lager med backupfilen? Det påvirker også de andre medlemmer og kan ikke fortrydes."
    : "Erstat alle lokale Forrådskammer-data med backupfilen? Dette kan ikke fortrydes.";
  if (!window.confirm(confirmation)) return;

  const button = el("confirmBackupRestore");
  const previousState = { inventory, locations, shopping, prepperState };
  const previousTheme = document.body.classList.contains("dark") ? "dark" : "light";
  const storageSnapshot = new Map();
  const storageKeys = [KEYS.inventory, KEYS.locations, KEYS.shopping, KEYS.prepper, KEYS.theme];
  if (shared) storageKeys.push(`lagerklar_sync_snapshot_${cloud.getHouseholdId()}`);
  storageKeys.forEach(key => storageSnapshot.set(key, localStorage.getItem(key)));
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key?.startsWith("lagerklar_sync_deletions_")) storageSnapshot.set(key, localStorage.getItem(key));
  }
  const previousDeletionKeys = new Set([...storageSnapshot.keys()].filter(key => key.startsWith("lagerklar_sync_deletions_")));
  button.disabled = true;

  try {
    if (shared) await cloud.prepareHouseholdReplacement();
    const restoredInventoryIds = new Map(
      pendingBackup.data.inventory.map(item => [String(item.id), makeId()])
    );
    inventory = pendingBackup.data.inventory.map(item => ({
      ...item,
      id: restoredInventoryIds.get(String(item.id))
    }));
    locations = pendingBackup.data.locations;
    shopping = pendingBackup.data.shopping.map(item => ({
      ...item,
      id: makeId(),
      sourceItemId: item.sourceItemId == null
        ? null
        : restoredInventoryIds.get(String(item.sourceItemId)) ?? item.sourceItemId
    }));
    prepperState = pendingBackup.data.prepper;
    saveAll();
    saveJson(KEYS.theme, pendingBackup.data.theme);
    document.body.classList.toggle("dark", pendingBackup.data.theme === "dark");
    updateThemeButton();
  } catch (error) {
    clearTimeout(saveAll.cloudTimer);
    inventory = previousState.inventory;
    locations = previousState.locations;
    shopping = previousState.shopping;
    prepperState = previousState.prepperState;
    document.body.classList.toggle("dark", previousTheme === "dark");
    updateThemeButton();
    let rollbackError = null;
    try {
      for (let index = localStorage.length - 1; index >= 0; index -= 1) {
        const key = localStorage.key(index);
        if (key?.startsWith("lagerklar_sync_deletions_") && !previousDeletionKeys.has(key)) {
          localStorage.removeItem(key);
        }
      }
      for (const [key, value] of storageSnapshot) {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      }
    } catch (restoreError) {
      rollbackError = restoreError;
    }
    button.disabled = false;
    const message = rollbackError
      ? `Gendannelsen og tilbagerulningen mislykkedes: ${error.message}; ${rollbackError.message}`
      : `Gendannelsen mislykkedes; dine tidligere data er bevaret. ${error.message}`;
    setDataToolsStatus(message, "danger");
    return;
  }

  pendingBackup = null;
  el("backupRestorePreview").hidden = true;
  button.disabled = false;
  render();
  setDataToolsStatus("Backup gendannet. Data synkroniseres automatisk, når du er online.", "success");
  toast("Backup gendannet");
});

el("deleteDataButton")?.addEventListener("click", async () => {
  const cloud = window.LagerklarCloud;
  const user = cloud?.getUser?.();
  const button = el("deleteDataButton");
  const confirmation = user
    ? "Slet din konto og lokale data? Fælles data bevares for andre medlemmer og slettes kun, hvis du er sidste medlem. Dette kan ikke fortrydes."
    : "Slet alle Forrådskammer-data på denne enhed? Din konto og data i skyen påvirkes ikke.";
  if (!window.confirm(confirmation)) return;

  button.disabled = true;
  if (!user) {
    cloud?.clearLocalData?.();
    button.disabled = false;
    setDataToolsStatus("Lokale Forrådskammer-data er slettet.", "success");
    toast("Lokale data slettet");
    return;
  }

  setDataToolsStatus("Sletter konto og lokale data…");
  const result = await cloud.deleteAccount();
  button.disabled = false;
  if (result.error) {
    setDataToolsStatus("Kontoen kunne ikke slettes: " + result.error.message, "danger");
    return;
  }
  const warning = result.warning ? ` Bemærk: ${result.warning}` : "";
  setDataToolsStatus("Konto og lokale data er slettet." + warning, result.warning ? "danger" : "success");
  toast("Konto slettet");
});

el("cloudSignOut")?.addEventListener("click", async () => {
  await window.LagerklarCloud.signOut();
  updateCloudUi();
  toast("Du er logget ud");
});

el("cloudSyncNow")?.addEventListener("click", async () => {
  await window.LagerklarCloud.syncAll();
  updateCloudUi();
});

el("joinHousehold")?.addEventListener("click", async () => {
  const code = el("cloudInviteCode").value.trim();
  if (!code) return toast("Indtast en invitationkode");
  if (!window.LagerklarCloud.isConnected()) return toast("Log ind før du tilmelder en husstand");
  let result;
  try {
    result = await window.LagerklarCloud.joinHousehold(code);
  } catch (error) {
    return toast("Kunne ikke tilmelde husstand: " + error.message);
  }
  const { error } = result;
  if (error) toast("Kunne ikke tilmelde husstand: " + error.message);
  else {
    el("cloudInviteCode").value = "";
    updateCloudUi();
    toast("Husstand tilmeldt");
  }
});

window.addEventListener("lagerklar:cloud-status", () => updateCloudUi());
window.addEventListener("lagerklar:password-recovery", updateCloudUi);
window.addEventListener("lagerklar:sync-status", event => updateSyncStatus(event.detail));
window.addEventListener("online", () => updateSyncStatus());
window.addEventListener("offline", () => updateSyncStatus());
window.addEventListener("lagerklar:sync-state", event => {
  const overlay = el("syncLoadingOverlay");
  if (!overlay) return;
  const syncState = event.detail?.state;
  if (syncState === "syncing") {
    el("syncLoadingMessage").textContent = event.detail.message;
    overlay.hidden = false;
    document.querySelector(".app-shell")?.setAttribute("aria-busy", "true");
    return;
  }

  overlay.hidden = true;
  document.querySelector(".app-shell")?.setAttribute("aria-busy", "false");
  if (syncState === "failed" && event.detail.message) toast(event.detail.message);
});
window.addEventListener("lagerklar:data-synced", () => {
  inventory = readJson(KEYS.inventory, inventory).map(item => ({ ...item, unit: getUnit(item.unit).value }));
  locations = readJson(KEYS.locations, locations);
  shopping = readJson(KEYS.shopping, shopping).map(item => ({ ...item, unit: getUnit(item.unit).value }));
  prepperState = readJson(KEYS.prepper, prepperState);
  populateLocationControls();
  render();
});

window.addEventListener("lagerklar:data-cleared", () => {
  inventory = [];
  locations = JSON.parse(JSON.stringify(defaults));
  shopping = [];
  prepperState = { adults: 2, children: 0, days: 3, checked: {} };
  document.body.classList.toggle("dark", window.matchMedia("(prefers-color-scheme: dark)").matches);
  updateThemeButton();
  populateLocationControls();
  render();
  updateCloudUi();
});

window.LagerklarCloud.ready.then(() => {
  cloudInitializationComplete = true;
  updateCloudUi();
});
setTimeout(updateCloudUi, 300);

function render() {
  renderDashboard(); renderInventory(); renderExpiry(); renderLocations(); renderInsights(); renderShopping(); renderPrepper();
  updateOnboarding();
}

document.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click", () => switchView(button.dataset.view)));
el("mobileMoreButton")?.addEventListener("click", toggleMobileMoreMenu);
document.addEventListener("click", event => {
  if (!el("mobileMorePanel")?.contains(event.target) && !el("mobileMoreButton")?.contains(event.target)) {
    closeMobileMoreMenu();
  }
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeMobileMoreMenu();
});
document.querySelectorAll("[data-view-jump]").forEach(button => button.addEventListener("click", () => switchView(button.dataset.viewJump)));
[el("headerAdd"), el("sidebarAdd")].forEach(button => button?.addEventListener("click", () => openItemModal()));
el("onboardingAddItem")?.addEventListener("click", () => openItemModal());
el("onboardingCloud")?.addEventListener("click", () => switchView("cloud"));
el("dismissOnboarding")?.addEventListener("click", () => {
  localStorage.setItem(KEYS.onboarding, "true");
  updateOnboarding();
});
el("firstRunDialog")?.addEventListener("cancel", event => event.preventDefault());
el("firstRunAccount")?.addEventListener("click", () => {
  accountPromptPending = true;
  el("firstRunDialog").close();
  switchView("cloud");
  updateCloudUi();
  if (window.matchMedia("(min-width: 561px)").matches) el("cloudEmail").focus();
});
el("firstRunLocal")?.addEventListener("click", chooseLocalMode);
el("continueWithoutAccount")?.addEventListener("click", chooseLocalMode);
document.querySelectorAll("[data-close-modal]").forEach(button => button.addEventListener("click", closeItemModal));
el("headerSearch").addEventListener("click", () => { switchView("inventory"); setTimeout(() => el("inventorySearch").focus(), 100); });
el("inventorySearch").addEventListener("input", renderInventory);
el("categoryFilter").addEventListener("change", renderInventory);
el("locationFilter").addEventListener("change", renderInventory);
el("storageLocation").addEventListener("change", updateRackSelect);
el("rackLocation").addEventListener("change", updateShelfSelect);
el("shelfLocationSelect").addEventListener("change", updateShelfRackSelect);
el("itemUnit").addEventListener("change", updateMinimumUnitLabel);

el("shoppingForm").addEventListener("submit", event => {
  event.preventDefault();
  addShoppingItem(el("shoppingName").value, Number(el("shoppingQuantity").value) || 1);
  el("shoppingName").value = "";
  el("shoppingQuantity").value = 1;
  el("shoppingName").focus();
});

el("shoppingList").addEventListener("click", event => {
  const toggle = event.target.closest("[data-shopping-toggle]");
  if (toggle) {
    const item = shopping.find(entry => entry.id === toggle.dataset.shoppingToggle);
    if (item) {
      item.checked = !item.checked;
      saveAll();
      renderShopping();
    }
  }

  const remove = event.target.closest("[data-shopping-remove]");
  if (remove) {
    shopping = shopping.filter(entry => entry.id !== remove.dataset.shoppingRemove);
    saveAll();
    renderShopping();
    toast("Fjernet fra indkøbslisten");
  }
});

el("lowStockShoppingList").addEventListener("click", event => {
  const button = event.target.closest("[data-shopping-add-source]");
  if (!button) return;
  const item = inventory.find(entry => entry.id === button.dataset.shoppingAddSource);
  if (item) addShoppingItem(item.name, Math.max(1, item.minimum - item.quantity + 1), item.id, item.unit);
});

el("addLowStockShopping").addEventListener("click", () => {
  const lowItems = inventory.filter(item => item.quantity <= item.minimum && item.minimum > 0);
  lowItems.forEach(item => addShoppingItem(item.name, Math.max(1, item.minimum - item.quantity + 1), item.id, item.unit));
  if (!lowItems.length) toast("Ingen varer har lav beholdning");
});

el("clearCheckedShopping").addEventListener("click", () => {
  const checkedCount = shopping.filter(item => item.checked).length;
  if (!checkedCount) return toast("Der er ingen færdige varer");
  shopping = shopping.filter(item => !item.checked);
  saveAll();
  renderShopping();
  toast("Færdige varer fjernet");
});

el("inventoryList").addEventListener("click", event => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const id = button.dataset.id;
  if (button.dataset.action === "plus") changeQuantity(id, 1);
  if (button.dataset.action === "minus") changeQuantity(id, -1);
  if (button.dataset.action === "edit") openItemModal(inventory.find(item => item.id === id));
});

el("attentionList").addEventListener("click", event => {
  const editButton = event.target.closest("[data-attention-edit]");
  if (editButton) {
    const item = inventory.find(entry => entry.id === editButton.dataset.attentionEdit);
    if (item) openItemModal(item);
    return;
  }

  const shoppingButton = event.target.closest("[data-attention-shopping]");
  if (!shoppingButton) return;
  const item = inventory.find(entry => entry.id === shoppingButton.dataset.attentionShopping);
  if (item) addShoppingItem(item.name, Math.max(1, item.minimum - item.quantity + 1), item.id, item.unit);
});

el("addLocation").addEventListener("click", () => {
  const name = el("newLocationName").value.trim();
  if (!name) return;
  if (locations[name]) return toast("Lokationen findes allerede");
  locations[name] = { racks: { Standard: ["Plads 1"] } };
  el("newLocationName").value = "";
  saveAll();
  renderLocations();
  populateLocationControls();
  render();
  toast("Lokation tilføjet");
});

el("addRack").addEventListener("click", () => {
  const storage = el("rackLocationSelect").value;
  const name = el("newRackName").value.trim();
  if (!storage || !name) return;
  if (locations[storage].racks[name]) return toast("Reolen findes allerede");
  locations[storage].racks[name] = ["Plads 1"];
  el("newRackName").value = "";
  saveAll();
  renderLocations();
  populateLocationControls();
  toast("Reol tilføjet");
});

el("addShelf").addEventListener("click", () => {
  const storage = el("shelfLocationSelect").value;
  const rack = el("shelfRackSelect").value;
  const name = el("newShelfName").value.trim();
  if (!storage || !rack || !name) return;
  if (locations[storage].racks[rack].includes(name)) return toast("Hylden findes allerede");
  locations[storage].racks[rack].push(name);
  el("newShelfName").value = "";
  saveAll();
  renderLocations();
  populateLocationControls();
  toast("Hylde tilføjet");
});

el("locationOverview").addEventListener("click", event => {
  const button = event.target.closest("[data-location-delete]");
  if (button) {
    const name = button.dataset.locationDelete;
    if (!confirm(`Slet lokationen "${name}"?`)) return;
    delete locations[name];
    clearInventoryLocation(name, true);
    saveAll();
    populateLocationControls();
    render();
    toast("Lokation slettet");
    return;
  }

  const rackButton = event.target.closest("[data-rack-delete]");
  if (rackButton) {
    const { location, rack } = rackButton.dataset;
    if (!confirm(`Slet reolen "${rack}" fra "${location}"?`)) return;
    if (!locations[location]?.racks?.[rack]) return;
    delete locations[location].racks[rack];
    clearInventoryLocation(`${location} > ${rack}`, true);
    saveAll();
    populateLocationControls();
    render();
    toast("Reol slettet");
    return;
  }

  const shelfButton = event.target.closest("[data-shelf-delete]");
  if (!shelfButton) return;
  const { location, rack } = shelfButton.dataset;
  const shelf = shelfButton.dataset.shelfDelete;
  if (!confirm(`Slet hylden "${shelf}" fra "${rack}"?`)) return;
  const shelves = locations[location]?.racks?.[rack];
  if (!Array.isArray(shelves) || !shelves.includes(shelf)) return;
  locations[location].racks[rack] = shelves.filter(name => name !== shelf);
  clearInventoryLocation(`${location} > ${rack} > ${shelf}`);
  saveAll();
  populateLocationControls();
  render();
  toast("Hylde slettet");
});

el("calculatePrep").addEventListener("click", calculatePrep);

el("exportButton").addEventListener("click", () => {
  const header = ["Navn","Antal","Enhed","Pris pr. enhed","Kategori","Udløbsdato","Lokation","Minimum","Noter"];
  const rows = inventory.map(item => [item.name,item.quantity,item.unit,item.price,item.category,item.expiry,item.location,item.minimum,item.notes]);
  const csv = [header, ...rows].map(row => row.map(value => `"${String(value ?? "").replaceAll('"','""')}"`).join(";")).join("\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "lagerklar-export.csv";
  link.click();
  URL.revokeObjectURL(url);
  toast("CSV-fil eksporteret");
});

const savedTheme = readJson(KEYS.theme, null);
if (savedTheme === "dark" || (!savedTheme && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
  document.body.classList.add("dark");
}

function updateThemeButton() {
  const dark = document.body.classList.contains("dark");
  el("themeLabel").textContent = dark ? "Lyst tema" : "Mørkt tema";
  el("themeIcon").innerHTML = dark
    ? '<svg class="ui-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>'
    : '<svg class="ui-icon" viewBox="0 0 24 24"><path d="M20.5 15.2A8.5 8.5 0 0 1 8.8 3.5 8.5 8.5 0 1 0 20.5 15.2Z"/></svg>';
}

el("themeToggle").addEventListener("click", () => {
  document.body.classList.toggle("dark");
  saveJson(KEYS.theme, document.body.classList.contains("dark") ? "dark" : "light");
  updateThemeButton();
});
updateThemeButton();

populateLocationControls();
renderLocationsFilters();
calculatePrep();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(console.error));
}

const PREPPER_CHECKLIST = [
  { id: "water", title: "Vand", detail: "Drikkevand og vand til basale fornødenheder" },
  { id: "food", title: "Mad", detail: "Holdbar mad uden eller med få fødevarebehandlinger" },
  { id: "cooking", title: "Madlavning", detail: "Sikker alternativ varme eller komfurunderstøttelse" },
  { id: "medicine", title: "Medicin", detail: "Nødvendig medicin og ordentlig doseringsoversigt" },
  { id: "firstaid", title: "Førstehjælp", detail: "Komplet førstehjælpssæt og forbindinger" },
  { id: "light", title: "Lys", detail: "Lommelygte eller lampe med ekstra batterier" },
  { id: "radio", title: "Radio", detail: "Bærbar radio, også med batteri eller hånddrev" },
  { id: "power", title: "Strøm", detail: "Powerbank, oplader og reservebatterier" },
  { id: "warmth", title: "Varme", detail: "Varme tøj, tæpper og alternativ varmekilde" },
  { id: "hygiene", title: "Hygiejne", detail: "Vand, sæbe, toiletartikler og affaldshåndtering" },
  { id: "cash", title: "Kontanter", detail: "Små sedler og mønter, hvis kort ikke virker" },
  { id: "documents", title: "Dokumenter", detail: "Vigtige kopier, adresser og kontaktoplysninger" }
];

function renderPrepper() {
  const adultsInput = el("prepperAdults");
  const childrenInput = el("prepperChildren");
  const daysInput = el("prepperDays");
  if (!adultsInput || !childrenInput || !daysInput) return;

  adultsInput.value = prepperState.adults;
  childrenInput.value = prepperState.children;
  daysInput.value = prepperState.days;

  const people = prepperState.adults + prepperState.children;
  const days = prepperState.days;
  const waterNeed = people * days * 3;

  const waterStock = inventory
    .filter(item => (item.category === "Vand" || item.category === "Drikkevarer") && ["l", "ml"].includes(item.unit))
    .reduce((sum, item) => sum + item.quantity * (item.unit === "ml" ? 0.001 : 1), 0);

  const foodStock = inventory
    .filter(item => ["Tørvarer", "Konserves", "Frost", "Køl", "Drikkevarer"].includes(item.category))
    .filter(item => !["kg", "g", "l", "ml"].includes(item.unit))
    .reduce((sum, item) => sum + item.quantity, 0);
  const mealNeed = people * days * 3;
  const foodDays = people ? Math.floor(foodStock / (people * 3)) : 0;

  el("prepperWaterNeed").textContent = `${waterNeed} liter`;
  el("prepperWaterStock").textContent = `${formatQuantity(waterStock, "l")} på lager (liter/ml)`;
  el("prepperFoodCoverage").textContent = `${foodDays} dage`;
  el("prepperFoodNeed").textContent = `${mealNeed} måltidsenheder efter 3 måltider pr. person`;

  const checkedCount = PREPPER_CHECKLIST.filter(item => prepperState.checked[item.id]).length;
  el("prepperChecklistScore").textContent = `${checkedCount}/${PREPPER_CHECKLIST.length}`;

  const waterScore = Math.min(1, waterStock / waterNeed);
  const foodScore = Math.min(1, foodStock / mealNeed);
  const checklistScore = checkedCount / PREPPER_CHECKLIST.length;
  const overall = Math.round(((waterScore + foodScore + checklistScore) / 3) * 100);
  el("prepperOverallScore").textContent = `${overall}%`;
  el("prepperProgressBar").style.width = `${overall}%`;

  el("prepperChecklist").innerHTML = PREPPER_CHECKLIST.map(item => {
    const checked = Boolean(prepperState.checked[item.id]);
    return `
      <button class="prepper-check-row ${checked ? "checked" : ""}" type="button" data-prepper-check="${item.id}" aria-pressed="${checked}">
        <span class="prepper-check">${checked ? "✓" : ""}</span>
        <span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.detail)}</small></span>
      </button>`;
  }).join("");
}

function updatePrepperPlan() {
  prepperState.adults = Math.max(1, Number(el("prepperAdults").value) || 1);
  prepperState.children = Math.max(0, Number(el("prepperChildren").value) || 0);
  prepperState.days = Math.max(1, Math.min(14, Number(el("prepperDays").value) || 3));
  el("prepperDays").value = prepperState.days;
  saveAll();
  renderPrepper();
  toast("Beredskabsplan opdateret");
}

el("calculatePrepperPlan")?.addEventListener("click", updatePrepperPlan);

el("prepperChecklist")?.addEventListener("click", event => {
  const button = event.target.closest("[data-prepper-check]");
  if (!button) return;
  const id = button.dataset.prepperCheck;
  prepperState.checked[id] = !prepperState.checked[id];
  saveAll();
  renderPrepper();
  toast(prepperState.checked[id] ? "Forsyning markeret som klar" : "Markering fjernet");
});

render();
