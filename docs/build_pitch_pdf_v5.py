#!/usr/bin/env python3
import os,sys,math
sys.path.insert(0,"/tmp/pylibs");sys.path.insert(0,os.path.expanduser("~/workspace/.pylibs"))
from reportlab.lib.colors import HexColor,white
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
HERE=os.path.dirname(os.path.abspath(__file__));OUT=os.path.join(HERE,"Paytm_Lifafa_Pitch_v5_2026-12-17.pdf")
for n,f in [("Sans","NotoSans-Regular"),("SansB","NotoSans-Bold"),("Serif","NotoSerif-Regular"),("SerifB","NotoSerif-Bold"),("SerifI","NotoSerif-Italic")]:
 pdfmetrics.registerFont(TTFont(n,f"/usr/share/fonts/truetype/noto/{f}.ttf"))
W,H=A4;NAVY=HexColor("#002E6E");BLUE=HexColor("#0072BC");CYAN=HexColor("#00B9F1");INK=HexColor("#1B2430");GREY=HexColor("#5B6876");PAPER=HexColor("#FFFFFF");LINE=HexColor("#D7E3EE");PALE=HexColor("#EDF6FD");GREEN=HexColor("#087F5B");AMBER=HexColor("#B7791F");RED=HexColor("#C0392B");CREAM=HexColor("#FFF8E6")
c=canvas.Canvas(OUT,pagesize=A4);c.setTitle("Paytm Lifafa — Mandate Wallet Pitch v5");c.setAuthor("Quantified Minds: Ankit Kumar Tiwari, Akshat Mishra, Shivansh Singh")
def rr(x,y,w,h,r=8,fill=None,stroke=None,sw=1):
 c.saveState()
 if fill:c.setFillColor(fill)
 if stroke:c.setStrokeColor(stroke);c.setLineWidth(sw)
 c.roundRect(x,y,w,h,r,stroke=1 if stroke else 0,fill=1 if fill else 0);c.restoreState()
def t(s,x,y,f="Sans",z=9,col=INK):c.setFont(f,z);c.setFillColor(col);c.drawString(x,y,s)
def tr(s,x,y,f="Sans",z=9,col=INK):c.setFont(f,z);c.setFillColor(col);c.drawRightString(x,y,s)
def tc(s,x,y,f="Sans",z=9,col=INK):c.setFont(f,z);c.setFillColor(col);c.drawCentredString(x,y,s)
def wrap(s,x,y,w,f="Sans",z=8.6,l=11.5,col=INK):
 for line in simpleSplit(s,f,z,w):t(line,x,y,f,z,col);y-=l
 return y
def arrow(x1,y1,x2,y2,col=BLUE):
 c.saveState();c.setStrokeColor(col);c.setFillColor(col);c.setLineWidth(2);c.line(x1,y1,x2,y2);a=math.atan2(y2-y1,x2-x1)
 for d in(2.7,-2.7):c.line(x2,y2,x2+8*math.cos(a+d),y2+8*math.sin(a+d))
 c.restoreState()
def frame(p):
 c.setFillColor(HexColor("#E9F2F9"));c.rect(0,0,W,H,stroke=0,fill=1)
 rr(24,24,W-48,H-48,14,fill=PAPER,stroke=HexColor("#BFD2E4"),sw=1.2)
 # voucher spine
 c.setFillColor(NAVY);c.roundRect(24,24,34,H-48,14,stroke=0,fill=1);c.rect(44,24,14,H-48,stroke=0,fill=1)
 c.setFillColor(CYAN);c.rect(58,24,3,H-48,stroke=0,fill=1)
 c.saveState();c.translate(42,H/2);c.rotate(90);tc("PAYTM LIFAFA  ·  QUANTIFIED MINDS  ·  SIMULATED DEMO",0,0,"SansB",7.5,white);c.restoreState()
 c.setFillColor(HexColor("#E9F2F9"))
 for y in range(48,int(H)-30,24):c.circle(64,y,3,stroke=0,fill=1)
 t("Build for India AI Hackathon · Gurugram · 19 Dec 2026 · devSemble",82,H-52,"Sans",8,GREY)
 tr("Theme 2 · Wallet",W-42,H-52,"SansB",8,BLUE)
 c.setStrokeColor(LINE);c.line(82,H-62,W-42,H-62)
 t("Simulated demo. No real money, KYC or BBPS. Funded pilot only after final PPSL PPI authorisation.",82,40,"Sans",7,GREY);tr(f"{p} / 2",W-42,40,"Sans",7,GREY)
