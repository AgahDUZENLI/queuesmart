// Admin profile: the admin's own name and phone (PUT /api/profile/me) and the
// name of the place they run (PUT /api/places/mine). The email is the login and
// the join code never changes, so both are shown but can't be edited.
import { useEffect, useState } from 'react'
import Button from '../../components/Button'
import TextInput from '../../components/TextInput'
import { getMyPlace, getProfile, renameMyPlace, updateProfile } from '../../api'
import { checkName, checkPhone, hasErrors } from '../../utils/validation'

function AdminProfile({ onPlaceRenamed }) {
  const [form, setForm] = useState(null)
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [errors, setErrors] = useState({})
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    Promise.all([getProfile(), getMyPlace()])
      .then(([{ profile }, { place }]) => {
        setEmail(profile.email)
        setCode(String(place.id))
        setForm({ firstName: profile.firstName, lastName: profile.lastName, phone: profile.phone || '', placeName: place.name })
      })
      .catch((error) => setErrors({ form: error.message }))
  }, [])

  const setField = (field) => (value) => { setSaved(false); setForm((current) => ({ ...current, [field]: value })) }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaved(false)
    const newErrors = {
      firstName: checkName(form.firstName, 'First name'),
      lastName: checkName(form.lastName, 'Last name'),
      phone: checkPhone(form.phone),
      placeName: checkName(form.placeName, 'Place name'),
    }
    setErrors(newErrors)
    if (hasErrors(newErrors)) return

    try {
      const profile = await updateProfile({ firstName: form.firstName, lastName: form.lastName, phone: form.phone })
      const { place } = await renameMyPlace(form.placeName)
      setForm({ firstName: profile.firstName, lastName: profile.lastName, phone: profile.phone || '', placeName: place.name })
      onPlaceRenamed(place.name)
      setSaved(true)
    } catch (error) {
      const fields = { ...error.fields }
      if (fields.name) fields.placeName = fields.name
      setErrors({ ...fields, form: hasErrors(fields) ? '' : error.message })
    }
  }

  return (
    <>
      <div className="admin-page-heading">
        <div>
          <h1>Profile</h1>
          <p>Your name and contact details, and the name people see for your place.</p>
        </div>
      </div>
      {errors.form && <p className="error" role="alert">{errors.form}</p>}
      {!form && !errors.form && <p role="status">Loading your profile…</p>}
      {form && (
        <form className="admin-profile" onSubmit={handleSubmit} noValidate>
          <section className="admin-section">
            <h2>You</h2>
            <div className="admin-field-grid">
              <TextInput id="admin-first-name" label="First name" value={form.firstName} onChange={setField('firstName')} required maxLength={50} error={errors.firstName} />
              <TextInput id="admin-last-name" label="Last name" value={form.lastName} onChange={setField('lastName')} required maxLength={50} error={errors.lastName} />
            </div>
            <TextInput id="admin-phone" label="Phone (optional)" type="tel" value={form.phone} onChange={setField('phone')} placeholder="555-123-4567" maxLength={20} error={errors.phone} />
            <div className="field">
              <span>Email</span>
              <p><strong>{email}</strong></p>
              <span className="hint">This is your sign-in email, so it can’t be changed here.</span>
            </div>
          </section>
          <section className="admin-section">
            <h2>Your place</h2>
            <TextInput id="admin-place-name" label="Place name" value={form.placeName} onChange={setField('placeName')} required maxLength={50} error={errors.placeName} hint="Shown to people when they join, and on your window poster." />
            <div className="field">
              <span>Join code</span>
              <p><strong>{code}</strong></p>
              <span className="hint">The code stays the same, so printed posters keep working.</span>
            </div>
          </section>
          <Button type="submit">Save changes</Button>
          {saved && <p role="status" className="admin-saved">Saved.</p>}
        </form>
      )}
    </>
  )
}

export default AdminProfile
