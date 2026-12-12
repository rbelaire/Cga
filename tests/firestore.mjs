// Integration check against a disposable local emulator. No production configuration.
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { connectFirestoreEmulator, getDoc, doc, terminate } from 'firebase/firestore'
import { buildPublish } from '../src/domain/publish.js'

process.env.VITE_FIREBASE_PROJECT_ID = 'demo-cga'
process.env.VITE_FIREBASE_API_KEY = 'demo-key'
const server = await createServer({ mode: 'test', server: { middlewareMode: true, hmr: false, watch: null } })
const { db } = await server.ssrLoadModule('/src/lib/firebase/client.js')
assert.equal(db.app.options.projectId, 'demo-cga')
connectFirestoreEmulator(db, '127.0.0.1', 8811)

try {
  const { createLiveDb } = await server.ssrLoadModule('/src/db/live.js')
  const store = createLiveDb()
  const tid = 'practice'
  const members = Array.from({ length: 120 }, (_, i) => ({
    name: 'Player '+i, rounds: 10, ptm: 30, history: [30,30,30,30,30,30,30],
  }))
  const tournament = { id: tid, name: 'Test', course: 'Demo', date: '2026-05-01' }
  const scoreData = { Championship: members.map(m => ({...m, score:30})) }
  const payload = buildPublish({ tournament, scoreData, members })
  const snapshot = { id: 'practice-snapshot', tid, data: {
    result: null, status: {}, members, standings: { flights: {} }, poy: { flights: {} }, ptm: [],
  } }
  const read = async path => (await getDoc(doc(db, path))).data()
  const first = { tid, ...payload, snapshot, expectedRevision: null, status: { revision: snapshot.id } }
  await store.batchPublish(first)
  assert.deepEqual(await read('cgaResults/'+tid), payload.resultDoc)
  assert.deepEqual(await read('cgaSnapshots/'+snapshot.id), snapshot)
  assert.equal((await read('cga/members')).list[0].rounds, 11)
  assert.deepEqual((await read('cga/ptm')).list, payload.ptm)
  await assert.rejects(store.batchPublish({ ...first, snapshot: {id:'stale'} }), /season changed/)
  assert.equal(await read('cgaSnapshots/stale'), undefined)
  await store.batchPublish({ tid, ...snapshot.data, resultDoc:null, expectedRevision:snapshot.id })
  assert.equal(await read('cgaResults/'+tid), undefined)
  assert.deepEqual((await read('cga/members')).list, members)
  assert.deepEqual(await read('cga/standings'), { flights: {} })
  assert.deepEqual(await read('cga/poy'), { flights: {} })
  console.log('PASS Firestore publish, stale transaction rejection, snapshot and restore')
} finally {
  await terminate(db)
  await server.close()
}
