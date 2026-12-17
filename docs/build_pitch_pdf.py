#!/usr/bin/env python3
"""Build the 2-page devSemble pitch PDF.

Design: Option A paper voucher (perforated stub, stamp, bill rows)
+ Option B three-state clarity band (Normal / Unusual / Refused).
Paytm navy/cyan. Read-more links are PLACEHOLDERS, filled at integration:
edit READ_MORE below with real URLs, then rebuild. Placeholder entries
render as dashed boxes with no link annotation, so a placeholder can
never be submitted as a dead link by accident.

Usage:  PYTHONPATH=/tmp/pylibs python3 build_pitch_pdf.py
        (reportlab + Noto fonts required; output next to this script)
"""
import os
import sys

sys.path.insert(0, "/tmp/pylibs")
from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "Paytm_Mandate_Wallet_Pitch_2026-12-17.pdf")

# --- Integration fills these three. None = clearly-marked placeholder. ---
READ_MORE = [
    ("Demo video", None),
    ("Live prototype", None),
    ("GitHub repo", None),
]

pdfmetrics.registerFont(TTFont("Sans", "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"))
pdfmetrics.registerFont(TTFont("SansB", "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"))
pdfmetrics.registerFont(TTFont("SerifB", "/usr/share/fonts/truetype/noto/NotoSerif-Bold.ttf"))

W, H = A4  # 595.27 x 841.89
NAVY = HexColor("#002654")
BLUE = HexColor("#0069B4")
CYAN = HexColor("#00B9F1")
INK = HexColor("#172030")
GREY = HexColor("#5C6978")
PAPER = HexColor("#FCFCFA")
OUTER = HexColor("#EEF2F6")
LINE = HexColor("#CDDAE6")
PALE = HexColor("#E8F4FC")
GREEN = HexColor("#008C5F")
AMBER = HexColor("#C26A00")
RED = HexColor("#C53031")
AMBER_BG = HexColor("#FFF4E0")
RED_BG = HexColor("#FDECEC")
GREEN_BG = HexColor("#E6F4EE")

c = canvas.Canvas(OUT, pagesize=A4)
c.setTitle("Paytm Mandate Wallet - devSemble Pitch - Quantified Minds")
c.setAuthor("Quantified Minds: Ankit Kumar Tiwari, Akshat Mishra, Shivansh Singh")
c.setSubject("Simulated demo. No real money, KYC or BBPS.")


def rr(x, y, w, h, r, fill=None, stroke=None, sw=1, dash=None):
    c.saveState()
    if fill:
        c.setFillColor(fill)
    if stroke:
        c.setStrokeColor(stroke)
        c.setLineWidth(sw)
    if dash:
        c.setDash(*dash)
    c.roundRect(x, y, w, h, r, stroke=1 if stroke else 0, fill=1 if fill else 0)
    c.restoreState()


def txt(s, x, y, font="Sans", size=9, col=INK):
    c.setFont(font, size)
    c.setFillColor(col)
    c.drawString(x, y, s)


def txt_r(s, x_right, y, font="Sans", size=9, col=INK):
    c.setFont(font, size)
    c.setFillColor(col)
    c.drawRightString(x_right, y, s)


def wrap(s, x, y, w, font="Sans", size=8.6, leading=11.5, col=INK):
    for line in simpleSplit(s, font, size, w):
        txt(line, x, y, font, size, col)
        y -= leading
    return y


def voucher_frame(page):
    """Paper sheet on grey, navy header band, perforated stub edge."""
    c.setFillColor(OUTER)
    c.rect(0, 0, W, H, stroke=0, fill=1)
    rr(26, 26, W - 52, H - 52, 14, fill=PAPER, stroke=HexColor("#BECAD6"), sw=1.2)
    # navy header (clipped look via overdraw of top corners is avoided:
    # header sits inside the sheet with its own rounded top)
    c.saveState()
    p = c.beginPath()
    p.roundRect(26, H - 108, W - 52, 82, 14)
    c.clipPath(p, stroke=0, fill=0)
    c.setFillColor(NAVY)
    c.rect(26, H - 108, W - 52, 82, stroke=0, fill=1)
    c.setFillColor(CYAN)
    c.rect(26, H - 112, W - 52, 4, stroke=0, fill=1)
    c.restoreState()
    txt("Paytm Mandate Wallet", 48, H - 62, "SansB", 21, white)
    txt("Build for India AI Hackathon, Gurugram, 19 Dec 2026  ·  devSemble",
        48, H - 82, "Sans", 8.6, HexColor("#B4DCF5"))
    txt_r("VOUCHER", W - 48, H - 58, "SansB", 13, CYAN)
    txt_r("No. QM-2839  ·  SIMULATED", W - 48, H - 76, "Sans", 8.6, white)
    # footer
    txt("Simulated demo. No real money, KYC or BBPS. Funded pilot only after "
        "final PPSL PPI authorisation.", 48, 42, "Sans", 7.2, GREY)
    txt_r(f"Page {page} of 2", W - 48, 42, "Sans", 7.2, GREY)


