// ======================================
// Forrådskammer v0.1
// ======================================

const STORAGE_KEYS = {
    inventory: "lagerklar_inventory",
    locations: "lagerklar_locations",
    theme: "lagerklar_theme"
};

function readJson(key, fallback) {
    try {
        const saved = localStorage.getItem(key);
        return saved ? JSON.parse(saved) : fallback;
    } catch (error) {
        console.warn(`Kunne ikke læse ${key}:`, error);
        return fallback;
    }
}

const DEFAULT_LOCATIONS = {
    "Kælder": { racks: { "Reol A": ["Hylde 1", "Hylde 2"] } },
    "Køkken": { racks: { "Skab 1": ["Hylde 1"] } },
    "Fryser": { racks: { "Fryser": ["Øverste", "Nederste"] } },
    "Køleskab": { racks: { "Køleskab": ["Hylde 1"] } }
};

let savedLocations = readJson(STORAGE_KEYS.locations, null);
let locations;

if (Array.isArray(savedLocations)) {
    locations = {};
    savedLocations.forEach(name => {
        locations[name] = { racks: { Standard: ["Plads 1"] } };
    });
} else if (savedLocations && typeof savedLocations === "object") {
    locations = savedLocations;
} else {
    locations = JSON.parse(JSON.stringify(DEFAULT_LOCATIONS));
}

Object.keys(locations).forEach(storageName => {
    if (!locations[storageName]?.racks || typeof locations[storageName].racks !== "object") {
        locations[storageName] = { racks: { Standard: ["Plads 1"] } };
    }
});

const savedInventory = readJson(STORAGE_KEYS.inventory, []);
let inventory = Array.isArray(savedInventory)
    ? savedInventory.filter(item => item && typeof item === "object")
    : [];

const form = document.getElementById("itemForm");
const inventoryList = document.getElementById("inventoryList");
const searchInput = document.getElementById("searchInput");
const themeToggle = document.getElementById("themeToggle");

