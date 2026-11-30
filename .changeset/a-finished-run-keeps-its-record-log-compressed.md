---
"clearotron-driver": patch
---

For operators: A finished search now keeps its register record log compressed, as `_driver/register-record-bodies.jsonl.gz` in its archived folder, which on measured installs takes about a fifth of the space. Reports, republishing, the what-if sandbox and the connector read it as before. The compressed file replaces the plain one only after it has been read back and found identical; if anything goes wrong, the plain log stays. Searches archived before this version are left as they are.
