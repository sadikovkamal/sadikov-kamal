"""Draw the night ("tungi") variant into each artboard, beside the day one.

    python3 darkify.py            # every project/*.dc.html that has no dark half yet
    python3 darkify.py Tests      # one board (re-run after build.py rebuilt it)

The light markup stays as it is (left half). A copy goes in the right half with
every colour in style attributes, SVG paint attributes and the helmet CSS mapped
to the app's `.dark` tokens (src/app/globals.css), chosen by the CSS property:
backgrounds, text, borders and SVG paint each have their own table, because the
light primary #1E3A6E is a gold fill but a light-blue link in the dark theme.
canvas.json is updated: width doubles, height grows by the label strip, and rows
are shifted so nothing overlaps.
"""
import json, os, re, sys

P = os.path.dirname(os.path.abspath(__file__)) + '/project/'
STRIP = 40
MARK = '<!-- dc-dark-variant -->'

BG = {
    'FFF': '151A2B', 'FFFFFF': '151A2B', 'FAF7F0': '0E1220', 'F3EEE2': '1C2236', 'EFE8D9': '222A40',
    'EFE9DC': '0B0E19', 'F1ECE1': '1A2033', 'F7F3EA': '1A2033', 'F8F4EA': '1A2033', 'E9E2D2': '222A40',
    'ECE5D6': '222A40', 'E6DFD0': '262D44', 'D9D0BD': '333B57', 'C9BFA9': '4A5372',
    '1E3A6E': 'D9AE5B', '16305C': 'E8C886', 'E3ECF9': '1B2744', 'DCE6F7': '1B2744', 'C9D4EC': '27345A',
    'F4E8CB': '3A3018', 'E2F1E9': '16301F', 'FBEAE6': '3A1E1A', 'FBEFD9': '33280F', 'F0C9BF': '5A2A22',
    'B3412E': 'E0705C', '8E2F1F': 'E0705C', '2E7D5B': '5CB88F', '1F5E43': '5CB88F', 'B8862B': 'D9AE5B',
    '8A6417': 'E8C886', '9A6512': 'E3B35C', '161B2E': '2B3350', '6585C0': '6585C0',
    'EEE9DD': 'EEE9DD', '4A5062': '4A5372', 'B7791F': 'E3B35C',
}
FG = {
    '161B2E': 'EEE9DD', '3A4053': 'C9CCD6', '4A5062': 'A3A8B8', '585E70': 'A3A8B8', '6B7080': '8A8F9C',
    '7A7F8E': '8A8F9C', '9AA0AE': '7A7F8E', '1E3A6E': '8FB0F0', '16305C': 'B5CBF5', '8A6417': 'E8C886',
    '6E4F10': 'E3B35C', '6B4708': 'E3B35C', '6E4708': 'E3B35C', '5A410D': 'E3B35C', '8A5A0B': 'E3B35C',
    'B8862B': 'D9AE5B', '2E7D5B': '5CB88F', '1F5E43': '5CB88F', 'B3412E': 'E0705C', '8E2F1F': 'E0705C',
    '9A6512': 'E3B35C', 'B7791F': 'E3B35C', 'FFF': 'EEE9DD', 'FFFFFF': 'EEE9DD', 'FAF7F0': 'EEE9DD',
    '2B3145': 'C9CCD6', 'E6DFD0': '4A5372', 'D9D0BD': '4A5372', 'C9BFA9': '4A5372', 'C9D4EC': '35579A', '6585C0': '8FB0F0',
}
BORDER = {
    'E6DFD0': '262D44', 'EFE8D9': '222A40', 'EFE9DC': '222A40', 'F1ECE1': '222A40', 'ECE5D6': '222A40',
    'E9E2D2': '222A40', 'F3EEE2': '222A40', 'D9D0BD': '333B57', 'C9BFA9': '4A5372', '1E3A6E': 'D9AE5B',
    '16305C': 'E8C886', 'C9D4EC': '2F3958', 'DCE6F7': '27345A', 'E3ECF9': '27345A', 'F0C9BF': '5A2A22',
    'FFF': '151A2B', 'FFFFFF': '151A2B', 'FAF7F0': '0E1220', 'F4E8CB': '3A3018', 'E2F1E9': '16301F',
    'FBEAE6': '3A1E1A', '161B2E': '3A4363', '2E7D5B': '5CB88F', '9A6512': 'E3B35C', 'B3412E': 'E0705C',
    'B8862B': 'D9AE5B',
}
# SVG paint: text-like (icons, chart lines) except the paper-coloured fills.
SVG = dict(FG, **{'FFF': '151A2B', 'FFFFFF': '151A2B', 'FAF7F0': '0E1220', 'F3EEE2': '1C2236',
                  'EFE8D9': '222A40', 'E6DFD0': '262D44', 'E3ECF9': '1B2744', 'F4E8CB': '3A3018',
                  'E2F1E9': '16301F', 'C9D4EC': '27345A', 'D9D0BD': '333B57', 'F1ECE1': '1A2033'})

