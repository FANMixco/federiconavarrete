let tErr1,
    currentLoc = '',
    genericTranslations,
    basicInfo,
    totalGenerics;

fetchData(`${jsonLoc}/generics.json?v=5`)
    .then(data => {
        genericTranslations = data;
        document.dispatchEvent(new CustomEvent('genericsLoaded'));

        loadTranslationsWithRetry(loadTranslations, (err) => {
            if (!err) {
                // handle result
                fetchData(`${jsonLoc}/basicInfo.json`).then(data => {
                    basicInfo = data;
                    setupBookPreview(data.booksStories?.find(book => book.id === "spanish-mirrors"));
                    loadTranslationsWithRetry(loadBasicInfo, () => { });
                    addExtraIcons();
                })
                    .catch((e) => {
                        console.error(e);
                    });
            }
        });
    }).catch((e) => { console.error(e); });

function addExtraIcons() {
    gAll('.btn-preview').forEach(item => {
        item.innerHTML = `${getFinalIcon(item.dataset.previewIcon || 'gallery', 21)}&ensp;${item.innerHTML}`;
    });

    gAll('.btn-book').forEach(item => {
        item.innerHTML = `${getFinalIcon('download')}&nbsp;&nbsp;${item.innerHTML}`;
    });
}

// the retry function that takes a callback
function retry(maxRetries, delay, fn, callback) {
    // call the function and get a result
    let result = fn();
    // check the result
    if (result) {
        // if the result is truthy, call the callback with the result
        callback(null, result);
    } else {
        // if the result is falsy, check the maxRetries and delay
        if (maxRetries <= 0) {
            // if no more retries left, call the callback with an error
            callback(new Error('Max retries reached'));
        } else {
            // if there are retries left, wait for the delay and try again
            setTimeout(() => {
                // call retry recursively with one less retry
                retry(maxRetries - 1, delay, fn, callback);
            }, delay);
        }
    }
}

// wrap loadTranslations with retry and delay
let loadTranslationsWithRetry = function (fn, callback) {
    retry(3, 150, fn, callback);
};

function loadGenerics(dTrans) {
    dTrans.forEach(item => {
        item.innerHTML = genericTranslations[item.dataset.translation];
    });
}

function loadTranslations() {
    try {
        document.documentElement.lang = iLang;

        gAll('button.btn-close').forEach(item => {
            item.setAttribute("aria-label", genericTranslations.close);
        });

        gAll('[data-title-translation]').forEach(item => {
            const trans = genericTranslations[item.dataset.titleTranslation];
            item.setAttribute("aria-label", trans);
            item.title = trans;
        });

        const dTrans = gAll('[data-translation]');
    
        totalGenerics = dTrans.length;

        loadGenerics(dTrans);

        gAll('.btn-preview[data-action], [data-preview-action]').forEach(item => {
            item.addEventListener(eClick, () => {
                const action = item.dataset.previewAction || item.dataset.action,
                    isMemoryGame = action == 'memoryGame',
                    isSpeaking = action == 'speaking';

                currentLoc = (currentLoc != action) ? action : currentLoc;
                const requestedTheme = new URL(window.location.href).searchParams.get('theme'),
                      gameParams = new URLSearchParams({
                          lang: iLang,
                          theme: ['light', 'dark', 'system'].includes(requestedTheme) ? requestedTheme : 'system'
                      }),
                      url = isSpeaking ? item.href : isMemoryGame ? 'https://tstories.federiconavarrete.com/memory-game.html' : `${urlB}${currentLoc}.federiconavarrete.com`,
                      previewParams = isMemoryGame ? gameParams : new URLSearchParams({ lang: iLang }),
                      embeddablePage = isSpeaking || isMemoryGame,
                      pTitle = isSpeaking ? genericTranslations.speakingEvents : isMemoryGame ? genericTranslations.memoryGameTitle : (currentLoc == 'apps') ? genericTranslations.projectsGallery : (currentLoc == 'books') ? genericTranslations.recommendedBooks : genericTranslations.presentationsGallery;
                setGalleryPreview(pTitle, embeddablePage ? url + '?embed=1&' + previewParams : url + '?isIframe=true',
                    embeddablePage ? url + '?' + previewParams : url);
            });
        });
        
        //to be commented
        setImgBook();
        startBookCountdown();

        return true;
    }
    catch {
        return false;
    }

    //to be commented
    function setImgBook() {
        const divBook = gId("imgBook");
        if (!divBook) {
            return;
        }
        const imgLoc = `mirrors${(iLang === 'es' ? '_es' : '')}`;
        const imgSize = deviceType() == devs[0] ? '_small' : '_medium';

        divBook.src = `../../img/mybook/${imgLoc}${imgSize}.webp`;
    }
}

