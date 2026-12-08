---
"clearotron-driver": patch
---

Fixed: On the Codex engine, a session whose sandbox fails to start because another session is starting in the same run folder now starts again at once. Before, the stage spent one of its attempts and waited before retrying, and a stage that met the failure twice could wait up to an hour.
