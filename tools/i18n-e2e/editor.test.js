const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { fixture } = require("./fixture");

test("shared engagement imports preserve translations, undo and save once across locales", async t => {
    const { page, read, status, fits } = await fixture(t);
    const file = "js/data/speaking-engagements.json";
    const original = read(file).engagements;
    const first = original[0];
    const rows = [
        { issuer: first.name, date: first.date, title: "Speaker", description: "Updated", cvKey: first.cvKey, cvRevision: "a".repeat(64) },
        { issuer: "Test event", date: "2027-01", title: "Trainer", description: "New", cvKey: "b".repeat(64), cvRevision: "c".repeat(64) },
    ];
    await page.click('[title="speaking-engagements.json"]');
    await page.waitForSelector("#importExcel");
    await page.evaluate(rows => {
        document.querySelector("#speakerImportDialog").showModal();
        speakerImport.preview(rows);
    }, rows);
    await page.locator("#importRows section").first().locator("input").first().check();
    await page.click("#applyImport");
    await page.keyboard.press("Control+z");
    assert.ok(await page.isDisabled("#save"));
    await page.keyboard.press("Control+y");
    await page.click("#save");
    await status("Saved");
    const saved = read(file).engagements;
    assert.equal(saved.length, original.length + 1);
    assert.deepEqual(saved[0], { ...first, cvRevision: rows[0].cvRevision });
    assert.equal(saved.at(-1).description.en, "New");
    await page.click('#languages [data-language="es"]');
    await page.waitForFunction(() => state.language === "es");
    assert.equal(await page.textContent("#subtitle"), file);
    await page.click("#validate");
    await status("0 errors");
    await fits("#formEditor", 375);
});

function seedLegends(update) {
    const story = (id, title) => ({ id, title, img: "cadejo", link: "example.com/story" });
    update("tools/i18n-data/locales/en/legends.json", data => {
        data.legendsList.unshift(story("test-shared", "Original"), story("test-add", "New story"));
    });
    update("tools/i18n-data/locales/es/legends.json", data => {
        data.legendsList.push(story("test-local", "Solo local"), story("test-shared", "Original en español"));
    });
}

test("first visit opens the first file and later visits restore the last valid selection", async t => {
    const { page, open } = await fixture(t);
    const first = await page.locator("#files button").first().getAttribute("title");
    assert.equal(await page.textContent("#subtitle"), "js/i18n/en/" + first);
    await open("speaking", "es");
    await page.reload();
    await page.locator("#formEditor:not([hidden])").waitFor();
    assert.equal(await page.textContent("#subtitle"), "js/i18n/es/speaking.json");
    await page.evaluate(() => {
        const key = "i18n-manager.navigation.v1";
        const saved = JSON.parse(localStorage.getItem(key));
        localStorage.setItem(key, JSON.stringify({ ...saved, file: "gone.json" }));
    });
    await page.reload();
    await page.locator("#formEditor:not([hidden])").waitFor();
    assert.equal(await page.textContent("#subtitle"), "js/i18n/es/" + first);
});

test("editing, shortcuts, drag ordering and undo across a save", async t => {
    const { page, open, status, read } = await fixture(t);
    await open("books");
    const title = page.locator('[aria-label="booksList.0.title"]');
    const before = await title.inputValue();
    const items = page.locator(".record-nav button");
    const label = await items.first().textContent();
    await items.first().dragTo(items.nth(2));
    assert.equal(await items.nth(2).textContent(), label);
    await page.click("#undo");
    assert.equal(await items.first().textContent(), label);
    await title.fill("Browser test title");
    await page.keyboard.press("Control+z");
    assert.equal(await title.inputValue(), before);
    await page.keyboard.press("Control+Shift+z");
    await page.keyboard.press("Control+s");
    await status("Saved ");
    const saved = read("js/i18n/en/books.json");
    assert.equal(saved.booksList[0].title, "Browser test title");
    assert.deepEqual(saved, read("js/i18n/en/min/books.json"));
    assert.equal(read("tools/i18n-data/locales/en/books.json").booksList[0].title, "Browser test title");
    await page.click("#undo");
    await page.locator('#files button[title="events.json"]').click();
    await page.click("#promptCancel");
    assert.equal(await title.inputValue(), before);
    await page.click("#redo");
    assert.ok(await page.locator("#save").isDisabled());
    await page.click("#rawToggle");
    await page.fill("#rawEditor", "{");
    await page.keyboard.press("Control+z");
    assert.deepEqual(JSON.parse(await page.inputValue("#rawEditor")), saved);
});

