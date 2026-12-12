import { scoreOf } from '../domain/scores.js'

// ── POY (Player of the Year) calculation ────────────────────────────────────
export const POY_BASE_POINTS     = 350  // points awarded to the flight winner
export const POY_POINTS_PER_RANK = 25   // points deducted per rank position below first

/**
 * Rank a flight's players by plus/minus and assign POY points.
 * Base: 350 pts for the flight winner, −25 pts per rank below first.
 * Ties share the average of their tied positions' points.
 * Players marked `eligible: false` receive 0 POY points.
 *
 * Display-only cap: a player on their 2nd or 3rd round (`rounds` of 1 or 2 —
 * i.e. 1–2 completed rounds before this one) shows a plus/minus of at most +2.
 * Ranking and POY are computed from the true plus/minus first, so this cap only
 * affects the plus/minus value shown on leaderboards, score entry, and exports.
 */
export const PROVISIONAL_PM_CAP = 2
const isProvisionalRounds = rounds => rounds === 1 || rounds === 2

const normNameKey = name => String(name ?? '').trim().toLowerCase()

/**
 * Build a name → lifetime-rounds lookup from the members roster. Used to apply
 * the provisional +/- display cap to already-published leaderboards, whose rows
 * store a frozen plus/minus and no per-player round count.
 */
export function buildRoundsByName(members) {
  const map = {}
  if (Array.isArray(members)) {
    for (const m of members) {
      if (m?.name != null) map[normNameKey(m.name)] = Number(m.rounds) || 0
    }
  }
  return map
}

/**
 * Return a copy of a published leaderboard with each provisional player's
 * DISPLAYED plus/minus clamped to at most +2. A player is provisional when their
 * current lifetime round count (from `roundsByName`) is 1 or 2. Rank, POY, score,
 * and every other field are left untouched — only the shown plus/minus changes,
 * so already-published tournaments reflect the cap without a re-publish. Idempotent:
 * values already at or below the cap (e.g. capped at publish time) are unchanged.
 */
export function capProvisionalLeaderboard(leaderboard, roundsByName) {
  if (!leaderboard || typeof leaderboard !== 'object' || !roundsByName) return leaderboard
  const out = {}
  for (const [flight, rows] of Object.entries(leaderboard)) {
    out[flight] = Array.isArray(rows)
      ? rows.map(row => {
          const rounds = roundsByName[normNameKey(row?.name)]
          return (isProvisionalRounds(rounds) && typeof row?.plusMinus === 'number' && row.plusMinus > PROVISIONAL_PM_CAP)
            ? { ...row, plusMinus: PROVISIONAL_PM_CAP }
            : row
        })
      : rows
  }
  return out
}

export function calcFlightPOY(players) {
  const rows = players.map(player => {
    const score = scoreOf(player)
    const target = scoreOf({ score: player.ptm })
    const plusMinus = score == null || target == null ? null : score - target
    return { ...player, plusMinus, rank: null, poy: null }
  })
  const ranked = rows.filter(row => row.plusMinus != null).sort((a, b) => b.plusMinus - a.plusMinus)
  for (let start = 0; start < ranked.length;) {
    let end = start + 1
    while (end < ranked.length && ranked[end].plusMinus === ranked[start].plusMinus) end++
    // A tie earns the average of the first and last occupied positions.
    const points = POY_BASE_POINTS - POY_POINTS_PER_RANK * (start + end - 1) / 2
    for (const row of ranked.slice(start, end)) {
      row.rank = start + 1
      row.poy = row.eligible === false ? 0 : points
      if (isProvisionalRounds(row.rounds)) row.plusMinus = Math.min(row.plusMinus, PROVISIONAL_PM_CAP)
    }
    start = end
  }
  return rows
}
