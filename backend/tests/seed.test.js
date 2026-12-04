const request = require('supertest')
const { createApp } = require('../src/app')
const db = require('../src/db')
const { seedDemoHistory, randomGenerator, zoneOffsetMinutes } = require('../src/seed')

// A fixed Wednesday afternoon in Houston
const NOW = new Date('2026-11-18T20:00:00Z')

async function adminReport(query = '') {
  const app = createApp()
  const login = await request(app).post('/api/auth/login')
    .send({ email: 'admin@queuesmart.test', password: 'demo-pass-123', role: 'admin' })
  return (await request(app).get(`/api/reports${query}`).set({ Authorization: `Bearer ${login.body.token}` })).body
}

describe('seed helpers', () => {
  test('the random generator repeats for the same seed', () => {
    const a = randomGenerator(7)
    const b = randomGenerator(7)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  test('knows the Houston offset in summer and winter', () => {
    expect(zoneOffsetMinutes('America/Chicago', new Date('2026-07-01T12:00:00Z'))).toBe(300)
    expect(zoneOffsetMinutes('America/Chicago', new Date('2026-12-01T12:00:00Z'))).toBe(360)
  })
})

describe('seedDemoHistory', () => {
  jest.setTimeout(30000)

  test('loads users, history and live queues once, with the planned edge cases', async () => {
    const first = await seedDemoHistory({ now: NOW })
    expect(first.skipped).toBe(false)
    expect(first.tickets).toBeGreaterThan(300)
    expect(await seedDemoHistory({ now: NOW })).toEqual({ skipped: true })

    const { rows: active } = await db.query("SELECT user_id, queue_id, status FROM queue_entry WHERE status IN ('waiting', 'serving')")
    expect(new Set(active.map((row) => row.user_id)).size).toBe(active.length) // one active ticket per person
    const serving = active.filter((row) => row.status === 'serving').map((row) => row.queue_id)
    expect(new Set(serving).size).toBe(serving.length) // at most one person served per queue
    expect(serving.length).toBeGreaterThanOrEqual(2)

    // Every open campus service has a real line, and the demo users are free to join one
    const { rows: lines } = await db.query(
      `SELECT s.name, COUNT(*) AS waiting FROM queue_entry e
       JOIN queue q ON CAST(q.id AS text) = CAST(e.queue_id AS text)
       JOIN service s ON s.id = q.service_id
       WHERE e.status = 'waiting' GROUP BY s.name`,
    )
    const waitingAt = Object.fromEntries(lines.map((row) => [row.name, Number(row.waiting)]))
    for (const name of ['Academic Advising', 'Financial Aid', 'Registrar', 'Counseling Intake']) {
      expect(waitingAt[name]).toBeGreaterThanOrEqual(2)
    }
    expect(waitingAt.Registrar).toBeGreaterThanOrEqual(4) // enough to show estimates adjusting live
    expect(waitingAt['General Checkup']).toBeGreaterThanOrEqual(1)
    expect(waitingAt['Oil Change']).toBeGreaterThanOrEqual(1)
    // Being served = checked in (no 2-minute limit running); demo users have not checked in yet
    const { rows: checkIns } = await db.query(
      `SELECT c.email, e.status, e.checked_in_at FROM queue_entry e JOIN user_credentials c ON c.id = e.user_id
       WHERE e.status IN ('waiting', 'serving')`,
    )
    expect(checkIns.filter((row) => row.status === 'serving').every((row) => row.checked_in_at)).toBe(true)
    expect(checkIns.filter((row) => row.email.startsWith('user')).every((row) => !row.checked_in_at)).toBe(true)
    expect(checkIns.filter((row) => row.status === 'waiting' && row.checked_in_at).length).toBeGreaterThan(5)

    // Every demo user is already in a line, with the notification they got when they joined
    const demoLines = {
      'user@queuesmart.test': 'Academic Advising',
      'user2@queuesmart.test': 'Financial Aid',
      'user3@queuesmart.test': 'Counseling Intake',
      'user4@queuesmart.test': 'Oil Change',
    }
    const { rows: demoActive } = await db.query(
      `SELECT c.email, e.service_name FROM queue_entry e JOIN user_credentials c ON c.id = e.user_id
       WHERE e.status = 'waiting' AND c.email LIKE 'user%@queuesmart.test'`,
    )
    expect(Object.fromEntries(demoActive.map((row) => [row.email, row.service_name]))).toEqual(demoLines)
    for (const [email, serviceName] of Object.entries(demoLines)) {
      const { rows: notes } = await db.query(
        'SELECT n.message FROM notification n JOIN user_credentials c ON c.id = n.user_id WHERE c.email = $1',
        [email],
      )
      expect(notes.map((row) => row.message)).toEqual([expect.stringMatching(new RegExp(`^You joined ${serviceName}\\. You are \\d+(st|nd|rd|th) in line\\.$`))])
    }

    const report = await adminReport()
    const names = report.customers.map((customer) => customer.name)
    expect(names).toEqual(expect.arrayContaining(["Liam O'Connor", 'José Núñez', 'Chris "CJ" Johnson', 'Robert Davis, Jr.']))
    expect(names).not.toContain('Noah Kim') // never joined
    expect(names).not.toContain('Zoe Patel') // other places only
    expect(names).not.toContain('Ava Rossi')
    expect(report.customers[0].name).toBe('Jordan Lee') // most visits

    const service = (name) => report.services.find((item) => item.name === name)
    expect(service('Career Coaching').tickets).toBe(0)
    expect(service('Library Help Desk')).toMatchObject({ status: 'Deleted' })
    expect(service('Library Help Desk').tickets).toBeGreaterThan(0)
    expect(report.visits.some((visit) => visit.serviceName === 'Transcripts & Records')).toBe(true)
    expect(Math.max(...report.visits.map((visit) => visit.waitedMinutes ?? 0))).toBeGreaterThan(90)
    expect(report.visits.some((visit) => visit.waitedMinutes === 0)).toBe(true)
    expect(Math.max(...report.visits.map((visit) => visit.servedMinutes ?? 0))).toBeGreaterThanOrEqual(60)
    expect(report.summary.noShow).toBeGreaterThan(0)
    expect(report.summary.removed).toBeGreaterThan(0)
  })
})
