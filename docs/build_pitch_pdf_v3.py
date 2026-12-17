#!/usr/bin/env python3
"""Paytm Mandate Wallet pitch v3: human voucher, merchant flow, careful launch story.
Placeholders: fill READ_MORE at integration, rebuild. No dead links rendered.
Usage: PYTHONPATH=/tmp/pylibs python3 build_pitch_pdf_v2.py
"""
import os, sys
sys.path.insert(0, "/tmp/pylibs"); sys.path.insert(0, os.path.expanduser("~/workspace/.pylibs"))
from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

HERE=os.path.dirname(os.path.abspath(__file__))
OUT=os.path.join(HERE,"Paytm_Mandate_Wallet_Pitch_v3_2026-12-17.pdf")
READ_MORE=[("Demo video",None),("Live prototype",None),("GitHub repo",None)]
pdfmetrics.registerFont(TTFont("Sans","/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"))
pdfmetrics.registerFont(TTFont("SansB","/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"))
pdfmetrics.registerFont(TTFont("SerifB","/usr/share/fonts/truetype/noto/NotoSerif-Bold.ttf"))
W,H=A4
NAVY=HexColor("#002654"); BLUE=HexColor("#0069B4"); CYAN=HexColor("#00B9F1")
INK=HexColor("#172030"); GREY=HexColor("#5C6978"); PAPER=HexColor("#FFFEF9")
OUTER=HexColor("#EAF1F7"); LINE=HexColor("#CDDAE6"); PALE=HexColor("#E8F4FC")
GREEN=HexColor("#008C5F"); AMBER=HexColor("#B85E00"); RED=HexColor("#C53031")
GREEN_BG=HexColor("#E6F4EE"); AMBER_BG=HexColor("#FFF3DF"); RED_BG=HexColor("#FDECEC")
CREAM=HexColor("#FFF7E8"); SKIN1=HexColor("#8D5524"); SKIN2=HexColor("#C68642"); HAIR=HexColor("#20242B")
c=canvas.Canvas(OUT,pagesize=A4)
c.setTitle("Paytm Mandate Wallet - devSemble Pitch v3 - Quantified Minds")
c.setAuthor("Quantified Minds: Ankit Kumar Tiwari, Akshat Mishra, Shivansh Singh")
c.setSubject("Simulated demo. No real money, KYC or BBPS. Links to be filled at integration.")

def rr(x,y,w,h,r,fill=None,stroke=None,sw=1,dash=None):
    c.saveState()
    if fill:c.setFillColor(fill)
    if stroke:c.setStrokeColor(stroke);c.setLineWidth(sw)
    if dash:c.setDash(*dash)
    c.roundRect(x,y,w,h,r,stroke=1 if stroke else 0,fill=1 if fill else 0);c.restoreState()
def txt(s,x,y,font="Sans",size=9,col=INK):c.setFont(font,size);c.setFillColor(col);c.drawString(x,y,s)
def txtr(s,x,y,font="Sans",size=9,col=INK):c.setFont(font,size);c.setFillColor(col);c.drawRightString(x,y,s)
def txtc(s,x,y,font="Sans",size=9,col=INK):c.setFont(font,size);c.setFillColor(col);c.drawCentredString(x,y,s)
def wrap(s,x,y,w,font="Sans",size=8.6,leading=11.4,col=INK):
    for line in simpleSplit(s,font,size,w):txt(line,x,y,font,size,col);y-=leading
    return y
def wrapc(s,x,y,w,font="Sans",size=8.6,leading=11.4,col=INK):
    for line in simpleSplit(s,font,size,w):txtc(line,x,y,font,size,col);y-=leading
    return y