function escapeHtml(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

function formatCurrency(value) {
    return new Intl.NumberFormat("da-DK", {
        style: "currency",
        currency: "DKK",
        maximumFractionDigits: 2
    }).format(value);
}

// ======================================
// TABS
// ======================================

document
    .querySelectorAll(".tab")
    .forEach(button => {

        button.addEventListener("click", () => {

            document
                .querySelectorAll(".tab")
                .forEach(tab =>
                    tab.classList.remove("active")
                );

            button.classList.add("active");

            document
                .querySelectorAll(".tab-content")
                .forEach(section =>
                    section.classList.remove("active")
                );

            document
                .getElementById(
                    button.dataset.tab
                )
                .classList.add("active");

        });

    });

// ======================================
// TEMA
// ======================================

const savedTheme =
    localStorage.getItem("lagerklar_theme");

if (savedTheme === "light") {

    document.body.classList.add("light");

    themeToggle.textContent = "☀️";

}

themeToggle.addEventListener("click", () => {

    document.body.classList.toggle("light");

    const isLight =
        document.body.classList.contains("light");

    localStorage.setItem(
        "lagerklar_theme",
        isLight
            ? "light"
            : "dark"
    );

    themeToggle.textContent =
        isLight
            ? "☀️"
            : "🌙";

});

// ======================================
// GEM DATA
// ======================================

function saveInventory() {

    localStorage.setItem(
        "lagerklar_inventory",
        JSON.stringify(inventory)
    );

}

function saveLocations() {

    localStorage.setItem(
        "lagerklar_locations",
        JSON.stringify(locations)
    );

}

// ======================================
// TILFØJ VARE
// ======================================

form.addEventListener("submit", event => {
    event.preventDefault();

    const name = document.getElementById("itemName").value.trim();
    const quantity = Number(document.getElementById("itemQuantity").value);

    if (!name) {
        alert("Indtast et produktnavn.");
        return;
    }

    if (!Number.isFinite(quantity) || quantity < 1) {
        alert("Antal skal være mindst 1.");
        return;
    }

    const storage = document.getElementById("storageLocation").value;
    const rack = document.getElementById("rackLocation").value;
    const shelf = document.getElementById("shelfLocation").value;

    const item = {
        id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
        name,
        quantity,
        price: Number(document.getElementById("itemPrice").value) || 0,
        expiry: document.getElementById("itemExpiry").value,
        category: document.getElementById("itemCategory").value,
        location: [storage, rack, shelf].filter(Boolean).join(" > ")
    };

    inventory.push(item);
    saveInventory();
    form.reset();
    render();
});

// ======================================
// SLET VARE
// ======================================

function deleteItem(id) {
    if (!confirm("Slet denne vare?")) return;

    inventory = inventory.filter(item => String(item.id) !== String(id));
    saveInventory();
    render();
}

function editItem(id) {
    const item = inventory.find(entry => String(entry.id) === String(id));
    if (!item) return;

    const newName = prompt("Produktnavn", item.name);
    if (newName === null) return;

    const trimmedName = newName.trim();
    if (!trimmedName) {
        alert("Produktnavnet må ikke være tomt.");
        return;
    }

    const newQuantity = prompt("Antal", item.quantity);
    if (newQuantity === null) return;

    const newPrice = prompt("Pris", item.price);
    if (newPrice === null) return;

    const quantity = Number(newQuantity);
    const price = Number(newPrice);

    if (!Number.isFinite(quantity) || quantity < 1) {
        alert("Antal skal være mindst 1.");
        return;
    }

    if (!Number.isFinite(price) || price < 0) {
        alert("Prisen må ikke være negativ.");
        return;
    }

    item.name = trimmedName;
    item.quantity = quantity;
    item.price = price;

    saveInventory();
    render();
}

function changeQuantity(id, amount) {
    const item = inventory.find(entry => String(entry.id) === String(id));
    if (!item) return;

    item.quantity = Number(item.quantity) + Number(amount);

    if (item.quantity <= 0) {
        inventory = inventory.filter(entry => String(entry.id) !== String(id));
    }

    saveInventory();
    render();
}

// ======================================
// LAGERLISTE
// ======================================

function renderInventory(
    items = inventory
) {

    inventoryList.innerHTML = "";

    if (!items.length) {

        inventoryList.innerHTML = `
            <div class="empty-state">
                Ingen varer registreret endnu.
            </div>
        `;

        return;
    }

    items.forEach(item => {
        const id = escapeHtml(item.id);
        inventoryList.innerHTML += `
            <article class="inventory-item">
                <div class="item-info">
                    <h3>${escapeHtml(item.name)}</h3>
                    <div class="item-meta">
                        Antal: ${escapeHtml(item.quantity)}
                        • ${escapeHtml(item.location || "Ingen lokation")}
                        • ${escapeHtml(item.category)}
                        ${item.expiry ? `• Udløb: ${escapeHtml(item.expiry)}` : ""}
                    </div>
                </div>
                <div class="item-actions">
                    <button class="action-btn edit-btn" type="button" onclick="editItem('${id}')">Rediger</button>
                    <button class="action-btn add-btn" type="button" onclick="changeQuantity('${id}', 1)">+1</button>
                    <button class="action-btn minus-btn" type="button" onclick="changeQuantity('${id}', -1)">-1</button>
                    <button class="action-btn delete-btn" type="button" onclick="deleteItem('${id}')">Slet</button>
                </div>
            </article>
        `;

    });

}

// ======================================
// DASHBOARD
// ======================================

function updateDashboard() {

    document.getElementById(
        "dashboardItems"
    ).textContent = inventory.length;

    const totalValue =
        inventory.reduce(
            (
                total,
                item
            ) =>
                total +
                (
                    item.price *
                    item.quantity
                ),
            0
        );

    document.getElementById("dashboardValue").textContent = formatCurrency(totalValue);

    const expiring =
        getExpiringItems();

    document.getElementById(
        "dashboardExpiring"
    ).textContent =
        expiring.length;

    const dashboardLocations =
        document.getElementById("dashboardLocations");

    if (dashboardLocations) {
        dashboardLocations.textContent = Object.keys(locations).length;
    }
}

// ======================================
// DAGE TIL UDLØB
// ======================================

function daysToExpiry(date) {
    if (!date) return 9999;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [year, month, day] = date.split("-").map(Number);
    const expiry = new Date(year, month - 1, day);

    return Math.round((expiry - today) / (1000 * 60 * 60 * 24));
}

// ======================================
// UDLØBER SNART
// ======================================

function getExpiringItems() {

    return inventory.filter(
        item =>
            item.expiry &&
            daysToExpiry(
                item.expiry
            ) <= 30
    );

}

// ======================================
// FEFO LISTE
// ======================================

function renderFEFO() {

    const container =
        document.getElementById(
            "fefoList"
        );

    if (!container) return;

    const sorted = [...inventory]
        .filter(item => item.expiry)
        .sort((a, b) =>
            new Date(a.expiry) -
            new Date(b.expiry)
        );

    if (!sorted.length) {

        container.innerHTML = `
            <div class="empty-state">
                Ingen varer med udløbsdato.
            </div>
        `;

        return;
    }

    container.innerHTML = "";

    sorted.forEach(item => {

        const days =
            daysToExpiry(
                item.expiry
            );

        let className =
            "expiring-good";

        if (days <= 14) {
            className =
                "expiring-danger";
        }
        else if (days <= 60) {
            className =
                "expiring-warning";
        }

        container.innerHTML += `

        <div class="fefo-item ${className}">

            <div>

                <div class="fefo-name">
                    ${escapeHtml(item.name)}
                </div>

                <div class="item-meta">
                    ${item.location}
                </div>

            </div>

            <div class="fefo-days">

                ${days < 0
                    ? "Udløbet"
                    : `${days} dage`
                }

            </div>

        </div>

        `;

    });

}

// ======================================
// STATISTIK
// ======================================

function renderStatistics() {

    const container =
        document.getElementById(
            "statsContent"
        );

    if (!container) return;

    const totalItems =
        inventory.reduce(
            (
                total,
                item
            ) =>
                total +
                item.quantity,
            0
        );

    const totalValue =
        inventory.reduce(
            (
                total,
                item
            ) =>
                total +
                (
                    item.quantity *
                    item.price
                ),
            0
        );

    const categories = {};

    inventory.forEach(item => {

        categories[
            item.category
        ] =
            (
                categories[
                    item.category
                ] || 0
            ) +
            item.quantity;

    });

    let categoryHtml =
        "";

    Object.entries(categories)
        .forEach(([name, amount]) => {

            categoryHtml += `
                <div class="quick-row">
                    <span>${escapeHtml(name)}</span>
                    <span>${amount}</span>
                </div>
            `;

        });

    container.innerHTML = `

        <div class="stats-grid">

            <div class="stat-card">

                <h3>
                    Samlet antal varer
                </h3>

                <div class="stat-value">
                    ${totalItems}
                </div>

            </div>

            <div class="stat-card">

                <h3>
                    Lagerværdi
                </h3>

                <div class="stat-value">
                    ${formatCurrency(totalValue)} kr.
                </div>

            </div>

        </div>

        <br>

        <h3>
            Kategorier
        </h3>

        ${categoryHtml}

    `;

}

// ======================================
// PREPPER BEREGNER
// ======================================

const prepperButton =
    document.getElementById(
        "calculatePrepper"
    );

if (prepperButton) {

    prepperButton.addEventListener(
        "click",
        calculatePrepper
    );

}

function calculatePrepper() {

    const people =
        Number(
            document.getElementById(
                "prepperPeople"
            ).value
        );

    const wantedDays =
        Number(
            document.getElementById(
                "prepperDays"
            ).value
        );

    const result =
        document.getElementById(
            "prepperResults"
        );

    const totalFoodUnits =
        inventory.reduce(
            (
                total,
                item
            ) =>
                total +
                item.quantity,
            0
        );

    const estimatedDays =
        Math.floor(
            totalFoodUnits /
            (
                people * 3
            )
        );

    const waterNeeded =
        people *
        wantedDays *
        3;

    let status =
        "status-danger";

    if (
        estimatedDays >=
        wantedDays
    ) {
        status =
            "status-good";
    }
    else if (
        estimatedDays >=
        wantedDays * 0.6
    ) {
        status =
            "status-warning";
    }

    result.innerHTML = `

        <div class="prepper-result">

            <div class="prepper-card">

                <h3>
                    Estimeret beredskab
                </h3>

                <p class="${status}">
                    ${estimatedDays}
                    dage
                </p>

            </div>

            <div class="prepper-card">

                <h3>
                    Vandbehov
                </h3>

                <p>
                    ${waterNeeded}
                    liter
                </p>

            </div>

            <div class="prepper-card">

                <h3>
                    Mål
                </h3>

                <p>
                    ${wantedDays}
                    dage
                </p>

            </div>

        </div>

    `;

}

// ======================================
// SØGNING
// ======================================

if (searchInput) {

    searchInput.addEventListener(
        "input",
        event => {

            const search =
                event.target.value
                .toLowerCase();

            const filtered =
                inventory.filter(
                    item =>
                        item.name
                        .toLowerCase()
                        .includes(search)
                );

            renderInventory(
                filtered
            );

        }
    );

}

// ======================================
// QUICK OVERVIEW
// ======================================

function renderQuickOverview() {

    const container =
        document.getElementById(
            "quickOverview"
        );

    if (!container) return;

    const expiring =
        getExpiringItems()
        .slice(0, 5);

    if (!expiring.length) {

        container.innerHTML = `
            <div class="empty-state">
                Ingen varer udløber snart.
            </div>
        `;

        return;
    }

    container.innerHTML = "";

    expiring.forEach(item => {

        container.innerHTML += `

        <div class="quick-row">

            <span>
                ${escapeHtml(item.name)}
            </span>

            <span>
                ${daysToExpiry(
                    item.expiry
                )}
                dage
            </span>

        </div>

        `;

    });

}

// ======================================
// RENDER OG LOKATIONER
// ======================================

function render() {
    renderLocations();
    renderInventory();
    updateDashboard();
    renderFEFO();
    renderStatistics();
    renderQuickOverview();
}

function populateSelect(select, values, selectedValue) {
    if (!select) return;
    select.innerHTML = "";

    values.forEach(value => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = value;
        select.appendChild(option);
    });

    if (selectedValue && values.includes(selectedValue)) {
        select.value = selectedValue;
    }
}

