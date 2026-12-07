---
"clearotron-driver": patch
---

Fixed: After `npm install -g --prefix ~/.local`, the commands Clearotron prints name `~/.local/bin/clearotron` while that folder is not on your PATH, instead of a bare `clearotron` your shell cannot find.
