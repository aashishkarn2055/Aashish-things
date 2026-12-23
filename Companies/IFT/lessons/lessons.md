# IFT lessons: the router

What IFT has learned from finished work. Read this first, then only the files that fit the task.

## Which file holds what

| File | Holds |
|---|---|
| `strict-rules.md` | Must-follow rules Aashish made strict (plus "suggested:" lines waiting for his OK) |
| `content-language.md` | How they use words: tone, word choice, phrasing, sentence shapes, CTAs |
| `captions.md` | Caption and post-text structure: hooks, length, line breaks, hashtags, emoji |
| `design-types.md` | Layouts and design types that worked, and ones Aashish rejected |
| `post-patterns.md` | Per kind of post, what it always has (e.g. auction-car posts: Copart/IAA/Manheim/ADESA logos row) |
| `services.md` | Services and facts, each with its source |
| `pdf-brochure.md` | How their PDFs and brochures are built: sections, order, length, tone |
| `corrections.md` | Raw inbox: every change request, one line each (append only) |
| `finalized.json` | Posts Aashish marked Finalized (Studio writes it) |

## Rules for every lesson

1. **Evidence on every line:** end it with `(seen Nx: <file>, <file>)`, naming the post files, docs or job ids it came from.
2. **Grades:** seen 1x = note; seen 2x+ or Aashish said "always" = pattern; held 3x+ with no contradiction =
   copy it into the learned-rules block of `..\CLAUDE.md`. A correction Aashish had to give twice goes there at once.
   Never copy in a rule that is already under Rules in `strict-rules.md`: Aashish moved it up (Must follow).
3. **Describe the pattern, don't paste the text.** "Headline = benefit in 5-7 words, route line under it", not the full copy.
4. **Facts only from a source** (doc, finalized post text, job text, brand kit, or a page of the company's own
   website, cited by URL). Other companies' sites teach style and structure only, never facts. `services.md` never gets an inferred fact.
5. **Brand wins.** A lesson that conflicts with the brand kit, `_global.md` or the company strategy is not written;
   add it to `corrections.md` as "conflicts with <rule>: <lesson>" so Claude can ask Aashish.
6. **Strict rules come only from Aashish.** The learner may add a line starting `suggested:` to `strict-rules.md`;
   it is not a rule until Aashish confirms. Strict rules are never removed by Unmark.
7. **Unmark:** remove that post from the evidence of every lesson. A lesson left with no evidence is removed; one that
   drops below 3 leaves the learned-rules block.
8. One fact or pattern per line. Update an existing line (raise its count, add evidence) rather than adding a twin.
