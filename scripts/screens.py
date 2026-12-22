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
  if (document.documentElement.scrollWidth > w) bad.push('страницата е ' + document.documentElement.scrollWidth + ' от ' + w);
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
