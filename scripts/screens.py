"""Общо за проверките на екрани: размерите и какво не бива да се случва на екрана."""
SIZES = {
    'малък телефон': (320, 568, 100),
    'iPhone': (390, 844, 100),
    'Android': (412, 915, 100),
    'телефон с едър шрифт': (390, 844, 140),
    'таблет': (768, 1024, 100),
    'таблет настрани': (1024, 768, 100),
    'компютър': (1440, 900, 100),
}
# Елемент, който стърчи от екрана, без да е в кутия, която се плъзга. Кирилица в бутон не бива да се реже.
CHECK = """() => {
  const w = document.documentElement.clientWidth, bad = [];
  if (document.documentElement.scrollWidth > w) { const e = [...document.querySelectorAll('main *, body *')].filter(x => x.getBoundingClientRect().right > w + 1 && !x.closest('[hidden]')).at(-1); bad.push('страницата е ' + document.documentElement.scrollWidth + ' от ' + w + (e ? ': ' + e.tagName + '.' + e.className : '')); }
  const scrolls = e => { for (let p = e.parentElement; p; p = p.parentElement) if (['auto', 'scroll', 'hidden', 'clip'].includes(getComputedStyle(p).overflowX)) return true; return false; };
  for (const e of document.querySelectorAll('button, a, input, select, h1, h2, h3, p, label, svg, .win, .card')) {
    const r = e.getBoundingClientRect();
    if (!r.width || e.closest('[hidden]') || getComputedStyle(e).position === 'absolute') continue;
    if ((r.right > w + 1 || r.left < -1) && !scrolls(e)) bad.push(e.tagName + ' „' + (e.innerText || e.name || '').slice(0, 30) + '“ до ' + Math.round(r.right));
    if ((e.tagName === 'BUTTON' || e.classList.contains('win')) && e.scrollWidth > e.clientWidth + 1) bad.push('срязан ' + e.tagName + ' „' + e.innerText.slice(0, 30) + '“');
  }
  // Прозорците на фасадата не се застъпват.
  const wins = [...document.querySelectorAll('.win')].map(e => e.getBoundingClientRect());
  for (let i = 1; i < wins.length; i++) { const a = wins[i - 1], b = wins[i]; if (a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top + 1 && b.bottom > a.top + 1) { bad.push('застъпени прозорци'); break; } }
  return bad.slice(0, 4);
}"""


def catch(page, errors):
    """Събира грешките в страницата. WebKit нарича „access control checks“ заявка, прекъсната от отварянето на друга страница: не е грешка в програмата."""
    page.on('pageerror', lambda e: 'due to access control checks' in str(e) or errors.append(str(e)))


def bring(page, count=14, into=None):
    """Прочетеният файл е на екрана: „Проверете данните“ → „Продължи“ → създава сградата или внася в отворената."""
    page.get_by_role('heading', name='Проверете данните').wait_for()
    page.get_by_role('button', name='Продължи', exact=True).click()
    page.get_by_role('button', name=f'Внеси в „{into}“' if into else f'Създай сградата ({count} имота)').click()


children = []
#: Последното, което е минало — за съобщението, ако проверката увисне.
done = ['начало']


def watch(minutes=6):
    """Ако проверката увисне, казва на кой ред е и спира. В GitHub редът се вижда и без лога."""
    import os
    import threading
    import traceback

    from greenlet import getcurrent

    main = getcurrent()

    def late():
        # Playwright работи в друг greenlet, затова нашият ред е в спрения.
        rows = [f'ред {f.lineno}: {f.line}' for f in traceback.extract_stack(main.gr_frame) if 'scripts' in f.filename]
        print(f'::error title=Проверката увисна::след „{done[0]}“, {" | ".join(rows)}', flush=True)
        # Пуснатият сървър не бива да остане сам.
        for p in children:
            p.kill()
        os._exit(3)

    t = threading.Timer(minutes * 60, late)
    t.daemon = True
    t.start()


def github(name, info):
    """Грешката като бележка в GitHub, за да се чете направо от страницата на проверката."""
    import os
    if os.environ.get('GITHUB_ACTIONS'):
        print(f'::error title={name}::{str(info)[:900]}', flush=True)


def _crashed(kind, e, tb):
    """Проверка, спряла по средата, също казва къде — без това в GitHub се вижда само „exit code 1“."""
    import sys
    import traceback
    rows = [f'{f.name}:{f.lineno} {f.line}' for f in traceback.extract_tb(tb) if 'scripts' in f.filename]
    github('Проверката спря', f'{" | ".join(rows)} — {kind.__name__}: {e}'.replace('\n', ' '))
    sys.__excepthook__(kind, e, tb)


__import__('sys').excepthook = _crashed
