const fs = require("node:fs");
const path = require("node:path");
const { validLink } = require("./audit");

function collectLinks(value, location, links) {
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
        const field = location + "." + key;
        if (key === "link" || key === "externalLink") {
            const absolute = key === "externalLink";
            if (!validLink(child, absolute)) continue;
            const url = new URL(absolute ? child : "https://" + child);
            url.hash = "";
            if (!links.has(url.href)) links.set(url.href, []);
            links.get(url.href).push(field);
        } else {
            collectLinks(child, field, links);
        }
    }
}

async function checkLink(url, request = fetch) {
    try {
        for (const method of ["HEAD", "GET"]) {
            const response = await request(url, { method, signal: AbortSignal.timeout(10000) });
            await response.body?.cancel();
            if (response.ok) return "ok";
            if (method === "HEAD" && [404, 405, 410, 501].includes(response.status)) continue;
            if ([404, 410].includes(response.status)) return "broken " + response.status;
            return "unverified " + response.status;
        }
    } catch (error) {
        return "unverified " + error.message;
    }
}

async function main() {
    const root = path.join(__dirname, "../../js/i18n");
    const links = new Map();
    for (const locale of fs.readdirSync(root, { withFileTypes: true })) {
        if (!locale.isDirectory()) continue;
        const dir = path.join(root, locale.name);
        for (const file of fs.readdirSync(dir).filter(name => name.endsWith(".json"))) {
            collectLinks(JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")), locale.name + "/" + file, links);
        }
    }
    let broken = 0, unverified = 0;
    for (const [url, fields] of links) {
        const status = await checkLink(url);
        if (status === "ok") continue;
        if (status.startsWith("broken")) broken++;
        else unverified++;
        console.log(status, new URL(url).hostname, fields.join(", "));
    }
    console.log(links.size + " unique URLs · " + broken + " broken · " + unverified + " unverified");
    if (broken) process.exitCode = 1;
}

if (require.main === module) main();
module.exports = { collectLinks, checkLink };
