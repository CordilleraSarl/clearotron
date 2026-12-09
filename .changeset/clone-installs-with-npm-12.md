---
"clearotron-driver": patch
---

Changed: A clone of the repository now installs with npm 12 or newer. The npm that ships with Node.js 22 stops at once in a clone and names the version it needs, where before it could hang resolving the spreadsheet library's zip reader. `clearotron update` on a clone checks this before it pulls anything. Installing the published package is unchanged.
