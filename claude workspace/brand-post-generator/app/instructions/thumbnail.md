# Blog thumbnails

One blog in → **2 versions** of a real photograph, 1920x1080, that show something **specific from the
blog's content** and **look different from that company's earlier thumbnails**. When Aashish gives the thumbnail
text (Headline / Subline, often pasted from Teams with the Google Doc link), it goes ON the image, word for word;
without it the image has no text.

**First, read `thumbnail-lessons.md` next to this file. Its rules are strict and win over anything below.**

Paths (branch copy; live = same paths under `D:\Aashish-things`):
- BPG = `D:\Aashish-things\claude workspace\brand-post-generator`
- Brand: `BPG\brand-kits\<slug>.json` (colors, visual_style, voice), `BPG\strategies\<slug>.md` (if any), logos in `BPG\logos\<slug>\`
- Company: `D:\Aashish-things\Companies\<Company>\CLAUDE.md`, `lessons\lessons.md` (and the files it points to)
- History of looks: `D:\Aashish-things\Companies\<Company>\lessons\thumbnail-history.json`
- Picker: `node "BPG\workflow\thumb-recipe.js"`

## 1. Get the blog and the company
1. The blog is given as a link or as text. A link: fetch the article text (`node BPG\app\tavily.js extract <url>`;
   if it prints TAVILY_UNAVAILABLE, use WebFetch). A Google Docs link (`docs.google.com/document/d/<ID>/...`, often
   pasted from Teams with the Headline/Subline under it): `curl -sL "https://docs.google.com/document/d/<ID>/export?format=txt"`;
   if that returns a sign-in page, the doc isn't shared: stop and say "share the doc as anyone with the link".
   Save the plain article text as `blog.md` in the job folder
   (title on line 1). That file is what the company learner reads afterwards; never copy it anywhere else.
2. The company is the blog's website (link domain or the site named in the text). In a Studio job the brand is given.
3. Thumbnail text: lines like `Headline: ...` and `Subline: ...` (or `Sub-headline`, `Subheading`) in what Aashish
   gave are the text for the image, used exactly as written (spelling, capitals, punctuation; drop only the labels).
   They are never invented and never taken from the blog body.
4. Name: if the blog (link page or pasted text) names its own image file, e.g. `.../uploads/xyz.jpg` (also .jpeg/.png/.webp),
   the thumbnail is named exactly `xyz` (same case and underscores); return that as `slug`. Studio jobs pre-set it when
   the file name is in the text Aashish gave. Otherwise SEO slug = the blog URL's last path part; else slugify the title (lowercase a-z 0-9 and hyphens, `&` → and,
   German umlauts ae/oe/ue/ss, no doubled hyphens). Never invent keywords.

## 2. Read for content, not for the theme
Blogs are mostly AI-written, so the title and theme are generic; the **content** is what makes the picture.
Read the whole article and write down 3-5 concrete things it actually talks about: a cargo type, a piece of equipment,
a place or route, a process step, a problem and its fix (e.g. "reefer plugs at a terminal rack", "customs X-ray portal",
"chassis shortage at a gate", "GOH racks in a 40ft box"). Version 1 and version 2 each take a **different** point.
Never use "container ship at sea" or "stack of containers" unless that point is literally the subject of the blog.

## 3. Pick the look (variety)
Run `node BPG\workflow\thumb-recipe.js pick <history.json>` (Cargorates, dark brand: add `--light blue-hour,night-floodlit,indoor-industrial`).
It returns 2 recipes (shot, place, light, mood, logo) that differ from the last 8 thumbnails and from each other,
plus `recentSubjects`: your subjects must not repeat any of those. Use recipe 1 for version 1, recipe 2 for version 2.
You may swap one axis value if it truly cannot fit the subject (e.g. `interior-wide` for a ship at sea); say so in the summary.

What the values mean in the prompt:
- **shot:** aerial-drone-oblique (45° drone), top-down (straight down), wide-establishing, eye-level-mid,
  low-angle (camera near ground looking up), long-lens-compressed (telephoto, stacked layers), close-detail
  (one real part fills much of the frame: a twist-lock, reefer panel, lashing, pallet label without readable text),
  interior-wide (warehouse, CFS, container inside).
- **place** (where the subject sits): left-third / right-third (rule of thirds, open space on the other side),
  leading-lines (roads, rails, quay edge lead to the subject), layered-foreground (out-of-focus real objects in front),
  symmetric, off-centre-negative-space (subject small, lots of clean sky/ground), diagonal.
- **light:** bright-midday, soft-overcast, morning-haze, afternoon-side-light (no sunset colours), blue-hour,
  night-floodlit, indoor-industrial. Respect the brand kit's `visual_style` if it limits light.
- **mood:** how the brand colours show, always through real objects (painted boxes, crane, truck cab, signage
  colour without words): brand-colour-dominant, neutral-with-brand-accent, cool-tones, warm-neutral, high-contrast, muted-soft.
- **logo:** none, or where a real company paints it: container side, trailer side, warehouse wall, truck door.
  Use the original logo file from `BPG\logos\<slug>\` (on_light / on_dark per the surface) and attach it to the chat.
  Never on ships, planes or trains (they keep their real operators' liveries).

## 4. Rules for every image (from Aashish)
- Real photograph look, not illustration, 3D, CGI, icons or infographic.
- No text except the company logo and, when given, the Headline/Subline: no captions, signage words, readable
  plates, screens with data, no extra words, no CTA or website unless Aashish gave them.
- Thumbnail text (when given) follows **4a. Typography**; the logo follows **4b. Logo**. Both are checked before a
  thumbnail is shown. The photo still shows the blog point; the text must not cover the subject.
- No people, hands or body parts (check cabs).
- The main subject is complete (nothing cut off at an edge) unless the shot is close-detail.
- Clean, new equipment AND a clean scene: no rust, dirt, grime, mud, stains, oil marks, peeling paint, dents or weathered/worn look anywhere (equipment, ground, walls, cargo). "Realistic" means a real photo of well-kept, freshly cleaned gear, never a gritty one. Physically correct equipment and proportions.
- Placement must look like a real editorial photo; never the old "one container dead centre at 60-70% width".
- Air freight at an airport, ocean at a port/sea, trucking on roads/gates: the setting must match the point.

## 4a. Typography (strict, Aashish 2026-12-02: "same bold looks so cheap")
Only the company's font from the brand kit. The cheap look comes from headline and subline both being bold and close
in size, so hierarchy comes from contrast in weight and size (sources: creobee.com/blog/text-overlay-readability,
creobee.com/blog/typography-for-social-media-posts, Apple "The Details of UI Typography"):
- **Two weights, far apart.** Headline = the kit's `headline` weight. Subline = the kit's `body` weight (400,
  regular), NEVER the bold `subhead` weight. Nothing else is bold.
- **Size contrast about 2.5-3 : 1.** At 1920x1080: headline cap height 85-120 px, subline 34-44 px. A long headline
  gets more lines, not a smaller size.
- **Headline:** 2-3 short lines, broken where you would pause when speaking; never one word alone on the last line;
  tight tracking (about -2%) and tight leading (1.0-1.08). Sentence or title case as Aashish wrote it, never forced caps.
- **Subline:** normal tracking, leading 1.3, one or two lines, a clear gap below the headline (about half the
  headline's line height); same left edge as the headline.
- **Colour:** one text colour for the whole headline, chosen for contrast with the photo behind it (the brand's dark
  colour on a light area, white on a dark area; at least 4.5:1). The brand accent colour on at most ONE word or
  phrase, or none. The subline in the same colour as the headline, never a third colour.
- **Block:** left-aligned, ragged right, at most ~42% of the frame width, sitting on the left or right third on a
  calm area (sky, wall, water, open ground), 6% from the edges (115 px sides, 65 px top/bottom), never centred and
  never over the subject. No box, panel, outline, stroke, glow or hard drop shadow; a soft photo fade at most.
- **Thumbnail test:** shrink the result to 320 px wide and Read it. The headline must still read at once; if not,
  redo (more contrast or fewer lines), never shrink the type.
Redo when: the subline is bold, the two sizes are close, more than one accent, text centred, or letters are not the
brand font.

## 4b. Logo (strict, Aashish 2026-12-02: always the real logo, placed for this image, never in the centre)
Every thumbnail carries the company's ORIGINAL logo file from `BPG\logos\<slug>\` exactly once:
- **With thumbnail text (the usual case): a corner mark, placed by you after ChatGPT, never drawn by ChatGPT.** The
  recipe's logo value becomes `none` in the prompt (say "no company logos anywhere"). Look at the finished image and
  choose the place from what it shows:
  - the same left edge as the text block, above the headline or below the subline (one lockup), when there is calm
    room there; otherwise
  - the corner diagonally opposite the text block, if that corner is calm (sky, water, plain ground, plain wall).
  - Never the centre of the frame or of an edge, never over the subject, cargo, a busy area or a building, never
    touching the text. 6% margins (115 px / 65 px) and the kit's clear space.
  - Width 200-260 px for a wide logo (never under the kit's `min_width_px`); `on_light` on a light area, `on_dark`
    on a dark one.
  - Place it while scaling: `ffmpeg -v error -y -i raw-N.png -i <logo.png> -filter_complex "[0:v]scale=1920:1080:flags=lanczos[b];[1:v]scale=<W>:-1:flags=lanczos[l];[b][l]overlay=<X>:<Y>" result-N.png`
    then Read result-N.png and move it if it sits on anything busy.
- **Without text:** the recipe's logo value (container, trailer or truck door side, painted as attached), but only
  when that surface sits on a third of the frame, faces the camera and is large enough to read. If it would land in
  the centre, be small or be skewed, use `none` in the prompt and add the corner mark as above.
- Never on a warehouse, building or wall (thumbnail-lessons.md), never two logos.

## 5. The ChatGPT prompt (one chat per version, in Brave)
```
Create a photograph. Blog featured image for "<BLOG TITLE>" by <Company> (<what they do, one line>).
THE ARTICLE POINT THIS IMAGE SHOWS: <the concrete point from step 2, one or two lines>.
SUBJECT: <the exact scene that shows that point>.
CAMERA: <shot meaning from step 3>. PLACEMENT: <place meaning>, natural editorial composition.
LIGHT: <light meaning>. COLOUR: <mood meaning, with the brand colours from the kit as real objects>.
LOGO: <"none: no company logos anywhere" | "the attached image is <Company>'s real logo; paint it EXACTLY as attached (shapes, colours, spelling) on the <surface>, nowhere else">.
[Only when the text is given:] TEXT ON THE IMAGE, exactly as written, nothing else, set like a magazine cover line, not a bold banner:
- Headline "<Headline>": <font> <headline weight>, <one colour with strong contrast on that area>, large (cap height about 9-11% of the image height), on <2 or 3> lines broken as: <line 1> / <line 2> / <line 3>, tight letter spacing and tight line spacing. [Optional: only the words "<one phrase>" in <brand accent colour>.]
- Subline "<Subline>": the same font in REGULAR weight (not bold), about one third of the headline size, same colour, same left edge, with a clear gap under the headline.
- Left-aligned as one block on the <left|right> third over the calm <sky|wall|water|ground>, at most 40% of the image width, 6% from the edges, not centred, not over the subject. Leave the <corner> corner calm and empty (a logo is added there later).
- Use the attached font sample's letter shapes: its Headline row for the headline, its Body row for the subline. No box, panel, outline, stroke, glow or drop shadow behind or around the text.
Ships, planes and trains keep their real operators' liveries. Distant containers may show real carrier brands.
Everything new, spotless and well kept: no rust, dirt, grime, mud, stains or weathering anywhere in the scene. Physically accurate. No people, no hands. No other text, signs, captions, plates or screens.
Real photograph, natural colours, not HDR, not an illustration or render. Wide 16:9 landscape, 1920x1080.
```
With thumbnail text, first make the font sample: `node BPG\workflow\font-sample.js <slug> <job>\font-sample.png "<Headline>|<Subline>|<Subline>"`
(its Body row shows the subline in the regular weight) and attach it (and the brand's headline/body font files from the kit) to the chat.
Look at each result. Redo once in the same chat if: subject cut off, logo misspelled or redrawn, extra text appeared,
the given Headline/Subline is misspelled, changed, missing or in another font (check letter by letter at full size),
any 4a typography miss (bold subline, sizes too close, centred text, two accents, a box or outline),
people appeared, or it looks like the company's recent thumbnails. Logo still wrong after one redo:
`python .claude\skills\blog-thumbnail\logo_on_container.py raw.png <logo> out.png TLx,TLy TRx,TRy BRx,BRy BLx,BLy` (skip this step if Python or the script is missing).

## 6. Finish
- Scale without cropping: `ffmpeg -v error -y -i raw-N.png -vf scale=1920:1080:flags=lanczos result-N.png` (only when
  the image is 16:9 within 1%; otherwise ask ChatGPT again for 16:9). With a corner logo mark, use the 4b command
  instead (it scales and places the logo in one step).
- Record each version: `node BPG\workflow\thumb-recipe.js record <history.json> '{"slug":"<slug>","version":N,"subject":"<3-6 words>","point":"<the blog point>","shot":..,"place":..,"light":..,"mood":..,"logo":..}'`
- Studio job: write result.json as the job prompt says, with `"slug": "<seo slug>"`; the studio names and files them
  (`Companies\<Company>\thumbnails\<slug>-v1.jpg`, every company JPG, 350 KB at most). When Aashish selects one
  (Finalized), the studio renames it to exactly `<slug>.jpg`; the other keeps its `-vN`.
- In chat (no Studio job): save the finals there yourself with those names as JPG of 350 KB at most (lower
  `ffmpeg -q:v` from 2 until it fits; ~300 KB is the aim), then list them. The one Aashish picks becomes `<slug>.jpg`.
- After any correction from Aashish on a thumbnail: add it to `lessons.md` (one line, dated).
