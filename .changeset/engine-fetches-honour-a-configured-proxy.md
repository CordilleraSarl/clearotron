---
"clearotron-driver": patch
---

Fixed: An install that reaches the internet through a proxy now sends its register searches and its web research calls through it, as it already sent its AI requests. Set `HTTPS_PROXY`, and `NO_PROXY` for the hosts that go direct; loopback addresses (`localhost`, `127.0.0.1`, `::1`) never go through the proxy. Two kinds of call still connect directly: page reads on the OpenAI engine, and the pictures a report takes from web pages. With no proxy set, nothing changes.
