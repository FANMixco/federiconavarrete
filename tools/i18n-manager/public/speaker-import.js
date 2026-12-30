// Read the named sheet in the browser. No workbook bytes are sent to the server.
const speakerImport = (() => {
    const text = new TextDecoder();
    const clean = value => String(value ?? "").trim().replace(/\s+/gu, " ");
    const elements = (node, tag) => Array.from(node.getElementsByTagNameNS("*", tag));
    const strings = node => elements(node, "t").map(t => t.textContent).join("");
    const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
    async function digest(value) {
        const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
        return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, "0")).join("");
    }

    // Office Open XML stores worksheets as ZIP entries. Index the central directory
    // first so unrelated worksheets, media and macros never need to be extracted.
    async function workbook(file) {
        if (file.size > 32 * 1024 * 1024) throw Error("Workbook exceeds 32 MB.");
        const buffer = await file.arrayBuffer();
        const view = new DataView(buffer);
        const u16 = at => view.getUint16(at, true);
        const u32 = at => view.getUint32(at, true);
        let end = buffer.byteLength - 22;
        const limit = Math.max(0, end - 65535);
        while (end >= limit && u32(end) !== 0x06054b50) end--;
        if (end < limit) throw Error("Choose an unencrypted .xlsx workbook.");
        const entries = new Map();
        let offset = u32(end + 16);
        for (let i = 0; i < u16(end + 10); i++) {
            if (u32(offset) !== 0x02014b50) throw Error("Invalid workbook directory.");
            const length = u16(offset + 28);
            entries.set(text.decode(new Uint8Array(buffer, offset + 46, length)), offset);
            offset += 46 + length + u16(offset + 30) + u16(offset + 32);
        }
        async function xml(name) {
            const entry = entries.get(name);
            if (entry === undefined) throw Error("Missing worksheet component: " + name);
            const header = u32(entry + 42);
            const start = header + 30 + u16(header + 26) + u16(header + 28);
            const method = u16(entry + 10);
            if (u32(header) !== 0x04034b50 || ![0, 8].includes(method) || u16(entry + 8) & 1) {
                throw Error("Unsupported or encrypted workbook.");
            }
            let stream = file.slice(start, start + u32(entry + 20)).stream();
            if (method === 8) stream = stream.pipeThrough(new DecompressionStream("deflate-raw"));
            const parts = [];
            let size = 0;
            for await (const chunk of stream) {
                size += chunk.length;
                if (size > 16 * 1024 * 1024) throw Error("A worksheet exceeds the 16 MB limit.");
                parts.push(chunk);
            }
            if (size !== u32(entry + 24)) throw Error("Incomplete worksheet data.");
            const doc = new DOMParser().parseFromString(await new Blob(parts).text(), "application/xml");
            if (doc.doctype || elements(doc, "parsererror").length) throw Error("Invalid Excel XML.");
            return doc;
        }
        const book = await xml("xl/workbook.xml");
        const sheet = elements(book, "sheet").find(s => clean(s.getAttribute("name")).toLowerCase() === "honors & awards");
        if (!sheet) throw Error("The workbook needs an Honors & Awards sheet.");
        const id = Array.from(sheet.attributes).find(a => a.localName === "id")?.value;
        const rels = await xml("xl/_rels/workbook.xml.rels");
        const target = elements(rels, "Relationship").find(r => r.getAttribute("Id") === id)?.getAttribute("Target");
        if (!target) throw Error("Cannot locate Honors & Awards.");
        const data = await xml(target.startsWith("/") ? target.slice(1) : "xl/" + target);
        const shared = entries.has("xl/sharedStrings.xml") ? elements(await xml("xl/sharedStrings.xml"), "si").map(strings) : [];
        const epoch1904 = ["true", "1"].includes(elements(book, "workbookPr")[0]?.getAttribute("date1904"));
        return elements(data, "row").map(row => {
            const cells = {};
            for (const cell of elements(row, "c")) {
                const column = cell.getAttribute("r").replace(/\d+$/, "");
                const type = cell.getAttribute("t");
                const value = elements(cell, "v")[0]?.textContent;
                cells[column] = clean(type === "s" ? shared[Number(value)] : type === "inlineStr" ? strings(cell) : value);
            }
            return { cells, number: row.getAttribute("r"), epoch1904 };
        });
    }

    function month(value, epoch1904) {
        const iso = /^(\d{4})-(0[1-9]|1[0-2])(?:-\d\d.*)?$/.exec(value);
        if (iso) return value.slice(0, 7);
        const named = /^([a-z]+)\.? (\d{4})$/i.exec(value);
        const number = named && months.indexOf(named[1].slice(0, 3).toLowerCase()) + 1;
        if (number) return named[2] + "-" + String(number).padStart(2, "0");
        if (/^\d{5}(?:\.\d+)?$/.test(value)) {
            const epoch = epoch1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
            return new Date(epoch + Math.floor(Number(value)) * 86400000).toISOString().slice(0, 7);
        }
        return "";
    }

    async function read(file) {
        const rows = await workbook(file);
        const index = rows.findIndex(row => Object.values(row.cells).some(cell => /^is speaker\??$/i.test(cell)));
        if (index < 0) throw Error("Missing Is Speaker? column.");
        const columns = Object.fromEntries(Object.entries(rows[index].cells).map(([col, header]) =>
            [header.toLowerCase().replace(/\?$/, ""), col]));
        for (const header of ["honor / award", "issuer", "issued", "description", "is speaker"]) {
            if (!columns[header]) throw Error("Missing column: " + header);
        }
        const result = [];
        for (const row of rows.slice(index + 1)) {
            const get = name => row.cells[columns[name]] || "";
            if (get("is speaker").toLowerCase() !== "yes") continue;
            const date = month(get("issued"), row.epoch1904);
            const issuer = get("issuer");
            const title = get("honor / award");
            const description = get("description");
            if (!date || !issuer) throw Error("Check Issued and Issuer on row " + row.number + ".");
            const cvKey = await digest(date + "|" + issuer.toLowerCase());
            const cvRevision = await digest(title + "|" + description);
            result.push({ number: row.number, issuer, title, description, date, cvKey, cvRevision });
        }
        return result;
    }
    function displayName(issuer) {
        return /^Warsaw IT Days$/i.test(issuer) ? "Warszawskie Dni Informatyki" : issuer;
    }

    function preview(rows) {
        const items = state.data.engagements;
        const byKey = new Map(items.filter(item => item.cvKey).map(item => [item.cvKey, item]));
        const keys = new Set();
        for (const row of rows) {
            if (keys.has(row.cvKey)) throw Error("Multiple talks for " + row.issuer + " in " + row.date + ". Review these rows manually before importing.");
            keys.add(row.cvKey);
        }
        const unmatched = items.filter(item => !keys.has(item.cvKey));
        const container = document.getElementById("importRows");
        container.replaceChildren();
        const changes = [];
        let added = 0, changed = 0;
        for (const row of rows) {
            const existing = byKey.get(row.cvKey);
            if (existing?.cvRevision === row.cvRevision) continue;
            existing ? changed++ : added++;
            const section = document.createElement("section");
            const label = document.createElement("label");
            const include = document.createElement("input");
            include.type = "checkbox";
            include.checked = !existing;
            label.append(include, " " + row.date + " · " + row.issuer + " · " + row.title);
            const summary = document.createElement("p");
            summary.textContent = row.description;
            section.append(label, summary);
            const match = document.createElement("select");
            match.setAttribute("aria-label", "Match " + row.issuer);
            if (!existing) {
                match.add(new Option("Create new engagement", ""));
                for (const item of unmatched) match.add(new Option("Update " + item.date + " · " + item.name, item.id));
                section.append(match);
            }
            const current = document.createElement("p");
            const replace = document.createElement("input");
            replace.type = "checkbox";
            const replaceLabel = document.createElement("label");
            replaceLabel.append(replace, " Replace English summary with workbook text");
            function refresh() {
                const previous = existing || unmatched.find(item => item.id === match.value);
                current.textContent = previous ? "Current summary: " + previous.description.en : "";
                replaceLabel.hidden = !previous;
                replace.checked = false;
            }
            match.onchange = refresh;
            refresh();
            section.append(current, replaceLabel);
            container.append(section);
            changes.push({ row, existing, include, match, replace });
        }
        const retained = unmatched.filter(item => item.cvKey);
        if (retained.length) {
            const note = document.createElement("p");
            note.textContent = "Missing from workbook, kept unless matched above: " + retained.map(item => item.name).join(", ");
            container.append(note);
        }
        const info = document.getElementById("importSummary");
        info.textContent = (rows.length - changes.length) + " unchanged · " + added + " new · " + changed +
            " changed. Applying marks selected rows reviewed. Translations are preserved.";
        const apply = document.getElementById("applyImport");
        apply.disabled = !changes.length;
        apply.onclick = () => {
            const draft = structuredClone(state.data);
            const updated = new Set();
            for (const { row, existing, include, match, replace } of changes) {
                if (!include.checked) continue;
                const { cvKey, cvRevision, date, issuer, title, description } = row;
                const id = existing?.id || match.value;
                const item = draft.engagements.find(record => record.id === id);
                if (item) {
                    if (updated.has(id)) {
                        info.textContent = "Choose a different engagement for each workbook row.";
                        return;
                    }
                    if (replace.checked) item.description.en = description || title;
                    if (!existing) {
                        if (!item.date.startsWith(date)) item.date = date;
                        item.name = displayName(issuer);
                    }
                    Object.assign(item, { cvKey, cvRevision });
                    updated.add(id);
                } else {
                    const record = structuredClone(translationModel.templates.engagements);
                    record.description.en = description || title;
                    Object.assign(record, { id: "talk-" + date + "-" + cvKey.slice(0, 12), name: displayName(issuer), date, cvKey, cvRevision });
                    draft.engagements.push(record);
                    updated.add(record.id);
                }
            }
            if (!updated.size) {
                info.textContent = "Select at least one row.";
                return;
            }
            try { translationModel.validate(draft, engagementFile); }
            catch (error) { info.textContent = error.message; return; }
            editorHistory.checkpoint();
            state.data = draft;
            state.arrayIndexes.engagements = draft.engagements.findIndex(item => updated.has(item.id));
            delete editorNavigation.prefs.filters[engagementFile + "/engagements"];
            state.focusPath = null;
            markDirty();
            renderForm();
            dialog.close();
            setStatus("Updated " + updated.size + " engagements in draft. Review categories and translations before saving.", "ok");
        };
    }

    const dialog = document.getElementById("speakerImportDialog");
    const input = document.getElementById("speakerWorkbook");
    document.getElementById("importExcel").onclick = () => input.click();
    document.getElementById("cancelImport").onclick = () => dialog.close();
    dialog.onclose = () => {
        document.getElementById("importRows").replaceChildren();
        document.getElementById("applyImport").onclick = null;
    };
    input.onchange = async () => {
        const file = input.files[0];
        input.value = "";
        if (!file) return;
        const summary = document.getElementById("importSummary");
        summary.textContent = "Reading Honors & Awards…";
        document.getElementById("applyImport").disabled = true;
        dialog.showModal();
        const request = Symbol();
        dialog.request = request;
        try {
            const rows = await read(file);
            if (dialog.open && dialog.request === request && state.file === engagementFile) preview(rows);
        } catch (error) {
            if (dialog.request === request) summary.textContent = error.message;
        }
    };
    return { read, preview };
})();
