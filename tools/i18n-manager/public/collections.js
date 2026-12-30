const { engagementFile } = translationModel;
const sections = {
    "basicInfo.json": "Profile & featured books",
    "books.json": "Books",
    "events.json": "Events",
    "extraInfo.json": "Awards, projects & resources",
    "generics.json": "General text",
    "legends.json": "Legends",
    "speaking.json": "Speaking page labels",
    [engagementFile]: "Speaking engagements",
};

const records = {
    engagements: ["engagement"],
    booksList: ["book", "img", "books/"],
    booksStories: ["featured book", "image", "mybook/"],
    seenOn: ["event", "image", "events/contest-"],
    legendsList: ["legend", "img", "legends/"],
    awardsList: ["award"],
    personalProjects: ["project"],
};

function isCollection(path) {
    return translationModel.paths(state.file).includes(path.join("."));
}

function referenceValue(path) {
    let ref = state.reference;
    for (const [depth, key] of path.entries()) {
        if (typeof key === "number") {
            const parent = path.slice(0, depth);
            if (!isCollection(parent)) return undefined;
            const field = translationModel.identity(pathKey(parent));
            const id = getAtPath(parent)[key]?.[field];
            ref = ref?.find(item => item[field] === id);
        } else {
            ref = ref?.[key];
        }
    }
    return ref;
}

function decorateField(field, path, input) {
    const key = path.at(-1);
    if (key === "link" || key === "externalLink" || key === "youTubeID") {
        const warning = document.createElement("small");
        warning.className = "field-warning";
        const check = () => {
            const value = input.value;
            let text = "";
            if (key === "youTubeID") {
                if (!/^[\w-]{11}$/.test(value)) text = "Use an 11-character video ID.";
            } else if (value && value !== "#") {
                try {
                    const url = new URL(key === "link" ? "https://" + value : value);
                    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".") || /\s/.test(value) ||
                        (key === "link" && /^https?:/i.test(value))) throw Error();
                } catch {
                    text = key === "link" ? "Use a domain and path without https://." : "Use a full HTTP or HTTPS address.";
                }
            }
            warning.textContent = text;
            warning.hidden = !text;
            input.setAttribute("aria-invalid", String(Boolean(text)));
        };
        input.addEventListener("input", check);
        check();
        field.appendChild(warning);
    }
    const collection = pathKey(path.slice(0, -2));
    if (translationModel.shared[collection]?.includes(key)) {
        const row = getAtPath(path.slice(0, -1));
        const id = row[translationModel.identity(collection)];
        const value = state.defaults?.[collection]?.[id]?.[key];
        const hint = document.createElement("small");
        const refresh = () => {
            hint.textContent = value === undefined ? "Local only" : input.value === value ? "Shared default" : "Local override";
        };
        refresh();
        input.addEventListener("input", refresh);
        hint.title = "Editing this field changes this language only. Use Shared catalog to change the default.";
        field.querySelector("label").appendChild(hint);
        if (value !== undefined) {
            const reset = document.createElement("button");
            reset.type = "button";
            reset.textContent = "Use default";
            reset.title = value;
            reset.hidden = input.value === value;
            input.addEventListener("input", () => { reset.hidden = input.value === value; });
            reset.onclick = () => {
                editorHistory.checkpoint();
                input.value = value;
                input.dispatchEvent(new Event("input", { bubbles: true }));
            };
            field.querySelector("label").appendChild(reset);
        }
    }
    input.setAttribute("aria-label", titleFromPath(path));
    input.lang = ["description", "topicHeading"].includes(path.at(-2)) && state.file === engagementFile ? key : state.language;
    const ref = referenceValue(path);
    if (state.language !== "en" && !["id", "recordId"].includes(key) && typeof ref === "string") {
        const english = document.createElement("div");
        english.className = "reference";
        english.lang = "en";
        english.textContent = ref;
        field.classList.add("translated");
        field.insertBefore(english, input);
    }
    if (path.length !== 3 || !isCollection(path.slice(0, 1))) return;
    const [, imageKey, prefix] = records[path[0]];
    if (key !== imageKey) return;
    const choose = document.createElement("button");
    choose.type = "button";
    choose.textContent = "Choose image";
    choose.onclick = () => chooseImage(path[0], prefix, input);
    field.querySelector("label").appendChild(choose);
    const preview = document.createElement("div");
    preview.className = "image-preview";
    function update() {
        const img = new Image();
        img.alt = "Preview of " + input.value;
        img.onerror = () => {
            if (preview.contains(img)) preview.textContent = "Missing image · " + input.value;
        };
        preview.replaceChildren(img);
        if (!/^[\w-]+(?:\/[\w-]+)?$/.test(input.value)) {
            preview.textContent = "Enter an image name";
            return;
        }
        img.src = "/preview/" + prefix + input.value + ".webp";
    }
    input.addEventListener("input", update);
    update();
    field.appendChild(preview);
}