function updateRackOptions() {
    const storageSelect = document.getElementById("storageLocation");
    const rackSelect = document.getElementById("rackLocation");
    if (!storageSelect || !rackSelect) return;

    const storage = storageSelect.value;
    const racks = locations[storage]?.racks;
    populateSelect(rackSelect, racks ? Object.keys(racks) : []);
    updateShelfOptions();
}

function updateShelfOptions() {
    const storageSelect = document.getElementById("storageLocation");
    const rackSelect = document.getElementById("rackLocation");
    const shelfSelect = document.getElementById("shelfLocation");
    if (!storageSelect || !rackSelect || !shelfSelect) return;

    const storage = storageSelect.value;
    const rack = rackSelect.value;
    const shelves = locations[storage]?.racks?.[rack] || [];
    populateSelect(shelfSelect, shelves);
}

function renderLocations() {
    const storageNames = Object.keys(locations);

    const storageSelect = document.getElementById("storageLocation");
    const selectedStorage = storageSelect?.value;
    if (storageSelect) populateSelect(storageSelect, storageNames, selectedStorage);

    updateRackOptions();

    const rackStorageSelect = document.getElementById("rackStorageLocation");
    const shelfStorageSelect = document.getElementById("shelfStorageLocation");
    populateSelect(rackStorageSelect, storageNames, rackStorageSelect?.value);
    populateSelect(shelfStorageSelect, storageNames, shelfStorageSelect?.value);

    updateManagementRackOptions();
    renderLocationList();
}

