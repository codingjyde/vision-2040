# Log retention

Status: Draft. Version: 1.0.0.

Operational logs rotate after 90 days. Audit events are append-only and
retained independently, indefinitely. Operational logs must exclude
credentials, prompts, source passages and raw conversations.
