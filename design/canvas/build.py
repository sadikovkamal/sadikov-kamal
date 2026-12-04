import sys, json, re
import os
P=os.path.dirname(os.path.abspath(__file__))+'/'
name, title, W, H = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
active = sys.argv[5] if len(sys.argv)>5 else ''
nav = [('Dashboard',None),('#Kontent',None),('Masalalar',None),('Testlar',None),('Kurslar',None),("O'quvchilar",None),('Topshiriqlar','12'),
 ('#Taksonomiya',None),('Masala yaratish',None),('Mavzular',None),('Metodlar',None),('Manbalar',None),('Yosh toifasi',None),
 ('#Boshqaruv',None),('Platforma',None),("O'qituvchilar",None),('Audit jurnali',None)]
items=[]
for n,b in nav:
    if n.startswith('#'):
        items.append(f'<p class="mono" style="margin:12px 10px 4px;font-size:10.5px;letter-spacing:.12em;color:#6B7080;text-transform:uppercase">{n[1:]}</p>'); continue
    badge=f'<span style="margin-left:auto;padding:1px 7px;border-radius:99px;background:#1E3A6E;color:#fff;font-size:11px">{b}</span>' if b else ''
    if n==active:
        items.append(f'<a href="#" aria-current="page" style="display:flex;align-items:center;gap:10px;height:34px;padding:0 10px;border-radius:9px;text-decoration:none;background:#fff;color:#1E3A6E;font-weight:600;box-shadow:0 1px 2px rgba(22,27,46,.08)"><span style="width:6px;height:6px;border-radius:9px;background:#B8862B"></span>{n}{badge}</a>')
    else:
        items.append(f'<a href="#" style="display:flex;align-items:center;gap:10px;height:34px;padding:0 10px;border-radius:9px;text-decoration:none;color:#3A4053"><span style="width:6px;height:6px"></span>{n}{badge}</a>')
sb=open(P+'project/_sidebar.html').read().replace('NAVITEMS','\n    '.join(items))
head=open(P+'project/_head.txt').read().replace('<title>TITLE</title>',f'<title>{title}</title>')
extra='''.btn{height:36px;padding:0 14px;border-radius:10px;border:1px solid #D9D0BD;background:#fff;color:#161B2E;font:500 13.5px Geist,sans-serif;display:inline-flex;align-items:center;gap:6px;cursor:pointer}
.btn.p{background:#1E3A6E;border-color:#1E3A6E;color:#fff}.btn.g{background:transparent;border-color:transparent;color:#3A4053}.btn.d{background:#B3412E;border-color:#B3412E;color:#fff}.btn.sm{height:30px;padding:0 10px;font-size:12.5px;border-radius:8px}
.inp{height:36px;border-radius:10px;border:1px solid #D9D0BD;background:#fff;padding:0 12px;font:13.5px Geist,sans-serif;color:#161B2E;box-sizing:border-box;width:100%}
.lbl{font-size:12.5px;font-weight:600;color:#3A4053;display:block;margin-bottom:6px}
.chip{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;border-radius:99px;font-size:12px;background:#F3EEE2;color:#3A4053;white-space:nowrap}
.th{font:500 11px 'Geist Mono',monospace;letter-spacing:.08em;text-transform:uppercase;color:#585E70;text-align:left;padding:10px 14px;border-bottom:1px solid #E6DFD0;white-space:nowrap}
.td{padding:12px 14px;border-bottom:1px solid #EFE8D9;font-size:13.5px;vertical-align:top}
.eyebrow{margin:0;font:500 11px 'Geist Mono',monospace;letter-spacing:.14em;text-transform:uppercase;color:#8A6417}
.h1{margin:4px 0 0;font-family:'Instrument Serif',serif;font-weight:400;font-size:40px;line-height:1.05;letter-spacing:-.01em}
.muted{color:#585E70}
.dlg{background:#fff;border-radius:18px;box-shadow:0 30px 60px -20px rgba(22,27,46,.45),0 0 0 1px rgba(22,27,46,.06);padding:22px;display:flex;flex-direction:column;gap:16px;box-sizing:border-box}
.scrim{background:rgba(22,27,46,.38);border-radius:16px;padding:40px 24px;display:flex;align-items:flex-start;justify-content:center;box-sizing:border-box}
.cap{margin:0 0 10px;font:500 11px 'Geist Mono',monospace;letter-spacing:.12em;text-transform:uppercase;color:#585E70}
'''
head=head.replace('.card{','%s.card{'%extra)
body=open(P+f'src/{name}.body').read().replace('SIDEBAR',sb)
foot=open(P+'project/_foot.txt').read().replace('"width":W','"width":%s'%W).replace('"height":H','"height":%s'%H)
open(P+f'project/{name}.dc.html','w').write(head+body+foot)
print('ok',name)