function startBookCountdown() {
    const countdown = gId('bookCountdown');

    if (!countdown || countdown.dataset.started === 'true') {
        return;
    }

    countdown.dataset.started = 'true';

    const targetDate = new Date(2026, 4, 1, 0, 0, 0).getTime(),
        units = [
            ['countdownDays', 86400000],
            ['countdownHours', 3600000],
            ['countdownMinutes', 60000],
            ['countdownSeconds', 1000]
        ],
        title = gId('bookCountdownTitle');
    let timer;

    function updateCountdown() {
        let remaining = Math.max(0, targetDate - Date.now());

        units.forEach(([id, duration]) => {
            const value = Math.floor(remaining / duration),
                element = gId(id);

            remaining %= duration;

            if (element) {
                element.textContent = value;
            }
        });

        if (targetDate <= Date.now()) {
            if (title && genericTranslations.bookAvailableNow) {
                title.innerHTML = genericTranslations.bookAvailableNow;
            }

            if (timer) {
                clearInterval(timer);
            }
        }
    }

    updateCountdown();

    timer = setInterval(updateCountdown, 1000);
}

function loadBasicInfo() {
    try {
        const { name, headline, headlineIntro, aboutDesc, favBook, favPodcast, company, booksStories = [] } = basicInfo;

        const hName = gId('hName'),
            hHeadline = gId('hHeadline'),
            hIntro = gId('hIntro'),
            divAbout = gId('divAbout'),
            divBooksStories = gId('divBooksStories'),
            favBookDiv = gId('favBook'),
            favPodcastDiv = gId('favPodcast'),
            listContacts = gId('listContacts');

        gAll('.nav-link').forEach(item => {
            item.addEventListener(eClick, () => {
                isMenuTriggered = true;
                if (extraContact === 0) {
                    setTimeout(contactMeForm, 5000);
                }
                extraContact++;
            });
        });

        hName.innerHTML = name;
        hHeadline.innerHTML = headline;
        hIntro.innerHTML = headlineIntro;
        divAbout.innerHTML = '';

        aboutDesc.forEach(item => {
            divAbout.innerHTML += `<div class="col-sm"><p class="lead">${item}</p></div>`;
        });

        if (divBooksStories) {
            divBooksStories.innerHTML = getBooksStoriesCarousel(getSortedBooksStories(booksStories));

            if (booksStories.length > 1) {
                new bootstrap.Carousel(gId('carouselBooksStories'));
            }
        }

        favBookDiv.innerHTML = getActionBtn(`${urlB}${favBook.link}`, 'download', favBook.title);

        favPodcastDiv.innerHTML = getActionBtn(`${urlB}${favPodcast.link}`, 'podcast-solid', favPodcast.title);

        listContacts.innerHTML = getInLineBtn(company.name, `${urlB}${company.link}`, "building-solid", true) + listContacts.innerHTML;

        gId('aElSalvador').addEventListener(eClick, () => {
            const iFrame = 'iframeElSalvador';
            const dIframeSV = 'divIframElSalvador';
            if (!gId(iFrame)) {
                loadIframe(dIframeSV, 'SV Map', `${urlB}www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d1984252.4374393197!2d-90.05167866086293!3d13.749114461377241!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x8f6327a659640657%3A0x6f9a16eb98854832!2sEl+Salvador!5e0!3m2!1sen!2spl!4v1555793789038!5m2!1sen!2spl`, dIframe('iframeElSalvador', 'previewerIframe'));

                iFrameHResize(iFrame, dIframeSV);
            }
        }, false);

        gAll("#linkContactMe, #linkContactMeAbout, #contactMeFloat").forEach(item => {
            item.addEventListener(eClick, contactMeForm);
        });

        gId('youTubePreview').addEventListener(eClick, () => {
            const gTitle = gId('gTitle'),
                  btnFullScreenPreview = gId('btn-full-screen-preview');

            gTitle.innerHTML = genericTranslations.winning;
            gTitle.classList.remove(nVis);

            gId('gDivTitle').classList.remove('border-0');

            gId('modal-preview').classList.add('modal-xl');

            const iLinks = 'divIframeLinkPreviews';

            loadIframe(iLinks, 'Federico Navarrete', `${urlB}www.youtube.com/embed/IcWZ962uYy0`, dIframe('yIframeP', 'previewerIframe'), true);

            iFrameHResize('yIframeP', iLinks);

            btnFullScreenPreview.href = `${urlB}bit.ly/3p9hMGJ`;
            btnFullScreenPreview.setAttribute('title', genericTranslations.winning);
            btnFullScreenPreview.setAttribute('aria-label', genericTranslations.winning);
        });

        return true;
    }
    catch {
        return false;
    }

    function getActionBtn(link, icon, title) {
        return getFLink("btn btn-xl btn-outline-light btn-home", link, `${getFinalIcon(`${icon}`)}&nbsp;&nbsp;${title}`, `rel="noreferrer" target="_blank"`);
    }

    function getBookStoryCard(bookStory) {
        const { title, link, image } = bookStory;
        const bookLink = /^https?:\/\//i.test(link) ? link : `${urlB}${link.replace(/^\/+/, '')}`;
        const imgBasePath = `/img/mybook/${image}`;
        const imgJpg = `${imgBasePath}.jpg`;
        const imgWebp = `${imgBasePath}.webp`;

        return `
            <div class="carousel-item${bookStory.isActive ? ' active' : ''}">
                <div class="text-center">
                    <a href="${bookLink}" rel="noreferrer" target="_blank" class="d-block mb-3">
                        <picture>
                            <source srcset="${imgWebp}" type="image/webp">
                            <source srcset="${imgJpg}" type="image/jpeg">
                            <img src="${imgJpg}" class="img-fluid d-block mx-auto" alt="${title}" loading="lazy" style="max-width: 100%; width: auto; max-height: min(52vh, 420px);" />
                        </picture>
                    </a>
                    <a href="${bookLink}" rel="noreferrer" target="_blank" class="btn btn-primary btn-book d-inline-flex mt-2">${genericTranslations.bookMsgGet}</a>
                </div>
            </div>`;
    }

    function getBooksStoriesCarousel(booksStories) {
        if (!booksStories.length) {
            return '';
        }

        const carouselItems = booksStories.map((bookStory, index) => getBookStoryCard({
            ...bookStory,
            isActive: index === 0
        })).join('');

        const carouselControls = booksStories.length > 1 ? `
            <button class="carousel-control-prev icon-size-22" type="button" data-bs-target="#carouselBooksStories" data-bs-slide="prev" aria-label="Previous">
                <span class="text-muted icon-chevron-left-solid" aria-hidden="true"></span>
            </button>
            <button class="carousel-control-next icon-size-22" type="button" data-bs-target="#carouselBooksStories" data-bs-slide="next" aria-label="Next">
                <span class="text-muted icon-chevron-right-solid" aria-hidden="true"></span>
            </button>` : '';

        return `
            <div id="carouselBooksStories" class="carousel slide">
                <div class="carousel-inner">
                    ${carouselItems}
                </div>
                ${carouselControls}
            </div>`;
    }

    function getSortedBooksStories(booksStories) {
        return [...booksStories].sort((firstBook, secondBook) => {
            const firstPriority = Number.isFinite(firstBook.priority) ? firstBook.priority : Number.MAX_SAFE_INTEGER;
            const secondPriority = Number.isFinite(secondBook.priority) ? secondBook.priority : Number.MAX_SAFE_INTEGER;

            return firstPriority - secondPriority;
        });
    }

    function getInLineBtn(btnAction, action, icon, isTargetBlank = false) {
        return getInLi(getImage(btnAction, action, icon, isTargetBlank, true, "btn-footer", false, "iconFooter"));
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const languageSelector = gId('officialSiteLanguage');
    if (languageSelector) {
        setupLanguageSelector(languageSelector);
    }

    const hMenu = getHMenu();

    gId('menuExpander').addEventListener(eClick, () => {
        spanMenu.innerHTML = (spanMenu.innerHTML === hMenu) ? getHMenu('cross') : hMenu;
    });

    function getHMenu(icon = 'bars-solid') {
        return getFinalIcon(icon);
    }
});

