function askEditor(title, message, action, field = false) {
    const dialog = document.getElementById("editorPrompt");
    const input = document.getElementById("promptValue");
    const cancel = document.getElementById("promptCancel");
    const accept = document.getElementById("promptAccept");
    document.getElementById("promptTitle").textContent = title;
    document.getElementById("promptMessage").textContent = message;
    input.hidden = !field;
    input.required = field;
    input.value = "";
    accept.textContent = action;
    cancel.onclick = () => dialog.close("cancel");
    dialog.returnValue = "";
    return new Promise(resolve => {
        dialog.onclose = () => resolve(dialog.returnValue === "accept" ? (field ? input.value.trim() : true) : null);
        dialog.showModal();
        (field ? input : cancel).focus();
    });
}

const editorHistory = (() => {
    const undo = document.getElementById("undo");
    const redo = document.getElementById("redo");
    let entries = [], cursor = -1, lastInput, lastTime;
    function snapshot() {
        return {
            text: state.rawMode ? el.rawEditor.value : JSON.stringify(state.data),
            raw: state.rawMode, indexes: { ...state.arrayIndexes },
        };
    }
    function refresh() {
        undo.disabled = !state.file || cursor < 1;
        redo.disabled = !state.file || cursor >= entries.length - 1;
    }
    function reset() {
        entries = [snapshot()];
        cursor = 0;
        lastInput = null;
        refresh();
    }
    function dirty() {
        if (!state.file) return false;
        try {
            const data = state.rawMode ? JSON.parse(el.rawEditor.value) : state.data;
            return JSON.stringify(data) !== JSON.stringify(JSON.parse(state.original));
        } catch {
            return true;
        }
    }
    function record(input) {
        const now = Date.now();
        const next = snapshot();
        if (entries[cursor]?.text === next.text && entries[cursor]?.raw === next.raw) return;
        entries.length = cursor + 1;
        if (!input || input !== lastInput || now - lastTime > 750) cursor++;
        entries[cursor] = next;
        if (entries.length > 61) {
            entries.shift();
            cursor--;
        }
        lastTime = now;
        lastInput = input;
        refresh();
    }
    function restore(delta) {
        const entry = entries[cursor + delta];
        if (!state.file || !entry) return;
        cursor += delta;
        lastInput = null;
        state.arrayIndexes = { ...entry.indexes };
        state.rawMode = entry.raw;
        el.rawEditor.classList.remove("invalid");
        if (entry.raw) {
            el.rawEditor.value = entry.text;
        } else {
            state.data = JSON.parse(entry.text);
            renderForm();
        }
        state.dirty = dirty();
        renderSelection();
        refresh();
        setStatus(delta < 0 ? "Undid edit." : "Redid edit.");
    }
    function checkpoint() {
        lastInput = null;
        if (cursor >= 0) entries[cursor] = snapshot();
    }
    undo.onclick = () => restore(-1);
    redo.onclick = () => restore(1);
    document.addEventListener("keydown", event => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing || document.querySelector("dialog[open]")) return;
        const key = event.key.toLowerCase();
        if (key === "s" && state.file) {
            event.preventDefault();
            if (!el.save.disabled) el.save.click();
        } else if (key === "k") {
            event.preventDefault();
            el.searchInput.focus();
            el.searchInput.select();
        } else if (state.file && (key === "z" || key === "y")) {
            if (event.target.matches("input,textarea") &&
                (event.target !== el.rawEditor && !event.target.closest(".field"))) return;
            event.preventDefault();
            restore(key === "y" || event.shiftKey ? 1 : -1);
        }
    });
    return { reset, record, refresh, dirty, checkpoint };
})();

const editorNavigation = (() => {
    const key = "i18n-manager.navigation.v1";
    let prefs = { records: {}, filters: {}, expanded: {} };
    try {
        const saved = JSON.parse(localStorage.getItem(key));
        if (saved?.records && saved.filters && saved.expanded) prefs = saved;
    } catch { /* Storage may be disabled. */ }
    function persist() {
        try { localStorage.setItem(key, JSON.stringify(prefs)); } catch { /* Keep in-memory preferences. */ }
    }
    function remember() {
        prefs.language = state.language;
        prefs.file = state.file;
        if (state.file && !state.rawMode && state.data) {
            for (const path of translationModel.paths(state.file)) {
                const row = translationModel.lookup(state.data, path)?.[state.arrayIndexes[path] || 0];
                if (row) prefs.records[state.file + "/" + path] = row[translationModel.identity(path)];
            }
        }
        persist();
    }
    function restore() {
        const language = state.languages.includes(prefs.language) ? prefs.language :
            state.languages.find(locale => state.filesByLanguage[locale]?.length) || state.language;
        if (!language) return;
        const files = state.filesByLanguage[language] || [];
        if (files.includes(prefs.file)) return loadFile(language, prefs.file);
        return selectLanguage(language);
    }
    return { prefs, persist, remember, restore };
})();

const toggleNavigation = document.getElementById("toggleNavigation");
function setNavigationOpen(open) {
    document.getElementById("navigationPanel").hidden = !open;
    toggleNavigation.textContent = open ? "Hide navigation" : "Show navigation";
    toggleNavigation.setAttribute("aria-expanded", String(open));
    editorNavigation.prefs.collapsed = !open;
    editorNavigation.persist();
}
toggleNavigation.onclick = () => setNavigationOpen(editorNavigation.prefs.collapsed);
setNavigationOpen(!editorNavigation.prefs.collapsed);

function enableDrag(button, list, path, index) {
    button.draggable = true;
    button.title = "Drag to reorder";
    button.ondragstart = event => {
        editorHistory.checkpoint();
        list.dragIndex = index;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", String(index));
    };
    button.ondragover = event => {
        if (list.dragIndex === undefined || list.dragIndex === index) return;
        event.preventDefault();
        button.classList.add("drop-target");
    };
    button.ondragleave = () => button.classList.remove("drop-target");
    button.ondragend = () => {
        delete list.dragIndex;
        list.querySelectorAll(".drop-target").forEach(item => item.classList.remove("drop-target"));
    };
    button.ondrop = event => {
        event.preventDefault();
        if (list.dragIndex !== undefined) moveArrayItem(path, list.dragIndex, index);
    };
}

async function chooseImage(collection, prefix, input) {
    const dialog = document.getElementById("imagePicker");
    const search = document.getElementById("pickerSearch");
    const grid = document.getElementById("pickerGrid");
    document.getElementById("pickerClose").onclick = () => dialog.close();
    search.value = "";
    grid.textContent = "Reading images…";
    search.oninput = null;
    dialog.showModal();
    search.focus();
    try {
        const { images } = await api("/api/images/" + encodeURIComponent(collection));
        if (!dialog.open || !input.isConnected) return;
        function filter() {
            grid.replaceChildren();
            for (const name of images) {
                if (!name.toLowerCase().includes(search.value.trim().toLowerCase())) continue;
                const button = document.createElement("button");
                const image = new Image();
                image.loading = "lazy";
                image.alt = "";
                image.src = "/preview/" + prefix + name + ".webp";
                button.append(image, name);
                button.classList.toggle("current-image", name === input.value);
                button.onclick = () => {
                    if (input.value !== name) {
                        editorHistory.checkpoint();
                        input.value = name;
                        input.dispatchEvent(new Event("input", { bubbles: true }));
                    }
                    dialog.close();
                    input.focus();
                };
                grid.appendChild(button);
            }
            if (!grid.childElementCount) grid.textContent = "No matching images.";
        }
        search.oninput = filter;
        filter();
    } catch (error) {
        grid.textContent = error.message;
    }
}
