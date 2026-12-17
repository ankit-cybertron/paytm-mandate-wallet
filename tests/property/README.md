# Red team — property tests (SIMULATED)

See `../attack/README.md` for how to run, the expected Core interface, and flagged assumptions.
`property.test.mjs`: seeded random command sequences (own mulberry32 PRNG, no fast-check
dependency), invariants I1–I12 checked after every step, failures print seed/step/actions.