def frame(page):
    c.setFillColor(OUTER);c.rect(0,0,W,H,stroke=0,fill=1)
    # subtle voucher dots on outer edge
    c.setFillColor(HexColor("#D6E6F2"))
    for x in range(18,int(W),26):
        c.circle(x,14,2,stroke=0,fill=1);c.circle(x,H-14,2,stroke=0,fill=1)
    rr(26,26,W-52,H-52,16,fill=PAPER,stroke=HexColor("#B9CBDC"),sw=1.2)
    c.saveState();p=c.beginPath();p.roundRect(26,H-104,W-52,78,16);c.clipPath(p,stroke=0,fill=0)
    c.setFillColor(NAVY);c.rect(26,H-104,W-52,78,stroke=0,fill=1)
    c.setFillColor(CYAN);c.rect(26,H-108,W-52,4,stroke=0,fill=1)
    # header illustration: coin arcs
    c.restoreState()
    txt("Paytm Mandate Wallet",48,H-58,"SansB",21,white)
    txt("Build for India AI Hackathon, Gurugram, 19 Dec 2026  ·  devSemble  ·  Theme 2: Wallet",48,H-78,"Sans",8.5,HexColor("#B4DCF5"))
    txtr("VOUCHER",W-48,H-54,"SansB",13,CYAN)
    txtr("No. QM-2839  ·  SIMULATED",W-48,H-72,"Sans",8.5,white)
    txt("Simulated demo. No real money, KYC or BBPS. Funded pilot only after final PPSL PPI authorisation.",48,42,"Sans",7.1,GREY)
    txtr(f"Page {page} of 2",W-48,42,"Sans",7.1,GREY)

def person(x,y,skin,shirt,hair_long=False,scale=1.0):
    # y = feet; simple warm flat figure, ~62*scale tall
    c.saveState();c.translate(x,y);c.scale(scale,scale)
    c.setStrokeColor(NAVY);c.setLineWidth(3.2);c.setLineCap(1)
    c.line(-5,24,-7,2);c.line(5,24,8,2)                      # legs
    c.setFillColor(shirt);rr(-11,22,22,25,7,fill=shirt)      # torso
    c.setStrokeColor(skin);c.setLineWidth(3.4)
    c.line(-10,42,-19,30);c.line(10,42,19,32)                # arms
    c.setFillColor(skin);c.circle(0,55,9,stroke=0,fill=1)    # head
    c.setFillColor(HAIR)
    p=c.beginPath();p.arc(-9.2,47.8,9.2,66.2,startAng=0,extent=180);p.close();c.setFillColor(HAIR);c.drawPath(p,stroke=0,fill=1)
    if hair_long:rr(-10,43,5,18,2.5,fill=HAIR);rr(5,43,5,18,2.5,fill=HAIR)
    c.setFillColor(INK);c.circle(-3,55,1,stroke=0,fill=1);c.circle(3,55,1,stroke=0,fill=1)
    c.setStrokeColor(INK);c.setLineWidth(1);p=c.beginPath();p.arc(-3.4,48.6,3.4,55.4,startAng=200,extent=140);c.drawPath(p,stroke=1,fill=0)
    c.restoreState()

def purse(cx,cy,s=1.0):
    c.saveState();c.translate(cx,cy);c.scale(s,s)
    p=c.beginPath();p.moveTo(-26,-18);p.curveTo(-28,2,-16,13,-6,15);p.lineTo(6,15);p.curveTo(16,13,28,2,26,-18);p.lineTo(-26,-18);p.close()
    c.setFillColor(CYAN);c.drawPath(p,stroke=0,fill=1)
    c.setStrokeColor(NAVY);c.setLineWidth(2);c.drawPath(p,stroke=1,fill=0)
    rr(-9,14,18,8,4,fill=NAVY);c.setFillColor(white);c.circle(0,18,2.4,stroke=0,fill=1)
    c.setStrokeColor(NAVY);c.setLineWidth(1.1)
    c.line(-20,8,-8,14);c.line(20,8,8,14);c.line(-24,-2,24,-2)
    txtc("₹",0,-14,"SansB",14,white)
    c.restoreState()

def shop(x,y,w=64):
    # merchant storefront, y=base
    rr(x,y,w,42,5,fill=white,stroke=LINE,sw=1)
    for i in range(4):
        c.setFillColor(CYAN if i%2==0 else NAVY)
        c.rect(x+i*w/4,y+42,w/4,9,stroke=0,fill=1)
    rr(x+8,y+8,20,26,3,fill=PALE,stroke=LINE,sw=.8)
    rr(x+w-26,y+8,16,26,3,fill=CREAM,stroke=LINE,sw=.8)
    txtc("MERCHANT",x+w/2,y+54,"SansB",6.2,NAVY)

def arrow(x1,y1,x2,y2,col=BLUE):
    c.saveState();c.setStrokeColor(col);c.setFillColor(col);c.setLineWidth(1.8);c.line(x1,y1,x2,y2)
    import math;a=math.atan2(y2-y1,x2-x1)
    for d in (2.65,-2.65):
        c.line(x2,y2,x2+7*math.cos(a+d),y2+7*math.sin(a+d))
    c.restoreState()

