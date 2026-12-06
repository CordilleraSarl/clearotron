---
"clearotron-driver": patch
---

Fixed: The install no longer carries versions of minimatch or glob with published advisories (minimatch: GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4, GHSA-hqmv-qgp3-jx75 and GHSA-3924-r96c-gp9w; glob: GHSA-c6wh-w8c3-cv3g). These cover slow or memory-hungry handling of long wildcard patterns, an escape that matched more or less than its input, a cache-key bypass, and an ignore pattern skipped under some folder names. It now uses minimatch 11.0.10 and glob 14.0.6.
