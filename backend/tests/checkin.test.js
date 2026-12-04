// Check-in rules: scan the place's QR code once 5 or fewer people are ahead;
// called before checking in = 2 minutes to scan it, or a no-show and the next person is called.
const request = require('supertest')
const { createApp } = require('../src/app')
const db = require('../src/db')

let app
let adminAuth
let placeId
let serviceId
let users // 7 users, joined in this order

const auth = (response) => ({ Authorization: `Bearer ${response.body.token}` })
const me = (headers) => request(app).get('/api/queues/me').set(headers)
const checkIn = (headers, code = placeId) => request(app).post('/api/queues/check-in').set(headers).send({ code })
const callNext = () => request(app).post(`/api/queues/${serviceId}/next`).set(adminAuth)
const messages = async (headers) => (await request(app).get('/api/notifications/me').set(headers)).body.notifications.map((n) => n.message)
const backdateCall = (minutes) => db.query(
  "UPDATE queue_entry SET started_at = $1 WHERE status = 'serving'",
  [new Date(Date.now() - minutes * 60000).toISOString()],
)

async function register(body) {
  return request(app).post('/api/auth/register').send({ password: 'correct-horse', lastName: 'Test', ...body })
}

beforeEach(async () => {
  app = createApp()
  const admin = await register({ role: 'admin', firstName: 'Ada', placeName: 'Help Desk', email: 'admin@example.edu' })
  adminAuth = auth(admin)
  placeId = admin.body.user.placeId
  const service = await request(app).post('/api/services').set(adminAuth).send({
    name: 'Advising', description: 'Course planning.', duration: 10, priority: 'Normal', maxInLine: 20, status: 'Open',
  })
  serviceId = service.body.service.id
  users = []
  for (let i = 1; i <= 7; i += 1) {
    const user = auth(await register({ firstName: `User${i}`, email: `user${i}@example.edu` }))
    await request(app).post(`/api/queues/${serviceId}/join`).set(user)
    users.push(user)
  }
})

describe('checking in by scanning the QR code', () => {
  test('works with 5 or fewer people ahead, and only once', async () => {
    const before = await me(users[5]) // 5 ahead
    expect(before.body.ticket).toMatchObject({ peopleAhead: 5, canCheckIn: true, checkedInAt: null, checkInDeadline: null })

    const res = await checkIn(users[5])
    expect(res.status).toBe(200)
    expect(res.body.ticket.checkedInAt).toEqual(expect.any(String))
    expect(res.body.ticket.canCheckIn).toBe(false)
    expect(await messages(users[5])).toContain("You're checked in at Advising. We'll let you know when it's your turn.")

    expect((await checkIn(users[5])).status).toBe(200) // scanning again is fine
    expect((await messages(users[5])).filter((m) => m.startsWith("You're checked in"))).toHaveLength(1)
  })

  test('is refused with more than 5 people ahead, at another place, or without a ticket', async () => {
    const tooFar = await checkIn(users[6]) // 6 ahead
    expect(tooFar.status).toBe(409)
    expect(tooFar.body.error).toBe('You can check in when 5 or fewer people are ahead of you. Right now there are 6.')
    expect((await me(users[6])).body.ticket.canCheckIn).toBe(false)

    const otherPlace = await checkIn(users[0], placeId === 999999 ? 999998 : 999999)
    expect(otherPlace.status).toBe(400)
    expect(otherPlace.body.error).toMatch(/different place/)

    expect((await checkIn(users[0], 'abc')).status).toBe(400)
    expect((await checkIn(users[0], null)).body.fields.code).toBe('Scan the QR code at the desk.')

    const outsider = auth(await register({ firstName: 'Nobody', email: 'nobody@example.edu' }))
    expect((await checkIn(outsider)).status).toBe(404)
    expect((await checkIn(adminAuth)).status).toBe(403)
  })

  test('opens up as the line moves', async () => {
    expect((await checkIn(users[6])).status).toBe(409)
    await request(app).delete(`/api/queues/tickets/${(await me(users[0])).body.ticket.id}`).set(users[0])
    expect((await checkIn(users[6])).status).toBe(200)
  })
})

describe('being called', () => {
  test('someone already checked in is called without a time limit', async () => {
    await checkIn(users[0])
    await callNext()
    const ticket = (await me(users[0])).body.ticket
    expect(ticket).toMatchObject({ status: 'serving', checkInDeadline: null })
    expect(await messages(users[0])).toContain("It's your turn at Advising.")
  })

  test('someone not checked in gets 2 minutes, and their visit starts when they scan', async () => {
    await callNext()
    const called = (await me(users[0])).body.ticket
    expect(called.status).toBe('serving')
    expect(called.canCheckIn).toBe(true)
    expect(Date.parse(called.checkInDeadline) - Date.now()).toBeGreaterThan(110000)
    const admin = (await request(app).get('/api/queues/mine').set(adminAuth)).body.services[0]
    expect(admin.nowServing.checkInDeadline).toBe(called.checkInDeadline)

    await backdateCall(1)
    const res = await checkIn(users[0])
    expect(res.body.ticket).toMatchObject({ status: 'serving', checkInDeadline: null })
    expect(Date.now() - Date.parse(res.body.ticket.checkedInAt)).toBeLessThan(5000)
    expect(await messages(users[0])).toContain("You're checked in at Advising. Please go to the desk now.")
    const { rows } = await db.query("SELECT started_at FROM queue_entry WHERE status = 'serving'")
    expect(Date.now() - Date.parse(rows[0].started_at)).toBeLessThan(5000) // visit time starts at check-in
  })

  test('missing the 2 minutes makes a no-show and calls the next person', async () => {
    await callNext()
    await backdateCall(3)

    const queues = (await request(app).get('/api/queues/mine').set(adminAuth)).body.services[0]
    expect(queues.nowServing.name).toBe('User2 Test')
    expect((await me(users[0])).body).toMatchObject({ ticket: null, recent: { status: 'no-show' } })
    expect(await messages(users[0])).toContain(
      'You missed your turn at Advising: you did not check in within 2 minutes. Your ticket was marked as a no-show.',
    )
    expect((await messages(users[1]))[0]).toMatch(/^It's your turn at Advising\. Scan the QR code/)
  })

  test('the last person missing their turn leaves the queue empty', async () => {
    for (const user of users.slice(1)) {
      await request(app).delete(`/api/queues/tickets/${(await me(user)).body.ticket.id}`).set(user)
    }
    await callNext()
    await backdateCall(3)
    const queues = (await request(app).get('/api/queues/mine').set(adminAuth)).body.services[0]
    expect(queues.nowServing).toBeNull()
    expect(queues.queue).toHaveLength(0)
  })

  test('staff can check in the person at the desk', async () => {
    expect((await request(app).post(`/api/queues/${serviceId}/arrived`).set(adminAuth)).status).toBe(409) // nobody called

    await callNext()
    const res = await request(app).post(`/api/queues/${serviceId}/arrived`).set(adminAuth)
    expect(res.status).toBe(200)
    expect(res.body.service.nowServing.checkInDeadline).toBeNull()
    expect(res.body.service.nowServing.checkedInAt).toEqual(expect.any(String))

    await backdateCall(3)
    expect((await me(users[0])).body.ticket.status).toBe('serving') // checked in, so no expiry

    const other = await register({ role: 'admin', firstName: 'Bo', placeName: 'Other', email: 'bo@example.edu' })
    expect((await request(app).post(`/api/queues/${serviceId}/arrived`).set(auth(other))).status).toBe(403)
  })
})
