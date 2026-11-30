---
"clearotron-driver": patch
---

Fixed: A Perplexity key given in setup now reaches Clearotron's background services. Before, a service that had no key kept refusing searches after a restart, and one that had another key went on using that key's account. Setup puts the new key in the settings file the services read, and changes nothing else there. Where the services' key was set in the service definition itself, setup leaves it as it is and says which file to change.
