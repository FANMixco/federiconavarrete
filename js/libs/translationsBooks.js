initStrip({
    id: 'booksCarousel',
    file: 'books.json',
    heading: 'recommendedBooks',
    interval: 900000,
    render({ booksList }, root) {
        const first = Math.max(0, booksList.findIndex(item => item.isActive));
        const ordered = booksList.slice(first).concat(booksList.slice(0, first));
        return ordered.map(item => {
            const link = document.createElement('a');
            link.href = 'https://' + item.link.replace(/^https?:\/\//i, '');
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            const picture = document.createElement('picture');
            const base = new URL('img/books/' + item.img, root);
            const source = document.createElement('source');
            source.type = 'image/webp';
            source.srcset = base + '.webp';
            const image = document.createElement('img');
            image.loading = 'lazy';
            image.alt = item.title;
            image.src = base + '.jpg';
            picture.append(source, image);
            link.append(picture);
            return link;
        });
    }
});
