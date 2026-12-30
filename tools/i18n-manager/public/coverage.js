const coverageDialog = document.getElementById("coverage");
const report = document.getElementById("report");

async function savedFile(language, file) {
    const url = "/api/json/" + encodeURIComponent(language) + "/" + encodeURIComponent(file);
    const { content } = await api(url);
    return { url, content, data: JSON.parse(content) };
}

document.getElementById("dashboard").onclick = async () => {
    report.textContent = "Reading saved files…";
    coverageDialog.showModal();
    try {
        const { languages, filesByLanguage } = await api("/api/state");
        const files = filesByLanguage.en;
        if (!files?.length) throw Error("No English files available.");
        const references = new Map(files.map(file => [file, savedFile("en", file)]));
        const groups = await Promise.all(languages.map(async language => {
            const group = document.createElement("section");
            const heading = document.createElement("h3");
            let total = 0, filled = 0;
            group.appendChild(heading);
            const rows = await Promise.all(files.map(async file => {
                const row = document.createElement("div");
                const button = document.createElement("button");
                button.textContent = sections[file] || file;
                button.onclick = () => {
                    coverageDialog.close();
                    loadFile(language, file);
                };
                row.appendChild(button);
                try {
                    const source = (await references.get(file)).data;
                    const exists = filesByLanguage[language].includes(file);
                    const target = !exists || language === "en" ? source : (await savedFile(language, file)).data;
                    const stats = translationModel.coverage(source, target, file);
                    total += stats.total;
                    if (!exists) {
                        button.disabled = true;
                        row.append(" Missing file");
                        return row;
                    }
                    filled += stats.filled;
                    const meter = document.createElement("progress");
                    meter.max = stats.total || 1;
                    meter.value = stats.filled;
                    row.append(meter, stats.filled + " / " + stats.total);
                    if (language !== "en") {
                        const review = document.createElement("button");
                        review.className = "review-summary";
                        review.title = "Review " + language + "/" + file;
                        review.onclick = () => openReview(language, file, review);
                        row.appendChild(review);
                        try {
                            const { counts } = await requestReview(language, file, { summary: true });
                            showReviewCounts(review, counts);
                        } catch (error) {
                            review.textContent = error.message;
                        }
                    }
                    if (stats.gaps.length || stats.review.length) {
                        const details = document.createElement("details");
                        const summary = document.createElement("summary");
                        summary.textContent = stats.gaps.length + " empty or missing · " + stats.review.length + " structural notes";
                        details.appendChild(summary);
                        for (const issue of [...stats.gaps, ...stats.review]) {
                            const line = document.createElement("div");
                            line.textContent = issue;
                            details.appendChild(line);
                        }
                        row.appendChild(details);
                    }
                } catch (error) {
                    row.append(" Excluded · " + error.message);
                }
                return row;
            }));
            heading.textContent = language.toUpperCase() + " · " + filled + " / " + total + " filled";
            group.append(...rows);
            return group;
        }));
        report.replaceChildren(...groups);
    } catch (error) {
        report.textContent = error.message;
    }
};
