# Global strategy (applies to every brand)

## Permission first (security rule)
- No thread may change the brand post RULES without the user's explicit OK in chat first: strategies,
  brand kits, logos, fonts, workflow code and the /brand-post skill. That includes deleting, replacing or
  "fixing" any of them. Say exactly what would change and why, then wait for a yes.
- A Claude Code hook enforces this (~/.claude/hooks/protect-brand-system.js). Everything else (making posts,
  the app, other project files, memory) needs no OK; the user finds extra prompts irritating.

## Who makes the image
- The post image is generated in ChatGPT (Brave), not drawn in code. Claude prepares the brief, analyses any
  reference, uploads the original logo (and the user's image / reference), and asks ChatGPT for the post.
- Always ask for at least 3 variations per brand, each built on a different design principle (see pool below).
- Never save a fixed template. Every request is new creative work.
- Work in parallel, never wait: while ChatGPT is still generating one post, open another ChatGPT tab and
  start the next variation or the next post there. Keep several tabs generating at once, then collect,
  check and fix each result as it finishes. One brand per chat; a new tab never reuses another brand's chat.

## Imagery
- Real, ultra-realistic photography only. No illustrations, no cartoon/vector art, no 3D-render look.
- No geometric shapes as design elements: no colour panels, bands, blocks or boxes behind text, no gradient
  bars, no big circles, blobs, triangles or chevrons. The photo fills the post and text sits on the photo
  (use its calm areas or a soft photo-based fade for legibility, never a drawn panel). Allowed only small and
  occasionally: a CTA/button shape, or a thin strip at the bottom for the website. Icons for pointers are fine.
  This overrides any brand kit layout that mentions colour fields, panels or blocks.
- No human faces unless the user asks for them. No portraits, no posed people looking at the camera.
  When the scene needs people, use only a few workers, shown from behind, far away, cropped or in silhouette,
  faces never visible; the subject stays the cargo, ships, ports, trucks or equipment.
- No golden sun / golden-hour sun flare, no warm "AI sunset" glow: it makes the image look AI-generated.
- No rust and no dirt anywhere: containers, ships, trucks and equipment are clean, modern and well kept.
  No old or worn-out ships.
- Real-world colours in the photo (Aashish, 2026-12-01, every brand): the ocean, sky, containers, ships, trucks and
  equipment keep their true natural colours. Never tint, grade or wash the photo in the brand colours (no red sea,
  no red sky, no brand-coloured containers unless the user asks). Brand colours go only on the text, icons, buttons
  and the website strip.

## Brand fidelity
- Text, icons, buttons and other design elements stay inside the brand's colors and its assigned font; no colors
  from outside the brand kit there. The photo itself keeps real-world colours (see Imagery).
- Use only the original logo file supplied (from `logos/<slug>/`). Never redraw, recolor or invent a logo.
  The logo is essential: never ask ChatGPT to remove it or leave an empty logo area. Tell it to place the
  attached original logo; its placement sets the logo's spot in the composition.
- The real logo is ALWAYS put on as the last step, on every final post, because ChatGPT redraws or drops
  logos: `node workflow/fit-post.js <in> <out.png> logos/<slug>/<file> "centerX,topY,width[,#hex]"`.
  - Position and size follow the design (where ChatGPT put it, or a better spot for that layout), fully
    covering any logo ChatGPT drew, inside the 6% safe margin.
  - Pick on_dark / on_light for the background behind that spot.
  - If ChatGPT's drawn logo would still show around the real one on a flat brand-color area, add that area's
    #hex as a backing patch. On a busy photo, ask ChatGPT for the same design with a clean, plain spot there.
  - Every logo file is transparent, so ChatGPT's drawn logo shows through it: always wipe the drawn logo first
    (fill that spot from the surrounding background), then place the real file. If the transparent logo
    disappears into the background (e.g. a blue logo on blue sky), add a soft brand-dark shade behind it.
  - Zoom in after placing: the real logo must be crisp, uncropped, readable, and nothing fake left around it.
- The company's website must appear on the post, always in a light/regular weight of the brand font, never bold.

## Typography
- Must not feel like a generic social post. Use a deliberate typographic idea every time, e.g.
  Apple-style restraint (one huge, tightly tracked statement, lots of air, optical alignment), editorial
  magazine hierarchy, oversized numerals, type interacting with the photo (behind/in front of a subject),
  stacked weights of the one brand font, extreme scale contrast between headline and caption.
- Generic typography (marked by the user) is banned and listed below. Add to this list whenever the user
  says a typographic treatment is generic.

### Banned generic typography
- Centered headline + subline + pill CTA stacked in the middle of a stock photo
- Same-size bold headline on a full dark overlay with a "Learn more" button
- (add more here when the user marks one)

## Disliked kinds (strict, Aashish 2026-12-02)
- A dislike with no reason means: this kind of post was already made, for this brand or another of our brands. Never
  make that kind again for ANY company (same composition, layout, main visual idea or scene type).
- The rule holds after the post is deleted: a small copy (under 20 KB) stays in `Companies\<Company>\lessons\disliked\`,
  listed in that company's `lessons\disliked.json`. Studio lists every company's copies in each new post's plan prompt.

## Reference posts
- If the user gives a reference (any industry, e.g. a car post), analyse it: what makes it work (layout,
  hierarchy, crop, light, color logic, type treatment, negative space, focal point, the "trick"). Give that
  analysis to ChatGPT with the reference, and ask it to apply the same design strategy in OUR brand's
  colors, font, logo and content. Never copy the reference's brand, colors, text or logo.
- A website printed on a reference post never decides the company. Only the post's own text and image do.

## Company identification
- The website is the unique ID. It is read from the content text, then from the user's post image.
  If neither has a known website, ask; never guess.

## Output
- Font, every request: send ChatGPT the brand's font files plus a font sample image made with
  workflow/font-sample.js (the real letters, with the post's own copy), and check every result's lettering
  against that sample before accepting it. Wrong font = redo the text only; after 2 failed tries, tell the user.
- Final post: 1080 x 1350 (4:5). Ask ChatGPT for a 4:5 portrait; keep text and logo inside a safe area
  (at least 6% margin) so a fit to 1080 x 1350 never cuts them.
- Content given: use it exactly, word for word. Idea only: Claude writes the real copy from the brand's own
  website (only facts, services and numbers found there, in the brand voice). Never placeholder text.
- "3c" in the request = eyebrow (only when the content suits one), heading, subheading, 3-4 short pointers,
  each with a simple matching icon in the brand colors. Parts the user did not write come from the website.
  "3c" itself is an instruction, never printed.
- Without "3c", Claude chooses the copy structure freely (what to include and how much), but the content
  still comes from the brand's website.

## Design-principle pool (pick 3 different ones per request)
- Apple-style minimal hero: one product-like hero subject, vast negative space, one statement line
- Editorial magazine cover: masthead-like headline, layered hierarchy, caption details
- Scale contrast: one giant word or number, everything else small and quiet
- Rule of thirds with the subject on one third and type locked to the opposite third
- Depth layering: type placed behind part of the photographed subject
- Macro detail: tight crop of a real detail (container lock, hull, cargo seal) with a calm headline
- Aerial / top-down geometry from the real photo itself (not drawn shapes)
- Strong leading lines in the photo pointing to the headline
