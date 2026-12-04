const { createApp } = require('./app')
const { loadDemoData } = require('./demo')
const db = require('./db')
const { expireMissedCheckIns } = require('./queues')

const PORT = process.env.PORT || 4000

// Databases created before check-in existed get the new column (schema.sql has it for new ones).
// People already being served then count as checked in, so the 2-minute limit doesn't end their visits.
async function migrate() {
  const { rows } = await db.query(
    "SELECT 1 FROM information_schema.columns WHERE table_name = 'queue_entry' AND column_name = 'checked_in_at'",
  )
  if (rows.length) return
  await db.query('ALTER TABLE queue_entry ADD COLUMN checked_in_at timestamptz')
  await db.query("UPDATE queue_entry SET checked_in_at = started_at WHERE status = 'serving'")
}

migrate()
  .then(loadDemoData)
  .then(() => {
    // Called people who never checked in become no-shows, even when no screen is open
    setInterval(() => expireMissedCheckIns().catch((err) => console.error('Check-in expiry failed:', err.message)), 10000)
    createApp().listen(PORT, () => {
      console.log(`QueueSmart API listening on http://localhost:${PORT}`)
    })
  })
  .catch((err) => {
    console.error('Could not start: is the database running? (DATABASE_URL)', err.message)
    process.exit(1)
  })
