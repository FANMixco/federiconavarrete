const fs = require("node:fs");
const path = require("node:path");
const { isDeepStrictEqual } = require("node:util");
const { createHash } = require("node:crypto");
const model = require("./public/model");
const { audit } = require("./audit");
const { replaceFiles } = require("./storage");

// Keep the site's existing property order when expanding sparse records.
const order = {
    booksList: "id title img author link isActive",
    booksStories: "id title link image priority",
    legendsList: "id title img link isActive",
    seenOn: "id title link image label",
    personalProjects: "id youTubeID link title timeFrame isActive",
    awardsList: "id title link type",
    "reviewsList.reviews": "name img externalLink review title date isPDF pdfLocation isActive recordId",
    "socialBasicList.socialMedia": "icon title id link isIcon externalClass recordId",
    "socialOthersList.socialMedia": "icon title id link isIcon externalClass recordId",
    "presentationsVideos.presentations": "youTubeID title recordId",
    "youtubeTrainings.presentations": "youTubeID title recordId",
};

function transform(data, file, catalog, expand) {
    const result = structuredClone(data);
    for (const key of model.paths(file)) {
        const rows = model.lookup(result, key) || [];
        const id = model.identity(key);
        for (const [index, row] of rows.entries()) {
            const defaults = catalog[key]?.[row[id]];
            if (!Object.hasOwn(catalog[key] || {}, row[id])) continue;
            if (expand) {
                const merged = { ...defaults, ...row };
                const fields = (order[key] || "link title imgID imgBasicName recordId").split(" ");
                const names = new Set([...fields, ...Object.keys(merged)]);
                rows[index] = Object.fromEntries([...names].filter(k => Object.hasOwn(merged, k)).map(k => [k, merged[k]]));
            } else {
                for (const [field, value] of Object.entries(defaults)) {
                    if (!Object.hasOwn(row, field)) throw Error(key + " · cannot remove shared field " + field);
                    if (row[field] === value) delete row[field];
                }
            }
        }
    }
    return result;
}

function validateCatalog(catalog) {
    for (const [key, records] of Object.entries(catalog)) {
        if (!Object.hasOwn(model.shared, key) || !records || typeof records !== "object" || Array.isArray(records)) {
            throw Error("Invalid catalog collection " + key);
        }
        for (const [id, defaults] of Object.entries(records)) {
            if (!/^[a-z0-9][a-z0-9_-]*$/.test(id) || !defaults || typeof defaults !== "object" || Array.isArray(defaults)) {
                throw Error("Invalid catalog record " + key + "/" + id);
            }
            for (const [field, value] of Object.entries(defaults)) {
                if (!model.shared[key].includes(field) || typeof value !== "string") {
                    throw Error("Invalid catalog field " + key + "/" + id + "/" + field);
                }
            }
        }
    }
}

