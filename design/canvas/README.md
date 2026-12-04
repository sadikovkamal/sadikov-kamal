# Dizayn kanvasi (Claude Design)

Kanvasning manba fayllari: https://claude.ai/artifact/2wJJhgjaS47MfFhdrsSLAN

- `project/` — kanvasga yuklanadigan fayllar (`canvas.json` + har bir artboard `*.dc.html`).
- `src/*.body` — artboardlarning asosiy markup qismi; `build.py` ularni umumiy
  head/sidebar/foot bilan o'rab `project/<Name>.dc.html` hosil qiladi:
  `python3 build.py <Name> "<Title>" <W> <H> <ActiveNav>`.
- `addboard.py` — `canvas.json`ga artboard joylashuvini qo'shadi.
