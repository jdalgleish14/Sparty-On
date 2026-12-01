"""Verified late-season playoff routes and points-for tiebreakers."""
from decimal import Decimal, InvalidOperation


def path_window(through_week, regular_weeks=14):
    if not isinstance(through_week, int) or not 0 <= through_week <= regular_weeks:
        raise ValueError('Invalid completed week')
    remaining = regular_weeks-through_week
    return dict(remaining_weeks=remaining, ready_for_detailed_search=1 <= remaining <= 3,
                phase='final' if remaining == 0 else 'late' if remaining <= 3 else 'early')


def _points(value):
    try:
        result = Decimal(str(value))
        if not result.is_finite() or result < 0 or result != result.quantize(Decimal('.01')):
            raise ValueError('Scores must be nonnegative, finite, and stated in cents')
    except InvalidOperation as error:
        raise ValueError('Scores must be nonnegative, finite, and stated in cents') from error
    return result


def pf_requirement(target_pf, rival_pf, target_remaining_score=None):
    """Pairwise PF edge only. Qualification and record ties must be checked elsewhere.

    A rival cannot finish above the selected team on PF if its future scoring is
    strictly below selected-team future scoring plus their current PF difference.
    Equality leaves PF tied; no unspecified secondary tiebreaker is invented.
    """
    gap = _points(target_pf)-_points(rival_pf)
    result = dict(type='pairwise_pf_edge', operator='<', gap=str(gap),
                  formula='rival remaining PF < your remaining PF + current PF lead',
                  equality='PF tied; another rule or commissioner decision is required',
                  proves_playoff_spot=False)
    if target_remaining_score is not None:
        threshold = _points(target_remaining_score)+gap
        result.update(rival_must_score_less_than=str(threshold),
                      possible_with_nonnegative_scores=threshold > 0)
    return result


def record_limits(units, games, picks):
    """Bounds in half-wins. Every unpicked matchup may end in a win, tie or loss."""
    low = units.copy()
    high = units.copy()
    for (_, a, b), winner in zip(games, picks):
        if winner is None:
            high[a] += 2
            high[b] += 2
        else:
            low[winner] += 2
            high[winner] += 2
    return low, high


def qualification(low, high, team, spots):
    """A result of ('pf', rivals, needed) is an exact cutoff group for every completion."""
    line = low[team]
    rivals = [i for i in range(len(low)) if i != team and high[i] >= line]
    if len(rivals) < spots:
        return ('in', (), 0)
    if high[team] != line:
        return None
    tied = []
    ahead = 0
    for i in rivals:
        if low[i] > line:
            ahead += 1
        elif low[i] == high[i] == line:
            tied.append(i)
        else:
            return None
    needed = len(tied) + ahead + 1 - spots
    if 1 <= needed <= len(tied):
        return ('pf', tuple(tied), needed)
    return None


def pf_can_decide(games, picks, team, tied, needed, points):
    """Construct legal scorelines on either side of this PF cutoff, in integer cents."""
    big = max(points) + len(games) + 2
    counts = []
    for favorable in (False, True):
        pf = points.copy()
        for (_, a, b), winner in zip(games, picks):
            loser = b if winner == a else a
            if favorable:
                # Maximize own score, paying the opponent only what the result requires.
                amount = big if team in (a, b) else 0
                pf[winner] += amount + 1
                if loser == team:
                    pf[loser] += amount
            else:
                # Keep our score low while funding rivals whenever their result permits it.
                amount = 0 if winner == team else big
                pf[winner] += amount + 1
                if loser != team:
                    pf[loser] += amount
        counts.append((sum(pf[team] > pf[i] for i in tied),
                       sum(pf[team] >= pf[i] for i in tied)))
    return counts[0][1] < needed <= counts[1][0]


def routes(units, games, team, spots, points, guaranteed_wins):
    """Search bounded candidate schedules. Only the independent bounds certify a route."""
    from random import Random
    rng = Random(4621 + team)
    found = {'in': {}, 'pf': {}}
    size = len(games)
    # Cover every binary finish in the final week and sample longer schedules.
    from itertools import product
    draws = (product((0, 1), repeat=size) if size <= 8 else
             ([rng.randrange(2) for _ in games] for _ in range(420)))
    for draw in draws:
        picks = [g[1 + bit] for g, bit in zip(games, draw)]
        outcome = qualification(*record_limits(units, games, picks), team, spots)
        if not outcome:
            continue
        kind, tied, needed = outcome
        if kind == 'pf' and not pf_can_decide(games, picks, team, tied, needed, points):
            continue
        # Prefer dropping late results first so a route can clinch as early as possible.
        for index in reversed(range(size)):
            winner = picks[index]
            picks[index] = None
            if qualification(*record_limits(units, games, picks), team, spots) != outcome:
                picks[index] = winner
        required = tuple((j, w) for j, w in enumerate(picks) if w is not None)
        if not required or len(required) > (8 if kind == 'pf' else 6):
            continue
        if guaranteed_wins is not None and picks.count(team) >= guaranteed_wins:
            continue  # The simpler unconditional win target is already the headline.
        found[kind][required] = (tied, needed)
    result = []
    for kind in ('in', 'pf'):
        options = sorted(found[kind], key=lambda key: (len(key), games[key[-1][0]][0],
                         len(found[kind][key][0]), -sum(w == team for _, w in key), key))
        limit = 1 if kind == 'in' and found['pf'] else 2 - len(result)
        for conditions in options[:limit]:
            tied, needed = found[kind][conditions]
            result.append(dict(kind=kind, conditions=conditions, tied=tied, needed=needed))
    return result


def build_paths(forecast):
    signature = forecast['standings_signature']
    ids = [s[0] for s in signature]
    units = [2*s[1] + s[3] for s in signature]
    points = [int(_points(s[4])*100) for s in signature]
    games = [(w['week'], ids.index(a), ids.index(b))
             for w in forecast['remaining_schedule'] for a, b in w['games']]
    spots = forecast['rules']['playoff_teams']
    window = path_window(forecast['through_week'], forecast['rules']['regular_weeks'])
    teams = {}
    for r in forecast['teams']:
        team = ids.index(r['owner_id'])
        detail = {}
        if games and r['status'] == 'Clinched':
            # At the team's worst finish, look for a direct matchup that alone
            # reduces the number of possible challengers below the playoff cutoff.
            losses = [b if a == team else a if b == team else None for _, a, b in games]
            low, high = record_limits(units, games, losses)
            line = low[team]
            challengers = {i for i, ceiling in enumerate(high) if i != team and ceiling >= line}
            if len(challengers) == spots:
                for week, a, b in games:
                    if {a, b} <= challengers and high[a] == high[b] == line:
                        detail['blocking_game'] = [week, ids[a], ids[b]]
                        break
        if window['ready_for_detailed_search'] and r['status'] == 'Not proven':
            target = next((x['extra_wins'] for x in r['finish_paths'] if x['guaranteed']), None)
            detail['routes'] = []
            for route in routes(units, games, team, spots, points, target):
                conditions = []
                for j, winner in route['conditions']:
                    week, a, b = games[j]
                    conditions.append([week, ids[winner], ids[b if winner == a else a]])
                rivals = [dict(id=ids[i], gap_cents=points[team]-points[i]) for i in route['tied']]
                detail['routes'].append(dict(kind=route['kind'], games=conditions,
                                             rivals=rivals, needed=route['needed']))
        teams[r['owner_id']] = detail
    keys = ('season', 'through_week', 'source_hash', 'games_hash', 'schedule_hashes', 'rules')
    return dict(snapshot={k: forecast[k] for k in keys}, teams=teams)
