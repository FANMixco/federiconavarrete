const fs = require("fs");
const http = require("http");
const path = require("path");
const { URL } = require("url");

const model = require("./public/model");
const { audit } = require("./audit");
const { replaceFiles } = require("./storage");
const { planSync } = require("./sync");
const { reviewFile, decide } = require("./review");
const { createHash } = require("node:crypto");
const ROOT = path.resolve(__dirname, "..", "..");
const catalog = require("./catalog").createCatalog(ROOT);
const I18N_DIR = path.join(ROOT, "js", "i18n");
const PUBLIC_DIR = path.join(__dirname, "public");
const START_PORT = Number(process.env.PORT || process.env.I18N_PORT || 4173);

const MIME_TYPES = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
};

function send(res, status, body, contentType = "application/json") {
    res.writeHead(status, {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
    });
    res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function fail(res, status, message) {
    send(res, status, { error: message });
}

function safeName(value, label) {
    if (!/^[a-zA-Z0-9_-]+$/.test(value || "")) {
        throw new Error(`${label} can only contain letters, numbers, hyphens, and underscores.`);
    }

    return value;
}

function languagePath(language) {
    return path.join(I18N_DIR, safeName(language, "Language"));
}

function filePath(language, file) {
    const normalized = safeName(file.replace(/\.json$/i, ""), "File");
    return path.join(languagePath(language), `${normalized}.json`);
}

function minFilePath(language, file) {
    const normalized = safeName(file.replace(/\.json$/i, ""), "File");
    return path.join(languagePath(language), "min", `${normalized}.json`);
}

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, "utf8"));
}

function listLanguages() {
    if (!fs.existsSync(I18N_DIR)) {
        return [];
    }

    return fs
        .readdirSync(I18N_DIR, { withFileTypes: true })
        .filter((item) => item.isDirectory() && item.name !== "min")
        .map((item) => item.name)
        .sort((a, b) => a.localeCompare(b));
}

function listFiles(language) {
    const dir = languagePath(language);
    if (!fs.existsSync(dir)) {
        return [];
    }

    return fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((item) => item.isFile() && item.name.endsWith(".json"))
        .map((item) => item.name)
        .sort((a, b) => a.localeCompare(b));
}

function pairEntries(language, file, data) {
    const source = filePath(language, file);
    const target = minFilePath(language, file);
    const name = path.basename(source);
    model.validate(data, name);
    const { errors } = audit(data, name);
    if (errors.length) throw Error(errors.join(" · "));
    return [
        [source, JSON.stringify(data, null, "\t") + "\n"],
        [target, JSON.stringify(data)],
        ...catalog.localEntries(language, name, data),
    ];
}

function savePair(language, file, data) {
    const entries = pairEntries(language, file, data);
    replaceFiles(entries);
    return path.relative(ROOT, entries[1][0]);
}

function syncFiles(body, apply) {
    const languages = listLanguages();
    const { language, file, original, selections } = body;
    if (!languages.includes(language) || !listFiles(language).includes(file)) throw Error("Unknown sync source.");
    const content = fs.readFileSync(filePath(language, file), "utf8");
    if (content !== original) throw Error("Source changed on disk. Reload it before syncing.");
    if (catalog.managed(file)) catalog.verify(language, file);
    const source = JSON.parse(content);
    const targets = languages.filter(locale => locale !== language);
    const plans = [], writes = [];
    if (apply && (!Array.isArray(selections) || !selections.length ||
        new Set(selections.map(s => s.locale)).size !== selections.length ||
        selections.some(s => !targets.includes(s.locale)))) throw Error("Invalid target languages.");
    for (const locale of targets) {
        const selected = apply && selections.find(s => s.locale === locale);
        if (apply && !selected) continue;
        try {
            const sourcePath = filePath(locale, file);
            const minPath = minFilePath(locale, file);
            const read = name => fs.existsSync(name) ? fs.readFileSync(name, "utf8") : null;
            const current = read(sourcePath);
            const minified = read(minPath);
            const version = createHash("sha256").update(JSON.stringify([locale, file, content, current, minified])).digest("hex");
            if (apply && version !== selected.version) throw Error("Files changed since preview. Reopen the preview.");
            if (current === null && minified !== null) throw Error("Only a minified file exists. Restore its source first.");
            const plan = planSync(source, current === null ? undefined : JSON.parse(current), file);
            if (apply) {
                writes.push(...pairEntries(locale, file, plan.apply(selected.indices)));
            } else {
                plans.push({ locale, version, changes: plan.changes, review: plan.review });
            }
        } catch (error) {
            if (apply) throw Error(locale + " · " + error.message);
            plans.push({ locale, changes: [], review: [error.message] });
        }
    }
    if (apply) replaceFiles(writes);
    return apply ? { updated: selections.map(s => s.locale) } : { plans };
}

