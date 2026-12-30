const { createHash } = require("node:crypto");
const model = require("./public/model");

const hash = value => createHash("sha256").update(JSON.stringify([value])).digest("hex");

function reviewFile(source, target, file, decisions = {}, catalog = null) {
    model.validate(source, file);
    model.validate(target, file);
    const rows = [];
    function add(parts, focus, english, local, initial) {
        // A record segment is an object so a field named like a record cannot collide.
        const key = JSON.stringify(parts);
        const label = parts.map((part, i) => typeof part === "object" ? "[" + part.id + "]" : (i ? "." : "") + part).join("");
        const saved = decisions[key];
        let status = initial;
        if (saved) {
            if (saved.source !== hash(english)) status = "Outdated";
            else if (saved.local !== hash(local)) status = initial === "Missing" ? "Missing" : "Changed";
            else status = saved.status;
        }
        rows.push({ key, label, focus, english, local, status, initial, recorded: Boolean(saved) });
    }

    function visit(from, to, parts, focus, collection) {
        const field = parts.at(-1);
        if (typeof from === "string") {
            if (!model.isText(field, from)) return;
            const record = parts.at(-2)?.id;
            const shared = model.shared[collection]?.includes(field) &&
                (catalog ? catalog[collection]?.[record]?.[field] === to : from === to);
            add(parts, focus, from, to, !model.isText(field, to) ? "Missing" : shared ? "Shared" : "Unreviewed");
        } else if (Array.isArray(from)) {
            const path = parts.join(".");
            if (!model.paths(file).includes(path)) {
                // Lists without stable identities are reviewed as a whole.
                const missing = !Array.isArray(to) || to.length < from.length ||
                    to.some(value => typeof value === "string" && !value.trim());
                add(parts, focus, from, to, missing ? "Missing" : "Unreviewed");
                return;
            }
            const id = model.identity(path);
            const local = new Map((to || []).map((item, index) => [item[id], index]));
            for (const item of from) {
                const index = local.get(item[id]);
                visit(item, to?.[index], parts.concat({ id: item[id] }),
                    index === undefined ? null : focus.concat(index), path);
                local.delete(item[id]);
            }
            for (const [value, index] of local) {
                const item = to[index];
                const textField = Object.keys(item).find(key => model.isText(key, item[key]));
                add(parts.concat({ id: value }), textField ? focus.concat(index, textField) : focus.concat(index), undefined, item, "Local only");
            }
        } else if (from && typeof from === "object") {
            for (const [key, value] of Object.entries(from)) {
                visit(value, to?.[key], parts.concat(key), focus && Object.hasOwn(to ?? {}, key) ? focus.concat(key) : null, collection);
            }
            for (const [key, value] of Object.entries(to || {})) {
                if (!Object.hasOwn(from, key) && model.isText(key, value)) {
                    add(parts.concat(key), focus?.concat(key), undefined, value, "Local only");
                }
            }
        }
    }
    visit(source, target, [], [], null);
    const counts = {};
    for (const row of rows) counts[row.status] = (counts[row.status] || 0) + 1;
    return { rows, counts, version: hash([file, source, target, decisions]) };
}

function decide(report, decisions, selection) {
    if (selection.version !== report.version) throw Error("Translations or reviews changed. Reopen the review.");
    if (!Array.isArray(selection.keys) || !selection.keys.length) throw Error("Select at least one entry.");
    const rows = new Map(report.rows.map(row => [row.key, row]));
    const next = { ...decisions };
    for (const key of selection.keys) {
        const row = rows.get(key);
        if (!row) throw Error("Unknown review entry.");
        if (selection.status === "Reset") {
            delete next[key];
            continue;
        }
        if (!["Reviewed", "Excluded"].includes(selection.status)) throw Error("Unknown decision.");
        if (selection.status === "Reviewed" && ["Missing", "Local only"].includes(row.initial)) {
            throw Error("Supply a translation or exclude this entry first.");
        }
        next[key] = { status: selection.status, source: hash(row.english), local: hash(row.local) };
    }
    return next;
}
module.exports = { reviewFile, decide };
