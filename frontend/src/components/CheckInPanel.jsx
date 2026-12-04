// Check-in for the user's ticket: scan the place's QR code at the desk.
// Allowed once 5 or fewer people are ahead; after being called there are 2 minutes left to scan.
import { useState } from 'react'
import Button from './Button'
import QrScanner from './QrScanner'
import useSecondsLeft, { formatSeconds } from '../hooks/useSecondsLeft'
import { clockTime } from '../utils/time'

const MAX_AHEAD = 5

function CheckInPanel({ ticket, onCheckIn }) {
  const [scanning, setScanning] = useState(false)
  const [error, setError] = useState('')
  const secondsLeft = useSecondsLeft(ticket.checkInDeadline)

  async function scanned(code) {
    setScanning(false)
    setError('')
    try {
      await onCheckIn(code)
    } catch (scanError) {
      setError(scanError.fields?.code || scanError.message)
    }
  }

  if (ticket.checkedInAt) {
    return (
      <div className="check-in check-in-done" role="status">
        <strong>✓ Checked in</strong>
        <span>at {clockTime(ticket.checkedInAt)}{ticket.status === 'serving' ? ' · please go to the desk' : ''}</span>
      </div>
    )
  }

  const yourTurn = ticket.status === 'serving'
  return (
    <div className={`check-in${yourTurn ? ' check-in-urgent' : ''}`} role={yourTurn ? 'alert' : undefined}>
      {yourTurn ? (
        <>
          <strong>It’s your turn! Check in within {formatSeconds(secondsLeft ?? 0)}</strong>
          <span>Scan the QR code at the desk, or your ticket is marked as a no-show.</span>
        </>
      ) : ticket.canCheckIn ? (
        <>
          <strong>Check in when you arrive</strong>
          <span>Scan the QR code at the desk so staff know you’re here.</span>
        </>
      ) : (
        <>
          <strong>Check in later</strong>
          <span>You can check in at the desk when {MAX_AHEAD} or fewer people are ahead of you ({ticket.peopleAhead} now).</span>
        </>
      )}
      {ticket.canCheckIn && !scanning && <Button onClick={() => setScanning(true)}>Scan QR code to check in</Button>}
      {scanning && <QrScanner onScan={scanned} onClose={() => setScanning(false)} />}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}

export default CheckInPanel
