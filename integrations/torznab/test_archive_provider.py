import unittest

from archive_provider import ARCHIVE, WIKIDATA, ArchiveProvider
from bridge import identity


def claim(value):
    return {'mainsnak': {'datavalue': {'value': value}}}


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        self.target = identity('/torznab/v1/movie/42.json')
        self.provider = ArchiveProvider(['approved'], None)
        self.archive = {'metadata': {'identifier': 'ArchiveFilm', 'mediatype': 'movies',
                                     'collection': ['approved'], 'title': 'Archive film',
                                     'licenseurl': 'https://creativecommons.org/licenses/by/3.0/us/'},
                        'files': [{'source': 'metadata', 'format': 'Archive BitTorrent',
                                   'name': 'ArchiveFilm_archive.torrent', 'btih': 'b' * 40},
                                  {'source': 'derivative', 'name': 'ArchiveFilm.ia.mp4'}]}
        self.entity = {'id': 'Q123', 'claims': {'P4947': [claim('42')], 'P724': [claim('ArchiveFilm')]}}
        self.calls = []
        self.provider.json = self.fake_json

    def fake_json(self, url, params=None, *, deadline):
        self.calls.append(url)
        if url == ARCHIVE + 'ArchiveFilm':
            return self.archive
        self.assertEqual(url, WIKIDATA)
        if params['action'] == 'query':
            self.assertEqual(params['srsearch'], 'haswbstatement:P4947=42')
            return {'query': {'search': [{'title': 'Q123'}]}}
        return {'entities': {'Q123': self.entity}}

    def test_exact_discovery_without_static_mapping(self):
        row, = self.provider.lookup(self.target)['entries']
        self.assertEqual(row['target'], self.target)
        self.assertEqual(row['rights'], 'CC BY 3.0')
        self.assertEqual(row['hash'], 'b' * 40)
        self.assertEqual(row['publicTracker'], 'internet-archive')
        self.assertIs(row['metadataPending'], True)
        self.assertNotIn('fileId', row)

    def test_cross_link_conflict_stops_before_archive(self):
        self.entity['claims']['P724'].append(claim('AnotherFilm'))
        self.assertEqual(self.provider.lookup(self.target)['entries'], [])
        self.assertEqual(self.calls, [WIKIDATA, WIKIDATA])

    def test_unlicensed_or_outside_collection(self):
        self.archive['metadata']['licenseurl'] = 'https://creativecommons.org/licenses/by-nc/3.0/'
        self.assertEqual(self.provider.lookup(self.target)['entries'], [])
        self.archive['metadata']['licenseurl'] = 'https://creativecommons.org/licenses/by/3.0/'
        self.archive['metadata']['collection'] = ['unapproved']
        self.assertEqual(self.provider.lookup(self.target)['entries'], [])

    def test_excerpt_is_not_a_full_item_candidate(self):
        self.archive['files'][1]['name'] = 'ArchiveFilm_trailer.mp4'
        self.assertEqual(self.provider.lookup(self.target)['entries'], [])

    def test_episode_does_not_query_archive(self):
        episode = identity('/torznab/v1/tv/42/1/1.json')
        self.assertEqual(self.provider.lookup(episode)['entries'], [])
        self.assertEqual(self.calls, [])