function minifyFile(language, file) {
    const source = filePath(language, file);
    const target = minFilePath(language, file);

    if (!fs.existsSync(source)) {
        throw new Error(`Missing source file: ${path.relative(ROOT, source)}`);
    }

    const data = readJson(source);
    if (catalog.managed(file)) catalog.verify(language, file);
    model.validate(data, file);
    const { errors } = audit(data, file);
    if (errors.length) throw Error(errors.join(" · "));
    replaceFiles([[target, JSON.stringify(data)]]);

    return path.relative(ROOT, target);
}

function minifyLanguage(language) {
    return listFiles(language).map((file) => minifyFile(language, file));
}

function minifyAll() {
    return listLanguages().flatMap((language) => minifyLanguage(language));
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        let body = "";

        req.setEncoding("utf8");
        req.on("data", (chunk) => {
            body += chunk;
            if (body.length > 10 * 1024 * 1024) {
                reject(new Error("Request body is too large."));
                req.destroy();
            }
        });

        req.on("end", () => {
            try {
                resolve(body ? JSON.parse(body) : {});
            } catch {
                reject(new Error("Request body is not valid JSON."));
            }
        });
        req.on("error", reject);
    });
}

function reviews(body, save) {
    const { language, file } = body;
    if (language === "en" || !listLanguages().includes(language) || !listFiles("en").includes(file) ||
        !listFiles(language).includes(file)) throw Error("Choose a translated file with an English reference.");
    const source = readJson(filePath("en", file));
    const target = readJson(filePath(language, file));
    const metadata = path.join(__dirname, "reviews", language, file);
    const previous = fs.existsSync(metadata) ? readJson(metadata) : {};
    const defaults = catalog.managed(file) ? catalog.load() : null;
    let report = reviewFile(source, target, file, previous, defaults);
    if (save) {
        const next = decide(report, previous, body);
        replaceFiles([[metadata, JSON.stringify(next, null, 2) + "\n"]]);
        report = reviewFile(source, target, file, next, defaults);
    }
    return body.summary ? { counts: report.counts } : report;
}

function availableImages(collection) {
    const root = path.join(ROOT, "img");
    const entries = folder => fs.readdirSync(path.join(root, folder), { withFileTypes: true });
    const names = (folder, pattern) => entries(folder)
        .filter(item => item.isFile() && pattern.test(item.name))
        .map(item => item.name.slice(0, -5));
    switch (collection) {
        case "booksList":
            return entries("books").filter(item => item.isDirectory() && /^[\w-]+$/.test(item.name))
                .flatMap(item => names("books/" + item.name, /^[\w-]+\.webp$/).map(name => item.name + "/" + name));
        case "booksStories": return names("mybook", /^[\w-]+\.webp$/);
        case "legendsList": return names("legends", /^[\w-]+\.webp$/);
        case "seenOn": return names("events", /^contest-[\w-]+\.webp$/).map(name => name.slice(8));
        default: throw Error("Unknown image collection.");
    }
}

