// Shows the admin's join code and QR code. "Print poster" prints a full-page
// sign for the window or front desk: people scan the QR code to open QueueSmart
// with the code filled in, or type the code on "Join a queue".
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { QRCodeSVG } from 'qrcode.react'
import { getMyPlace } from '../../api'

// Only the poster prints while this class is on <body> (see admin.css)
function printPoster() {
  document.body.classList.add('printing-poster')
  const done = () => {
    document.body.classList.remove('printing-poster')
    window.removeEventListener('afterprint', done)
  }
  window.addEventListener('afterprint', done)
  window.print()
}

function JoinPoster({ place, joinLink }) {
  const site = joinLink.replace(/^https?:\/\//, '').replace(/\/?\?.*$/, '')
  return (
    <div className="join-poster" aria-hidden="true">
      <p className="join-poster-brand">QueueSmart</p>
      <h1 className="join-poster-title">Skip the line.<br />Join from your phone.</h1>
      <p className="join-poster-place">{place.name}</p>

      <div className="join-poster-qr">
        <QRCodeSVG value={joinLink} size={480} level="H" marginSize={0} />
      </div>
      <p className="join-poster-scan">Scan with your phone camera</p>

      <p className="join-poster-or"><span>or go to {site} and enter</span></p>
      <p className="join-poster-code">
        {String(place.id).split('').map((digit, index) => <span key={index}>{digit}</span>)}
      </p>

      <ol className="join-poster-steps">
        <li><strong>1</strong>Scan or enter the code</li>
        <li><strong>2</strong>Pick a service</li>
        <li><strong>3</strong>We&rsquo;ll notify you when it&rsquo;s your turn</li>
      </ol>
      <p className="join-poster-foot">See your place in line and a live wait time. No app to install.</p>
    </div>
  )
}

function JoinCodeCard() {
  const [myPlace, setMyPlace] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    getMyPlace().then(setMyPlace).catch((err) => setError(err.message))
  }, [])

  if (error) return <section className="admin-section join-code-card"><p className="error">{error}</p></section>
  if (!myPlace) return null

  return (
    <section className="admin-section join-code-card" aria-label="Join code">
      <QRCodeSVG value={myPlace.joinLink} size={128} />
      <div>
        <h2>Join code</h2>
        <p className="join-code">{myPlace.place.id}</p>
        <p className="admin-muted">
          People add {myPlace.place.name} by entering this code on “Join a queue”, or by scanning the QR code.
        </p>
        <button className="admin-text-action" type="button" onClick={printPoster}>Print poster</button>
      </div>
      {createPortal(<JoinPoster place={myPlace.place} joinLink={myPlace.joinLink} />, document.body)}
    </section>
  )
}

export default JoinCodeCard
