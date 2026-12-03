# Sample corpus

These guide pages are the knowledge base LocalGPT retrieves from when you run it locally. They cover real public places in and around Weymouth, Dorset. There are no businesses in this corpus.

They were written for this repository from general public knowledge. They have not been checked against official sources, so don't rely on them for safety decisions such as tides, swimming conditions or opening times. The point of the corpus is to give the retrieval pipeline something real to ground and cite, and to give it gaps: some questions in the eval set ask about things these pages don't cover, and the right answer is to say so.

Format: one Markdown file per guide, with a front-matter block (`slug`, `title`, `tags`) and `##` sections. `pnpm --filter @localgpt/db rag:rebuild` splits each guide on `##`/`###` headings, embeds every section with Voyage and stores it in `rag_chunks`. Source ids look like `guide:<slug>#<section>`.
