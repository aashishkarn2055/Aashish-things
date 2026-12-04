# Brand kit format

One file per company: `brand-kits/<slug>.json`. The n8n workflow loads it by slug after the
website router picks the company, so every field below must be filled (use `null` only when
truly unknown, and say why in `notes`).

```json
{
  "slug": "infox",
  "company": "INFO-X",
  "website": "www.infox.com",
  "identify": {
    "domains": ["infox.com", "www.infox.com", "info-x.com"],
    "name_aliases": ["INFO-X", "Info-X", "InfoX"],
    "social_handles": []
  },
  "font": {
    "family": "Outfit",
    "files_dir": "fonts/Outfit",
    "headline": { "file": "Outfit-Bold.ttf", "weight": 700 },
    "subhead":  { "file": "Outfit-SemiBold.ttf", "weight": 600 },
    "body":     { "file": "Outfit-Regular.ttf", "weight": 400 },
    "notes": "User-assigned font; overrides any font in the old guideline."
  },
  "logos": {
    "on_light": "logos/infox/infox-on-light.png",
    "on_dark": "logos/infox/infox-on-dark.png",
    "icon": null,
    "min_width_px": 180,
    "clearspace": "height of the X mark on every side"
  },
  "colors": {
    "primary":   { "hex": "#DC1414", "name": "Signal red", "use": "headlines accents, CTA" },
    "secondary": { "hex": "#0A0A0A", "name": "Ink", "use": "backgrounds, body text" },
    "accent":    [ { "hex": "#...", "name": "...", "use": "..." } ],
    "neutrals":  [ { "hex": "#FFFFFF", "name": "White", "use": "..." } ],
    "text_on_dark": "#FFFFFF",
    "text_on_light": "#0A0A0A"
  },
  "gradients": [
    { "name": "Hero red", "css": "linear-gradient(135deg, #DC1414 0%, #7A0000 100%)", "use": "headline highlight / background", "essential": true }
  ],
  "voice": {
    "tone": "confident, precise, operator-to-operator",
    "audience": ["freight forwarders", "NVOCCs"],
    "services": ["..."],
    "key_messages": ["..."],
    "taglines": ["..."]
  },
  "visual_style": {
    "imagery": "what photos/illustrations the brand uses",
    "motifs": ["trade-lane lines", "..."],
    "do": ["..."],
    "dont": ["..."]
  },
  "post_layout": {
    "canvas": { "width": 1080, "height": 1350 },
    "safe_margin_px": 72,
    "default_theme": "dark | light",
    "logo_position": "top-left",
    "headline": { "size_px": 84, "case": "sentence | upper", "max_lines": 3, "highlight": "gradient on key words" },
    "body": { "size_px": 32, "max_lines": 4 },
    "cta": "pill button, primary color",
    "footer": "website url bottom-left, always shown",
    "image_treatment": "full-bleed photo with dark overlay 60% | framed card | none"
  },
  "sources": ["guideline file or URL each fact came from"],
  "notes": "conflicts between guideline and live website, assumptions made"
}
```

Rules
- `identify.domains` is the routing key: lowercase, no protocol, with and without `www.`.
- Colors must come from the live website CSS or the guideline, never guessed. When the site and
  the guideline disagree, use the guideline and record the difference in `notes`.
- Gradients: include every gradient the brand visibly uses (site CSS, logo, guideline). Mark
  `essential: true` when it is part of the identity (e.g. in the logo).
- Paths are relative to `brand-post-generator/`.