function renderCollection(container, items, path) {
    const key = pathKey(path);
    const id = translationModel.identity(key);
    const [noun] = translationModel.nested[key] || records[key];
    const index = Math.min(state.arrayIndexes[pathKey(path)] || 0, items.length - 1);
    state.arrayIndexes[key] = Math.max(0, index);
    const current = items[index];
    const panel = document.createElement("section");
    panel.className = "collection";
    const nav = document.createElement("nav");
    nav.className = "record-nav";
    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = "Find " + noun + " by title or ID";
    search.setAttribute("aria-label", search.placeholder);
    const list = document.createElement("div");
    list.className = "list";
    function filter() {
        list.replaceChildren();
        const query = search.value.trim().toLowerCase();
        items.forEach((item, i) => {
            const ref = referenceValue(path.concat(i, "title"));
            if (![item.title, item.name, item.date, item.presentationTitle, item[id], ref].join(" ").toLowerCase().includes(query)) return;
            const button = document.createElement("button");
            button.textContent = (key === "engagements" ? item.date + " · " : "") + getItemLabel(item, "Untitled").replace(/<[^>]*>/g, "");
            button.classList.toggle("active", i === index);
            button.onclick = () => setArrayIndex(path, i);
            enableDrag(button, list, path, i);
            list.appendChild(button);
        });
        if (!list.childElementCount) list.textContent = items.length ? "No matches" : "No records yet";
    }
    const preference = state.file + "/" + key;
    search.value = editorNavigation.prefs.filters[preference] || "";
    search.oninput = () => {
        editorNavigation.prefs.filters[preference] = search.value;
        editorNavigation.persist();
        filter();
    };
    filter();
    nav.append(search, list);
    const editor = document.createElement("div");
    const actions = document.createElement("div");
    actions.className = "node-actions";
    function action(label, handler) {
        const button = document.createElement("button");
        button.textContent = label;
        button.onclick = handler;
        actions.appendChild(button);
    }
    action("Add " + noun, () => addArrayItem(path));
    editor.appendChild(actions);
    if (current) {
        action("Duplicate", () => addArrayItem(path, current));
        action("Delete " + noun, () => deleteArrayItem(path, index));
        addReorderControls(actions, path, index, items.length);
        if (state.reference && !referenceValue(path.concat(index))) {
            const note = document.createElement("p");
            note.textContent = "No English record with this ID.";
            editor.appendChild(note);
        }
        renderNode(editor, current, path.concat(index), current[id]);
    }
    panel.append(nav, editor);
    container.appendChild(panel);
    requestAnimationFrame(() => {
        const active = list.querySelector(".active");
        if (active) list.scrollTop = active.offsetTop - list.clientHeight / 3;
    });
}

function renderServices(container, groups, path) {
    function action(parent, label, handler) {
        const button = document.createElement("button");
        button.textContent = label;
        button.onclick = handler;
        parent.appendChild(button);
    }
    function change(mutate) {
        mutate();
        markDirty();
        renderForm();
    }
    function blank() {
        return { title: "", link: "", icon: "" };
    }
    const panel = document.createElement("div");
    panel.className = "service-groups";
    action(panel, "Add service group", () => change(() => groups.push([blank()])));
    groups.forEach((items, group) => {
        const section = document.createElement("section");
        const header = document.createElement("div");
        header.className = "node-actions";
        const heading = document.createElement("h3");
        heading.textContent = "Group " + (group + 1);
        header.appendChild(heading);
        addReorderControls(header, path, group, groups.length);
        action(header, "Add service", () => change(() => items.push(blank())));
        action(header, "Delete group", () => deleteArrayItem(path, group));
        section.appendChild(header);
        items.forEach((item, index) => {
            const card = document.createElement("article");
            const tools = document.createElement("div");
            tools.className = "node-actions";
            addReorderControls(tools, path.concat(group), index, items.length);
            if (groups.length > 1) {
                const move = document.createElement("select");
                move.setAttribute("aria-label", "Move service to group");
                move.add(new Option("Move to group…", ""));
                groups.forEach((_, i) => {
                    if (i !== group) move.add(new Option("Group " + (i + 1), i));
                });
                move.onchange = () => {
                    if (move.value === "") return;
                    change(() => groups[Number(move.value)].push(items.splice(index, 1)[0]));
                };
                tools.appendChild(move);
            }
            action(tools, "Delete service", () => deleteArrayItem(path.concat(group), index));
            card.appendChild(tools);
            for (const [key, value] of Object.entries(item)) {
                renderPrimitive(card, path.concat(group, index, key), key, value);
            }
            section.appendChild(card);
        });
        panel.appendChild(section);
    });
    container.appendChild(panel);
}