const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const pretty = data => JSON.stringify(data, null, "\t") + "\n";
function createCatalog(root) {
    const dir = path.join(root, "tools/i18n-data");
    const catalogPath = path.join(dir, "catalog.json");
    const site = path.join(root, "js/i18n");
    const source = (lang, file) => path.join(dir, "locales", lang, file);
    const output = (lang, file) => path.join(site, lang, file);
    const managed = file => Object.hasOwn(model.collections, file);
    function load() {
        const data = read(catalogPath);
        validateCatalog(data);
        return data;
    }
    function verify(lang, file, catalog = load()) {
        const data = transform(read(source(lang, file)), file, catalog, true);
        if (!isDeepStrictEqual(data, read(output(lang, file)))) {
            throw Error(lang + "/" + file + " differs from catalog sources. Review changes before rebuilding.");
        }
        return data;
    }
    function localEntries(lang, file, data) {
        if (!managed(file)) return [];
        const catalog = load();
        if (fs.existsSync(output(lang, file))) verify(lang, file, catalog);
        else if (fs.existsSync(source(lang, file))) throw Error("Locale source already exists. Rebuild first.");
        return [[source(lang, file), pretty(transform(data, file, catalog, false))]];
    }
    function buildPair(lang, file, data) {
        model.validate(data, file);
        const { errors } = audit(data, file, undefined, root);
        if (errors.length) throw Error(lang + "/" + file + " · " + errors.join(" · "));
        return [[output(lang, file), pretty(data)], [path.join(site, lang, "min", file), JSON.stringify(data)]];
    }
    function build(checkOnly = false) {
        const catalog = load();
        const writes = [];
        for (const lang of fs.readdirSync(path.join(dir, "locales"))) {
            for (const file of fs.readdirSync(path.join(dir, "locales", lang))) {
                if (!managed(file)) throw Error("Unexpected catalog source " + file);
                const data = transform(read(source(lang, file)), file, catalog, true);
                for (const [target, content] of buildPair(lang, file, data)) {
                    if (fs.existsSync(target) && isDeepStrictEqual(read(target), data)) continue;
                    if (checkOnly) throw Error("Stale catalog output " + target);
                    writes.push([target, content]);
                }
            }
        }
        if (writes.length) replaceFiles(writes);
        return writes.length;
    }
    function edit(file, languages, change) {
        if (!managed(file)) throw Error("No catalog for this file.");
        const catalog = load();
        const inputs = languages.map(lang => {
            const data = verify(lang, file, catalog);
            const min = read(path.join(site, lang, "min", file));
            if (!isDeepStrictEqual(min, data)) throw Error("Refresh stale minified file for " + lang);
            return { lang, data, local: read(source(lang, file)) };
        });
        const version = createHash("sha256").update(JSON.stringify([file, catalog, inputs])).digest("hex");
        const entries = [];
        for (const key of model.paths(file)) {
            const id = model.identity(key);
            const groups = new Map();
            for (const { lang, data, local } of inputs) {
                const records = model.lookup(local, key) || [];
                for (const [i, row] of (model.lookup(data, key) || []).entries()) {
                    if (!groups.has(row[id])) groups.set(row[id], { title: row.title || row.name, rows: [] });
                    groups.get(row[id]).rows.push({ lang, row, sparse: records[i] });
                }
            }
            for (const [record, group] of groups) {
                for (const field of model.shared[key]) {
                    const value = catalog[key]?.[record]?.[field];
                    const present = group.rows.filter(r => typeof r.row[field] === "string");
                    if (!present.length) continue;
                    const inherited = present.filter(r => !Object.hasOwn(r.sparse, field)).map(r => r.lang);
                    const overrides = Object.fromEntries(present.filter(r => Object.hasOwn(r.sparse, field)).map(r => [r.lang, r.row[field]]));
                    entries.push({ key, record, field, title: group.title, value, inherited, overrides });
                }
            }
        }
        if (!change) return { entries, version };
        if (change.version !== version) throw Error("Catalog or translations changed. Reopen the catalog.");
        const entry = entries.find(e => e.key === change.key && e.record === change.record && e.field === change.field);
        if (!entry || typeof change.value !== "string" || !change.value.trim()) throw Error("Invalid catalog selection.");
        if (!entry.inherited.length && !Object.values(entry.overrides).includes(change.value)) {
            throw Error("Select an existing local value to start sharing this field.");
        }
        const { key, record, field } = entry;
        catalog[key] ??= {};
        if (!Object.hasOwn(catalog[key], record)) catalog[key][record] = {};
        catalog[key][record][field] = change.value;
        validateCatalog(catalog);
        const writes = [[catalogPath, pretty(catalog)]];
        const updated = [];
        for (const { lang, data, local } of inputs) {
            const row = model.lookup(local, key)?.find(r => r[model.identity(key)] === record);
            if (!row) continue;
            if (row[field] === change.value) {
                delete row[field];
                writes.push([source(lang, file), pretty(local)]);
            }
            const next = transform(local, file, catalog, true);
            if (!isDeepStrictEqual(next, data)) {
                writes.push(...buildPair(lang, file, next));
                updated.push(lang);
            }
        }
        replaceFiles(writes);
        return { updated };
    }
    return { load, managed, verify, localEntries, build, edit };
}
module.exports = { createCatalog, transform, validateCatalog };
if (require.main === module) {
    const catalog = createCatalog(path.resolve(__dirname, "../.."));
    console.log("Updated " + catalog.build() + " catalog outputs.");
}
