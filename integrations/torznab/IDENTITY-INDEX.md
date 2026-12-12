# Native discovery identity index

For maintainers, run `node integrations/torznab/build_identity_index.mjs` with Node 22+.
Review changes before packaging. The build itself reads the local file offline.
There are no playable links, info hashes, credentials or side-loaded scripts in the index.

* Film mappings use [Wikidata](https://www.wikidata.org/) P4947 and P724 (CC0).
* For classic series the generator matches Wikidata P4983 and P345 to the IMDb
  reference in [TVmaze](https://www.tvmaze.com/api). It narrows 1940–1969 shows
  using the titles of license-tagged submissions to the Classic TV collection.
  Episode names, numbers and dates are adapted from TVmaze. The series data
  is distributed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
  Each record includes the TVmaze show id for /shows/{id}/episodes.
* These are lookup hints only. The client always requests live archive metadata,
  checks collection, rights, title/identity, video names and the unique torrent hash.
  When a mapping is missing it tries the live identity services. Availability,
  rights in a particular jurisdiction and peer connectivity are not guaranteed.
* No additional torrent starts on episode completion. Opt-in continuation requires
  a single matching numbered sibling with the same prefix inside an accepted pack.
  A different torrent requires a new confirmation. Audio edition preferences are
  local to the account and series and only rank available labelled releases.