test("malformed links cannot be saved and a correction updates the locale and both outputs", async t => {
    const { page, open, read, status, catalog } = await fixture(t);
    await open("legends");
    const source = "tools/i18n-data/locales/en/legends.json";
    const regular = "js/i18n/en/legends.json";
    const minified = "js/i18n/en/min/legends.json";
    const originals = [source, regular, minified].map(read);
    const link = page.locator('[aria-label="legendsList.0.link"]');
    await link.fill("https://example.com/incorrect");
    assert.equal(await link.getAttribute("aria-invalid"), "true");
    await page.click("#validate");
    assert.match(await page.locator("#auditResults[open] pre").textContent(), /expected a domain/);
    await page.locator("#auditResults button").click();
    await page.click("#save");
    await page.waitForFunction(() => document.querySelector("#status.error")?.textContent.includes("expected a domain"));
    assert.deepEqual([source, regular, minified].map(read), originals);
    await link.fill("example.com/corrected");
    await page.click("#save");
    await status("Saved ");
    for (const file of [source, regular, minified]) {
        assert.equal(read(file).legendsList[0].link, "example.com/corrected");
    }
    assert.equal(catalog.build(true), 0);
});

test("image selection, duplication, canceled deletion and persistent navigation", async t => {
    const { page, open, read } = await fixture(t);
    await open("books");
    const books = read("js/i18n/en/books.json").booksList;
    await page.getByText("Choose image", { exact: true }).click();
    const choice = page.locator("#pickerGrid button:not(.current-image)").first();
    const name = await choice.textContent();
    await choice.click();
    assert.equal(await page.inputValue('[aria-label="booksList.0.img"]'), name);
    await page.waitForFunction(() => document.querySelector(".image-preview img")?.naturalWidth > 0);
    await page.click("#undo");
    await page.getByText("Duplicate", { exact: true }).click();
    await page.fill("#promptValue", "test-copy");
    await page.click("#promptAccept");
    const items = page.locator(".record-nav button");
    await items.nth(books.length).waitFor();
    await page.getByText("Delete book", { exact: true }).click();
    await page.click("#promptCancel");
    assert.equal(await items.count(), books.length + 1);
    await page.click("#undo");
    await page.fill(".record-nav input", books[1].id);
    await page.locator(".record-nav button").first().click();
    const id = await page.locator(".collection textarea[readonly]").inputValue();
    await page.click("#toggleNavigation");
    await page.reload();
    await page.waitForSelector(".collection");
    assert.equal(await page.inputValue(".record-nav input"), books[1].id);
    assert.equal(await page.locator(".collection textarea[readonly]").inputValue(), id);
    assert.ok(await page.locator("#navigationPanel").isHidden());
});

test("all seven forms fit mobile, tablet and desktop layouts; services move between groups", async t => {
    const { page, open, fits } = await fixture(t);
    for (const file of ["books", "events", "legends", "basicInfo", "generics", "speaking", "extraInfo"]) {
        await open(file, "es");
        await page.locator(".reference:visible").first().waitFor();
        for (const width of [1440, 900, 390]) {
            await fits("#editorWrap", width);
            await fits(".toolbar", width);
        }
    }
    const first = page.locator(".service-groups section").first().locator("article");
    const size = await first.count();
    await page.locator(".service-groups select").first().selectOption("1");
    assert.equal(await first.count(), size - 1);
    await page.click("#undo");
    assert.equal(await first.count(), size);
});

