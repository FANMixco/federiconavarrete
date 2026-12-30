initStrip({
    id: 'eventsCarousel',
    file: 'events.json',
    heading: 'asSeen',
    interval: 3500,
    render: ({ seenOn }, root) => seenOn.map(item => {
        const link = document.createElement('a');
        link.href = 'https://' + item.link.replace(/^https?:\/\//i, '');
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        const picture = document.createElement('picture');
        const base = new URL('img/events/contest-' + item.image, root);
        const source = document.createElement('source');
        source.type = 'image/webp';
        source.srcset = base + '.webp';
        const img = document.createElement('img');
        img.loading = 'lazy';
        img.alt = item.title;
        img.src = base + '.png';
        picture.append(source, img);
        link.append(picture);
        return link;
    })
});
