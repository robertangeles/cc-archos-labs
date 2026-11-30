---
title: SEO indexing diagnosis (6 pages indexed)
category: synthesis
created: 2026-11-26
updated: 2026-11-26
related: [[2026-07-12-seo-crawl-not-indexed-hygiene]], [[2026-06-05-seo-crawl-budget-pagination-fix]], [[2026-10-24-remove-ai-slop-posts]]
---

Google has all but stopped crawling the site. No technical block was found; fixes are proposed, none applied.

## Measured
- Search Console: 6 indexed (owner), 281 "Discovered, not indexed" (never crawled, 16 Nov), 107 "Crawled, not indexed". The second was 59 on 12 Oct and 105 on 24 Oct. Indexed was 42 on 24 Oct.
- Render request logs, 11 Nov 20:49 to 25 Nov UTC (retention is about 14 days), Googlebot from `66.249.*`: 35 non-asset requests: robots 14, sitemap 7, images 7, `/` 4, `/about` 2, blog posts **1**.
- Live crawl, 25 Nov: all 390 sitemap URLs return 200 with a self-canonical and no noindex; robots.txt open.
- Internal links: home links to no post; 155 of 371 posts are reachable only through `noindex` pagination pages; `/ai-readiness-assessment` and `/tools/cdmp-practice` have no inbound link; 33 internal link targets 308.
- 8 of the 89 post URLs in "Crawled, not indexed" already redirect.

## Inference
Crawl demand collapsed on a site-level trust judgement: young domain, hundreds of AI-assisted posts, probably few external links (Links report not yet seen). Code fixes help discovery but will not reverse this alone.

## Proposed, awaiting the owner
1. Cut AI News cadence sharply. 2. Prune the library to posts the owner stands behind. 3. Earn external links. 4. One PR: indexable pagination, post links from home, link the orphans, repoint the 308 links. 5. Request indexing by hand for key pages.

Re-measure: repeat the log count (`render logs --text Googlebot --type request`) two to four weeks after any change.
