const fs = require("node:fs");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { once } = require("node:events");
const { before, after } = require("node:test");
const assert = require("node:assert/strict");

// Support both repository-local browser installs and Playwright's standard cache.
if (fs.existsSync(path.join(__dirname, "node_modules/playwright-core/.local-browsers"))) {
    process.env.PLAYWRIGHT_BROWSERS_PATH ??= "0";
}
const { chromium } = require("playwright");
const repo = path.resolve(__dirname, "../..");
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function fixture(t, seed) {
    const root = fs.mkdtempSync(path.join(tmpdir(), "i18n-browser-"));
    let server, context;
    const errors = [];
    t.after(async () => {
        try {
            await context?.close();
            if (server?.listening) await new Promise(resolve => server.close(resolve));
        } finally {
            fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
        }
        assert.deepEqual(errors, [], "Unexpected browser errors: " + errors.join("\n"));
    });
    for (const dir of ["tools/i18n-manager", "tools/i18n-data", "js/i18n", "js/data", "img/books", "img/events", "img/legends", "img/mybook"]) {
        fs.cpSync(path.join(repo, dir), path.join(root, dir), {
            recursive: true,
            filter: src => !["reviews", "node_modules"].includes(path.basename(src)) && !fs.lstatSync(src).isSymbolicLink(),
        });
    }
    const manager = path.join(root, "tools/i18n-manager");
    const catalog = require(path.join(manager, "catalog.js")).createCatalog(root);
    const read = relative => JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));
    function update(relative, edit) {
        const data = read(relative);
        edit(data);
        fs.writeFileSync(path.join(root, relative), JSON.stringify(data));
    }
    if (seed) {
        seed(update);
        catalog.build();
    }
    server = require(path.join(manager, "server.js")).server;
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.route("**/*", route => {
        if (new URL(route.request().url()).origin === origin) return route.continue();
        errors.push("Unexpected external request: " + route.request().url());
        return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("dialog", dialog => {
        errors.push("Unexpected native dialog: " + dialog.type());
        return dialog.dismiss();
    });
    await page.goto(origin);
    await page.locator("#formEditor:not([hidden])").waitFor();
    async function open(file, lang = "en") {
        const language = page.locator('#languages button[data-language="' + lang + '"]');
        if (!(await language.evaluate(button => button.classList.contains("active")))) {
            await language.click();
            await page.waitForFunction(locale => document.querySelector("#languages .active")?.dataset.language === locale, lang);
        }
        if (await page.textContent("#subtitle") === "js/i18n/" + lang + "/" + file + ".json") return;
        await page.locator('#files button[title="' + file + '.json"]').click();
        await page.waitForFunction(expected => document.querySelector("#subtitle").textContent === expected,
            "js/i18n/" + lang + "/" + file + ".json");
    }
    const status = text => page.waitForFunction(prefix => document.querySelector("#status").textContent.startsWith(prefix), text);
    async function fits(selector, width) {
        await page.setViewportSize({ width, height: 860 });
        const overflow = await page.locator(selector).evaluate(node => node.scrollWidth - node.clientWidth);
        assert.ok(overflow <= 1, selector + " overflows by " + overflow + "px at " + width + "px");
    }
    return { page, root, catalog, read, update, open, status, fits };
}
module.exports = { fixture };
