import { Link } from 'react-router-dom'
import { scoreComplete } from '../../domain/scores'
import { useState } from 'react'
import { DB } from '../../db'
import { buildPublish } from '../../domain/publish'
import { createSnapshotEntry } from '../../services/admin/snapshotService'
import { useClub } from '../useClub'
import { playersIn } from '../roster'
import { note } from '../note'
import { Confirm, Help, Notice, Panel } from '../ui'

export default function PublishStep({ event }) {
  const club = useClub()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const field = playersIn(club.scores[event.id])

  async function publish() {
    setBusy(true)
    setMessage('')
    try {
      const snapshot = createSnapshotEntry({
        type: 'pre-publish',
        user: club.actor,
        tournamentId: event.id,
        details: `Before publishing ${event.name}`,
        data: {
          members: club.members,
          standings: club.standings,
          poy: club.poy,
          ptm: club.ptm,
          status: club.status,
          result: club.results[event.id] || null,
        },
      })
      await DB.appendSnapshot(snapshot)
      const status = { ...(club.status || {}), completed: { ...(club.status?.completed || {}), [event.id]: true } }
      await DB.batchPublish({
        tid: event.id,
        ...payload,
        status,
      })
      await note('Results published', event.name, club.actor)
      setMessage('Results published.')
      setOpen(false)
    } catch (error) {
      setMessage(error?.message || 'Publish did not finish. Nothing partial is guaranteed; check History before trying again.')
    } finally {
      setBusy(false)
    }
  }

  if (!club.ready) return <Notice>Loading the saved season…</Notice>

  if (!field.length) return <Notice>Add players to the field first.</Notice>
  const missing = field.filter(row => !scoreComplete(row))
  if (missing.length) return (
    <Notice>
      Enter a score or WD for {missing.map(row => row.name).join(', ')}.{' '}
      <Link className="underline" to={`/admin?event=${event.id}&step=scores`}>Edit scores</Link>
    </Notice>
  )

  const payload = buildPublish({
    tournament: event,
    scoreData: club.scores[event.id],
    standings: club.standings,
    poy: club.poy,
    members: club.members,
    ptmList: club.ptm,
    previousResult: club.results[event.id] || null,
  })

  return (
    <div className="space-y-4">
      {message && <Notice>{message}</Notice>}
      <Panel title={`${field.length} entered · ${field.filter(row => row.wd).length} withdrawn`}>
        {Object.entries(payload.resultDoc.leaderboard).map(([flight, rows]) => (
          <div key={flight} className="mb-3">
            <h3 className="font-semibold">{flight}</h3>
            {rows.map(row => <p key={row.name}>{row.name} · {row.wd ? 'WD' : `${row.points} scored · ${row.poy} POY`}</p>)}
          </div>
        ))}
        <Help>{club.results[event.id] ? 'Publishing again replaces this event’s points.' : 'Publishing adds these points to the season.'} A snapshot is saved first.</Help>
        <button type="button" className="btn-primary" disabled={busy} onClick={() => setOpen(true)}>Publish results</button>
        {club.results[event.id] && <Link className="ml-3 underline" to={`/tournaments/${event.id}`}>View public results</Link>}
      </Panel>
      {open && (
        <Confirm
          title={`Publish ${event.name}?`}
          body="The public site will show these results, and season points will be updated."
          confirmLabel="Publish"
          busy={busy}
          onCancel={() => setOpen(false)}
          onConfirm={publish}
        />
      )}
    </div>
  )
}
