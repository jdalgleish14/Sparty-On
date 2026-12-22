/* Archive pages describe the latest verified games, independently of projected or pending scores. */
window.spartySeasonStatus = function (season, week) {
  const through = season.postseason_through_round || 0;
  const complete = season.phase === 'Complete';
  const label = complete ? 'Season complete'
    : through ? 'Playoffs through Week ' + (week + through)
    : week === season.regular_season_weeks ? 'Regular season complete' : 'Through Week ' + week;
  const detail = complete ? 'Offseason'
    : season.pending_playoff_round ? 'Week ' + season.pending_playoff_round.week + ' awaiting confirmation'
    : week === season.regular_season_weeks ? 'Playoffs' : 'Regular season';
  return { label: season.year + ' · ' + label, detail, complete };
};
