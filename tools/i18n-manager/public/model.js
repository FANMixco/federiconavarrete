const translationModel = (() => {
    const engagementFile = "speaking-engagements.json";
    const choices = {
        category: ["technology", "literature", "career", "education", "public-speaking", "media", "other"],
        role: ["speaker", "presenter", "trainer", "panelist"],
    };
    const templates = {
        engagements: {
            name: "", date: "", role: "speaker", category: "other", featured: false,
            presentationTitle: "", organizer: "", location: "", country: "",
            description: { en: "", es: "", fr: "", zh: "" }, evidenceUrl: "", videoUrl: "", slidesUrl: "",
        },
        booksStories: { title: "", link: "", image: "" },
        booksList: { title: "", img: "", author: "", link: "" },
        seenOn: { title: "", link: "", image: "", label: "" },
        awardsList: { title: "", link: "#", type: "_blank" },
        personalProjects: { title: "", link: "", youTubeID: "", timeFrame: "", isActive: false },
        legendsList: { title: "", img: "", link: "", isActive: false },
    };
    const kind = value => Array.isArray(value) ? "array" : value === null ? "null" : typeof value;

    const collections = {
        "books.json": ["booksList"], "basicInfo.json": ["booksStories"],
        "events.json": ["seenOn"], "extraInfo.json": ["personalProjects", "awardsList"],
        "legends.json": ["legendsList"],
    };
    const article = { title: "", link: "", imgID: "", imgBasicName: "" };
    const video = { title: "", youTubeID: "" };
    const social = { title: "", link: "", icon: "", isIcon: false, externalClass: "iconFooter" };
    const nested = {
        "articlesList.articles": ["article", article],
        "articlesList.moreArticles": ["post", { title: "", link: "" }],
        "newsArticlesList.articles": ["news article", article],
        "organizedEvents.events": ["event", article],
        "presentationsVideos.presentations": ["talk", video],
        "youtubeTrainings.presentations": ["training", video],
        "presentationsLinks.presentations": ["presentation", article],
        "reviewsList.reviews": ["review", { name: "", img: "", externalLink: "", review: "", title: "", date: "", isPDF: false, isActive: false }],
        "socialBasicList.socialMedia": ["profile", { ...social, id: "" }],
        "socialOthersList.socialMedia": ["channel", social],
    };
    function paths(file) {
        if (file === engagementFile) return ["engagements"];
        return [...(collections[file] || []), ...(file === "extraInfo.json" ? Object.keys(nested) : [])];
    }
    const identity = key => Object.hasOwn(nested, key) ? "recordId" : "id";
    const lookup = (data, key) => key.split(".").reduce((value, part) => value?.[part], data);
    function validate(data, file, identitiesOnly = false) {
        if (kind(data) !== "object") throw Error("Expected a JSON object.");
        if (file === "extraInfo.json" && data.servicesList?.services !== undefined) {
            const groups = data.servicesList.services;
            if (!Array.isArray(groups) || groups.some(group => !Array.isArray(group) ||
                group.some(item => ["title", "link", "icon"].some(key => typeof item?.[key] !== "string")))) {
                throw Error("Each service group must contain records with a title, link and icon.");
            }
        }
        for (const key of paths(file)) {
            const template = nested[key]?.[1] || templates[key];
            const items = lookup(data, key);
            if (nested[key] && items === undefined) continue;
            if (!Array.isArray(items)) throw Error(key + " must be an array.");
            const ids = new Set(), matches = new Set();
            for (const [index, item] of items.entries()) {
                const id = item?.[identity(key)];
                if (typeof id !== "string" || !/^[a-z0-9][a-z0-9_-]*$/.test(id) || ids.has(id)) {
                    throw Error(key + "[" + index + "] missing, invalid or duplicate ID: " + id);
                }
                ids.add(id);
                if (identitiesOnly) continue;
                for (const [field, sample] of Object.entries(template)) {
                    if (field === "isActive" && key === "legendsList" && !(field in item)) continue;
                    if (typeof item[field] !== typeof sample) throw Error(key + "." + id + "." + field + " must be " + typeof sample);
                }
                if (key === "engagements") {
                    const iso = item.date.length === 7 ? item.date + "-01" : item.date;
                    if (!item.name.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(iso) || !Number.isFinite(Date.parse(iso)) ||
                        new Date(iso).toISOString().slice(0, 10) !== iso) throw Error(id + " needs a name and a valid YYYY-MM or YYYY-MM-DD date.");
                    for (const [field, values] of Object.entries(choices)) {
                        if (!values.includes(item[field])) throw Error(id + " has an invalid " + field);
                    }
                    if (item.logo !== undefined && !/^[a-z0-9-]+$/.test(item.logo)) throw Error(id + " has an invalid logo name.");
                    if (item.topicHeading !== undefined && Object.keys(template.description).some(lang => typeof item.topicHeading?.[lang] !== "string"))
                        throw Error(id + " needs localized topic headings.");
                    if (item.country && !/^[A-Z]{2}$/.test(item.country)) throw Error(id + " needs a two-letter country code.");
                    if (Object.keys(template.description).some(lang => typeof item.description?.[lang] !== "string") ||
                        !item.description.en.trim()) throw Error(id + " needs an English summary and translation fields.");
                    for (const field of ["evidenceUrl", "videoUrl", "slidesUrl"]) {
                        if (item[field] && (!URL.canParse(item[field]) || !/^https?:\/\//i.test(item[field]))) throw Error(id + " has an invalid " + field);
                    }
                    if (item.cvKey !== undefined || item.cvRevision !== undefined) {
                        if (matches.has(item.cvKey) || [item.cvKey, item.cvRevision].some(v => !/^[a-f0-9]{64}$/.test(v)))
                            throw Error(id + " has duplicate or invalid workbook metadata.");
                        matches.add(item.cvKey);
                    }
                }
            }
        }
    }

    function preview(source, target, file) {
        validate(source, file);
        validate(target, file, true);
        const value = structuredClone(target);
        const additions = [], conflicts = [];
        function visit(from, to, prefix) {
            for (const [key, field] of Object.entries(from)) {
                const path = prefix + key;
                if (!Object.hasOwn(to, key)) {
                    if (typeof field === "string") {
                        Object.defineProperty(to, key, { value: "", enumerable: true, writable: true, configurable: true });
                        additions.push(path);
                    } else conflicts.push(path + " needs manual setup");
                } else if (kind(field) !== kind(to[key])) {
                    conflicts.push(path + " type mismatch");
                } else if (kind(field) === "object") {
                    visit(field, to[key], path + ".");
                } else if (Array.isArray(field)) {
                    if (!paths(file).includes(path)) {
                        if (field.length !== to[key].length || field.some((x,i) => kind(x) !== kind(to[key][i]) || typeof x === "object"))
                            conflicts.push(path + " requires manual review");
                        continue;
                    }
                    const id = identity(path);
                    const byId = new Map(to[key].map(item => [item[id], item]));
                    for (const item of field) {
                        const name = path + "[" + item[id] + "]";
                        if (!byId.has(item[id])) conflicts.push(name + " absent in target");
                        else visit(item, byId.get(item[id]), name + ".");
                        byId.delete(item[id]);
                    }
                    for (const id of byId.keys()) conflicts.push(path + "[" + id + "] target only");
                }
            }
        }
        visit(source, value, "");
        return { value, additions, conflicts };
    }
    const shared = {
        booksList: ["author", "img", "link"],
        booksStories: ["link", "image"],
        legendsList: ["img", "link"],
        seenOn: ["image", "link"],
        personalProjects: ["youTubeID", "link"],
        awardsList: ["link", "type"],
        "articlesList.articles": ["link", "imgID", "imgBasicName"],
        "articlesList.moreArticles": ["link"],
        "newsArticlesList.articles": ["link", "imgID", "imgBasicName"],
        "organizedEvents.events": ["link", "imgID", "imgBasicName"],
        "presentationsLinks.presentations": ["link", "imgID", "imgBasicName"],
        "presentationsVideos.presentations": ["youTubeID"],
        "youtubeTrainings.presentations": ["youTubeID"],
        "reviewsList.reviews": ["img", "externalLink", "date"],
        "socialBasicList.socialMedia": ["link", "icon", "externalClass"],
        "socialOthersList.socialMedia": ["link", "icon", "externalClass"],
    };
    function isText(key, value) {
        return typeof value === "string" && Boolean(value.trim()) &&
            !/^(recordId|id|link|img|image|imgID|imgBasicName|icon|externalClass|externalLink|youTubeID|type|date)$/i.test(key);
    }

    function coverage(source, target, file) {
        validate(source, file);
        validate(target, file);
        const gaps = [], review = [];
        let total = 0;
        function visit(from, to, path, label) {
            if (typeof from === "string") {
                if (!isText(path.at(-1), from)) return;
                total++;
                if (typeof to !== "string" || !to.trim()) gaps.push(label);
            } else if (Array.isArray(from)) {
                const key = path.join(".");
                if (!paths(file).includes(key)) {
                    if (from.some(x => typeof x === "object")) {
                        review.push(label + " · manual comparison");
                    } else {
                        const filled = Array.isArray(to) ? to.filter(x => typeof x === "string" && x.trim()).length : 0;
                        const expected = from.filter(x => typeof x === "string" && x.trim()).length;
                        total += expected;
                        for (let i = filled; i < expected; i++) gaps.push(label + " · empty entry");
                    }
                    return;
                }
                const field = identity(key);
                const local = new Map((to || []).map(item => [item[field], item]));
                for (const item of from) {
                    const id = item[field];
                    if (!local.has(id)) review.push(label + " · missing " + id);
                    visit(item, local.get(id), path, label + "[" + id + "]");
                    local.delete(id);
                }
                for (const id of local.keys()) review.push(label + " · local only " + id);
            } else if (from && typeof from === "object") {
                for (const [key, child] of Object.entries(from)) {
                    visit(child, to?.[key], [...path, key], label ? label + "." + key : key);
                }
            }
        }
        visit(source, target, [], "");
        return { total, filled: total - gaps.length, gaps, review };
    }
    return { engagementFile, choices, collections, templates, nested, paths, lookup, identity, validate, preview, coverage, shared, isText };
})();
if (typeof module !== "undefined") module.exports = translationModel;
