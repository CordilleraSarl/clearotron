---
"clearotron-driver": patch
---

Fixed: The instructions a clearance follows for its web research no longer assume Perplexity or Claude, so a clearance that searches with the AI program's own web search, or runs on Codex, is told to search the same way. An empty web result counts only when its search actually ran; a search that could not run stays open instead of reading as "no results".
