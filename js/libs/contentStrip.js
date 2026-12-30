function initStrip({ id, file, heading, render, interval }) {
    const strip = document.getElementById(id);
    const track = strip.querySelector('.strip-track');
    const [previous, next] = strip.querySelectorAll('button');
    const root = new URL('../../', document.currentScript.src);
    const standalone = document.body.classList.contains('strip-only');

    async function read(file) {
        const response = await fetch(new URL(jsonLoc + '/' + file, root));
        if (!response.ok) throw Error('Could not load ' + file);
        return response.json();
    }

    function mount(data, labels) {
        const items = render(data, root);
        if (!items.length) {
            strip.hidden = true;
            return;
        }
        if (standalone) {
            document.documentElement.lang = iLang;
            document.title = labels[heading];
            strip.setAttribute('aria-label', labels[heading]);
        }
        track.replaceChildren(...items);
        previous.setAttribute('aria-label', labels.previous);
        next.setAttribute('aria-label', labels.next);
        const toggle = document.createElement('button');
        toggle.className = 'strip-toggle';
        toggle.type = 'button';
        toggle.setAttribute('aria-controls', track.id);
        strip.prepend(toggle);
        const reduced = matchMedia('(prefers-reduced-motion: reduce)');
        let playing = !reduced.matches;
        let visible = false;
        let hover = false;
        let timer;

        function move(step) {
            const width = track.firstElementChild.getBoundingClientRect().width;
            const limit = track.scrollWidth - track.clientWidth;
            const target = (Math.round(track.scrollLeft / width) + step) * width;
            const left = target > limit + 1 ? 0 : target < 0 ? limit : target;
            track.scrollTo({ left, behavior: Math.abs(left - track.scrollLeft) > width + 1 ? 'instant' : 'auto' });
        }

        function update() {
            clearInterval(timer);
            const fits = track.scrollWidth <= track.clientWidth + 1;
            previous.hidden = next.hidden = toggle.hidden = fits;
            toggle.textContent = playing ? 'Ⅱ' : '▶';
            toggle.title = playing ? labels.pauseRotation : labels.startRotation;
            toggle.setAttribute('aria-label', toggle.title);
            if (playing && visible && !hover && !document.hidden && !fits) {
                timer = setInterval(() => move(1), interval);
            }
        }

        function pause() {
            playing = false;
            update();
        }
        toggle.onclick = () => { playing = !playing; update(); };
        previous.onclick = () => { pause(); move(-1); };
        next.onclick = () => { pause(); move(1); };
        track.addEventListener('pointerdown', pause);
        strip.addEventListener('focusin', e => { if (e.target !== toggle) pause(); });
        strip.addEventListener('mouseenter', () => { hover = true; update(); });
        strip.addEventListener('mouseleave', () => { hover = false; update(); });
        strip.addEventListener('keydown', e => {
            if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
            e.preventDefault();
            pause();
            const step = e.key === 'ArrowRight' ? 1 : -1;
            const sibling = step === 1 ? e.target.nextElementSibling : e.target.previousElementSibling;
            if (track.contains(e.target)) {
                (sibling || (step === 1 ? track.firstElementChild : track.lastElementChild)).focus();
            } else move(step);
        });
        document.addEventListener('visibilitychange', update);
        reduced.addEventListener('change', pause);
        new ResizeObserver(update).observe(track);
        new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update(); }).observe(strip);
        update();
    }

    const observer = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        const labels = standalone ? read('generics.json?v=4') : genericTranslations ||
            new Promise(resolve => document.addEventListener('genericsLoaded', () => resolve(genericTranslations), { once: true }));
        Promise.all([read(file), labels]).then(([events, text]) => mount(events, text))
            .catch(error => { console.error(error); strip.hidden = true; });
    }, { rootMargin: '400px' });
    observer.observe(strip);
}
