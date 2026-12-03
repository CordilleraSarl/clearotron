---
"clearotron-driver": patch
---

Fixed: The install no longer carries a version of minimatch with published advisories (GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4, GHSA-hqmv-qgp3-jx75: slow or memory-hungry handling of long wildcard patterns, and an escape that matched more or less than its input). It now uses 11.0.8.
