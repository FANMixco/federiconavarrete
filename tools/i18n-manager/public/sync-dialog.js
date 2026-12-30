async function syncMissingStructure() {
    const { language, file, original } = state;
    if (!file || state.dirty) return setStatus("Save your changes before comparing languages.", "error");
    const dialog = document.getElementById("syncDialog");
    const panel = document.getElementById("syncPlans");
    const filter = document.getElementById("syncFilter");
    const count = document.getElementById("syncCount");
    const cancel = document.getElementById("syncCancel");
    const back = document.getElementById("syncBack");
    const next = document.getElementById("syncNext");
    const note = document.getElementById("syncNote");
    const request = (action, selections) => api("/api/sync/" + action, {
        method: "POST", body: JSON.stringify({ language, file, original, selections }),
    });
    const rows = [];
    let reviewing = false, saving = false;
    function element(tag, text, className) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }
    function format(value) {
        if (value === undefined) return "—";
        return typeof value === "string" && value.trim() ? value : JSON.stringify(value, null, 2);
    }
    function update() {
        const selected = rows.filter(row => row.box.checked);
        const deletes = selected.filter(row => row.change.kind.startsWith("Delete")).length;
        count.textContent = selected.length + " selected · " + deletes + " to delete";
        next.disabled = !selected.length;
    }
    function render() {
        note.textContent = reviewing
            ? "Only the changes below will be written. Review all replacements and deletions before applying."
            : "Copies source values, including text. Keep local translations by leaving them unchecked. Records match by ID.";
        filter.hidden = reviewing;
        back.hidden = !reviewing;
        next.textContent = reviewing ? "Apply changes" : "Review selected";
        for (const row of rows) {
            row.node.hidden = reviewing ? !row.box.checked : !row.search.includes(filter.value.trim().toLowerCase());
            row.box.disabled = reviewing;
            row.details.open = reviewing || Boolean(filter.value.trim()) || row.details.dataset.group === "Additions";
        }
        for (const group of panel.querySelectorAll("details")) {
            group.hidden = !group.querySelector(".sync-row:not([hidden])");
        }
        for (const section of panel.querySelectorAll("section")) {
            section.hidden = (reviewing || Boolean(filter.value.trim())) && !section.querySelector(".sync-row:not([hidden])");
            section.querySelector(".sync-tools").hidden = reviewing;
            section.querySelector(".sync-manual").hidden = reviewing;
        }
        const empty = panel.querySelector(".sync-empty");
        if (empty) empty.hidden = Boolean(panel.querySelector("section:not([hidden])"));
        panel.scrollTop = 0;
        update();
    }
    function addPlan(plan) {
        const section = element("section");
        const tools = element("div", undefined, "sync-tools");
        const manual = element("div", undefined, "sync-manual");
        section.append(element("h3", language.toUpperCase() + " → " + plan.locale.toUpperCase()), tools, manual);
        for (const item of plan.review) manual.append(element("p", "Manual review · " + item));
        if (!plan.review.length && !plan.changes.length) manual.textContent = "Up to date";
        const groups = new Map();
        for (const change of plan.changes) {
            const name = change.kind.startsWith("Delete") ? "Deletions" : change.kind === "Replace" ? "Replacements" : "Additions";
            if (!groups.has(name)) groups.set(name, []);
            groups.get(name).push(change);
        }
        for (const name of ["Additions", "Replacements", "Deletions"]) {
            if (!groups.has(name)) continue;
            const details = element("details");
            details.dataset.group = name;
            details.append(element("summary", name + " (" + groups.get(name).length + ")"));
            for (const change of groups.get(name)) {
                const node = element("label", undefined, "sync-row");
                const box = element("input");
                box.type = "checkbox";
                box.onchange = update;
                const heading = element("strong", change.kind + " · " + change.path);
                const before = element("pre", format(change.before));
                const after = element("pre", format(change.after));
                before.dataset.label = "Current · " + plan.locale;
                after.dataset.label = change.kind.startsWith("Delete") ? "After · removed" : "After · from " + language;
                node.append(box, heading, before, after);
                details.appendChild(node);
                rows.push({ plan, change, node, box, details, search: node.textContent.toLowerCase() });
            }
            section.appendChild(details);
        }
        if (plan.changes.length) {
            for (const [label, checked] of [["Select visible additions", true], ["Clear language", false]]) {
                if (checked && !groups.has("Additions")) continue;
                const button = element("button", label);
                button.onclick = () => {
                    for (const row of rows) {
                        if (row.plan !== plan) continue;
                        if (!checked || (!row.node.hidden && row.details.dataset.group === "Additions")) row.box.checked = checked;
                    }
                    update();
                };
                tools.appendChild(button);
            }
        }
        panel.appendChild(section);
    }
    cancel.onclick = () => dialog.close();
    dialog.oncancel = event => { if (saving) event.preventDefault(); };
    filter.value = "";
    filter.oninput = render;
    back.onclick = () => { reviewing = false; render(); };
    document.getElementById("syncTitle").textContent = "Sync from " + language + " / " + file;
    el.syncMissing.disabled = true;
    try {
        const { plans } = await request("preview");
        if (state.language !== language || state.file !== file || state.dirty || state.original !== original) return;
        panel.replaceChildren();
        plans.forEach(addPlan);
        panel.append(element("p", plans.length ? "No matching changes" : "Add another language to compare files.", "sync-empty"));
        render();
        dialog.showModal();
        next.onclick = async () => {
            if (!reviewing) {
                reviewing = true;
                render();
                return;
            }
            const selections = plans.map(plan => ({
                locale: plan.locale, version: plan.version,
                indices: rows.filter(row => row.plan === plan && row.box.checked).map(row => row.change.index),
            })).filter(selection => selection.indices.length);
            saving = true;
            next.disabled = back.disabled = cancel.disabled = true;
            try {
                const { updated } = await request("apply", selections);
                for (const locale of updated) delete state.searchCache[locale + "/" + file];
                dialog.close();
                await loadState();
                setStatus("Updated " + file + " and minified copies for " + updated.join(", "), "ok");
            } catch (error) {
                if (dialog.open) count.textContent = error.message;
                else setStatus("Saved changes. Refresh failed: " + error.message, "error");
            } finally {
                saving = false;
                next.disabled = back.disabled = cancel.disabled = false;
            }
        };
    } catch (error) {
        setStatus(error.message, "error");
    } finally {
        el.syncMissing.disabled = !state.file;
    }
}
