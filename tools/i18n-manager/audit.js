const fs = require("node:fs");
const path = require("node:path");
const model = require("./public/model");

function validLink(value, absolute = false) {
    if (typeof value !== "string" || /[\s<>"\\]/.test(value)) return false;
    if (absolute ? !/^https?:\/\//i.test(value) : /^(?:[a-z]+:|\/)/i.test(value)) return false;
    try {
        const url = new URL(absolute ? value : "https://" + value);
        return !url.username && !url.password && url.hostname.includes(".") && !url.hostname.includes("..");
    } catch {
        return false;
    }
}

function audit(data, file, reference, root = path.resolve(__dirname, "../..")) {
    const errors = [], warnings = [];
    const images = {
        booksList: ["books/", "img", "jpg"],
        booksStories: ["mybook/", "image", "png"],
        seenOn: ["events/contest-", "image", "png"],
        legendsList: ["legends/", "img", "jpg"],
        "articlesList.articles": ["articles/", "imgBasicName", "jpg", ["", "_small", "_medium"]],
        "newsArticlesList.articles": ["articles/", "imgBasicName", "jpg", ["_small", "_medium"]],
        "organizedEvents.events": ["portfolio/", "imgBasicName", "jpg", ["", "_small", "_medium"]],
        "presentationsLinks.presentations": ["portfolio/", "imgBasicName", "jpg", ["", "_small", "_medium"]],
    };
    const tokens = text => (text.match(/\{\{?\w+\}\}?|%(?:\d+\$)?[sd]/g) || []).sort().join(" ");
    function visit(value, ref, location, collection, key) {
        if (Array.isArray(value)) {
            const keyed = model.paths(file).includes(location);
            const id = model.identity(location);
            value.forEach((item, index) => {
                const match = keyed && Array.isArray(ref) ? ref.find(row => row[id] === item[id]) : undefined;
                visit(item, match, location + "[" + (keyed ? item[id] : index) + "]", location, index);
            });
        } else if (value && typeof value === "object") {
            if (collection === "awardsList" && !["_blank", "img", "iframe"].includes(value.type)) {
                errors.push(location + ".type · expected _blank, img or iframe");
            }
            // The mass media carousel excludes list-only entries with slash-separated names.
            const listOnly = collection === "newsArticlesList.articles" && value.imgBasicName?.includes("/");
            if (collection === "reviewsList.reviews" && (!/^img\/photos\/[\w.-]+\.(?:jpg|jpeg|png|webp)$/i.test(value.img) ||
                !fs.existsSync(path.join(root, value.img)))) warnings.push(location + " · check photo " + value.img);
            if (Object.hasOwn(images, collection) && !listOnly) {
                const [prefix, field, fallback, sizes = [""]] = images[collection];
                const name = value[field];
                const base = "img/" + prefix + name;
                if (!name || !/^[\w-]+(?:\/[\w-]+)?$/.test(name)) {
                    warnings.push(location + "." + field + " · missing or invalid image name");
                } else {
                    for (const size of sizes) {
                        for (const ext of ["webp", fallback]) {
                            const asset = base + size + "." + ext;
                            if (!fs.existsSync(path.join(root, asset))) warnings.push(location + " · missing " + asset);
                        }
                    }
                }
            }
            for (const [prop, child] of Object.entries(value)) {
                visit(child, ref?.[prop], location ? location + "." + prop : prop, null, prop);
            }
        } else if (key === "link" || key === "externalLink") {
            if (value === "" || value === "#") {
                if (key === "link" && !location.startsWith("awardsList[")) warnings.push(location + " · empty link");
            } else if (!validLink(value, key === "externalLink")) {
                errors.push(location + (key === "link" ? " · expected a domain and path without https://" : " · expected an HTTP(S) URL"));
            }
        } else if (typeof value === "string") {
            if (typeof ref === "string" && ref.trim() && !value.trim()) warnings.push(location + " · blank translation");
            if (typeof ref === "string" && tokens(ref) !== tokens(value)) warnings.push(location + " · placeholders differ from English");
            if (value && value !== value.trim()) warnings.push(location + " · leading or trailing whitespace");
            if (/\uFFFD/.test(value)) warnings.push(location + " · replacement character");
            if (key === "youTubeID" && !/^[\w-]{11}$/.test(value)) warnings.push(location + " · check video ID");
        }
    }
    visit(data, reference, "", null, "");
    return { errors, warnings };
}
module.exports = { audit, validLink };