RGBA = {
    (22, 27, 46): lambda a, kind: f'rgba(0,0,0,{(min(0.62, round(a + 0.22, 2)) if kind == "bg" else min(0.8, round(a * 1.6, 2)))})',
    (30, 58, 110): lambda a, kind: f'rgba(143,176,240,{a})',
    (250, 247, 240): lambda a, kind: f'rgba(14,18,32,{a})',
    (179, 65, 46): lambda a, kind: f'rgba(224,112,92,{a + 0.06:.2f})',
}
DARK_ALREADY = {'0E1220', '151A2B', '1A2033', '1C2236', '222A40', '262D44', '333B57', '2B3350', '2C3350',
                '3A4057', '1E2538', '3A4363', '2F3958', '27345A', 'EEE9DD', 'D9AE5B', '8FB0F0',
                'A3A8B8', '5CB88F', 'C9CCD6', '8A8F9C', '2481CC', 'E8C886', 'E3B35C', 'B5CBF5', '4A5372'}
unmapped = set()


def map_colors(value, table, kind):
    def hx(m):
        key = m.group(1).upper()
        if key in table:
            return '#' + table[key]
        if key in DARK_ALREADY:
            return m.group(0)
        unmapped.add((kind, key))
        return m.group(0)

    def rg(m):
        r, g, b = (int(x) for x in m.group(1, 2, 3))
        a = float(m.group(4) or 1)
        f = RGBA.get((r, g, b))
        return f(a, kind) if f else m.group(0)

    value = re.sub(r'#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})\b', hx, value)
    return re.sub(r'rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)', rg, value)


def table_for(prop):
    prop = prop.strip().lower()
    if prop.startswith('background'):
        return BG, 'bg'
    if prop in ('color', 'caret-color', 'accent-color'):
        return FG, 'fg'
    if prop in ('fill', 'stroke', 'stop-color'):
        return SVG, 'svg'
    if prop.startswith(('border', 'outline', 'box-shadow', 'text-decoration', 'column-rule')):
        return BORDER, 'border'
    return FG, 'fg'


BRIGHT = re.compile(r'#(D9AE5B|E8C886|E0705C|5CB88F)\b')
MUTED_ON_LIGHT = {'C9D4EC', '4A5062', '585E70', '6B7080', '7A7F8E', '3A4053', 'E3ECF9', 'DCE6F7'}


def map_decls(css, on_bright=False):
    """Map one declaration list. Returns (css, bright): bright = it paints a
    bright dark-theme accent fill, so the text on it turns ink (as
    --primary-foreground does)."""
    out, bright, has_bg = [], False, False
    for decl in css.split(';'):
        if ':' not in decl:
            out.append(decl)
            continue
        prop, val = decl.split(':', 1)
        table, kind = table_for(prop)
        if kind == 'bg':
            has_bg = True
        if on_bright and kind in ('fg', 'svg') and re.search(r'#[0-9A-Fa-f]{3,6}\b', val):
            m = re.search(r'#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})\b', val).group(1).upper()
            ink = 'rgba(22,27,46,.72)' if m in MUTED_ON_LIGHT else '#161B2E'
            out.append(prop + ':' + re.sub(r'#[0-9A-Fa-f]{3,6}\b', ink, val))
            continue
        new = map_colors(val, table, kind)
        if kind == 'bg' and BRIGHT.search(new) and new != val and 'gradient' not in new:
            bright = True
        out.append(prop + ':' + new)
    res = ';'.join(out)
    if bright:
        res = re.sub(r'(^|;)(\s*color\s*:\s*)#(EEE9DD|8FB0F0|D9AE5B|E8C886)\b', r'\1\2#161B2E', res)
    return res, (bright if has_bg else None)


VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}


def map_markup(html):
    # The brand mark keeps its own navy tile (it reads on both grounds).
    html = re.sub(r'<svg\b(?=[^>]*>(?:(?!</svg>).)*sk</text>)', '<svg data-keep', html, flags=re.S)
    html = re.sub(r'<svg\b(?=[^>]*aria-label="[^"]*logo)', '<svg data-keep', html)
    out, stack = [], []  # stack: (tag, bright text context, keep as drawn)
    for tok in re.split(r'(<[^>]+>)', html):
        if not tok.startswith('<') or tok.startswith('<!'):
            out.append(tok)
            continue
        if tok.startswith('</'):
            name = tok[2:-1].strip().lower()
            while stack and stack.pop()[0] != name:
                pass
            out.append(tok)
            continue
        name = re.match(r'<([a-zA-Z0-9-]+)', tok).group(1).lower()
        ctx, kept = (stack[-1][1], stack[-1][2]) if stack else (False, False)
        keep = kept or 'data-swatch' in tok or 'data-keep' in tok
        bright = ctx
        new = tok.replace('<svg data-keep', '<svg')
        if not keep:
            def st(m):
                nonlocal bright
                css, b = map_decls(m.group(1), ctx)
                if b is not None:
                    bright = b
                return 'style="%s"' % css
            new = re.sub(r'style="([^"]*)"', st, new)

            def paint(m):
                v = m.group(2)
                if ctx and re.search(r'#[0-9A-Fa-f]{3,6}', v) and v.upper() not in ('#FFF', '#FFFFFF'):
                    return '%s="#161B2E"' % m.group(1)
                return '%s="%s"' % (m.group(1), map_colors(v, SVG, 'svg'))
            new = re.sub(r'\b(fill|stroke|stop-color)="([^"]*)"', paint, new)
        # The copy sits in the same document: keep ids (and what points at them) unique.
        new = re.sub(r'\b(id|for|aria-labelledby|aria-describedby|aria-controls|list)="([^"]+)"',
                     lambda m: '%s="%s"' % (m.group(1), ' '.join(t + '-dk' for t in m.group(2).split())), new)
        out.append(new)
        if not (tok.endswith('/>') or name in VOID):
            stack.append((name, bright, keep))
    return ''.join(out)