def perforation(x, y_top, y_bot):
    c.saveState()
    c.setStrokeColor(HexColor("#BECAD6"))
    c.setDash(2, 4)
    c.line(x, y_bot, x, y_top)
    c.setDash()
    c.setFillColor(OUTER)
    c.setStrokeColor(HexColor("#BECAD6"))
    for yy in range(int(y_bot) + 18, int(y_top) - 8, 34):
        c.circle(x, yy, 4.5, stroke=1, fill=1)
    c.restoreState()


def section(num, title, head, body, x, y, w):
    c.setFillColor(CYAN)
    c.rect(x, y + 3, 22, 2.6, stroke=0, fill=1)
    txt(f"{num}  {title.upper()}", x, y - 12, "SansB", 7.4, GREY)
    y -= 27
    y = wrap(head, x, y, w, "SansB", 10.2, 12.5, NAVY)
    y -= 1
    y = wrap(body, x, y, w, "Sans", 8.5, 11.2, HexColor("#374454"))
    return y


# ================= PAGE 1 =================
voucher_frame(1)
perforation(408, H - 128, 392)

# --- main voucher body (left of stub) ---
y = H - 150
y = wrap("Your bills, paid from a small purse.", 48, y, 336, "SerifB", 25, 29, NAVY)
y -= 4
y = wrap("Not from your bank account. Load exactly what this month's named "
         "bills come to, check them in one go, and sign once.",
         48, y, 332, "Sans", 10, 13.5, HexColor("#374454"))
y -= 14
for name, amt, note in [("Electricity", "₹1,240", "usual"),
                        ("Broadband", "₹999", "usual"),
                        ("Water", "₹600", "usual")]:
    txt(name, 48, y, "Sans", 10.5, INK)
    txt_r(amt, 300, y, "SansB", 10.5, INK)
    txt(note, 312, y, "Sans", 8.6, GREEN)
    y -= 8
    c.setStrokeColor(LINE)
    c.line(48, y, 384, y)
    y -= 17
txt("Load and sign", 48, y + 2, "SansB", 10.5, NAVY)
txt_r("₹2,839", 300, y, "SansB", 15, NAVY)
txt("exact need", 312, y + 2, "Sans", 8.6, GREY)
y -= 34
# stamp
rr(48, y - 6, 172, 30, 5, stroke=GREEN, sw=2)
txt("GREEN: OK TO SIGN", 62, y + 4, "SansB", 10.5, GREEN)
y -= 30
y = wrap("If a bill jumps, it is pulled out and shown to you on its own. "
         "A duplicate or a changed refund account is refused outright. "
         "There is no button to approve it.",
         48, y, 332, "Sans", 9.2, 12.6, HexColor("#374454"))

# --- stub (right of perforation) ---
sx, sy = 428, H - 150
txt("Keep this stub", sx, sy, "SansB", 10.5, NAVY)
sy -= 24
for k, v in [("Purse cap", "₹2,839"), ("Billers", "3 named"),
             ("Bank account", "not touched"), ("Amber bill", "asks first"),
             ("Duplicate", "refused"), ("Receipt", "every outcome")]:
    txt(k, sx, sy, "Sans", 8.2, GREY)
    txt(v, sx, sy - 14, "SansB", 9.6, INK)
    sy -= 36
c.setStrokeColor(LINE)
c.line(sx, sy + 12, W - 48, sy + 12)
sy -= 4
sy = wrap("Team Quantified Minds", sx, sy, 120, "SansB", 9, 11.5, NAVY)
sy = wrap("Ankit Kumar Tiwari, Akshat Mishra, Shivansh Singh",
          sx, sy - 2, 120, "Sans", 8.6, 11.5, GREY)

