initStrip({
    id: 'legendsCarousel',
    file: 'legends.json',
    heading: 'mySalvadorean',
    interval: 900000,
    render({ legendsList }, root) {
        const first = Math.max(0, legendsList.findIndex(item => item.isActive));
        const ordered = legendsList.slice(first).concat(legendsList.slice(0, first));
        return ordered.map(item => {
            const link = document.createElement('a');
            link.href = 'https://' + item.link.replace(/^https?:\/\//i, '');
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            const card = document.createElement('span');
            card.className = 'legend-card';
            const picture = document.createElement('picture');
            const base = new URL('img/legends/' + item.img, root);
            const source = document.createElement('source');
            source.type = 'image/webp';
            source.srcset = base + '.webp';
            const image = document.createElement('img');
            image.loading = 'lazy';
            image.alt = '';
            image.src = base + '.jpg';
            picture.append(source, image);
            const caption = document.createElement('span');
            caption.textContent = item.title;
            card.append(picture, caption);
            link.append(card);
            return link;
        });
    }
});
