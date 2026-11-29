# Known issues and release gates

- A physical Xiaomi TV previously scrolled the page behind the home shelf editor. The integrated modal freezes its backdrop, keeps focus inside, and exposes pagination and explicit scroll actions. Repeat only that changed route during physical acceptance.
- The earlier manifest HTTP 401 belonged to the private preview host. The two GitHub Pages paths serve different manifests. The managed runtime still needs a real-device update test.
- The built-in keyboard, themes and PWA behaviors have prior physical staging reports. Those reports do not verify the integrated build.
- Collections, queue and recommendation settings stay local. Cross-tab writes and identity changes can need explicit reconciliation. Cloud deletion/tombstone rules and complete rewatch logs are future work.
- The next-episode view uses known seasons and counts. Actual release date and playable source must be checked separately.
- Use trusted certificates and exact origins for Companion. Android TV trust stores, browser Local Network Access and native codecs can restrict use.
