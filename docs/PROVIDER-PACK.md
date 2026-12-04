# Declarative online provider packs

In the online provider settings, open the JSON declaration import panel and paste a pack such as:

```json
{"type":"watchlist-provider-pack","version":1,"providers":[{"version":1,"id":"my-media","name":"My media","adapter":"lookup","endpoint":"https://media.example/sources"},{"version":1,"id":"my-library","name":"My library","adapter":"snapshot","endpoint":"https://library.example/catalog.json"}]}
```

Replace illustrative addresses with authorized catalog endpoints. The existing limit of three online connections (including legacy connections) remains in force. A pack is validated in full before saving. Existing connections and disabled states remain intact; duplicate IDs/endpoints, credentials, query strings and executable fields are rejected by the existing declaration rules. No provider JavaScript runs. The pack contains no authentication secrets. Check each catalog after import; importing a pack does not certify playback. TorrServer/Torznab settings remain separate.

Validation: `node --test tests/provider-pack.test.cjs tests/torznab-integration.test.cjs tests/beta24-online.test.cjs`.