function setGalleryPreview(title, src, href, label = title, frameTitle = title) {
    gId('zoomTitle').textContent = title;
    const external = gId('btn-full-screen');
    external.href = href;
    external.title = label;
    external.setAttribute('aria-label', label);
    const frame = document.createElement('iframe');
    frame.id = 'gPreview';
    frame.className = 'previewerIframe';
    frame.title = frameTitle;
    frame.src = src;
    if (src.startsWith('https://read.amazon.com/')) frame.referrerPolicy = 'no-referrer';
    gId('divPreview').replaceChildren(frame);
}

function setupBookPreview(book) {
    if (!book) return;
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => setupBookPreview(book), { once: true });
        return;
    }
    const card = document.getElementById('bookPreview');
    const reader = document.getElementById('zoomPreview');
    if (!card || !reader) return;
    const text = genericTranslations;
    const url = 'https://read.amazon.com/sample/' + encodeURIComponent(text.bookId) + '?clientId=share';
    const buy = card.querySelector('.sample-buy');
    buy.href = 'https://' + book.link.replace(/^https?:\/\//i, '');
    buy.textContent = text.sampleBuy;
    const cover = card.querySelector('img');
    cover.src = 'img/mybook/preview_' + (['fr', 'es'].includes(iLang) ? iLang : 'en') + '.webp';
    cover.alt = book.title;
    card.querySelector('.sample-read').textContent = text.sampleRead;
    for (const trigger of card.querySelectorAll('.sample-cover, .sample-read')) {
        trigger.href = url;
        trigger.onclick = event => {
            if (!window.bootstrap?.Modal || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            setGalleryPreview(text.sampleTitle, url, url, text.sampleOpen, text.sampleFrame);
            reader.addEventListener('hidden.bs.modal', () => {
                gId('divPreview').replaceChildren();
                trigger.focus({ preventScroll: true });
            }, { once: true });
            bootstrap.Modal.getOrCreateInstance(reader).show(trigger);
        };
    }

    const share = card.querySelector('.sample-share');
    const status = card.querySelector('[role=status]');
    share.title = text.share;
    share.setAttribute('aria-label', text.share);
    share.onclick = async () => {
        const data = { title: book.title, url };
        if (navigator.share && (!navigator.canShare || navigator.canShare(data))) {
            try { await navigator.share(data); return; }
            catch (error) { if (error.name === 'AbortError') return; }
        }
        try {
            await navigator.clipboard.writeText(url);
            status.textContent = text.sampleCopied;
        } catch {
            window.prompt(text.share, url);
        }
    };
    card.hidden = false;
    const contact = document.getElementById('contactMeFloat');
    if (contact) {
        new IntersectionObserver(([entry]) => {
            contact.classList.toggle('over-book-actions', entry.isIntersecting);
        }).observe(card.querySelector('.sample-actions'));
    }
}
