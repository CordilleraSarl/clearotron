---
"clearotron-driver": patch
---

Before you upgrade: If you run Clearotron from a clone of the repository, install npm 12 or newer first, with `npm install --global npm@12`. The npm that ships with Node 22 now stops at once in a clone and names the version it needs, where before it could hang, and `clearotron update` checks this before it pulls anything. Installing the published package is unchanged.
