"""The standings use regular-season Max PF even while transactions continue."""
import copy
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import sync


class SeasonMaxPF(unittest.TestCase):
    def setUp(self):
        self.config = dict(league_id='123', season=2026, rosters={'1': 'owner-a', '2': 'owner-b'})
        self.rosters = [dict(roster_id=i, settings=dict(ppts=2000+i)) for i in (1, 2)]
        self.previous = dict(league_id='123', season=2026, max_pf_through_week=14, teams=[
            dict(roster_id=2, owner_id='owner-b', max_pf=1502.15),
            dict(roster_id=1, owner_id='owner-a', max_pf=1501.25),
        ])

    def totals(self, week, status, previous):
        league = dict(status=status, settings=dict(last_scored_leg=week))
        return sync.regular_max_pf(league, self.config, self.rosters, 14, previous)

    def test_live_regular_totals_resume_for_new_season(self):
        self.config.update(league_id='456', season=2027)
        self.assertEqual(self.totals(1, 'in_season', self.previous), (1, {1: 2001, 2: 2002}))
        self.assertEqual(self.totals(0, 'pre_draft', self.previous), (None, {}))
        self.assertEqual(self.totals(14, 'post_season', None), (14, {1: 2001, 2: 2002}))

    def test_only_final_regular_totals_survive_postseason_and_offseason(self):
        for week, status in [(15, 'post_season'), (16, 'in_season'), (17, 'complete'), (None, 'complete')]:
            with self.subTest(week=week, status=status):
                self.assertEqual(self.totals(week, status, self.previous), (14, {1: 1501.25, 2: 1502.15}))

    def test_never_substitute_postseason_or_unrelated_totals(self):
        for previous in (None, dict(self.previous, season=2025), dict(self.previous, league_id='456'),
                         dict(self.previous, max_pf_through_week=13), dict(self.previous, max_pf_through_week=15),
                         dict(self.previous, teams=[])):
            self.assertEqual(self.totals(15, 'post_season', previous), (None, {}))
        for change in (dict(owner_id='owner-a'), dict(roster_id=1), dict(max_pf=-1),
                       dict(max_pf=True), dict(max_pf=float('nan'))):
            previous = copy.deepcopy(self.previous)
            previous['teams'][0].update(change)
            self.assertEqual(self.totals(15, 'post_season', previous), (None, {}))

    @patch.object(sync, 'ROOT', Path(__file__).resolve().parents[1] / 'sleeper/tests/frozen')
    def test_daily_build_keeps_final_max_pf_but_refreshes_moves(self):
        config = json.loads((sync.ROOT / 'site-data/sleeper/owner_map.json').read_text())
        league = dict(league_id=config['league_id'], season=config['season'], status='in_season',
                      settings=dict(last_scored_leg=14, playoff_week_start=15))

        def fetch(path):
            if path.endswith('/rosters'):
                return [dict(roster_id=int(r), settings=dict(ppts=league['settings']['last_scored_leg'] * 100 + int(r)))
                        for r in config['rosters']]
            if path.endswith('/users'):
                return []
            if path == '/players/nfl':
                return {}
            if '/transactions/' in path:
                if path.endswith('/15') and league['status'] == 'post_season':
                    return [dict(transaction_id='move', type='free_agent', status='complete',
                                 roster_ids=[1], adds={'player': 1})]
                return []
            return league

        regular = sync.build(fetch, lambda: 'regular')
        league.update(status='post_season')
        league['settings']['last_scored_leg'] = 15
        postseason = sync.build(fetch, lambda: 'postseason', regular)
        self.assertEqual(postseason['max_pf_through_week'], 14)
        self.assertEqual([r['max_pf'] for r in postseason['teams']], [r['max_pf'] for r in regular['teams']])
        self.assertEqual(postseason['teams'][0]['total'], 1)
        self.assertEqual(postseason['teams'][0]['history'][0]['transaction_id'], 'move')
        self.assertEqual(regular['teams'][0]['total'], 0)
