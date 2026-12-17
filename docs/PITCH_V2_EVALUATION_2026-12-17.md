# Pitch v2 evaluation — founder + visual scan
17 Dec 2026. Skills used: founder_deck_review, founder_brand, founder_competitive_positioning, founder_launch, founder_consumer, founder_cfo (all in ~/workspace/custom-skills/founder_*).

## Verdict
**76/100 — conditional shortlist for a capped Stage 0 governance test. Not a funded-launch pitch.**
Up from the v4 panel's 73.75 on communication, not on economics: the payer and market size are still unproven, and the document now says so faster.

| Lens | Score | Why |
|---|---|---|
| Problem (present wallets / bots / AutoPay) | 8/10 | Three named failure modes, no invented stats |
| Customer | 7/10 | 3+ bills, spouse/co-resident; no demand evidence yet |
| Solution / AI boundary | 9/10 | "AI proposes, gates dispose, you sign"; no tools/credentials |
| Merchant transaction | 8/10 | Exact-amount settle, no pull-extra, refund-to-source, provisional credit |
| Market & model | 5/10 | -₹20.97/user/month stated honestly; no TAM, no signed payer, attach unproven |
| Why Paytm / wallet history | 8/10 | 2024 top-up bar named respectfully; in-principle ≠ permission; narrower relaunch |
| Regulatory | 9/10 | Final PPSL authorisation first, full KYC, simulated demo labelled |
| First pilot / launch | 8/10 | Stage 0 shadow → 500-2,000 cohort, kill rules, migrate-or-stop |
| Ask | 7/10 | Dated Stage 0 decision, named owners; no date proposed |
| Design / scan | 9/10 | See below |

Arithmetic check: ₹1,240 + ₹999 + ₹600 = ₹2,839 ✓. -₹20.97 is carried from the locked v4 economics; its build-up is not shown in the pitch (flagged, not hidden).

## Visual scan (what an evaluator sees)
- **10 seconds:** navy voucher, "Your bills, paid from a small purse", household → capped purse → named merchants, ₹2,839 exact load, GREEN stamp. Idea lands without reading body text.
- **30 seconds:** problem strip (open wallets / bots with a key / AutoPay to the bank), then GREEN/AMBER/BLOCK cards. The refusal with no approve button is the memorable beat.
- **Page 2:** "Relaunch smaller. Earn trust back." Timeline 2024-26 (top-ups barred, PPBL licence cancelled Apr 2026) → 13 Nov 2026 PPSL in-principle, final pending, no launch permission → Stage 0 → capped pilot only after final authorisation answers the wallet-failure question before it is asked, without blaming Paytm. Merchant flow diagram shows both sides of the transaction and the receipt.
- **Hard to find (known gaps):** market size (absent by design, no sourced figure yet), who pays (stated as to-prove), repeat-load kill threshold number (in demo/Q&A, not on page), live links (placeholders, integration fills READ_MORE in build_pitch_pdf_v2.py).
- **Tone check:** human flat illustration (household couple, purse, merchant storefront), Paytm navy #002654 / cyan #00B9F1, warm paper voucher, no black/yellow, no stock-photo or AI-gloss look.

## Careful-history wording used
"Paytm's old wallet did not stop because households stopped liking wallets. Wallet top-ups were barred in 2024 amid the Paytm Payments Bank (PPBL) restrictions, and PPBL's licence was cancelled in Apr 2026. PPSL, a separate entity, holds in-principle PPI authorisation (13 Nov 2026); final authorisation is pending, so no wallet can launch now." AutoPay card likewise concedes existing controls (caps, pre-debit notice, revoke); the claimed gap is only the single household envelope across billers, duplicate/arrears check and liability receipt.
Sources checked 17 Dec 2026: Indian Express and Business Standard reports of the 13 Nov 2026 RBI in-principle authorisation to PPSL and the 2024 PPBL top-up restrictions. No claim that final authorisation exists; funded pilot gated on it everywhere.

## Files
- Paytm_Mandate_Wallet_Pitch_v2_2026-12-17.pdf (2 pages A4, ~63 KB, placeholders carry no link annotations)
- build_pitch_pdf_v2.py (fill READ_MORE with live URLs at integration, rebuild)
- preview-v2/pitch-1.png, preview-v2/pitch-2.png
- Original Paytm_Mandate_Wallet_Pitch_2026-12-17.pdf untouched.
