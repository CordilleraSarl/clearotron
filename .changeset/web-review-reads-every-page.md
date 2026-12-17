---
"clearotron-driver": patch
---

Fixed: A clearance's web review no longer passes after reading only some of its results. When the results arrive in parts, the review is accepted only once every part has reached it, and it is asked for any part it missed without anything being searched again. If a part still has not reached it after its attempts, the clearance is delivered and the run's records list those results as not reviewed rather than as reviewed. The report's coverage then says how many web searches' results were not reviewed.
