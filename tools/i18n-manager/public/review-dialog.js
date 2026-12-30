function requestReview(language, file, options = {}) {
    return api(options.status ? "/api/review/save" : "/api/review", {
        method: "POST", body: JSON.stringify({ language, file, ...options }),
    });
}

const reviewOrder = ["Outdated", "Changed", "Missing", "Local only", "Unreviewed", "Reviewed", "Shared", "Excluded"];
function showReviewCounts(node, counts) {
    const labels = reviewOrder.filter(status => counts[status]).map(status => status + " " + counts[status]);
    node.textContent = labels.join(" · ") || "No review entries";
    node.classList.toggle("attention", Boolean(counts.Outdated || counts.Changed));
}

document.getElementById("reviewFile").onclick = () => openReview(state.language, state.file);

async function openReview(language, file, summary) {
    const dialog = document.getElementById("reviewDialog");
    const filter = document.getElementById("reviewFilter");
    const search = document.getElementById("reviewSearch");
    const list = document.getElementById("reviewRows");
    const select = document.getElementById("reviewSelect");
    const approve = document.getElementById("reviewApprove");
    const exclude = document.getElementById("reviewExclude");
    const reset = document.getElementById("reviewReset");
    const close = document.getElementById("reviewClose");
    const message = document.getElementById("reviewMessage");
    const totals = document.getElementById("reviewTotals");
    const pending = reviewOrder.slice(0, 5);
    const selected = new Set();
    let report, visible = [], busy = false;
    const format = value => value === undefined ? "—" : typeof value === "string" ? value : JSON.stringify(value, null, 2);
    const node = (tag, text) => {
        const element = document.createElement(tag);
        element.textContent = text;
        return element;
    };
    function update() {
        const chosen = visible.filter(row => selected.has(row.key));
        const blocked = chosen.some(row => ["Missing", "Local only"].includes(row.initial));
        message.textContent = blocked ? "Missing or local-only entries can be excluded or reset." :
            chosen.length + " selected · Decisions save immediately";
        approve.disabled = busy || !chosen.length || blocked;
        exclude.disabled = busy || !chosen.length;
        reset.disabled = busy || !chosen.some(row => row.recorded);
        select.disabled = busy || !visible.length;
        select.textContent = visible.length && chosen.length === visible.length ? "Clear selection" : "Select visible";
        close.disabled = busy;
        filter.disabled = search.disabled = busy;
        list.inert = busy;
    }
    function render() {
        selected.clear();
        const query = search.value.trim().toLowerCase();
        visible = report.rows.filter(row => {
            const matches = filter.value === "All" || (filter.value === "Pending" ? pending.includes(row.status) : row.status === filter.value);
            return matches && [row.label, format(row.english), format(row.local)].join(" ").toLowerCase().includes(query);
        });
        list.replaceChildren();
        if (!visible.length) list.append(node("p", "No entries match this filter."));
        for (const row of visible) {
            const card = document.createElement("section");
            const label = node("label", row.label);
            const box = document.createElement("input");
            box.type = "checkbox";
            box.onchange = () => {
                if (box.checked) selected.add(row.key);
                else selected.delete(row.key);
                update();
            };
            label.prepend(box);
            const badge = node("strong", row.status);
            badge.dataset.status = row.status;
            card.append(label, badge);
            if (row.focus) {
                const edit = node("button", "Edit");
                edit.onclick = () => {
                    dialog.close();
                    coverageDialog.close();
                    loadFile(language, file, row.focus);
                };
                card.appendChild(edit);
            }
            const before = node("pre", format(row.english));
            const after = node("pre", format(row.local));
            before.lang = "en";
            after.lang = language;
            before.dataset.lang = "English";
            after.dataset.lang = language.toUpperCase();
            const pair = document.createElement("div");
            pair.className = "review-pair";
            pair.append(before, after);
            card.appendChild(pair);
            list.appendChild(card);
        }
        list.scrollTop = 0;
        update();
    }
    function refresh() {
        const previous = filter.value || "Pending";
        const counts = report.counts;
        showReviewCounts(totals, counts);
        if (summary) showReviewCounts(summary, counts);
        filter.replaceChildren();
        const options = { Pending: report.rows.filter(row => pending.includes(row.status)).length, All: report.rows.length };
        for (const status of reviewOrder) options[status] = counts[status] || 0;
        for (const [status, count] of Object.entries(options)) filter.add(new Option(status + " (" + count + ")", status));
        filter.value = previous;
        render();
    }
    async function save(status) {
        busy = true;
        update();
        try {
            report = await requestReview(language, file, { version: report.version, keys: [...selected], status });
            busy = false;
            refresh();
            message.textContent = "Decision saved · " + status;
        } catch (error) {
            busy = false;
            update();
            message.textContent = error.message;
        }
    }
    document.getElementById("reviewTitle").textContent = "English → " + language.toUpperCase() + " / " + file;
    dialog.oncancel = event => { if (busy) event.preventDefault(); };
    close.onclick = () => dialog.close();
    filter.onchange = search.oninput = render;
    filter.replaceChildren();
    search.value = "";
    select.onclick = () => {
        const checked = selected.size !== visible.length;
        list.querySelectorAll("input").forEach((box, index) => {
            box.checked = checked;
            if (checked) selected.add(visible[index].key);
            else selected.delete(visible[index].key);
        });
        update();
    };
    approve.onclick = () => save("Reviewed");
    exclude.onclick = () => save("Excluded");
    reset.onclick = () => save("Reset");
    list.replaceChildren();
    totals.textContent = "Loading saved translations…";
    busy = true;
    update();
    dialog.showModal();
    try {
        report = await requestReview(language, file);
        busy = false;
        refresh();
    } catch (error) {
        totals.textContent = error.message;
        busy = false;
        close.disabled = false;
    }
}
