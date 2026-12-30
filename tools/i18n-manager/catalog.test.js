const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { createCatalog, transform, validateCatalog } = require("./catalog");
const { reviewFile } = require("./review");

const file = "books.json";
const catalog = { booksList: { a: { img: "en/HP", link: "example.com", author: "Author" } } };
const locales = ["en", "es", "fr"];
const fixture = t => {
    const root = fs.mkdtempSync(path.join(tmpdir(), "catalog-test-"));
    t.after(() => fs.rmSync(root, { force: true, recursive: true }));
    const data = path.join(root, "tools/i18n-data");
    const manager = createCatalog(root);
    for (const language of locales) {
        const dir = path.join(data, "locales", language);
        fs.mkdirSync(dir, { recursive: true });
        const row = { id: "a", title: language };
        if (language === "es") row.img = "es/HP";
        fs.writeFileSync(path.join(dir, file), JSON.stringify({ booksList: [row] }));
    }
    fs.writeFileSync(path.join(data, "catalog.json"), JSON.stringify(catalog));
    assert.equal(manager.build(), 6);
    return { manager, root };
};

test("defaults follow IDs, preserve local images and round-trip record order", () => {
    const local = { booksList: [{ id: "b", title: "Local" }, { id: "a", title: "Uno", img: "es/HP" }] };
    const result = transform(local, file, catalog, true);
    assert.equal(result.booksList[1].img, "es/HP");
    assert.equal(result.booksList[1].author, "Author");
    assert.deepEqual(transform(result, file, catalog, false), local);
    assert.throws(() => validateCatalog({ booksList: { a: { title: "Global" } } }), /Invalid/);
});

test("catalog updates only inherited values and rejects stale versions", t => {
    const { manager } = fixture(t);
    const { version, entries } = manager.edit(file, locales);
    const image = entries.find(entry => entry.field === "img");
    assert.deepEqual(image.inherited, ["en", "fr"]);
    assert.deepEqual(image.overrides, { es: "es/HP" });
    const change = { ...image, value: "en/ai", version };
    assert.deepEqual(manager.edit(file, locales, change).updated, ["en", "fr"]);
    assert.equal(manager.verify("es", file).booksList[0].img, "es/HP");
    assert.equal(manager.verify("fr", file).booksList[0].img, "en/ai");
    assert.throws(() => manager.edit(file, locales, change), /changed/);
    assert.equal(manager.build(true), 0);
});

test("invalid defaults leave all outputs untouched and drift blocks local saves", t => {
    const { manager, root } = fixture(t);
    const { version } = manager.edit(file, locales);
    assert.throws(() => manager.edit(file, locales, {
        key: "booksList", record: "a", field: "link", value: "https://example.com", version,
    }), /domain/);
    assert.deepEqual(manager.load(), catalog);
    assert.equal(manager.build(true), 0);
    const data = manager.verify("en", file);
    fs.writeFileSync(path.join(root, "js/i18n/en", file), "{}");
    assert.throws(() => manager.localEntries("en", file, data), /differs/);
    assert.throws(() => manager.build(true), /Stale/);
    assert.equal(manager.build(), 1);
});

test("shared review status uses the catalog even if English has a local override", () => {
    const local = transform({ booksList: [{ id: "a", title: "Uno" }] }, file, catalog, true);
    const english = structuredClone(local);
    english.booksList[0].author = "Local author";
    assert.equal(reviewFile(english, local, file, {}, catalog).counts.Shared, 1);
});
