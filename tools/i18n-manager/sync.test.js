const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { planSync } = require("./sync");

const book = id => ({ id, title: id, author: "Author", link: "example.com", img: "en/HP" });
const source = { booksList: [book("a"), book("b"), book("c")] };

test("selected additions preserve local order and unselected translations", () => {
    const local = { booksList: [{ ...book("b"), title: "Translated" }, book("a"), book("local")] };
    const plan = planSync(source, local, "books.json");
    const added = plan.changes.find(change => change.kind === "Add record");
    assert.deepEqual(plan.apply([added.index]).booksList, [...local.booksList, book("c")]);
    assert.equal(local.booksList.length, 3);
    assert.equal(local.booksList[0].title, "Translated");
});

test("nested replacements and explicit deletions use record IDs", () => {
    const post = recordId => ({ recordId, title: recordId, link: "example.com" });
    const data = posts => ({ awardsList: [], personalProjects: [], articlesList: { moreArticles: posts } });
    const local = data([post("local"), { ...post("a"), title: "Local title", link: "example.es" }]);
    const plan = planSync(data([post("a")]), local, "extraInfo.json");
    const indices = plan.changes.filter(x => x.path.endsWith(".title") || x.kind === "Delete record").map(x => x.index);
    assert.deepEqual(plan.apply(indices), data([{ ...post("a"), link: "example.es" }]));
});

test("missing files and collections can be created without mutating the source", () => {
    for (const target of [undefined, {}]) {
        const plan = planSync(source, target, "books.json");
        const result = plan.apply([0]);
        assert.deepEqual(result, source);
        assert.notEqual(result.booksList, source.booksList);
    }
});

test("unsupported comparisons and invalid selections cannot silently overwrite data", () => {
    const plan = planSync({ name: "One", list: [1], title: "Hi" }, { name: 1, list: [2], title: "Hola" }, "generics.json");
    assert.equal(plan.review.length, 2);
    assert.equal(plan.changes.length, 1);
    for (const invalid of [[], [0, 0], [1], ["0"]]) assert.throws(() => plan.apply(invalid), /selection/);
    const selected = planSync({ booksList: [{ ...book("a"), isActive: true }] },
        { booksList: [{ ...book("b"), isActive: true }] }, "books.json");
    assert.throws(() => selected.apply([0]), /active record/);
});

test("API checks every version before writing and creates both outputs", async t => {
    const root = fs.mkdtempSync(path.join(tmpdir(), "i18n-sync-"));
    const manager = path.join(root, "tools/i18n-manager");
    const files = path.join(root, "js/i18n");
    fs.cpSync(__dirname, manager, { recursive: true });
    const { server } = require(path.join(manager, "server.js"));
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(root, { force: true, recursive: true });
    });
    for (const lang of ["en", "es", "fr"]) fs.mkdirSync(path.join(files, lang), { recursive: true });
    const original = JSON.stringify(source);
    const file = "books.json";
    const catalogRoot = path.join(root, "tools/i18n-data");
    for (const locale of ["en", "fr"]) fs.mkdirSync(path.join(catalogRoot, "locales", locale), { recursive: true });
    fs.writeFileSync(path.join(catalogRoot, "catalog.json"), "{}");
    fs.writeFileSync(path.join(catalogRoot, "locales/en", file), original);
    fs.writeFileSync(path.join(catalogRoot, "locales/fr", file), '{"booksList":[]}');
    fs.writeFileSync(path.join(files, "en", file), original);
    const fr = path.join(files, "fr", file);
    fs.writeFileSync(fr, '{"booksList":[]}');
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const post = (action, selections) => fetch("http://127.0.0.1:" + server.address().port + "/api/sync/" + action, {
        method: "POST", body: JSON.stringify({ language: "en", file, original, selections }),
    });
    const { plans } = await (await post("preview")).json();
    const choices = plans.map(({ locale, version }) => ({ locale, version, indices: [0] }));
    fs.appendFileSync(fr, " ");
    const rejected = await post("apply", choices);
    assert.equal(rejected.status, 400);
    assert.match((await rejected.json()).error, /changed since preview/);
    assert.equal(fs.existsSync(path.join(files, "es", file)), false);
    const accepted = await post("apply", choices.filter(s => s.locale === "es"));
    assert.equal(accepted.status, 200);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(catalogRoot, "locales/es", file))), source);
    for (const dir of ["", "min"]) {
        assert.deepEqual(JSON.parse(fs.readFileSync(path.join(files, "es", dir, file))), source);
    }
    assert.equal((await post("apply", choices)).status, 400);
});