def section(num,title,head,body,x,y,w):
    c.setFillColor(CYAN);c.rect(x,y+3,22,2.6,stroke=0,fill=1)
    txt(f"{num}  {title.upper()}",x,y-12,"SansB",7.3,GREY)
    yy=wrap(head,x,y-27,w,"SansB",10,12.2,NAVY)
    return wrap(body,x,yy-1,w,"Sans",8.35,10.8,HexColor("#374454"))

# ================= PAGE 1 =================
frame(1)
# hero left
y=H-140
y=wrap("Every payment, from a small purse.",48,y,322,"SerifB",25,28.5,NAVY)
y=wrap("Not from your bank account. Bills, shops, services, suppliers: load exactly what named payees are due, check in one go, sign once. Merchant gets exact amount. Nobody gets a blank cheque.",48,y-3,318,"Sans",9.6,13,HexColor("#374454"))
y-=12
for name,amt,who in [("Electricity bill","₹1,240","utility merchant"),("Kirana + salon","₹999","local merchants"),("Supplier invoice","₹600","business payee")]:
    txt(name,48,y,"Sans",10.2,INK);txt(who,150,y,"Sans",7.8,GREY);txtr(amt,306,y,"SansB",10.2,INK);txt("usual",316,y,"Sans",8.2,GREEN)
    y-=7;c.setStrokeColor(LINE);c.line(48,y,366,y);y-=16
txt("Load and sign once",48,y+2,"SansB",10.2,NAVY);txtr("₹2,839",306,y,"SansB",15,NAVY);txt("exact need",316,y+2,"Sans",8.2,GREY)
y-=30;rr(48,y-5,176,28,5,stroke=GREEN,sw=2);txtc("GREEN: OK TO SIGN",136,y+5,"SansB",10,GREEN)
txt("Team Quantified Minds",244,y+11,"SansB",8.4,NAVY)
wrap("Ankit Kumar Tiwari, Akshat Mishra, Shivansh Singh",244,y,122,"Sans",7.9,10,GREY)

# hero illustration card right: household -> purse -> merchant
ix,iy,iw,ih=382,492,165,212
rr(ix,iy,iw,ih,14,fill=HexColor("#F2F9FE"),stroke=LINE,sw=1)
# sun + house
c.setFillColor(HexColor("#FFC94D"));c.circle(ix+140,iy+192,11,stroke=0,fill=1)
rr(ix+18,iy+132,74,48,5,fill=white,stroke=LINE,sw=1)
p=c.beginPath();p.moveTo(ix+12,iy+180);p.lineTo(ix+55,iy+205);p.lineTo(ix+98,iy+180);p.close();c.setFillColor(NAVY);c.drawPath(p,stroke=0,fill=1)
rr(ix+46,iy+132,18,30,3,fill=CYAN);rr(ix+26,iy+150,13,13,2,fill=PALE,stroke=LINE,sw=.7);rr(ix+70,iy+150,13,13,2,fill=CREAM,stroke=LINE,sw=.7)
person(ix+112,iy+126,SKIN1,BLUE,scale=.92)
person(ix+136,iy+126,SKIN2,HexColor("#E86A92"),hair_long=True,scale=.88)
txtc("HOUSEHOLD",ix+82,iy+116,"SansB",6.6,GREY)
arrow(ix+82,iy+112,ix+82,iy+92)
purse(ix+82,iy+68,1.05)
txtc("CAPPED PURSE  ·  ₹2,839",ix+82,iy+38,"SansB",7,NAVY)
for j,lab in enumerate(["Bills","Shops","Business"]):
    cx=ix+30+j*52;rr(cx-24,iy+6,48,16,8,fill=white,stroke=LINE,sw=.8);txtc(lab,cx,iy+11.5,"SansB",6.4,NAVY)

# problem strip
py=462
txt("THE PROBLEM TODAY: OPEN WALLETS, HELPFUL BOTS, NO CLEAR OWNER OF A MISTAKE",48,py,"SansB",7.4,GREY)
problems=[
 ("Present wallets","Money sits loaded, spendable anywhere. Convenient, but the balance itself is the exposure if a phone, account or agent is misused.",RED),
 ("Bots with a key","An AI given a mandate or credential can pay the wrong amount, wrong biller, or a bill already paid, faster than a human can notice.",AMBER),
 ("AutoPay to the bank","Controls exist: caps, pre-debit notice, revoke. Gap: no single household envelope across billers, duplicate/arrears check, or liability receipt.",BLUE),
]
cw=(W-96-20)/3
for i,(h,b,col) in enumerate(problems):
    x=48+i*(cw+10);rr(x,py-82,cw,74,10,fill=white,stroke=LINE,sw=.9)
    c.setFillColor(col);rr(x+8,py-15,cw-16,4,2,fill=col)
    txt(h,x+11,py-28,"SansB",9,NAVY);wrap(b,x+11,py-42,cw-22,"Sans",8,10.2,HexColor("#374454"))

