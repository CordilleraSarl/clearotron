---
"clearotron-driver": patch
---

Fixed: A worldwide search on Clarivate that narrows by goods no longer pays for the same refused requests in every search. Clarivate refuses a goods-narrowed request when one office in it has no goods field; the offices that refuse are now remembered for the installation and left out of the next search's requests, as the search already did once it had learned them. Each is asked again after 30 days, in case Clarivate has added the field. On a measured worldwide Knockout this saves 15 of its register requests, with the same answers.
