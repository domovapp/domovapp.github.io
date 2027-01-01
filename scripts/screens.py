"""Общо за проверките на екрани: размерите и какво не бива да се случва на екрана."""
import re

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
  // Сумата стои цяла на един ред: нито „€“, нито част от числото слиза надолу (RG-176).
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) for (const m of texts.currentNode.nodeValue.matchAll(/[−+-]?\\d[\\d\\s]*,\\d\\d\\s€/g)) {
    const r = document.createRange(); r.setStart(texts.currentNode, m.index); r.setEnd(texts.currentNode, m.index + m[0].length);
    const q = [...r.getClientRects()].filter(x => x.width > 1);
    if (q.length > 1 && q.at(-1).top - q[0].top > 4) bad.push('сума на два реда „' + m[0] + '“ в ' + texts.currentNode.parentElement.tagName + '.' + texts.currentNode.parentElement.className);
  }
  return bad.slice(0, 4);
}"""


# Текст, който се чете трудно: под 4,5 : 1 спрямо фона си, а едрият — под 3 : 1 (WCAG 2.2 AA). Текст върху снимка и изключен бутон не се мерят.
CONTRAST = """() => {
  const rgba = c => { const m = c.match(/[\\d.]+/g).map(Number); return c.startsWith('color(') ? [m[0] * 255, m[1] * 255, m[2] * 255, m[3] ?? 1] : [m[0], m[1], m[2], m[3] ?? 1]; };
  const over = (f, b) => [0, 1, 2].map(i => f[i] * f[3] + b[i] * (1 - f[3])).concat(1);
  const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const bad = new Map();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const text = walk.currentNode.nodeValue.trim(), e = walk.currentNode.parentElement;
    if (!text || !e || !e.getClientRects().length || ['SCRIPT', 'STYLE', 'OPTION'].includes(e.tagName) || e.closest('svg, :disabled, [aria-hidden=true]')) continue;
    const s = getComputedStyle(e);
    if (s.visibility !== 'visible') continue;
    const layers = []; let image = false, fade = 1;
    for (let p = e; p; p = p.parentElement) {
      const q = getComputedStyle(p); fade *= Number(q.opacity);
      if (q.backgroundImage !== 'none') { image = true; break; }
      const c = rgba(q.backgroundColor); if (c[3]) layers.push(c); if (c[3] === 1) break;
    }
    if (image) continue;
    const back = layers.reverse().reduce((b, f) => over(f, b), [255, 255, 255, 1]);
    const front = rgba(s.color); front[3] *= fade;
    const [x, y] = [lum(over(front, back)), lum(back)].sort((m, n) => n - m), ratio = (x + .05) / (y + .05);
    const size = parseFloat(s.fontSize), large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5) - .01) { const k = s.color + ' върху ' + back.slice(0, 3).map(Math.round); if (!bad.has(k)) bad.set(k, ratio.toFixed(2) + ' „' + text.slice(0, 30) + '“ ' + k + ' ' + e.tagName + '.' + e.className); }
  }
  return [...bad.values()].slice(0, 6);
}"""


def entered(page):
    """Човекът е вътре: вижда се кръгчето му горе вдясно, а при съседа — „Изход“."""
    page.get_by_role('button', name=re.compile(r'^(Профил: |Изход$)')).first.wait_for()


def face(page):
    """Кръгчето с инициалите горе вдясно (RG-166)."""
    return page.get_by_role('button', name=re.compile('^Профил: '))


def profile(page, name=None, exact=True):
    """Отваря менюто зад кръгчето. С име връща реда от него."""
    entered(page)
    sheet = page.get_by_role('group', name='Моят профил')
    if not sheet.count():
        face(page).click()
        sheet.wait_for()
    return sheet.locator('a, button').filter(has=page.get_by_text(name, exact=exact)) if name else sheet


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
