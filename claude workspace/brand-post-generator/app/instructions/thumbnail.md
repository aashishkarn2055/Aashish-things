# Blog thumbnails

One blog → **2 versions** of a real photograph, 1920x1080, showing something **specific from the content** and
**unlike the company's earlier thumbnails**. Headline/Subline that Aashish gives (often pasted from Teams with the
Google Doc link) goes ON the image word for word; without it the image has no text.

**First read `lessons.md` here: strict, it wins over this file.**
**Is there thumbnail text (given in the job or change request, or already on the image you change)? Then also read
`text.md` here before anything else. Its typography rules are strict.**

Paths: BPG = `D:\Aashish-things\claude workspace\brand-post-generator`; CO = `D:\Aashish-things\Companies\<Company>`
- Brand: `BPG\brand-kits\<slug>.json` (colors, visual_style, voice), `BPG\strategies\<slug>.md` (if any), logos `BPG\logos\<slug>\`
- Company: `CO\CLAUDE.md`, `CO\lessons\lessons.md` (and what it points to). Look history: `CO\lessons\thumbnail-history.json`

## 1. Get the blog and the company
1. Link: `node BPG\app\tavily.js extract <url>` (on TAVILY_UNAVAILABLE use WebFetch). Google Doc:
   `curl -sL "https://docs.google.com/document/d/<ID>/export?format=txt"`; a sign-in page means it is not shared:
   stop and say "share the doc as anyone with the link". Save the plain text as `blog.md` in the job folder (title on
   line 1; the company learner reads it). Never copy the blog anywhere else.
2. Company = the blog's website (link domain or site named in the text). A Studio job gives the brand.
3. Thumbnail text = lines `Headline:` and `Subline:` (or Sub-headline, Subheading) in what Aashish gave: exact spelling,
   capitals and punctuation, labels dropped. Never invent it or take it from the blog body.
4. Name (`slug`): if the blog names its own image file (`.../xyz.jpg`, .jpeg, .png, .webp), exactly `xyz` (same case and
   underscores; Studio jobs pre-set it). Else the URL's last path part; else the slugified title (a-z 0-9 hyphens,
   `&`→and, ae/oe/ue/ss, no doubled hyphens). Never invent keywords.

## 2. Read for content, not theme
Titles are generic; the **content** makes the picture. Read all of it and note 3-5 concrete things (cargo, equipment,
place or route, process step, problem and fix, e.g. "reefer plugs at a terminal rack"). Version 1 and 2 take
**different** points. No "container ship at sea" or "stack of containers" unless that is literally the subject.

## 3. Pick the look
`node BPG\workflow\thumb-recipe.js pick <history.json>` (Cargorates, dark brand: add
`--light blue-hour,night-floodlit,indoor-industrial`) gives 2 recipes (shot, place, light, mood, logo) unlike the last
8 and each other, plus `recentSubjects`: do not repeat those. Recipe 1 = version 1, recipe 2 = version 2. Swap one
value only if it cannot fit the subject, and say so in the summary.
- shot: aerial-drone-oblique (45°), top-down, wide-establishing, eye-level-mid, low-angle (near ground, looking up),
  long-lens-compressed (stacked layers), close-detail (one real part fills much of the frame: twist-lock, reefer panel,
  lashing, label without readable text), interior-wide (warehouse, CFS, inside a container).
- place: left/right-third (open space on the other side), leading-lines (roads, rails, quay edge), layered-foreground
  (out-of-focus real objects in front), symmetric, off-centre-negative-space (small subject, much sky/ground), diagonal.
- light: bright-midday, soft-overcast, morning-haze, afternoon-side-light (no sunset colours), blue-hour,
  night-floodlit, indoor-industrial. Respect the kit's `visual_style` if it limits light.
- mood (brand colours only as real objects: painted boxes, crane, truck cab, wordless signage): brand-colour-dominant,
  neutral-with-brand-accent, cool-tones, warm-neutral, high-contrast, muted-soft.
- logo: none, or where a company really paints it (container side, trailer side, truck door), from the original file
  in `BPG\logos\<slug>\` (on_light/on_dark to suit the surface), attached to the chat. Never on ships, planes or trains.

## 4. Rules for every image (from Aashish)
- Real photograph: not illustration, 3D, CGI, icons or infographic.
- No text but the logo and the given Headline/Subline: no captions, signage words, readable plates, screens with data,
  CTA or website unless Aashish gave them.
- No people, hands or body parts (check cabs).
- Main subject complete, nothing cut at an edge (except close-detail).
- Clean, new equipment AND scene: no rust, dirt, grime, mud, stains, oil marks, peeling paint, dents or worn look on
  anything (equipment, ground, walls, cargo). Physically correct equipment and proportions.
- Placed like a real editorial photo; never "one container dead centre at 60-70% width".
- Setting matches the point: air freight at an airport, ocean at port/sea, trucking on roads/gates.

## 4b. Logo (strict: always the real logo, placed for this image, never centre)
The ORIGINAL logo file from `BPG\logos\<slug>\` appears exactly once, never two.
Never on a warehouse, building or wall (thumbnail-lessons.md).
- **With thumbnail text:** a corner mark you add after ChatGPT (see text.md). ChatGPT draws no logo.
- **Without text:** paint the recipe's logo surface (container, trailer, truck door) as attached, only if that surface is
  on a third, faces the camera and is large enough to read. Otherwise (centre, small, skewed) use `none` and add the
  corner mark.
- **Corner mark:** a calm corner (sky, water, plain ground or wall), never centre of frame or edge, never over subject,
  cargo, busy area or building. Margins 115 px sides, 65 px top/bottom, plus the kit's clear space. Wide logo 200-260 px
  (never under the kit's `min_width_px`); `on_light` on light, `on_dark` on dark. Add while scaling:
  `ffmpeg -v error -y -i raw-N.png -i <logo.png> -filter_complex "[0:v]scale=1920:1080:flags=lanczos[b];[1:v]scale=<W>:-1:flags=lanczos[l];[b][l]overlay=<X>:<Y>" result-N.png`
  then Read result-N.png and move it if it sits on anything busy.

## 5. ChatGPT prompt (one chat per version, in Brave)
```
Create a photograph. Blog featured image for "<BLOG TITLE>" by <Company> (<what they do, one line>).
THE ARTICLE POINT THIS IMAGE SHOWS: <concrete point from step 2>.
SUBJECT: <the exact scene that shows it>.
CAMERA: <shot meaning>. PLACEMENT: <place meaning>, natural editorial composition.
LIGHT: <light meaning>. COLOUR: <mood meaning, brand colours from the kit as real objects>.
LOGO: <"none: no company logos anywhere" | "the attached image is <Company>'s real logo; paint it EXACTLY as attached (shapes, colours, spelling) on the <surface>, nowhere else">.
[With text: the TEXT ON THE IMAGE block from text.md goes here.]
Ships, planes and trains keep their real operators' liveries. Distant containers may show real carrier brands.
Everything new, spotless and well kept: no rust, dirt, grime, mud, stains or weathering anywhere in the scene. Physically accurate. No people, no hands. No other text, signs, captions, plates or screens.
Real photograph, natural colours, not HDR, not an illustration or render. Wide 16:9 landscape, 1920x1080.
```
Look at each result. Redo once in the same chat if: subject cut off, logo misspelled or redrawn, extra text, people,
a text miss from text.md, or it looks like recent thumbnails. Logo still wrong after one redo:
`python .claude\skills\blog-thumbnail\logo_on_container.py raw.png <logo> out.png TLx,TLy TRx,TRy BRx,BRy BLx,BLy` (skip this step if Python or the script is missing).

## 6. Finish
- Scale without cropping: `ffmpeg -v error -y -i raw-N.png -vf scale=1920:1080:flags=lanczos result-N.png`, only when
  16:9 within 1% (else ask ChatGPT for 16:9 again). With a corner mark use the 4b command instead.
- Record each version: `node BPG\workflow\thumb-recipe.js record <history.json> '{"slug":"<slug>","version":N,"subject":"<3-6 words>","point":"<blog point>","shot":..,"place":..,"light":..,"mood":..,"logo":..}'`
- Studio job: write result.json as the job prompt says, with `"slug": "<seo slug>"`; the Studio names and files them
  (`CO\thumbnails\<slug>-v1.jpg`, JPG, 350 KB max). The one Aashish finalizes becomes `<slug>.jpg`; the other keeps `-vN`.
- Chat (no Studio job): save them there yourself, same names, JPG 350 KB max (raise `ffmpeg -q:v` from 2 until it fits,
  aim ~300 KB) and list them. The one Aashish picks becomes `<slug>.jpg`.
- After any correction from Aashish: add one dated line to `lessons.md`.
