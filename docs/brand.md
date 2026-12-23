# Марката Domovapp

Всички файлове са в [`static/brand/`](../static/brand/). Сайтът ги публикува на `https://domovapp.github.io/brand/<файл>`.

## Цветове („Аква 2027“)

| Цвят | HEX | За какво |
|---|---|---|
| Дълбоко аква | `#0E6E73` | основен цвят, лого, бутони, касата |
| Aqua Splash | `#85CED1` | платено, светнали прозорци |
| Светло аква | `#E3F4F4` | фонове, значки |
| Мастило | `#13212B` | текст |
| Сиво-синьо | `#5B6B75` | второстепенен текст |
| Фон | `#F3F6F6` | фон на страниците |
| Червено | `#B3261E` | само „дължи“ |
| Оранжево | `#E36A2E` | само малки точки и акценти |

Това е основната тема. Сградата може да е и в Оранж, Глина, Зелено, Синьо или Розово: сменят се стените, покривът, вратата и бутоните, но не и цветовете на „Платено“ и „Дължи“. Стойностите са в `src/app.css`.

Статусите винаги са с цвят **и** знак (✓ платено, ! дължи, — освободен), за да се различават и без цветове.

## Шрифт

[Onest](https://fonts.google.com/specimen/Onest), направен първо за кирилица. Тегла 400, 500, 600, 700.

## Лого

| Файл | Кога |
|---|---|
| `logo.svg` | основно: аква плочка, покрив и отворена книга |
| `logo-square.svg` | без заоблени ъгли, за иконки, които системата сама заобля |
| `logo-white.svg` | бяла плочка, за тъмен фон |
| `logo-mono.svg` | само линии в един цвят, за печат и печати |
| `logo-facade.svg` | втори знак: фасадата с прозорците |
| `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `favicon-32.png`, `logo-512.png` | иконки за браузъра и телефона |

Около логото се оставя празно поле поне колкото една четвърт от ширината му. Логото не се разтяга, не се завърта и не се оцветява в други цветове.

Името се пише **Domovapp**, с една главна буква.

## Банери и печат

| Файл | Размер | Къде |
|---|---|---|
| `social-preview.jpg` | 1280×640 | GitHub, Settings → Social preview |
| `og.jpg` | 1200×630 | картинката при споделяне във Facebook, Viber и др. |
| `banner-devices.svg` | 520×256 | банерът на „Изтегляне“: компютър, сървър и телефон |
| `street.svg` | 1600×180 | улицата над долната лента на сайта |
| `readme-banner.webp` | 1728×576 | README |
| `obyava-a4.pdf` | A4 | обява за таблото на входа, с QR код към сайта и празни редове за домоуправител и телефон |

## Илюстрации и снимки

| Файл | Къде |
|---|---|
| `spot-all-paid.webp` | „всички са платили“, празно състояние |
| `spot-empty-book.webp` | „още няма записи“ |
| `spot-vote.webp` | допитвания и гласуване |
| `spot-report.webp` | месечен отчет |
| `photo-entrance.webp`, `photo-panel-entrance.webp` | начален екран, сайт |
| `photo-neighbours.webp`, `photo-neighbours-alt.webp` | раздел „Решения“ |
| `photo-phone.webp` | „как работи“ |
| `photo-ledger.webp` | „старият начин“: тетрадката на домоуправителя |
| `photo-evening.webp`, `photo-evening-small.webp` | началната страница на сайта; прозорците се натискат, местата им са в `src/lib/site/Home.svelte` |
| `photo-server.webp` | „Инсталиране“ |
| `photo-transfer.webp` | „Настройване“ |
| `photo-note.webp` | „Поканете съседите“, начална страница |
| `photo-voting.webp`, `photo-lamp.webp`, `photo-meeting.webp` | начална страница: гласуване, сигнал за повреда, решения |
| `spot-personal.svg`, `spot-server.svg`, `spot-cloud.svg` | трите варианта |
| `sheet-empty.svg`, `sheet-filled.svg` | двата Excel файла на „Изтегляне“ |
| `screen-windows.webp`, `screen-mac.webp`, `screen-linux.webp`, `screen-nas.webp`, `screen-phone-1…3.webp` | „Така изглежда Domovapp“ на началната страница. Правят се наново с `python3 scripts/make-screens.py`; измисленият вход е в `scripts/sample-year.ts` |
| `screen-poll.webp` | допитване на телефон, до снимката на съседката |

Снимките и първите четири илюстрации са генерирани с модели на Google (Gemini, Nano Banana). Хората на снимките не са реални и сайтът го казва. Новите файлове `.svg` са рисувани с код в същия стил: линия `#13212B`, плоски аква цветове.

Иконите на сайта са от [Phosphor](https://phosphoricons.com) (MIT), в нашите цветове: `static/site/icons.svg`. Логата на Windows, Apple, Docker и други не се ползват: вместо тях има икони на устройства.

## Промптове за нови изображения

Ако трябват нови изображения в същия стил, в нов чат в Gemini първо се поставя блокът „Стил“, след това се описва конкретното изображение. Текст в изображенията не се генерира, той се добавя после с Onest.

```
I'm designing the visual identity for "Domovapp", a free, open-source app for Bulgarian apartment buildings. Neighbours use it to keep the building's shared cash box, see who has paid the monthly fees, and vote on small decisions. The feeling: calm, trustworthy, transparent, friendly and modern. It should never look corporate or like a bank.

Style rules for every image in this chat:
- Palette only: deep aqua #0E6E73, Aqua Splash #85CED1, light aqua #E3F4F4, off-white #F3F6F6, dark ink #13212B. Orange #E36A2E only as tiny dots. Soft red #B3261E only to mean "owes money".
- Flat, clean shapes with soft rounded corners, plenty of white space. No gradients, no 3D, no gloss, no drop shadows.
- Signature motif: a building facade drawn as a grid of rounded windows. Lit aqua windows mean "paid"; one window may be soft red, meaning "owes".
- No text, letters or numbers in any image unless I ask for them.
- Keep about 10% empty margin around the main subject.
Confirm you understand, then wait for my requests.
```

## Името и логото

Кодът е свободен (AGPL-3.0), но името „Domovapp“, логото и файловете в `static/brand` не са: по тях хората познават, че програмата е истинската.

- **Може без питане:** да пишете за Domovapp, да казвате, че го ползвате или че вашата програма работи с него, да инсталирате непроменено Domovapp за други, да печатате обявата за входа.
- **Не може без разрешение:** променена версия, услуга или магазин да се казва „Domovapp“ или да носи логото. Дайте ѝ свое име и напишете „на основата на Domovapp“.
