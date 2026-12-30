document.getElementById("catalogButton").onclick = async () => {
    const { language, file } = state;
    if (state.dirty || !file) return;
    const dialog = document.getElementById("catalogDialog");
    const list = document.getElementById("catalogItems");
    const search = document.getElementById("catalogSearch");
    const value = document.getElementById("catalogValue");
    const overrides = document.getElementById("catalogOverrides");
    const message = document.getElementById("catalogMessage");
    const apply = document.getElementById("catalogApply");
    const close = document.getElementById("catalogClose");
    let active, version, entries, saving = false;
    const request = change => api(change ? "/api/catalog/save" : "/api/catalog", {
        method: "POST", body: JSON.stringify({ file, change }),
    });
    const name = entry => entry.key + "[" + entry.record + "]." + entry.field;
    const title = entry => String(entry.title || entry.record).replace(/<[^>]*>/g, "");
    const original = () => active?.value ?? "";
    function discard() {
        return !active || value.value === original() || askEditor("Discard this default?", "The unsaved catalog value will be lost.", "Discard");
    }
    function impact() {
        const joining = Object.keys(active.overrides).filter(lang => active.overrides[lang] === value.value);
        document.getElementById("catalogImpact").textContent =
            "Uses default: " + (active.inherited.join(", ") || "none · choose a local value below to start sharing") +
            (joining.length ? " · Matching overrides will inherit: " + joining.join(", ") : "");
        apply.disabled = saving || value.value === active.value || !value.value.trim() ||
            (!active.inherited.length && !joining.length);
    }
    async function select(entry) {
        if (active && !await discard()) return;
        active = entry;
        document.getElementById("catalogHeading").textContent = title(entry);
        document.getElementById("catalogPath").textContent = name(entry);
        value.value = original();
        message.textContent = "";
        overrides.replaceChildren();
        for (const [locale, text] of Object.entries(entry.overrides)) {
            const button = document.createElement("button");
            button.textContent = locale.toUpperCase() + " · " + (text || "(empty)");
            button.title = "Use this local value as the new default";
            button.onclick = () => { value.value = text; impact(); };
            overrides.appendChild(button);
        }
        if (overrides.childElementCount) {
            const label = document.createElement("strong");
            label.textContent = "Local overrides · select to use as default";
            overrides.prepend(label);
        }
        for (const button of list.children) button.classList.toggle("active", button.dataset.name === name(entry));
        impact();
    }
    function filter() {
        list.replaceChildren();
        const query = search.value.trim().toLowerCase();
        for (const entry of entries) {
            if (![name(entry), entry.title, entry.value, ...Object.values(entry.overrides)].join(" ").toLowerCase().includes(query)) continue;
            const button = document.createElement("button");
            button.textContent = title(entry) + " · " + entry.field;
            button.dataset.name = name(entry);
            button.title = name(entry);
            button.classList.toggle("active", entry === active);
            button.onclick = () => select(entry);
            list.appendChild(button);
        }
        if (!list.childElementCount) list.textContent = "No matching fields";
    }
    try {
        ({ version, entries } = await request());
        if (state.file !== file || state.language !== language || state.dirty) return;
        if (!entries.length) return setStatus("Add a record before editing shared defaults.");
        document.getElementById("catalogTitle").textContent = "Shared catalog · " + sections[file];
        search.value = "";
        search.oninput = filter;
        value.oninput = impact;
        close.onclick = async () => { if (await discard()) dialog.close(); };
        dialog.oncancel = event => {
            event.preventDefault();
            if (!saving) close.click();
        };
        filter();
        select(entries[0]);
        dialog.showModal();
    } catch (error) {
        setStatus(error.message, "error");
        return;
    }
    apply.onclick = async () => {
        const { key, record, field } = active;
        saving = true;
        close.disabled = true;
        dialog.querySelector(".catalog-layout").inert = true;
        try {
            const result = await request({ version, key, record, field, value: value.value });
            state.searchCache = {};
            dialog.close();
            await loadFile(language, file);
            setStatus("Default saved for " + name(active) + ". Updated languages: " + (result.updated.join(", ") || "none") + ".", "ok");
        } catch (error) {
            message.textContent = error.message;
        } finally {
            saving = false;
            close.disabled = false;
            dialog.querySelector(".catalog-layout").inert = false;
        }
    };
};
