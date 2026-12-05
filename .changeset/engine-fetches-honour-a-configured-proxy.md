---
"clearotron-driver": patch
---

Fixed: An install that reaches the internet through a proxy now sends its register and research calls through it, as it already sent its AI requests. Set `HTTPS_PROXY`, and `NO_PROXY` for the hosts that go direct; addresses on this machine never go through the proxy. With no proxy set, nothing changes.
