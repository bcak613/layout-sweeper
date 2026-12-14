# Security Policy

## Reporting a Vulnerability

If you discover a security issue in `layout-sweeper`, please open a GitHub issue with minimal public exposure or contact the maintainer directly via GitHub (`@bcak613`).

## Scope & Design Notes

- `layout-sweeper` has zero runtime dependencies and makes no network requests to external services.
- When using `layout-sweeper sweep`, the CDP runner only opens URLs you explicitly provide in a clean temporary Chromium user-data directory (`os.tmpdir()`).
- No telemetry, analytics, or credentials are collected or stored.
