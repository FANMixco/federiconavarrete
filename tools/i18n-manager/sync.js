const model = require("./public/model");

// Keep mutations on the server. Clients select operation numbers from a versioned preview.
function planSync(source, target, file) {
    model.validate(source, file);
    const changes = [];
    const actions = [];
    const review = [];
    let output = structuredClone(target);
    function offer(kind, path, before, after, apply) {
        changes.push({ index: actions.length, kind, path, before, after });
        actions.push(apply);
    }
    function assign(object, key, value) {
        Object.defineProperty(object, key, {
            value: structuredClone(value), enumerable: true, configurable: true, writable: true,
        });
    }
    function visit(from, to, prefix) {
        for (const [key, value] of Object.entries(from)) {
            const path = prefix + key;
            if (!Object.hasOwn(to, key)) {
                offer("Add field", path, undefined, value, () => assign(to, key, value));
                continue;
            }
            const current = to[key];
            if (value === current) continue;
            if (typeof value !== typeof current || Array.isArray(value) !== Array.isArray(current) ||
                value === null || current === null) {
                review.push(path + " · different types");
            } else if (Array.isArray(value)) {
                if (!model.paths(file).includes(path)) {
                    if (JSON.stringify(value) !== JSON.stringify(current)) review.push(path + " · no stable IDs");
                    continue;
                }
                const id = model.identity(path);
                const local = new Map(current.map(item => [item[id], item]));
                for (const item of value) {
                    const name = path + "[" + item[id] + "]";
                    if (local.has(item[id])) {
                        visit(item, local.get(item[id]), name + ".");
                        local.delete(item[id]);
                    } else {
                        offer("Add record", name, undefined, item, () => current.push(structuredClone(item)));
                    }
                }
                for (const [identity, item] of local) {
                    offer("Delete record", path + "[" + identity + "]", item, undefined,
                        () => current.splice(current.indexOf(item), 1));
                }
            } else if (typeof value === "object") {
                visit(value, current, path + ".");
            } else {
                offer("Replace", path, current, value, () => assign(to, key, value));
            }
        }
        for (const key of Object.keys(to)) {
            if (!Object.hasOwn(from, key)) {
                offer("Delete field", prefix + key, to[key], undefined, () => delete to[key]);
            }
        }
    }
    if (target === undefined) {
        offer("Create file", file, undefined, source, () => { output = structuredClone(source); });
    } else {
        // A missing list can itself be selected as an addition. Check all existing IDs first.
        const existing = { ...target };
        for (const key of model.collections[file] || []) {
            if (!Object.hasOwn(existing, key)) existing[key] = [];
        }
        model.validate(existing, file, true);
        visit(source, output, "");
    }
    return {
        changes, review,
        apply(indices) {
            if (!Array.isArray(indices) || !indices.length || new Set(indices).size !== indices.length ||
                indices.some(i => !Number.isInteger(i) || !actions[i])) throw Error("Invalid sync selection.");
            for (const index of indices) actions[index]();
            model.validate(output, file);
            for (const key of ["booksList", "legendsList", "personalProjects"]) {
                if (!model.collections[file]?.includes(key)) continue;
                const active = output[key].filter(row => row.isActive === true).length;
                if (active > 1 || (!active && target?.[key]?.some(row => row.isActive))) {
                    throw Error(key + " needs exactly one active record. Review the selected changes.");
                }
            }
            return output;
        },
    };
}
module.exports = { planSync };
