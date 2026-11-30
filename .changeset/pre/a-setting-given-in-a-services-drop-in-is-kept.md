---
"clearotron-driver": patch
---

Fixed: A setting an administrator gives Clearotron's background worker with `systemctl --user edit` is now read and kept. `clearotron doctor` reads it as the services do, where it reported such a key as not set. `clearotron start --background` no longer adds a line from its own configuration that would override it; where the two differ, it names the file that holds the setting.
