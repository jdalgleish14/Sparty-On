import unittest
from itertools import product
from late_paths import path_window, pf_requirement, routes, pf_can_decide

class LatePathsTests(unittest.TestCase):
    def test_search_window(self):
        self.assertFalse(path_window(7)['ready_for_detailed_search'])
        self.assertTrue(path_window(11)['ready_for_detailed_search'])
        self.assertTrue(path_window(13)['ready_for_detailed_search'])
        self.assertEqual(path_window(14)['phase'],'final')
        with self.assertRaises(ValueError):path_window(15)
    def test_threshold_is_relative_until_own_score_known(self):
        r=pf_requirement('900.00','920.00')
        self.assertEqual(r['gap'],'-20.00')
        self.assertNotIn('rival_must_score_less_than',r)
        self.assertFalse(r['proves_playoff_spot'])
    def test_fixed_threshold_requires_own_score_and_preserves_equal_pf(self):
        r=pf_requirement('900.00','920.00','120.00')
        self.assertEqual(r['rival_must_score_less_than'],'100.00')
        self.assertEqual(r['operator'],'<')
        self.assertIn('PF tied',r['equality'])
        self.assertFalse(r['proves_playoff_spot'])
    def test_impossible_and_invalid_thresholds(self):
        self.assertFalse(pf_requirement(10,110,100)['possible_with_nonnegative_scores'])
        for value in ['NaN','Infinity',-1,'10.001','abc',None,True]:
            with self.assertRaises(ValueError):pf_requirement(value,100)
    def test_short_routes_hold_for_all_unlisted_ties_and_results(self):
        # This small schedule has both record-only and cutoff-group PF paths.
        units = [3, 2, 2, 3]
        games = [(13, 0, 1), (13, 2, 3), (14, 0, 2), (14, 1, 3)]
        points = [10000, 13410, 9890, 11500]
        found = routes(units, games, 0, 2, points, 2)
        self.assertEqual({r['kind'] for r in found}, {'in', 'pf'})
        for r in found:
            required = dict(r['conditions'])
            choices = [(2 if required[j] == a else 0,) if j in required else (0, 1, 2)
                       for j, (_, a, b) in enumerate(games)]
            for outcomes in product(*choices):
                score = units.copy()
                for (_, a, b), result in zip(games, outcomes):
                    score[a] += result
                    score[b] += 2-result
                ahead = sum(x > score[0] for x in score)
                tied = tuple(i for i in range(1, 4) if score[i] == score[0])
                if r['kind'] == 'in':
                    self.assertLess(ahead + len(tied), 2)
                else:
                    self.assertEqual(tied, r['tied'])
                    self.assertEqual(ahead + len(tied) - 1, r['needed'])

    def test_pf_must_be_attainable_with_stated_game_winner(self):
        # A team ahead on PF that beats its only rival cannot lose that PF race.
        self.assertFalse(pf_can_decide([(14, 0, 1)], [0], 0, (1,), 1, [1100, 1000]))

    def test_window_tracks_configured_season_length(self):
        self.assertFalse(path_window(11, 15)['ready_for_detailed_search'])
        self.assertTrue(path_window(12, 15)['ready_for_detailed_search'])

if __name__=='__main__':unittest.main()
