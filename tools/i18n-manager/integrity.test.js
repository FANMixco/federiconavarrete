const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { audit, validLink } = require("./audit");
const { replaceFiles } = require("./storage");
const { collectLinks, checkLink } = require("./links");

test("live link checks deduplicate and distinguish unavailable from unverified links", async () => {
    const links = new Map();
    collectLinks([{ link: "example.com" }, { externalLink: "https://example.com/#intro" }, { link: "#" }], "file", links);
    assert.equal(links.size, 1);
    assert.equal(links.get("https://example.com/").length, 2);
    const request = status => async () => new Response(null, { status });
    assert.equal(await checkLink("url", request(404)), "broken 404");
    assert.equal(await checkLink("url", request(403)), "unverified 403");
    assert.equal(await checkLink("url", (_, options) => request(options.method === "HEAD" ? 405 : 200)()), "ok");
});

test("links are checked against the website's URL construction", () => {
    assert.ok(validLink("bit.ly/example"));
    assert.ok(validLink("https://example.com", true));
    for (const link of ["https://example.com", "https://https://example.com", "_blank", "bad link", "javascript:void(0)"]) {
        assert.equal(validLink(link), false);
    }
    const swapped = { awardsList: [{ id: "oxford", type: "example.com", link: "_blank" }] };
    assert.equal(audit(swapped, "extraInfo.json").errors.length, 2);
});

test("quality warnings preserve context and match reordered records", () => {
    const english = { booksList: [{ id: "a", title: "Hi {name}" }, { id: "b", title: "Other" }] };
    const local = { booksList: [{ id: "b", title: " Other " }, { id: "a", title: "Hola" }] };
    const { warnings } = audit(local, "books.json", english);
    assert.ok(warnings.some(x => x.includes("booksList[a].title · placeholders")));
    assert.ok(warnings.some(x => x.includes("booksList[b].title · leading")));
    assert.ok(warnings.some(x => x.includes("invalid image")));
});

function fixture(t) {
    const dir = fs.mkdtempSync(join(tmpdir(), "translation-test-"));
    const files = [join(dir, "source.json"), join(dir, "min", "source.json")];
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return { dir, files, entries: files.map(file => [file, "新しい"]) };
}

test("replacement failure restores both originals and clears temporary files", t => {
    const { dir, files, entries } = fixture(t);
    replaceFiles(files.map(file => [file, "old"]));
    const io = Object.create(fs);
    io.renameSync = (from, to) => {
        if (to === files[1]) throw Error("simulated failure");
        fs.renameSync(from, to);
    };
    assert.throws(() => replaceFiles(entries, io), /simulated failure/);
    for (const file of files) assert.equal(fs.readFileSync(file, "utf8"), "old");
    assert.ok(!fs.readdirSync(dir, { recursive: true }).some(name => name.endsWith(".tmp")));
    replaceFiles(entries);
    for (const file of files) assert.equal(fs.readFileSync(file, "utf8"), "新しい");
});

test("failure during first creation leaves neither file behind", t => {
    const { files, entries } = fixture(t);
    const io = Object.create(fs);
    io.renameSync = (from, to) => {
        if (to === files[1]) throw Error("cannot install minified output");
        fs.renameSync(from, to);
    };
    assert.throws(() => replaceFiles(entries, io), /cannot install/);
    assert.ok(files.every(file => !fs.existsSync(file)));
});
