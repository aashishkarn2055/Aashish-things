# Thumbnail text (read only when there is a Headline/Subline)

The text goes on the image word for word; the photo still shows the blog point; the text never covers the subject.

## 4a. Typography (strict, Aashish 2026-12-02: "same bold looks so cheap")
Only the brand kit's font. Hierarchy comes from contrast in weight and size.
- **Weights:** headline = the kit's `headline` weight; subline = the kit's `body` weight (400 regular), NEVER the bold
  `subhead` weight. Nothing else bold.
- **Size about 2.5-3 : 1.** At 1920x1080: headline cap height 85-120 px, subline 34-44 px. A long headline gets more
  lines, not a smaller size.
- **Headline:** 2-3 short lines broken where you would pause; never one word alone on the last line; tracking about -2%,
  leading 1.0-1.08. Case as Aashish wrote it, never forced caps.
- **Subline:** normal tracking, leading 1.3, 1-2 lines, gap below the headline about half its line height, same left edge.
- **Colour:** one colour for the whole headline, contrast at least 4.5:1 (brand dark on a light area, white on dark).
  Brand accent on at most ONE word or phrase. Subline same colour, never a third.
- **Block:** left-aligned, ragged right, at most ~42% of frame width, on the left or right third over a calm area (sky,
  wall, water, open ground), 6% from edges (115 px sides, 65 px top/bottom), never centred, never over the subject. No
  box, panel, outline, stroke, glow or hard shadow; a soft photo fade at most.
- **Test:** shrink to 320 px wide and Read it. The headline must read at once, else redo with more contrast or fewer
  lines, never smaller type.
- Redo when: bold subline, sizes close, more than one accent, centred text, or not the brand font.

## Logo with text
Recipe logo value becomes `none`; the prompt says "no company logos anywhere". After ChatGPT add the corner mark
(SKILL.md 4b) by what the image shows: the text block's left edge (above the headline or below the subline, one lockup)
if calm there; else the corner diagonally opposite the block. Never touching the text.

## In the ChatGPT prompt
First make the font sample: `node BPG\workflow\font-sample.js <slug> <job>\font-sample.png "<Headline>|<Subline>|<Subline>"`
(its Body row shows the subline regular). Attach it and the kit's headline/body font files. Add:
```
TEXT ON THE IMAGE, exactly as written, nothing else, set like a magazine cover line, not a bold banner:
- Headline "<Headline>": <font> <headline weight>, <one colour with strong contrast there>, large (cap height about 9-11% of the image height), on <2 or 3> lines broken as: <line 1> / <line 2> / <line 3>, tight letter and line spacing. [Optional: only the words "<phrase>" in <brand accent>.]
- Subline "<Subline>": same font in REGULAR weight (not bold), about one third of the headline size, same colour, same left edge, clear gap under the headline.
- Left-aligned as one block on the <left|right> third over the calm <sky|wall|water|ground>, at most 40% of the image width, 6% from the edges, not centred, not over the subject. Leave the <corner> corner calm and empty (a logo is added there later).
- Use the attached font sample's letter shapes: Headline row for the headline, Body row for the subline. No box, panel, outline, stroke, glow or drop shadow behind or around the text.
```
Check letter by letter at full size: redo once if the text is misspelled, changed, missing, in another font, or misses a
4a rule.
