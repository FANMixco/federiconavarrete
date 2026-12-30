const test = require("node:test");
const assert = require("node:assert/strict");
const { reviewFile, decide } = require("./review");

const book = (id, title) => ({ id, title, author: "Author", link: "example.com", img: "en/HP" });
const english = { booksList: [book("a", "One"), book("b", "Two")] };
const local = { booksList: [book("b", "Dos"), book("a", "Uno")] };
const review = (source = english, target = local, saved = {}) => reviewFile(source, target, "books.json", saved);
function mark(report, label, status = "Reviewed", previous = {}) {
    const row = report.rows.find(entry => entry.label === label);
    return decide(report, previous, { status, version: report.version, keys: [row.key] });
}

test("approvals track IDs across reordering and distinguish edits by language", () => {
    const initial = review();
    assert.deepEqual(initial.counts, { Unreviewed: 2, Shared: 2 });
    const saved = mark(initial, "booksList[a].title");
    const moved = { booksList: [...local.booksList].reverse() };
    const approved = review(english, moved, saved);
    assert.equal(approved.counts.Reviewed, 1);
    assert.deepEqual(approved.rows.find(row => row.status === "Reviewed").focus, ["booksList", 0, "title"]);
    assert.equal(review({ booksList: [book("a", "First")] }, moved, saved).counts.Outdated, 1);
    assert.equal(review(english, { booksList: [book("a", "Primero")] }, saved).counts.Changed, 1);
    const blank = review(english, { booksList: [book("a", " "), book("b", "Dos")] }, saved);
    assert.deepEqual(blank.rows.filter(row => row.status === "Missing").map(row => row.label), ["booksList[a].title"]);
});

test("missing and local-only content can be excluded and restored, never approved", () => {
    const target = { booksList: [book("local", "Local")] };
    const report = review(english, target);
    for (const field of ["booksList[a].title", "booksList[local]"]) {
        assert.throws(() => mark(report, field), /exclude/);
        const saved = mark(report, field, "Excluded");
        const excluded = review(english, target, saved);
        assert.equal(excluded.counts.Excluded, 1);
        assert.deepEqual(mark(excluded, field, "Reset", saved), {});
    }
});

test("unchanged English copies require review and stale decisions are rejected", () => {
    const initial = review(english, english);
    assert.equal(initial.counts.Unreviewed, 2);
    const saved = mark(initial, "booksList[a].title");
    const current = review(english, english, saved);
    assert.throws(() => decide(current, saved, {
        status: "Excluded", version: initial.version, keys: [initial.rows[0].key],
    }), /changed/);
    assert.throws(() => decide(current, saved, {
        status: "Reviewed", version: current.version, keys: ["invalid"],
    }), /Unknown/);
});

test("ungrouped text lists are reviewed together and metadata never mutates translations", () => {
    const en = { aboutDesc: ["First", "Second"] };
    const es = { aboutDesc: ["Uno", "Dos"] };
    const first = reviewFile(en, es, "generics.json");
    const saved = mark(first, "aboutDesc");
    assert.equal(first.rows.length, 1);
    assert.deepEqual(es.aboutDesc, ["Uno", "Dos"]);
    assert.equal(reviewFile(en, { aboutDesc: ["Dos", "Uno"] }, "generics.json", saved).counts.Changed, 1);
});