function updateManagementRackOptions() {
    const storageSelect = document.getElementById("shelfStorageLocation");
    const rackSelect = document.getElementById("shelfRackLocation");
    if (!storageSelect || !rackSelect) return;

    const storage = storageSelect.value;
    const racks = locations[storage]?.racks ? Object.keys(locations[storage].racks) : [];
    populateSelect(rackSelect, racks, rackSelect.value);
}

function renderLocationList() {
    const container = document.getElementById("locationList");
    if (!container) return;

    if (!Object.keys(locations).length) {
        container.innerHTML = `<div class="empty-state">Ingen lokationer registreret endnu.</div>`;
        return;
    }

    container.innerHTML = "";

    Object.keys(locations).forEach(storageName => {
        const group = document.createElement("div");
        group.className = "location-group";

        let racksHtml = "";
        Object.keys(locations[storageName].racks).forEach(rackName => {
            const shelves = locations[storageName].racks[rackName] || [];
            racksHtml += `
                <div class="location-rack">
                    <div class="location-rack-header">
                        <strong>${escapeHtml(rackName)}</strong>
                        <button type="button" class="location-mini-btn" onclick="deleteRack('${storageName.replace(/'/g, "\\'")}', '${rackName.replace(/'/g, "\\'")}')">Slet reol/skab</button>
                    </div>
                    <div class="location-shelves">
                        ${shelves.map(shelfName => `
                            <span class="location-shelf">
                                ${escapeHtml(shelfName)}
                                <button type="button" class="location-mini-btn" onclick="deleteShelf('${storageName.replace(/'/g, "\\'")}', '${rackName.replace(/'/g, "\\'")}', '${shelfName.replace(/'/g, "\\'")}')">×</button>
                            </span>
                        `).join("")}
                    </div>
                </div>
            `;
        });

        group.innerHTML = `
            <div class="location-group-header">
                <h3>${escapeHtml(storageName)}</h3>
                <button type="button" class="action-btn delete-btn" onclick="deleteLocation('${storageName.replace(/'/g, "\\'")}')">Slet lokation</button>
            </div>
            <div class="location-racks">${racksHtml}</div>
        `;
        container.appendChild(group);
    });
}