# verdict band
vy=356
txt("WHAT HAPPENS TO EACH BILL, AND EACH MERCHANT TRANSACTION",48,vy,"SansB",7.4,GREY)
states=[(GREEN,GREEN_BG,"GREEN · Normal","Named merchant, within cap, usual amount. Exact sum settles. One signature for the month."),
(AMBER,AMBER_BG,"AMBER · Unusual","Jump or unclear arrears. Pulled out, shown alone. You sign separately, or skip. Merchant waits."),
(RED,RED_BG,"BLOCK / BLACK · Refused","Duplicate, changed refund account, injected instruction. ₹0 debit, no approve button, attempt logged.")]
for i,(col,bg,h,b) in enumerate(states):
    x=48+i*(cw+10);rr(x,vy-76,cw,68,10,fill=bg,stroke=LINE,sw=.8)
    c.setFillColor(col);c.circle(x+14,vy-20,5,stroke=0,fill=1);txt(h,x+25,vy-23.5,"SansB",8.6,INK)
    wrap(b,x+11,vy-38,cw-22,"Sans",8,10.2,HexColor("#374454"))

secs=[("1","Idea in one line","A capped purse for any named payee","The agent gets the purse, never the bank account. Bank is the house, AutoPay is a key to it; this purse sits outside, capped, for named merchants only."),
("2","Who it is for","Households and small businesses","Families paying bills and shops; owners paying suppliers and services. Fear: wrong amount, duplicate, or agent reaching full account."),
("3","The idea and the AI","AI proposes. Gates dispose. You sign.","AI reads bills, invoices and merchant requests, explains unusual. Fixed gates decide pay, ask or refuse. The AI holds no payment tools, credentials or merchant keys."),
("4","Market and model","Honest economics, payer to prove","Start with payments already on Paytm: bills, merchants, services. Alone, the wallet loses ₹20.97/user/month, no break-even without attach. We pitch pilot proof, not profit.")]
colw=(W-96-24)/2
for i,s in enumerate(secs):
    section(*s,48+(i%2)*(colw+24),252 if i<2 else 150,colw)
txt("Sections 5 to 8 on page 2: Why Paytm, Regulatory check, First pilot, What we need.",48,58,"Sans",7.6,GREY)
c.showPage()

# ================= PAGE 2 =================
frame(2)
y=H-140
y=wrap("Relaunch smaller. Earn trust back.",48,y,500,"SerifB",24,27,NAVY)
y=wrap("Paytm's old wallet did not stop because households stopped liking wallets. Wallet top-ups were barred in 2024 amid the Paytm Payments Bank (PPBL) restrictions, and PPBL's licence was cancelled in Apr 2026. PPSL, a separate entity, holds in-principle PPI authorisation (13 Nov 2026); final authorisation is pending, so no wallet can launch now. The relaunch, when permitted, should be narrower: named payees, hard cap, receipt for every outcome.",48,y-3,499,"Sans",9.3,12.6,HexColor("#374454"))

# launch timeline
ty=y-18
txt("LAUNCH SOLUTION: NO BIG-BANG WALLET",48,ty,"SansB",7.4,GREY);ty-=10
steps=[("2024-26","Old chapter closes","Top-ups barred 2024;\nPPBL licence cancelled\nApr 2026."),("13 Nov 2026","In-principle PPI","PPSL final approval\npending. No launch\npermission yet."),("Stage 0","Shadow test","Simulated money.\nGates judged first."),("Pilot","Capped cohort","Only after final\nauthorisation.")]
sw_=(W-96-30)/4
for i,(a,b,d) in enumerate(steps):
    x=48+i*(sw_+10);rr(x,ty-66,sw_,62,10,fill=PALE if i<2 else (CREAM if i==2 else GREEN_BG),stroke=LINE,sw=.8)
    txtc(a,x+sw_/2,ty-18,"SansB",8.6,BLUE);txtc(b,x+sw_/2,ty-31,"SansB",8.8,NAVY)
    yy=ty-44
    for line in d.split("\n"):txtc(line,x+sw_/2,yy,"Sans",7.8,GREY);yy-=10
    if i<3:arrow(x+sw_+1,ty-35,x+sw_+9,ty-35)

