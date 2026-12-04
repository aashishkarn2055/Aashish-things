// Finds which company a post is for from the website named in its text (or read from its image).
// Shared by the n8n "Identify company" Code node (inlined by build-workflow.mjs) and the self-test.

function normalizeDomain(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "")
    .replace(/\.+$/, "");
}

// registry: [{ slug, domains: [...], name_aliases: [...] }]
// Returns { slug, matched, via } or { slug: null, via, candidates } when nothing or more than one brand matches.
function identifyCompany(text, registry) {
  const hay = String(text || "").toLowerCase();
  // 1) Website: registered domains appearing as whole host tokens. Two different brands' websites in one
  //    text is ambiguous, so it asks instead of picking one.
  const bySlug = new Map();
  for (const b of registry) {
    for (const raw of b.domains) {
      const d = normalizeDomain(raw);
      const re = new RegExp(`(^|[^a-z0-9-])(www\\.)?${d.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")}(?![a-z0-9-])`);
      if (d && re.test(hay) && !bySlug.has(b.slug)) bySlug.set(b.slug, d);
    }
  }
  if (bySlug.size === 1) {
    const [[slug, d]] = bySlug;
    return { slug, matched: d, via: "website" };
  }
  if (bySlug.size > 1) return { slug: null, matched: null, via: "multiple-websites", candidates: [...bySlug.keys()] };
  // 2) Fallback: company name, only when exactly one brand matches (never guess between two).
  const hits = registry.filter((b) =>
    (b.name_aliases || []).some((a) => a && new RegExp(`(^|[^a-z0-9])${a.toLowerCase().replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")}(?![a-z0-9])`).test(hay)),
  );
  if (hits.length === 1) return { slug: hits[0].slug, matched: hits[0].name_aliases[0], via: "name" };
  return { slug: null, matched: null, via: hits.length > 1 ? "ambiguous-name" : "none" };
}

// A Thumbnail paste with several blogs: each line with a link starts a blog; the lines under it (Headline, Subtext...)
// belong to it. A line like "Ideal-X:" names the company for the blogs below it; a company named in the blog's own
// line wins. Returns [{ slug|null, label, text }] (label: the header name, for blogs whose company isn't found).
function splitBlogs(text, registry) {
  const one = (s) => registry.filter((b) => identifyCompany(s, [{ ...b, name_aliases: [...(b.name_aliases || []), b.slug] }]).slug);
  const blogs = []; let head = { slug: null, label: "" }, cur = null;
  for (const line of String(text || "").split(/\r?\n/)) {
    const h = /^\s*([^:\n]{1,40}):\s*$/.exec(line);
    if (h && !(cur && /^\s*(head|sub|thumb|title|text|write|caption|copy|tag)/i.test(h[1]))) { const hit = one(h[1]); head = { slug: hit.length === 1 ? hit[0].slug : null, label: h[1].trim() }; cur = null; continue; }
    if (/https?:\/\//i.test(line)) {
      const own = one(line.replace(/https?:\/\/\S+/g, ""));
      cur = { slug: own.length === 1 ? own[0].slug : head.slug, label: head.label, text: line.trim() };
      blogs.push(cur); continue;
    }
    if (cur && line.trim()) cur.text += "\n" + line.trim();
  }
  return blogs;
}

if (typeof module !== "undefined") module.exports = { identifyCompany, normalizeDomain, splitBlogs };