def person(x,y,skin,shirt,long=False,s=1):
 c.saveState();c.translate(x,y);c.scale(s,s);c.setStrokeColor(NAVY);c.setLineWidth(3.4);c.line(-5,24,-8,1);c.line(5,24,9,1)
 rr(-11,22,22,26,7,fill=shirt);c.setStrokeColor(skin);c.line(-10,43,-20,31);c.line(10,43,20,34)
 c.setFillColor(skin);c.circle(0,56,9,stroke=0,fill=1);c.setFillColor(HexColor("#20242B"));p=c.beginPath();p.arc(-9,49,9,65,startAng=0,extent=180);p.close();c.drawPath(p,stroke=0,fill=1)
 if long:rr(-10,42,5,19,2,fill=HexColor("#20242B"));rr(5,42,5,19,2,fill=HexColor("#20242B"))
 c.setFillColor(INK);c.circle(-3,56,1,stroke=0,fill=1);c.circle(3,56,1,stroke=0,fill=1);c.restoreState()
def shop(x,y,w=92,label="KIRANA"):
 rr(x,y,w,58,6,fill=white,stroke=LINE); 
 for i in range(5):c.setFillColor(CYAN if i%2==0 else NAVY);c.rect(x+i*w/5,y+58,w/5,12,stroke=0,fill=1)
 rr(x+10,y+10,30,38,4,fill=PALE,stroke=LINE);rr(x+w-38,y+10,26,38,4,fill=CREAM,stroke=LINE)
 for i,col in enumerate([GREEN,AMBER,RED,BLUE]):c.setFillColor(col);c.circle(x+18+(i%2)*14,y+20+(i//2)*16,5,stroke=0,fill=1)
 tc(label,x+w/2,y+76,"SansB",7,NAVY)
def house(x,y):
 rr(x,y,86,58,6,fill=white,stroke=LINE);p=c.beginPath();p.moveTo(x-6,y+58);p.lineTo(x+43,y+88);p.lineTo(x+92,y+58);p.close();c.setFillColor(NAVY);c.drawPath(p,stroke=0,fill=1)
 rr(x+34,y,20,36,4,fill=CYAN);rr(x+12,y+28,16,16,3,fill=CREAM,stroke=LINE);rr(x+60,y+28,16,16,3,fill=PALE,stroke=LINE);tc("HOME",x+43,y+94,"SansB",7,NAVY)
def phone(x,y):
 rr(x,y,74,132,14,fill=NAVY);rr(x+6,y+8,62,116,10,fill=white);tc("LIFAFA",x+37,y+108,"SansB",7,GREY);tc("₹2,839",x+37,y+88,"SansB",17,NAVY);tc("exact load",x+37,y+74,"Sans",7,GREY)
 rr(x+13,y+38,48,22,11,fill=GREEN);tc("SIGN ONCE",x+37,y+45,"SansB",7,white);tc("AI proposes",x+37,y+24,"Sans",7,BLUE);tc("gates dispose",x+37,y+14,"Sans",7,BLUE)
def section(n,title,head,body,x,y,w):
 t(n,x,y,"SerifB",20,CYAN);t(title,x+28,y+7,"SansB",7.5,GREY);yy=wrap(head,x+28,y-8,w-28,"SansB",10.5,12.5,NAVY);return wrap(body,x+28,yy-2,w-28,"Sans",8.5,11.2,HexColor("#354454"))
# PAGE1
frame(1)
y=wrap("Give the agent a purse.",82,H-102,430,"SerifB",31,34,NAVY)
y=wrap("Never the house keys.",82,y,430,"SerifI",31,34,BLUE)
y=wrap("Paytm Lifafa (Mandate Wallet) pays any named merchant, biller, shop, service or supplier from a capped purse loaded with the exact amount due. The AI prepares. Fixed gates decide. The customer signs. The merchant receives exactly what was approved, with a receipt both sides can trust.",82,y-6,455,"Sans",10,14,INK)
t("Team Quantified Minds",82,y-8,"SansB",9,NAVY);t("Ankit Kumar Tiwari · Akshat Mishra · Shivansh Singh",82,y-22,"Sans",8.5,GREY)
# scene
sy=430;rr(82,sy,455,150,16,fill=HexColor("#F4FAFE"),stroke=LINE)
house(102,sy+28);person(218,sy+28,HexColor("#8D5524"),BLUE);person(244,sy+28,HexColor("#C68642"),HexColor("#E86A92"),True,.94)
arrow(268,sy+72,300,sy+72);phone(310,sy+10);arrow(392,sy+72,424,sy+72);shop(432,sy+28,88,"MERCHANT")
tc("household / business",150,sy+14,"Sans",7,GREY);tc("capped purse",347,sy+2,"SansB",7,NAVY)
# payment examples as receipt lines
ry=408;t("One signature can cover a normal month",82,ry,"SansB",10,NAVY)
items=[("Electricity bill","utility merchant","₹1,240"),("Kirana and salon","local merchants","₹999"),("Supplier invoice","business payee","₹600")]
for a,b,amt in items:
 ry-=20;t(a,82,ry,"Sans",9.5);t(b,245,ry,"Sans",8,GREY);tr(amt,470,ry,"SansB",9.5);t("usual",482,ry,"Sans",8,GREEN);c.setStrokeColor(LINE);c.line(82,ry-6,537,ry-6)
ry-=24;t("Load exactly, sign once",82,ry,"SansB",10,NAVY);tr("₹2,839",470,ry,"SansB",16,NAVY)
# states
ry-=34
for i,(col,lab,body) in enumerate([(GREEN,"GREEN · normal","Named payee, usual amount, within cap. Settles exactly."),(AMBER,"AMBER · unusual","Amount jump or unclear charge. Separated for its own signature."),(RED,"BLOCK · refused","Duplicate, changed refund account or injected instruction. ₹0, no approve button.")]):
 x=82+i*155;c.setFillColor(col);c.circle(x+6,ry,6,stroke=0,fill=1);t(lab,x+17,ry-3,"SansB",8.5,INK);wrap(body,x,ry-18,142,"Sans",8,10.5,GREY)
secs=[("1","Idea in one line","A permission layer for payments","Agents and bots may prepare payments, but only inside a mandate naming payees, caps and purpose. Loss is bounded by the purse, not the bank account."),
("2","Who it is for","Households and small businesses","Families paying bills and shops; owners paying suppliers and services. They want automation without handing over unrestricted access."),
("3","The idea and the AI","AI proposes. Gates dispose. You sign.","AI reads bills, invoices and merchant requests and explains anything unusual. Deterministic gates check payee, cap, duplicate, refund destination and mandate. AI holds no payment tools."),
("4","Market and model","Start where Paytm already has habit","Bills, merchants and business payments already flow through Paytm. Wallet alone loses ₹20.97 per user per month; attach and merchant fees must clear about ₹43.19. Pilot proof, not profit.")]
for i,s in enumerate(secs):section(*s,82+(i%2)*232,242 if i<2 else 152,218)
#t("Page 2: why Paytm, regulation, pilot, what we need, and the before/after pipeline.",82,58,"Sans",7.5,GREY)
c.showPage()
# PAGE2
frame(2)
y=wrap("The old wallet was open.",82,H-102,455,"SerifB",29,32,NAVY);y=wrap("The new one is governed.",82,y,455,"SerifI",29,32,BLUE)
y=wrap("Paytm wallet top-ups were barred in 2024 amid Paytm Payments Bank restrictions; PPBL's licence was cancelled in April 2026. PPSL holds in-principle PPI authorisation from 13 Nov 2026, with final approval pending. So this is not a launch today. It is a narrower relaunch design: named payees, exact load, hard caps, merchant settlement controls and a liability receipt for every outcome.",82,y-6,455,"Sans",9.6,13.5,INK)
# pipeline diagram
py=560;t("Before: balance first, questions later",82,py,"SansB",11,RED)
steps=[("Load wallet","money sits"),("Spend anywhere","any merchant"),("Bot / AutoPay","bank exposed"),("Mistake","user fights")]
for i,(a,b) in enumerate(steps):
 x=82+i*116;rr(x,py-58,102,42,10,fill=HexColor("#FDECEC"),stroke=LINE);tc(a,x+51,py-34,"SansB",8.5,NAVY);tc(b,x+51,py-47,"Sans",7.5,GREY)
 if i<3:arrow(x+104,py-37,x+114,py-37,RED)
py-=84;t("Updated pipeline: permission first, money second",82,py,"SansB",11,GREEN)
# user row
t("USER",82,py-24,"SansB",8,BLUE)
steps=[("Full KYC","own bank"),("Mandate","named payees"),("Exact load","₹2,839"),("AI + gates","pay / ask / refuse"),("Sign","receipt + revoke")]
for i,(a,b) in enumerate(steps):
 x=82+i*93;rr(x,py-78,82,42,10,fill=PALE,stroke=LINE);tc(a,x+41,py-54,"SansB",8,NAVY);tc(b,x+41,py-67,"Sans",7,GREY)
 if i<4:arrow(x+84,py-57,x+91,py-57,BLUE)
py-=96;t("MERCHANT",82,py-24,"SansB",8,GREEN)
steps=[("Onboard","own bank locked"),("Request","bill / shop / invoice"),("Gates","duplicate + refund"),("Settle exact","or quarantine"),("Receipt","dispute credit")]
for i,(a,b) in enumerate(steps):
 x=82+i*93;rr(x,py-78,82,42,10,fill=HexColor("#EAF7F1"),stroke=LINE);tc(a,x+41,py-54,"SansB",8,NAVY);tc(b,x+41,py-67,"Sans",7,GREY)
 if i<4:arrow(x+84,py-57,x+91,py-57,GREEN)
t('Merchant settlement: own verified bank only · suspicious receipts quarantined · double charge blocked · dispute provisionally credited.',82,py-100,'Sans',8,INK)
secs=[("5","Why Paytm","Own permission before agent volume","Mandates and receipts must exist before agent volume. Paytm has habit, merchant reach and a reason to prove restraint."),
("6","Regulatory check","No real money before authorisation","Final PPSL authorisation, legal/KYC and BBPS feasibility first. Full KYC, own-bank loading, caps, named payees, refund to source, instant revoke."),
("7","First pilot","Stage 0, then a capped test","Shadow, then 500–2,000 full-KYC users, 2–3 cycles. Zero false-allow. Miss thresholds: stop or migrate to AutoPay."),
("8","What we need","A dated Stage 0 decision","Named legal, risk and payments owners, merchant introductions and sandbox guidance. Then decide clearly: continue, migrate, or stop.")]
for i,s in enumerate(secs):section(*s,82+(i%2)*232,226 if i<2 else 148,218)
# read more live links
ry=84;t("Read more",82,ry,"SansB",8,NAVY);t("Live simulated demo, code and video. Click a card.",150,ry,"Sans",7.5,GREY)
links=[("Demo video","drive.google.com/file/d/1lr3E-xcNunfGzw_Ga7bvfmzQA91Jwjbk","https://drive.google.com/file/d/1lr3E-xcNunfGzw_Ga7bvfmzQA91Jwjbk/view?usp=drivesdk"),("Live prototype","paytm-mandate-wallet.ankit-cybertron.workers.dev","https://paytm-mandate-wallet.ankit-cybertron.workers.dev"),("GitHub repo","github.com/ankit-cybertron/paytm-mandate-wallet","https://github.com/ankit-cybertron/paytm-mandate-wallet")]
for i,(lab,sub,url) in enumerate(links):
 x=82+i*155;rr(x,ry-38,142,30,9,fill=white,stroke=BLUE);t(lab,x+10,ry-20,"SansB",8.5,NAVY);t(sub[:34],x+10,ry-31,"Sans",5.8,BLUE);c.linkURL(url,(x,ry-38,x+142,ry-8),relative=0)
c.showPage();c.save();print(OUT,os.path.getsize(OUT))