# before vs updated pipeline
my=ty-86
txt("HOW IT WORKED BEFORE  ->  UPDATED PIPELINE: USER SIDE + MERCHANT SIDE",48,my,"SansB",7.4,GREY);my-=12
def pipe_row(y,label,col,steps):
    rr(48,y-52,W-96,52,10,fill=white,stroke=LINE,sw=.9)
    c.setFillColor(col);rr(48,y-52,74,52,10,fill=col);txtc(label,85,y-30,"SansB",7.6,white)
    bw=(W-96-74-40)/len(steps)
    for i,(h,d) in enumerate(steps):
        x=132+i*(bw+8);rr(x,y-44,bw,36,7,fill=PALE if col!=RED else RED_BG,stroke=LINE,sw=.7)
        wrapc(h,x+bw/2,y-20,bw-8,"SansB",7.4,9,NAVY);wrapc(d,x+bw/2,y-33,bw-8,"Sans",6.7,8,GREY)
        if i<len(steps)-1:arrow(x+bw+1,y-26,x+bw+7,y-26,col)
pipe_row(my,"BEFORE",RED,[("Load wallet","balance sits"),("Spend anywhere","any merchant"),("Bot / AutoPay","bank exposed"),("Mistake","user fights")])
pipe_row(my-60,"USER NOW",BLUE,[("Full KYC","own bank"),("Mandate","named payees+caps"),("Exact load","₹2,839 only"),("AI proposes","gates decide"),("You sign","receipt+revoke")])
pipe_row(my-120,"MERCHANT",GREEN,[("Onboard","own bank locked"),("Invoice/request","bill/shop/supplier"),("Gates check","duplicate/refund"),("Exact settle","or quarantine"),("Receipt","dispute credit")])
my=my-120
secs2=[("5","Why Paytm","Own the permission layer for agent payments","Agents will initiate payments; mandates must exist before volume, not after the first fraud headline. Paytm has payment habit, merchant relationships and, now, a reason to prove restraint."),
("6","Regulatory check","No real money before authorisation","Final PPSL authorisation, legal/KYC and BBPS feasibility first. Full KYC before load, own-bank source only, load caps, named merchants, refund to source, instant revoke."),
("7","First pilot","Stage 0, then a capped test with kill rules","Shadow first, then 500-2,000 full-KYC users, 2-3 cycles. Zero false-allow. Miss thresholds: stop or migrate to AutoPay."),
("8","What we need","A dated Stage 0 decision","Named owners from legal, risk and payments, merchant introductions, sandbox guidance. Then decide: continue, migrate into AutoPay, or stop.")]
sy=my-76
for i,s in enumerate(secs2):
    section(*s,48+(i%2)*(colw+24),sy if i<2 else sy-84,colw)

# demo + placeholders
dy=sy-160
rr(48,dy-34,W-96,44,10,fill=HexColor("#F2F9FE"),stroke=LINE,sw=.9)
txt("Demo proves (simulated):",64,dy-2,"SansB",8.8,NAVY)
txt("GREEN ₹2,839 bills+shop+supplier · AMBER asks · BLOCK duplicate · GREEN wrong: Paytm bears.",64,dy-18,"Sans",8.4,INK)
ry=dy-58
txt("READ MORE",48,ry,"SansB",7.4,GREY);txt("Links to be filled at integration. Do not submit with placeholders.",118,ry,"SansB",7.4,RED)
boxw=(W-96-20)/3
for i,(label,url) in enumerate(READ_MORE):
    x=48+i*(boxw+10)
    if url:
        rr(x,ry-46,boxw,40,10,fill=PALE,stroke=CYAN,sw=1.2);txt(label,x+12,ry-22,"SansB",9.2,BLUE)
        wrap(url,x+12,ry-34,boxw-24,"Sans",7,9,GREY);c.linkURL(url,(x,ry-46,x+boxw,ry-6),relative=0)
    else:
        rr(x,ry-46,boxw,40,10,fill=white,stroke=AMBER,sw=1.4,dash=(4,3))
        txt(label,x+12,ry-20,"SansB",9.2,NAVY);txt("LINK TO BE FILLED at integration",x+12,ry-34,"SansB",7,AMBER)
c.showPage();c.save();print(OUT,os.path.getsize(OUT),"bytes")
