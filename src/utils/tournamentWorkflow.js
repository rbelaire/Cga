import { scoreComplete } from '../domain/scores.js'
import { FIELD_CAP, playersIn } from '../domain/field.js'

export function computeTournamentWorkflowState({ tournamentId: id, scoresByTournament = {},
  pairingsByTournament = {}, paymentsByTournament = {}, resultsByTournament = {} }) {
  const field = playersIn(scoresByTournament[id])
  const groups = pairingsByTournament[id] ?? []
  const seated = new Set(groups.flatMap(group => group.players?.map(player => player.name) ?? []))
  const enteredCount = field.length
  const scoredCount = field.filter(scoreComplete).length
  const paidCount = field.filter(row => paymentsByTournament[id]?.[row.name]).length
  const pairedCount = field.filter(row => seated.has(row.name)).length
  const published = Boolean(resultsByTournament[id])
  const complete = enteredCount > 0 && scoredCount === enteredCount
  const next = !enteredCount ? 'field' : complete ? 'publish'
    : scoredCount || pairedCount === enteredCount ? 'scores' : 'pairings'
  const progress = count => !count ? 'not_started' : count === enteredCount ? 'complete' : 'partial'
  return {
    counts: { enteredCount, paidCount, pairedCount, scoredCount, fieldCap: FIELD_CAP },
    next,
    steps: [
      { key: 'field', status: progress(paidCount), label: `${enteredCount} entered · ${paidCount} paid` },
      { key: 'pairings', status: progress(pairedCount), label: `${pairedCount} paired` },
      { key: 'scores', status: progress(scoredCount), label: `${scoredCount}/${enteredCount} scored` },
      { key: 'publish', status: !published ? 'not_started' : complete ? 'complete' : 'partial',
        label: published ? 'Published' : 'Unpublished' },
    ],
  }
}
