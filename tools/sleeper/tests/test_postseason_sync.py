"""Regression checks for Sleeper's post_season status and delayed bracket results."""
import copy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import fixtures as fx
import build as bd
import season_sync as ss
import verify as vf
from test_season_sync import regular14, playoffs, finished, write_dataset


class PostseasonSync(unittest.TestCase):
    def test_weekly_job_post_season_before_and_after_confirmations(self):
        ds, mapping, ctx, weeks = regular14()
        bracket, post = playoffs(ds, mapping)
        official = copy.deepcopy(bracket)
        for match in bracket:
            match.update(w=None, l=None)
            if match['r'] > 1:
                match.update(t1=None, t2=None)
        root = '/league/' + mapping['league_id']
        settings = dict(start_week=1, playoff_week_start=15, playoff_teams=8, last_scored_leg=14)
        payload = {root: dict(league_id=mapping['league_id'], season='2026', total_rosters=12,
                              status='post_season', settings=settings),
                   root+'/rosters': ctx['rosters'], root+'/users': [], '/state/nfl': {},
                   root+'/winners_bracket': []}
        for week, raw in {**weeks, **post}.items():
            payload[f'{root}/matchups/{week}'] = raw['matchups']

        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp)
            write_dataset(ds, mapping, data)

            def sync():
                result, changes, report = ss.run(data, payload.__getitem__, lambda: fx.FETCHED)
                for name, value in changes.items():
                    path = data / name
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_text(value, encoding='utf-8')
                self.assertEqual(vf.verify_dir(data), [])
                self.assertEqual(result['current_standings'], ds['current_standings'])
                return result, changes, report

            empty, _, _ = sync()
            self.assertNotIn('playoff_bracket', bd.current_season(empty.site))
            payload[root+'/winners_bracket'] = bracket
            opening, _, _ = sync()
            current = bd.current_season(opening.site)
            self.assertEqual((current['phase'], current['postseason_through_round']), ('Postseason', 0))
            self.assertNotIn('pending_playoff_round', current)
            self.assertEqual(opening['games'], ds['games'])

            settings['last_scored_leg'] = 15
            pending, _, notes = sync()
            current = bd.current_season(pending.site)
            self.assertEqual(current['postseason_through_round'], 0)
            self.assertEqual(len(current['pending_playoff_round']['games']), 4)
            self.assertIn('awaiting Sleeper', ' '.join(notes))
            self.assertEqual(pending['games'], ds['games'])
            self.assertEqual(pending['championships'], ds['championships'])
            self.assertTrue(all(m['winner_owner_id'] is None and m['team1_score'] is None
                                for m in current['playoff_bracket']))
            self.assertEqual(sync()[1], {})

            payload[root+'/winners_bracket'] = official
            final, changes, _ = sync()
            current = bd.current_season(final.site)
            self.assertNotIn('pending_playoff_round', current)
            self.assertEqual(current['postseason_through_round'], 1)
            self.assertEqual(len(final['games']), len(ds['games']) + 8)
            self.assertIn('games.json', changes)
            self.assertEqual(sync()[1], {})
            settings['last_scored_leg'] = 14
            with self.assertRaisesRegex(bd.GateError, 'backwards'):
                sync()

    def test_only_the_latest_round_can_be_pending_and_history_is_never_retracted(self):
        ds, mapping, ctx, _ = regular14()
        bracket, post = playoffs(ds, mapping)
        for rnd in (1, 2, 3):
            ctx.update(status='post_season', last_scored_leg=14+rnd)
            waiting = copy.deepcopy(bracket)
            # Partially confirmed rounds cannot publish a partial set of results.
            unresolved = next(m for m in waiting if m['r'] == rnd)
            unresolved.update(w=None, l=None)
            draft = ss.derive_postseason(ds, mapping, ctx, waiting, post)
            cur = bd.current_season(draft.site)
            self.assertEqual(cur['pending_playoff_round']['week'], 14+rnd)
            self.assertEqual(cur['postseason_through_round'], rnd-1)
            self.assertEqual(draft['games'], ds['games'])
            self.assertEqual(draft['championships'], ds['championships'])
            ds = ss.derive_postseason(draft, mapping, ctx, bracket, post)
            with self.assertRaisesRegex(bd.GateError, 'Previously published'):
                ss.derive_postseason(ds, mapping, ctx, waiting, post)
        self.assertEqual(bd.current_season(ds.site)['phase'], 'Complete')
        bracket[0].update(w=None, l=None)
        with self.assertRaisesRegex(bd.GateError, 'incomplete'):
            ss.derive_postseason(ds, mapping, ctx, bracket, post)

    def test_pending_is_not_a_bypass_for_bad_data(self):
        ds, mapping, ctx, _ = regular14()
        ctx.update(status='post_season', last_scored_leg=15)
        bracket, post = playoffs(ds, mapping)
        bracket[0].update(w=None, l=None)
        for fault in ('tie', 'winner', 'missing', 'duplicate', 'different_pair', 'reused_pair', 'missing_keys'):
            b, w = copy.deepcopy(bracket), copy.deepcopy(post)
            rows = w[15]['matchups']
            if fault == 'tie':
                rows[0]['points'] = rows[1]['points']
            if fault == 'winner':
                b[1]['w'], b[1]['l'] = b[1]['l'], b[1]['w']
            if fault == 'missing':
                rows.pop()
            if fault == 'duplicate':
                rows.append(rows[1])
            if fault == 'missing_keys':
                del b[0]['w'], b[0]['l']
            if fault == 'reused_pair':
                rows[2]['matchup_id'] = rows[3]['matchup_id'] = rows[0]['matchup_id']
            if fault == 'different_pair':
                rows[0]['matchup_id'] += 1
            with self.subTest(fault=fault), self.assertRaises(bd.GateError):
                ss.derive_postseason(ds, mapping, ctx, b, w)

        pending = ss.derive_postseason(ds, mapping, ctx, bracket, post)
        for fault in ('wrong_week', 'extra', 'tie', 'winner', 'advance'):
            candidate = pending.copy()
            cur = bd.current_season(candidate.site)
            saved = cur['pending_playoff_round']
            game = saved['games'][0]
            if fault == 'wrong_week':
                saved['week'] = 16
            if fault == 'extra':
                saved['games'].append(game)
            if fault == 'tie':
                game['team1_score'] = game['team2_score']
            if fault == 'winner':
                game['winner_owner_id'] = 'owner-jack'
            if fault == 'advance':
                cur['playoff_bracket'][4]['team1_owner_id'] = 'owner-jack'
            with self.subTest(fault=fault), self.assertRaises(bd.GateError):
                ss.validate_published_postseason(candidate.site)

    def test_cli_outputs_keep_week_and_round_separate(self):
        ds, mapping, ctx, _ = regular14()
        bracket, post = playoffs(ds, mapping)
        ctx.update(last_scored_leg=16, status='post_season')
        ds = ss.derive_postseason(ds, mapping, ctx, bracket, post)
        with tempfile.TemporaryDirectory() as tmp, patch.object(ss, 'run', return_value=(ds, {'new.txt':'test'}, [])):
            output = Path(tmp) / 'output.txt'
            with patch('builtins.print'):
                self.assertEqual(ss.main(['--data-dir', tmp, '--dry-run', '--github-output', str(output)]), 0)
            fields = dict(line.split('=', 1) for line in output.read_text().splitlines())
            self.assertEqual((fields['phase'], fields['week'], fields['round']), ('Postseason', '14', '2'))
            self.assertFalse((Path(tmp) / 'new.txt').exists())

    def test_no_rollover_after_playoffs_start_or_with_ambiguous_owner_changes(self):
        ds, mapping, ctx, weeks, _ = finished()
        ctx.update(previous_league_id=mapping['league_id'], league_id='123456', season='2027',
                   status='post_season', last_scored_leg=15)
        with self.assertRaisesRegex(bd.GateError, 'already reached playoffs'):
            ss.rollover(ds, mapping, ctx, weeks)
        ctx.update(status='in_season', last_scored_leg=1)
        changes = dict(league_id='123456', season=2027,
                       owners={'new-user': dict(owner_id='owner-new', owner_name='Jack')})
        with self.assertRaisesRegex(bd.GateError, 'missing from the incoming rosters'):
            ss.rollover(ds, mapping, ctx, weeks, changes)
        ctx['rosters'][0]['owner_id'] = 'new-user'
        with self.assertRaisesRegex(bd.GateError, 'distinct'):
            ss.rollover(ds, mapping, ctx, weeks, changes)