# --- Option B: three-state clarity band ---
by = 372
txt("WHAT HAPPENS TO EACH BILL", 48, by + 14, "SansB", 7.4, GREY)
states = [
    (GREEN, GREEN_BG, "GREEN · Normal",
     "Named biller, within cap, usual amount. Joins the batch. One signature for the month."),
    (AMBER, AMBER_BG, "AMBER · Unusual",
     "Amount jump or unclear arrears. Pulled out of the batch. You review and sign it separately, or skip it."),
    (RED, RED_BG, "BLOCK / BLACK · Refused",
     "Duplicate, tampered refund account, injected instruction. Refused with ₹0 debit. No approval path exists."),
]
col_w = (W - 96 - 20) / 3
for i, (col, bg, head, body) in enumerate(states):
    x = 48 + i * (col_w + 10)
    rr(x, by - 78, col_w, 84, 10, fill=bg, stroke=LINE, sw=0.8)
    c.setFillColor(col)
    c.circle(x + 14, by - 12, 5, stroke=0, fill=1)
    txt(head, x + 25, by - 15.5, "SansB", 8.8, INK)
    wrap(body, x + 12, by - 32, col_w - 24, "Sans", 8.3, 10.8, HexColor("#374454"))

# --- sections 1-4 (2x2) ---
secs14 = [
    ("1", "Idea in one line", "A capped purse for named household bills",
     "The agent gets the purse, never the bank account. Bank is the house, "
     "AutoPay is a key to it; this purse sits outside, capped, for named "
     "billers only. One predictable bill stays on free AutoPay."),
    ("2", "Who it is for", "Busy households, 3+ bills a month",
     "A professional paying recurring bills, often for a spouse or adult "
     "co-resident at the same address. The fear is a wrong amount, a "
     "duplicate, or a manipulated instruction reaching the full account."),
    ("3", "The idea and the AI", "AI proposes. Gates dispose. You sign.",
     "The AI reads each bill, extracts biller, period and amount, and "
     "explains anything unusual. Fixed gates then decide: pay, ask, or "
     "refuse. The AI has no payment tools and cannot move money."),
    ("4", "Market and model", "Honest economics, payer to prove",
     "Start with household bills already paid on Paytm. Alone, the wallet "
     "loses ₹20.97 per user a month, with no break-even without attach. "
     "We pitch a strategic pilot proof, not profit."),
]
col_w2 = (W - 96 - 24) / 2
for i, (num, title, head, body) in enumerate(secs14):
    x = 48 + (i % 2) * (col_w2 + 24)
    yy = 262 if i < 2 else 152
    section(num, title, head, body, x, yy, col_w2)
txt("Sections 5 to 8 on page 2: Why Paytm, Regulatory check, First pilot, What we need.",
    48, 58, "Sans", 7.6, GREY)
c.showPage()

# ================= PAGE 2 =================
voucher_frame(2)
perforation(408, H - 128, 512)

y = H - 150
y = wrap("Trust first. Then a pilot that can fail clearly.",
         48, y, 336, "SerifB", 24, 28, NAVY)
y -= 4
y = wrap("The mechanism is ready to judge in a simulated demo. Real money "
         "waits for authorisation, a payer, and thresholds committed "
         "before the pilot starts.",
         48, y, 332, "Sans", 10, 13.5, HexColor("#374454"))
y -= 16
# liability receipt mini-card
rr(48, y - 74, 336, 84, 10, fill=PALE, stroke=LINE, sw=0.8)
txt("LIABILITY RECEIPT, EVERY OUTCOME", 64, y - 6, "SansB", 7.4, BLUE)
wrap("Inside mandate and gates cleared: Paytm bears it. System warned and "
     "you approved: you bear it. Biller lied: biller bears it, Paytm credits "
     "provisionally and recovers. Hash-chained, so the record cannot fork.",
     64, y - 22, 304, "Sans", 8.6, 11.4, HexColor("#374454"))

# stub: unit economics
sx, sy = 428, H - 150
txt("Unit economics", sx, sy, "SansB", 10.5, NAVY)
sy -= 16
txt("per user / month", sx, sy, "Sans", 8.2, GREY)
sy -= 26
for lab, val, col, frac in [("Wallet alone", "-₹20.97", RED, 0.45),
                            ("Attach + fees", "to prove", AMBER, 0.7),
                            ("Break-even", "not claimed", NAVY, 0.25)]:
    txt(lab, sx, sy, "Sans", 8.4, INK)
    txt(val, sx, sy - 14, "SansB", 9.4, col)
    rr(sx + 62, sy - 17, 56 * frac, 8, 4, fill=col)
    sy -= 40
