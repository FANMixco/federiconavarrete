const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

// Each rename is atomic. Stage the entire set before replacing either file.
function replaceFiles(entries, io = fs) {
    const staged = [];
    const committed = [];
    const temporary = new Set();
    function stage(target, content) {
        const name = target + "." + randomUUID() + ".tmp";
        temporary.add(name);
        io.writeFileSync(name, content, { flag: "wx", flush: true });
        return name;
    }
    try {
        for (const [target, content] of entries) {
            io.mkdirSync(path.dirname(target), { recursive: true });
            const previous = io.existsSync(target) ? stage(target, io.readFileSync(target)) : null;
            staged.push({ target, previous, next: stage(target, content) });
        }
        for (const entry of staged) {
            io.renameSync(entry.next, entry.target);
            temporary.delete(entry.next);
            committed.push(entry);
        }
    } catch (error) {
        const failures = [error];
        for (const { target, previous } of committed.reverse()) {
            try {
                if (previous) io.renameSync(previous, target);
                else io.unlinkSync(target);
            } catch (rollback) {
                failures.push(rollback);
            }
            // Preserve a failed rollback's backup for recovery.
            temporary.delete(previous);
        }
        if (failures.length > 1) throw new AggregateError(failures, failures.map(e => e.message).join(" · "));
        throw error;
    } finally {
        for (const file of temporary) io.rmSync(file, { force: true });
    }
}
module.exports = { replaceFiles };