test("shared catalog propagates defaults and preserves local overrides", async t => {
    const { page, open, fits, read, status, catalog } = await fixture(t, update => {
        update("tools/i18n-data/catalog.json", data => { data.booksList["test-cover"] = { img: "en/HP" }; });
        for (const language of ["en", "es"]) {
            update("tools/i18n-data/locales/" + language + "/books.json", data => {
                const book = { id: "test-cover", title: "Test book", author: "Example", link: "example.com" };
                if (language === "es") book.img = "es/HP";
                data.booksList.unshift(book);
            });
        }
    });
    await open("books");
    const original = read("js/i18n/es/books.json").booksList[0].img;
    await page.click("#catalogButton");
    await page.fill("#catalogSearch", "booksList[test-cover].img");
    await page.locator("#catalogItems button").first().click();
    await fits("#catalogDialog", 390);
    await page.fill("#catalogValue", "en/ai");
    await page.click("#catalogApply");
    await status("Default saved");
    assert.equal(read("js/i18n/en/books.json").booksList[0].img, "en/ai");
    assert.equal(read("js/i18n/es/books.json").booksList[0].img, original);
    await open("books", "es");
    const field = page.locator(".field").filter({ has: page.locator('[aria-label="booksList.0.img"]') });
    await field.getByText("Use default").click();
    await page.click("#save");
    await status("Saved ");
    assert.equal(read("tools/i18n-data/locales/es/books.json").booksList[0].img, undefined);
    assert.equal(read("js/i18n/es/min/books.json").booksList[0].img, "en/ai");
    assert.equal(catalog.build(true), 0);
});

test("sync detects stale selections before writing, then creates a file and retains locale-only records", async t => {
    const { page, root, open, fits, read, catalog } = await fixture(t, seedLegends);
    const target = path.join(root, "js/i18n/qa");
    fs.mkdirSync(target);
    await open("legends");
    const dialog = page.locator("#syncDialog");
    async function select() {
        await page.click("#syncMissing");
        await dialog.waitFor();
        assert.equal(await dialog.locator(":checked").count(), 0);
        const es = dialog.locator("section").filter({ hasText: "EN → ES" });
        await page.fill("#syncFilter", "test-add");
        await es.getByText("Select visible additions").click();
        await page.fill("#syncFilter", "");
        await dialog.locator("section").filter({ hasText: "EN → QA" }).getByText("Create file · legends.json", { exact: true }).click();
        await page.click("#syncNext");
        assert.equal(await dialog.locator(".sync-row:visible").count(), 2);
    }
    await select();
    await fits("#syncPlans", 390);
    fs.appendFileSync(path.join(root, "js/i18n/es/legends.json"), " ");
    await page.click("#syncNext");
    await page.waitForFunction(() => document.querySelector("#syncCount").textContent.includes("changed since"));
    assert.ok(!fs.existsSync(path.join(target, "legends.json")));
    await page.click("#syncCancel");
    await select();
    await page.click("#syncNext");
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(read("js/i18n/qa/min/legends.json"), read("js/i18n/en/legends.json"));
    const ids = read("js/i18n/es/legends.json").legendsList.map(row => row.id);
    assert.ok(ids.includes("test-add") && ids.includes("test-local"));
    assert.equal(catalog.build(true), 0);
});

test("reviews follow IDs after reordering and signal changed English content", async t => {
    const { page, fits, read, update, catalog } = await fixture(t, seedLegends);
    await page.click("#dashboard");
    const review = page.locator('[title="Review es/legends.json"]');
    await review.click();
    const entry = page.locator("#reviewRows section").filter({ hasText: "legendsList[test-shared]" });
    await entry.locator("input").check();
    await page.click("#reviewApprove");
    await page.waitForFunction(() => document.querySelector("#reviewTotals").textContent.includes("Reviewed 1"));
    await page.selectOption("#reviewFilter", "Missing");
    await page.locator("#reviewRows section").filter({ hasText: "legendsList[test-add]" }).locator("input").check();
    assert.ok(await page.locator("#reviewApprove").isDisabled());
    await page.click("#reviewExclude");
    await page.waitForFunction(() => document.querySelector("#reviewTotals").textContent.includes("Excluded 1"));
    await page.click("#reviewClose");
    update("tools/i18n-data/locales/en/legends.json", data => {
        data.legendsList.find(row => row.id === "test-shared").title += " updated";
    });
    catalog.build();
    await review.click();
    await page.selectOption("#reviewFilter", "Outdated");
    await fits("#reviewRows", 390);
    await entry.locator("button").click();
    const index = read("js/i18n/es/legends.json").legendsList.findIndex(row => row.id === "test-shared");
    assert.equal(await page.locator(".focused-field textarea").getAttribute("aria-label"), "legendsList." + index + ".title");
});