sy = wrap("No signed payer, no funded pilot.", sx, sy + 6, 120, "SansB", 8.6, 11.5, NAVY)

# sections 5-8 (2x2)
secs58 = [
    ("5", "Why Paytm", "Own the permission layer for agent payments",
     "Agents are about to initiate payments; mandates must exist before "
     "volume, not after the first fraud headline. Paytm has the bill habit, "
     "biller relationships and trust brand. A purse isolates loss and "
     "creates liability receipts AutoPay was not built to produce."),
    ("6", "Regulatory check", "No real money before authorisation",
     "Final PPSL PPI authorisation, legal/KYC and BBPS feasibility come "
     "first. Full KYC before loading, own-bank source only, load caps, "
     "named billers, verified spouse/co-resident beneficiary (parents "
     "excluded in the pilot), refund to source, instant revoke."),
    ("7", "First pilot", "Stage 0, then a capped test with kill rules",
     "Shadow test first, then a small full-KYC cohort for 2-3 bill cycles "
     "only if gates pass. Zero false-allow on BLOCK/BLACK cases. Repeat "
     "loading and loss thresholds are set in advance; miss them and the "
     "purse stops or migrates into AutoPay."),
    ("8", "What we need", "A dated Stage 0 decision",
     "Named owners from legal, risk and bill payments, one biller "
     "introduction, and sandbox/BBPS guidance. Then decide: continue, "
     "migrate the layer into AutoPay, or stop. A small purse today; "
     "Paytm's permission layer tomorrow."),
]
for i, (num, title, head, body) in enumerate(secs58):
    x = 48 + (i % 2) * (col_w2 + 24)
    yy = 498 if i < 2 else 366
    section(num, title, head, body, x, yy, col_w2)

# what the demo proves
ty = 248
rr(48, ty - 78, W - 96, 96, 12, fill=white, stroke=LINE, sw=1)
txt("What the demo proves (simulated, end to end)", 64, ty + 2, "SansB", 10.5, NAVY)
rows = [
    (GREEN, "GREEN", "₹2,839 three-bill batch signed once, liability receipt issued", "Pay"),
    (AMBER, "AMBER", "Electricity jump ₹1,240 to ₹2,980 paused for separate sign", "Ask"),
    (RED, "BLOCK", "Duplicate and refund-redirect refused, ₹0 debit, attempt logged", "Refuse"),
]
yy = ty - 22
for col, tag, desc, verdict in rows:
    rr(64, yy - 4, 52, 16, 8, fill=col)
    txt(tag, 64 + 26 - pdfmetrics.stringWidth(tag, "SansB", 7) / 2, yy + 1.5, "SansB", 7, white)
    txt(desc, 128, yy + 1, "Sans", 8.6, INK)
    txt_r(verdict, W - 64, yy + 1, "SansB", 8.6, NAVY)
    yy -= 24

# read-more placeholders (filled at integration)
ry = 144
txt("READ MORE", 48, ry + 12, "SansB", 7.4, GREY)
txt("Links to be filled at integration. Do not submit with placeholders.",
    118, ry + 12, "SansB", 7.4, RED)
box_w = (W - 96 - 20) / 3
for i, (label, url) in enumerate(READ_MORE):
    x = 48 + i * (box_w + 10)
    if url:
        rr(x, ry - 40, box_w, 44, 10, fill=PALE, stroke=CYAN, sw=1.2)
        txt(label, x + 12, ry - 14, "SansB", 9.4, BLUE)
        wrap(url, x + 12, ry - 28, box_w - 24, "Sans", 7, 9, GREY)
        c.linkURL(url, (x, ry - 40, x + box_w, ry + 4), relative=0)
    else:
        rr(x, ry - 40, box_w, 44, 10, fill=white, stroke=AMBER, sw=1.4, dash=(4, 3))
        txt(label, x + 12, ry - 12, "SansB", 9.4, NAVY)
        txt("LINK TO BE FILLED", x + 12, ry - 25, "SansB", 7.4, AMBER)
        txt("at integration", x + 12, ry - 35, "Sans", 7.4, GREY)
c.showPage()
c.save()
print(OUT, os.path.getsize(OUT), "bytes")
