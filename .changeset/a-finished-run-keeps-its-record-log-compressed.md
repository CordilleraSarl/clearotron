---
"clearotron-driver": patch
---

For operators: A finished search now keeps the register records it fetched in a compressed file in its archived folder, which on measured installs takes about a fifth of the space. Reports, republishing, the what-if sandbox and the connector read it as before. The compressed file replaces the original only after it has been read back and found identical; if anything goes wrong, the original stays. Searches archived before this version are left as they are.