def dark_css(css):
    """`.dk`-scoped copies of the helmet rules that carry colour."""
    rules = []
    css = re.sub(r'/\*.*?\*/', '', css, flags=re.S)
    css = re.sub(r'@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}', '', css)
    for sel, body in re.findall(r'([^{}]+)\{([^{}]*)\}', css):
        sel = sel.strip()
        if not sel or sel.startswith('@') or sel in ('body', 'html') or not re.search(r'#[0-9A-Fa-f]{3}|rgba?\(', body):
            continue
        scoped = ','.join('.dk ' + s.strip() for s in sel.split(','))
        rules.append(f'{scoped}{{{map_decls(body)[0]}}}')
    return '\n'.join(rules)


SUN = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"></path></svg>'
MOON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"></path></svg>'


def strip(label, icon, bg, fg, line):
    return (f'<div style="height:{STRIP}px;box-sizing:border-box;display:flex;align-items:center;gap:8px;padding:0 20px;'
            f'background:{bg};color:{fg};border-bottom:1px solid {line};font:500 11px \'Geist Mono\',monospace;'
            f'letter-spacing:.14em;text-transform:uppercase">{icon}{label}</div>')


def darkify(name, board):
    path = P + name
    src = open(path).read()
    if MARK in src:
        return False
    w, h = board['w'], board['h']
    head, rest = src.split('</helmet>', 1)
    body, tail = rest.split('</x-dc>', 1)
    styles = ''.join(re.findall(r'<style>(.*?)</style>', head, flags=re.S))
    head = head.replace('</style>', '\n/* tungi variant */\n' + dark_css(styles) + '\n</style>', 1)
    fixed = 'expand' not in board
    cols = f'width:{2 * w}px;grid-template-columns:{w}px {w}px' if fixed else 'grid-template-columns:repeat(2,minmax(0,1fr))'
    wrap = (f'\n{MARK}\n<div style="display:grid;{cols};align-items:stretch;background:#0B0E19">\n'
            f'<section aria-label="Kunduzgi variant" style="min-width:0;display:flex;flex-direction:column;background:#FAF7F0">'
            + strip('Kunduzgi', SUN, '#EFE8D9', '#3A4053', '#E6DFD0') + body.strip() + '</section>\n'
            f'<section class="dk" aria-label="Tungi variant" style="min-width:0;display:flex;flex-direction:column;background:#0E1220;color-scheme:dark">'
            + strip('Tungi', MOON, '#0B0E19', '#C9CCD6', '#262D44') + map_markup(body.strip()) + '</section>\n</div>\n')
    tail = tail.replace(f'"width":{w},"height":{h}', f'"width":{2 * w},"height":{h + STRIP}')
    open(path, 'w').write(head + '</helmet>' + wrap + '</x-dc>' + tail)
    return True


def relayout(index, done):
    """Double widths, add the strip, and push rows down so nothing overlaps."""
    boards = index['boards']
    old = {k: dict(v) for k, v in boards.items()}
    ys = sorted({b['y'] for b in old.values()})
    shift = lambda y: STRIP * sum(1 for v in ys if v < y)
    for k, b in boards.items():
        b['x'] = old[k]['x'] * 2
        b['y'] = old[k]['y'] + shift(old[k]['y'])
        if k in done or MARK in open(P + k).read():
            b['w'] = old[k]['w'] * 2
            b['h'] = old[k]['h'] + STRIP
    for n in index.get('notes', {}).values():
        n['x'] = n['x'] * 2
        n['y'] = n['y'] + shift(n['y'])
        if 'maxW' in n:
            n['maxW'] = n['maxW'] * 2


if __name__ == '__main__':
    index = json.load(open(P + 'canvas.json'))
    names = [a if a.endswith('.dc.html') else a + '.dc.html' for a in sys.argv[1:]] or list(index['boards'])
    done = [n for n in names if darkify(n, index['boards'][n])]
    if done and not sys.argv[1:]:
        relayout(index, done)
        json.dump(index, open(P + 'canvas.json', 'w'), ensure_ascii=False, indent=1)
    print('dark:', len(done), 'boards')
    for kind, key in sorted(unmapped):
        print('unmapped', kind, '#' + key)
