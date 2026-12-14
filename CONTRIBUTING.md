# Contributing to layout-sweeper

Thank you for helping eliminate layout regressions and AI UI slop.

## Principles

1. **Zero dependencies**: Keep runtime and test dependencies at zero (`node:*` built-ins and pure browser DOM APIs only).
2. **Litmus-tested DOM rules**: Every new DOM rule added to `src/sweeper/browser-sweep.js` must include a dedicated failing fixture and verification in `fixtures/litmus.html`.
3. **Zero false positives on clean semantic UI**: Include a clean control case whenever tightening thresholds.

## Local Development

```bash
# Unit + CLI + clean-room tests (Node >= 20)
npm test

# Full suite including headless Chrome litmus and HTTP sweep (Node >= 22 + Chromium/Chrome/Edge)
npm run test:all

# Static anti-slop scan
npm run scan:self
```