function routeApi(req, res, url) {
    const segments = url.pathname.split("/").filter(Boolean);

    return readBody(req)
        .then((body) => {
            if (url.pathname === "/api/engagements") {
                const source = path.join(ROOT, "js", "data", model.engagementFile);
                const content = fs.readFileSync(source, "utf8");
                if (req.method === "GET") return send(res, 200, { content });
                if (req.method !== "PUT") return fail(res, 405, "Unsupported method.");
                if (content !== body.original) return fail(res, 409, "Engagements changed on disk. Reload before saving.");
                const data = JSON.parse(body.content);
                model.validate(data, model.engagementFile);
                replaceFiles([[source, JSON.stringify(data, null, "\t") + "\n"]]);
                return send(res, 200, { saved: path.relative(ROOT, source) });
            }
            if (req.method === "GET" && segments[1] === "images") {
                const images = availableImages(segments[2]).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
                return send(res, 200, { images });
            }
            if (req.method === "POST" && ["/api/catalog", "/api/catalog/save"].includes(url.pathname)) {
                const languages = listLanguages().filter(lang => listFiles(lang).includes(body.file));
                const save = url.pathname.endsWith("/save");
                if (save && !body.change) throw Error("Select a catalog field.");
                send(res, 200, catalog.edit(body.file, languages, save ? body.change : null));
                return;
            }
            if (req.method === "POST" && ["/api/review", "/api/review/save"].includes(url.pathname)) {
                send(res, 200, reviews(body, url.pathname === "/api/review/save"));
                return;
            }
            if (req.method === "POST" && ["/api/sync/preview", "/api/sync/apply"].includes(url.pathname)) {
                send(res, 200, syncFiles(body, url.pathname === "/api/sync/apply"));
                return;
            }
            if (req.method === "POST" && url.pathname === "/api/validate") {
                const file = path.basename(filePath(body.language, body.file));
                const reference = filePath("en", file);
                model.validate(body.data, file);
                const english = body.language !== "en" && fs.existsSync(reference) ? readJson(reference) : undefined;
                send(res, 200, audit(body.data, file, english));
                return;
            }
            if (req.method === "GET" && url.pathname === "/api/state") {
                const languages = listLanguages();
                send(res, 200, {
                    languages,
                    filesByLanguage: Object.fromEntries(languages.map((language) => [language, listFiles(language)])),
                });
                return;
            }

            if (req.method === "GET" && segments[1] === "json") {
                const language = safeName(segments[2], "Language");
                const file = safeName((segments[3] || "").replace(/\.json$/i, ""), "File");
                const source = filePath(language, file);

                if (!fs.existsSync(source)) {
                    fail(res, 404, "JSON file was not found.");
                    return;
                }

                const defaults = catalog.managed(file + ".json") ? catalog.load() : null;
                send(res, 200, {
                    content: fs.readFileSync(source, "utf8"),
                    defaults: defaults ? Object.fromEntries(model.paths(file + ".json")
                        .map(key => [key, defaults[key] || {}])) : undefined,
                    minified: fs.existsSync(minFilePath(language, file)),
                });
                return;
            }

            if (req.method === "POST" && url.pathname === "/api/languages") {
                const language = safeName(body.language, "Language");
                const dir = languagePath(language);

                if (fs.existsSync(dir)) {
                    fail(res, 409, "Language already exists.");
                    return;
                }

                fs.mkdirSync(path.join(dir, "min"), { recursive: true });
                send(res, 201, { language });
                return;
            }

            if (req.method === "POST" && segments[1] === "files") {
                const language = safeName(segments[2], "Language");
                if (body.file?.replace(/\.json$/i, "") + ".json" === model.engagementFile) throw Error("Reserved shared file.");
                const file = safeName((body.file || "").replace(/\.json$/i, ""), "File");
                const target = filePath(language, file);

                if (!fs.existsSync(languagePath(language))) {
                    fail(res, 404, "Language was not found.");
                    return;
                }

                if (fs.existsSync(target)) {
                    fail(res, 409, "File already exists.");
                    return;
                }

                const initial = Object.fromEntries((model.collections[file + ".json"] || []).map(key => [key, []]));
                savePair(language, file, initial);
                send(res, 201, { file: `${file}.json` });
                return;
            }

            if (req.method === "PUT" && segments[1] === "json") {
                const language = safeName(segments[2], "Language");
                const file = safeName((segments[3] || "").replace(/\.json$/i, ""), "File");
                const data = JSON.parse(body.content);
                const source = filePath(language, file);

                if (!fs.existsSync(languagePath(language))) {
                    fail(res, 404, "Language was not found.");
                    return;
                }

                if (!fs.existsSync(source) || body.original !== fs.readFileSync(source, "utf8")) {
                    fail(res, 409, "File changed on disk. Reload before saving.");
                    return;
                }
                const minified = [savePair(language, file, data)];
                send(res, 200, { saved: path.relative(ROOT, source), minified });
                return;
            }

            if (req.method === "POST" && url.pathname === "/api/minify") {
                const minified = body.language ? minifyLanguage(safeName(body.language, "Language")) : minifyAll();
                send(res, 200, { minified });
                return;
            }

            fail(res, 404, "Route was not found.");
        })
        .catch((error) => fail(res, 400, error.message));
}

function routeStatic(req, res, url) {
    if (req.method !== "GET") {
        fail(res, 405, "Method is not allowed.");
        return;
    }

    const requestPath = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
    if (/^\/preview\/(?:books\/[\w-]+|events|legends|mybook)\/[\w-]+\.webp$/.test(requestPath)) {
        const image = path.join(ROOT, "img", requestPath.slice(9));
        if (!fs.existsSync(image)) return fail(res, 404, "Image unavailable.");
        return send(res, 200, fs.readFileSync(image), "image/webp");
    }
    const target = path.normalize(path.join(PUBLIC_DIR, requestPath));

    if (!target.startsWith(PUBLIC_DIR) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
        fail(res, 404, "Page was not found.");
        return;
    }

    send(res, 200, fs.readFileSync(target), MIME_TYPES[path.extname(target)] || "application/octet-stream");
}

const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.pathname.startsWith("/api/")) {
        routeApi(req, res, url);
        return;
    }

    routeStatic(req, res, url);
});

function listen(port, attemptsLeft = 20) {
    server.once("error", (error) => {
        if (error.code === "EADDRINUSE" && attemptsLeft > 0) {
            listen(port + 1, attemptsLeft - 1);
            return;
        }

        throw error;
    });

    server.listen(port, () => {
        console.log(`i18n manager running at http://localhost:${port}`);
    });
}

if (require.main === module) listen(START_PORT);
module.exports = { server };