function deleteLocation(locationName) {
    if (!confirm(`Slet lokationen "${locationName}"?`)) return;

    delete locations[locationName];

    inventory.forEach(item => {
        if (item.location?.startsWith(`${locationName} > `)) {
            item.location = "";
        }
    });

    saveLocations();
    saveInventory();
    render();
}

function deleteRack(locationName, rackName) {
    if (!confirm(`Slet "${rackName}" fra "${locationName}"?`)) return;

    delete locations[locationName].racks[rackName];

    if (!Object.keys(locations[locationName].racks).length) {
        locations[locationName].racks["Standard"] = ["Plads 1"];
    }

    saveLocations();
    render();
}

function deleteShelf(locationName, rackName, shelfName) {
    locations[locationName].racks[rackName] =
        locations[locationName].racks[rackName].filter(name => name !== shelfName);

    if (!locations[locationName].racks[rackName].length) {
        locations[locationName].racks[rackName] = ["Plads 1"];
    }

    saveLocations();
    render();
}

const addStorageBtn = document.getElementById("addStorageLocation");
const newStorageInput = document.getElementById("newStorageLocation");

if (addStorageBtn && newStorageInput) {
    addStorageBtn.addEventListener("click", () => {
        const name = newStorageInput.value.trim();
        if (!name) return;

        if (locations[name]) {
            alert("Lokationen findes allerede.");
            return;
        }

        locations[name] = {
            racks: { "Standard": ["Plads 1"] }
        };
        newStorageInput.value = "";
        saveLocations();
        render();
    });
}

const addRackBtn = document.getElementById("addRackLocation");
const rackStorageSelect = document.getElementById("rackStorageLocation");
const newRackInput = document.getElementById("newRackLocation");

if (addRackBtn && rackStorageSelect && newRackInput) {
    addRackBtn.addEventListener("click", () => {
        const storageName = rackStorageSelect.value;
        const rackName = newRackInput.value.trim();
        if (!storageName || !rackName) return;

        if (locations[storageName].racks[rackName]) {
            alert("Reolen/skabet findes allerede på denne lokation.");
            return;
        }

        locations[storageName].racks[rackName] = ["Plads 1"];
        newRackInput.value = "";
        saveLocations();
        render();
    });
}

const addShelfBtn = document.getElementById("addShelfLocation");
const shelfStorageSelect = document.getElementById("shelfStorageLocation");
const shelfRackSelect = document.getElementById("shelfRackLocation");
const newShelfInput = document.getElementById("newShelfLocation");

if (addShelfBtn && shelfStorageSelect && shelfRackSelect && newShelfInput) {
    addShelfBtn.addEventListener("click", () => {
        const storageName = shelfStorageSelect.value;
        const rackName = shelfRackSelect.value;
        const shelfName = newShelfInput.value.trim();
        if (!storageName || !rackName || !shelfName) return;

        const shelves = locations[storageName].racks[rackName];
        if (shelves.includes(shelfName)) {
            alert("Hylden/pladsen findes allerede.");
            return;
        }

        shelves.push(shelfName);
        newShelfInput.value = "";
        saveLocations();
        render();
    });
}

if (shelfStorageSelect) {
    shelfStorageSelect.addEventListener("change", updateManagementRackOptions);
}

if (document.getElementById("storageLocation")) {
    document.getElementById("storageLocation").addEventListener("change", updateRackOptions);
}
if (document.getElementById("rackLocation")) {
    document.getElementById("rackLocation").addEventListener("change", updateShelfOptions);
}

render();

// ======================================
// SERVICE WORKER
// ======================================

if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("./service-worker.js").catch(console.error);
    });
}
