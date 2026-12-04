// Admin view of whether the person being served has checked in (2-minute limit after "Call next")
import useSecondsLeft, { formatSeconds } from '../../hooks/useSecondsLeft'

function CheckInStatus({ serving, onArrived }) {
  const secondsLeft = useSecondsLeft(serving.checkInDeadline)
  if (!serving.checkInDeadline) return <p className="check-in-badge">✓ Checked in</p>
  return (
    <p className="check-in-waiting">
      Waiting for check-in · {formatSeconds(secondsLeft ?? 0)} left, then no-show{' '}
      <button type="button" className="admin-text-action" onClick={onArrived}>They’re here: check in</button>
    </p>
  )
}

export default CheckInStatus
