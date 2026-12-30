(() => {
    const locale = iLang;
    const directory = new URL('../../', document.currentScript.src);
    const get = id => document.getElementById(id);
    const link = get('portfolio-link');
    const portfolio = new URL(link.href);
    portfolio.searchParams.set('lang', locale);
    link.href = portfolio;
    document.documentElement.lang = locale;
    const embedded = new URLSearchParams(location.search).get('embed') === '1';
    document.body.classList.toggle('is-embedded', embedded);
    get('speaking-header').hidden = embedded;
    if (embedded && window.frameElement) trackEmbeddedHinge(window.frameElement);

    function trackEmbeddedHinge(frame) {
        const folded = window.matchMedia('(horizontal-viewport-segments: 2) and (vertical-viewport-segments: 1)');

        // The frame inherits the top-level hinge coordinates. Translate them into frame coordinates.
        function syncHinge() {
            const [left, right] = window.parent.viewport?.segments ?? [];
            const frameLeft = frame.getBoundingClientRect().left + frame.clientLeft;
            const spansHinge = folded.matches && left && right
                && frameLeft < left.right && frameLeft + frame.clientWidth > right.left;
            document.body.classList.toggle('spans-fold', Boolean(spansHinge));
            document.body.style.setProperty('--frame-left', `${frameLeft}px`);
        }

        folded.addEventListener('change', syncHinge);
        window.addEventListener('resize', syncHinge);
        syncHinge();
    }

    setupLanguageSelector(get('speaking-language'));

    async function readJson(path) {
        const response = await fetch(new URL(path, directory));
        if (!response.ok) throw new Error(`HTTP ${response.status} loading ${path}`);
        return response.json();
    }

    async function load() {
        const status = get('event-count');
        let labels;
        try {
            labels = await readJson(`js/i18n/${locale}/speaking.json`);
            document.title = labels.title + ' | Federico Navarrete';
            document.querySelectorAll('[data-text]').forEach(element => {
                element.textContent = labels[element.dataset.text];
            });
            const [{ events }, { engagements }] = await Promise.all([
                readJson('js/data/speaking-events.json'), readJson('js/data/speaking-engagements.json')
            ]);
            const archive = new Map(events.map(event => [event.id, event]));
            const ids = new Set(engagements.map(event => event.id));
            const published = engagements.map(event => ({
                ...event, speaking: true, engagement: true,
                image: event.logo ? { path: `img/events/${event.logo}.webp` } : archive.get(event.imageSourceId || event.id)?.image,
                titleLanguage: archive.get(event.id)?.titleLanguage
            }));
            for (const event of events) {
                if (event.verification === 'verified' && !ids.has(event.id)) published.push({ ...event, featured: false });
            }
            published.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.name.localeCompare(b.name, locale));
            renderArchive(published, labels);
        } catch (error) {
            status.textContent = labels?.loadError || 'The events archive could not be loaded.';
            console.error(error);
        }
    }

    function renderArchive(events, labels) {
        const scope = get('filter-scope');
        const category = get('filter-category');
        const year = get('filter-year');
        const role = get('filter-role');
        const status = get('event-count');
        const archive = get('archive-events');

        function options(select, values, names = {}) {
            select.replaceChildren();
            select.add(new Option(labels.all, ''));
            for (const value of values) select.add(new Option(names[value] || value, value));
        }

        let visible;
        function changeScope() {
            visible = events.filter(event => scope.value === 'all' || event.engagement);
            const distinct = key => [...new Set(visible.map(event => event[key]).filter(Boolean))];
            options(category, distinct('category').sort((a, b) => labels.categories[a].localeCompare(labels.categories[b], locale)), labels.categories);
            options(role, distinct('role').sort((a, b) => labels.roles[a].localeCompare(labels.roles[b], locale)), labels.roles);
            options(year, [...new Set(visible.flatMap(event => event.date ? [event.date.slice(0, 4)] : []))].sort().reverse());
            render();
        }
        get('event-filters').hidden = false;
        get('featured-events').replaceChildren(...events.filter(event => event.featured).map(event => card(event, labels)));

        function render() {
            const filtered = visible.filter(event => (!category.value || event.category === category.value)
                && (!year.value || event.date?.startsWith(year.value)) && (!role.value || event.role === role.value));
            archive.replaceChildren(...filtered.map(event => card(event, labels, event.featured ? `archive-${event.id}` : event.id)));
            status.textContent = filtered.length ? labels.results.replace('{count}', new Intl.NumberFormat(locale).format(filtered.length)) : labels.noResults;
        }

        [category, year, role].forEach(select => select.addEventListener('change', render));
        scope.addEventListener('change', changeScope);
        changeScope();
    }

    function card(event, labels, id = event.id) {
        function node(tag, text, className) {
            const element = document.createElement(tag);
            if (text) element.textContent = text;
            if (className) element.className = className;
            return element;
        }

        const article = node('article', null, 'event-card');
        article.id = id;
        if (event.speaking) article.dataset.speaking = '';
        article.append(node('p', `${labels.roles[event.role]} · ${labels.categories[event.category]}`, 'event-type'));

        if (event.image) {
            const image = node('img');
            if (event.logo) image.dataset.logo = event.logo;
            image.src = new URL(event.image.path, directory);
            image.alt = event.image.alt?.[locale] || labels.imageAlt.replace('{name}', event.name);
            image.loading = 'lazy';
            image.decoding = 'async';
            article.append(image);
        }

        const topic = event.topicHeading?.[locale] || event.topicHeading?.en;
        const heading = node('h3', event.presentationTitle || topic || event.name);
        if (event.titleLanguage) heading.lang = event.titleLanguage;
        article.append(heading);
        const date = event.date ? new Intl.DateTimeFormat(locale, {
            year: 'numeric', ...(event.date.length > 4 && { month: 'long' }),
            ...(event.date.length > 7 && { day: 'numeric' }), timeZone: 'UTC'
        }).format(new Date(event.date)) : '';
        const country = event.country && new Intl.DisplayNames([locale], {type: 'region'}).of(event.country);
        const location = [event.location, country].filter(Boolean).join(', ');
        if (date) {
            const time = node('time', date, 'event-meta');
            time.dateTime = event.date;
            article.append(time);
        }
        const meta = [...new Set([(event.presentationTitle || topic) && event.name, event.organizer, location].filter(Boolean))];
        if (meta.length) article.append(node('p', meta.join(' · '), 'event-meta'));
        const summary = event.description?.[locale] || event.description?.en;
        if (summary) {
            const paragraph = node('p', summary);
            if (!event.description[locale]) paragraph.lang = 'en';
            article.append(paragraph);
        }

        const links = node('p', null, 'event-sources');
        for (const [url, label] of [[event.evidenceUrl, labels.viewSource], [event.videoUrl, labels.watch], [event.slidesUrl, labels.slides]]) {
            if (!url) continue;
            const source = node('a', label);
            source.href = url;
            source.setAttribute('aria-label', `${label} — ${event.presentationTitle || event.name}`);
            links.append(source);
        }
        if (links.childElementCount) article.append(links);
        return article;
    }

    load();
})();
