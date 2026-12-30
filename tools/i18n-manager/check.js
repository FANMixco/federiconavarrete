const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const model = require("./public/model");
const { audit } = require("./audit");
const root = path.resolve(__dirname, "../../js/i18n");
const catalog = require("./catalog").createCatalog(path.resolve(__dirname, "../.."));
catalog.build(true);
const files = dir => fs.readdirSync(dir).filter(name => name.endsWith(".json")).sort();
const read = (...parts) => JSON.parse(fs.readFileSync(path.join(root, ...parts), "utf8"));
model.validate(read("..", "data", model.engagementFile), model.engagementFile);
const expected = files(path.join(root, "en"));
const locales = fs.readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory());
let checked = 0;
for (const { name } of locales) {
    const labels = read(name, "speaking.json");
    for (const [field, group] of [["role", "roles"], ["category", "categories"]]) {
        for (const value of model.choices[field]) assert.ok(labels[group]?.[value], name + " missing speaking label " + value);
    }
    const dir = path.join(root, name);
    for (const folder of [dir, path.join(dir, "min")]) {
        assert.deepEqual(files(folder), expected, "File set differs from English in " + folder);
    }
    for (const file of expected) {
        try {
            const data = read(name, file);
            if (catalog.managed(file)) catalog.verify(name, file);
            model.validate(data, file);
            assert.deepEqual(data, read(name, "min", file), "Stale minified file");
            const english = read("en", file);
            const { errors, warnings } = audit(data, file, english);
            for (const warning of warnings) console.warn(name + "/" + file + " · warning · " + warning);
            if (errors.length) throw Error(errors.join(" · "));
            const { additions, conflicts } = model.preview(english, data, file);
            const issues = [...additions, ...conflicts.filter(issue => !issue.endsWith("requires manual review"))];
            for (const issue of issues) {
                if (file === "legends.json" && [
                    "legendsList[knight] absent in target", "legendsList[cave] target only",
                ].includes(issue)) continue;
                throw Error(issue);
            }
            checked++;
        } catch (error) {
            console.error(name + "/" + file + ": " + error.message);
            process.exitCode = 1;
        }
    }
}
console.log("Verified " + checked + " source/minified pairs across " + locales.length + " locales.");
