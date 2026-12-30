const test = require("node:test");
const assert = require("node:assert/strict");
const { validate, preview, templates } = require("./public/model");
const { coverage } = require("./public/model");
const book = id => ({ ...templates.booksList, id, title: id });
const source = { booksList: [book("a"), book("b")] };

test("service groups preserve the website's nested array shape", () => {
    const data = { awardsList: [], personalProjects: [], servicesList: { services: [] } };
    const service = { title: "Workshops", icon: "speaker", link: "example.com" };
    data.servicesList.services = [[service], []];
    validate(data, "extraInfo.json");
    for (const invalid of [[service], [[{ title: "Incomplete" }]], [null]]) {
        data.servicesList.services = invalid;
        assert.throws(() => validate(data, "extraInfo.json"), /service group/);
    }
});

test("nested sync matches records even when their social IDs are empty", () => {
    const profile = recordId => ({ recordId, id: "", title: "Test", icon: "test", link: "example.com", isIcon: false, externalClass: "iconFooter" });
    const data = { personalProjects: [], awardsList: [], socialBasicList: { socialMedia: [profile("a"), profile("b")] } };
    const local = structuredClone(data);
    local.socialBasicList.socialMedia.reverse();
    delete local.socialBasicList.socialMedia[0].title;
    const plan = preview(data, local, "extraInfo.json");
    assert.deepEqual(plan.additions, ["socialBasicList.socialMedia[b].title"]);
    assert.equal(plan.value.socialBasicList.socialMedia[1].title, "Test");
    assert.deepEqual(coverage(data, plan.value, "extraInfo.json").gaps, plan.additions);
    plan.value.socialBasicList.socialMedia[0].recordId = "a";
    assert.throws(() => validate(plan.value, "extraInfo.json"), /duplicate/);
});

test("coverage separates unmatched records from blank fields and skips metadata", () => {
    const target = { booksList: [book("c"), { ...book("a"), title: "  " }] };
    const report = coverage(source, target, "books.json");
    assert.equal(report.total, 2);
    assert.equal(report.filled, 0);
    assert.deepEqual(report.review, ["booksList · missing b", "booksList · local only c"]);
});

test("preview matches by ID, preserves translations and does not mutate inputs", () => {
    const target = { booksList: [book("b"), { id: "a", title: "Traduit" }] };
    const plan = preview(source, target, "books.json");
    assert.deepEqual(plan.additions, ["booksList[a].img", "booksList[a].author", "booksList[a].link"]);
    assert.equal(plan.value.booksList[1].title, "Traduit");
    assert.equal(target.booksList[1].img, undefined);
    assert.equal(plan.value.booksList[0].id, "b");
});

test("duplicate or absent identities block sync", () => {
    for (const id of ["a", undefined, ""]) {
        assert.throws(() => preview(source, { booksList: [book("a"), book(id)] }, "books.json"), /ID/);
    }
    assert.throws(() => validate({ booksList: [{ id: "a" }] }, "books.json"), /title/);
});

test("locale-only items, unkeyed arrays and conflicting types are untouched", () => {
    const target = { booksList: [book("c")], other: [{ local: true }], title: false };
    const plan = preview({ ...source, other: [{ text: "x" }], title: "Test" }, target, "books.json");
    assert.deepEqual(plan.value, target);
    assert.equal(plan.conflicts.length, 5);
});
