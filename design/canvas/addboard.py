import json,sys
import os
P=os.path.join(os.path.dirname(os.path.abspath(__file__)),'project','canvas.json')
L={
"PointEditor":(0,6860,1180,"11 · Point muharriri — Notion uslubi",True),
"EditorStates":(1520,6860,1500,"12 · Muharrir: menyular, holatlar, mobil",False),
"ProblemEditor":(3040,6860,1300,"13 · Masala yaratish / tahrirlash",True),
"ProblemView":(0,8860,1100,"14 · Masala sahifasi va yechimlar",True),
"Taxonomy":(1520,8860,1100,"15 · Mavzular, metodlar, manbalar, yosh toifalari",True),
"TaxonomyDetail":(3040,8860,1100,"16 · Manba / yosh toifasi ichida",True),
"Tests":(4560,8860,1100,"17 · Testlar: ro'yxat, yaratish, sinab ko'rish",True),
"CourseSub":(0,10080,1300,"18 · Kurslar, sozlamalar, o'quvchilar, jurnal",True),
"People":(1520,10080,1300,"19 · O'quvchilar va o'qituvchilar",True),
"Submissions":(3040,10080,1100,"20 · Topshiriqlar ro'yxati",True),
"PlatformAudit":(4560,10080,1100,"21 · Platforma va audit jurnali",True),
"DialogsContent":(0,11900,1500,"22 · Dialoglar: masala, chop etish, filtr",False),
"DialogsTaxonomy":(1520,11900,1500,"23 · Dialoglar: taksonomiya va import",False),
"DialogsPeople":(3040,11900,1500,"24 · Dialoglar: kurs, o'quvchi, o'qituvchi",False),
}
NOTES={"t4":{"x":0,"y":6600,"text":"Point va masala muharriri (Notion uslubi)","kind":"title1","maxW":4480},
"t5":{"x":0,"y":8600,"text":"Admin sub-sahifalar","kind":"title1","maxW":6000},
"t6":{"x":0,"y":11640,"text":"Dialog oynalar","kind":"title1","maxW":4480}}
c=json.load(open(P))
for n in sys.argv[1:]:
    x,y,h,t,fill=L[n]; k=n+'.dc.html'
    e={"x":x,"y":y,"w":1440,"h":h,"title":t}
    if fill: e["expand"]="fill"
    c["boards"][k]=e
    if k not in c["order"]: c["order"].append(k)
    nid={'PointEditor':'t4','ProblemView':'t5','DialogsContent':'t6'}.get(n)
    if nid: c["notes"][nid]=NOTES[nid]
json.dump(c,open(P,'w'),ensure_ascii=False,indent=0)
print(list(c["boards"])[-3:])
