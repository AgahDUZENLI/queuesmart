import { useEffect, useState } from 'react'
import './admin.css'
import AdminDashboard from './AdminDashboard'
import QueueManagement from './QueueManagement'
import AdminHistory from './AdminHistory'
import AdminReports from './AdminReports'
import ServiceManagement from './ServiceManagement'
import AdminProfile from './AdminProfile'
import * as api from '../../api'
import { signOut } from '../../api'

const TABS = { overview: 'Overview', queues: 'Queues', services: 'Services', history: 'History', reports: 'Reports', profile: 'Profile' }

const emptyService = {
  name: '',
  description: '',
  duration: '',
  maxInLine: 25,
  priority: 'Normal',
  status: 'Open',
  opens: '09:00',
  closes: '16:30',
  appointments: false,
}

function AdminWorkspace({ goTo, initialPage = 'overview' }) {
  const [activePage, setActivePage] = useState(initialPage)
  const [services, setServices] = useState([])
  const [selectedServiceId, setSelectedServiceId] = useState(null)
  const [showAllQueues, setShowAllQueues] = useState(true)
  const [draft, setDraft] = useState({ ...emptyService })
  const [editing, setEditing] = useState(false)
  const [placeName, setPlaceName] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const today = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())
  const selectedService = services.find((service) => service.id === selectedServiceId) ?? services[0]

  async function refreshQueues() {
    const result = await api.getAdminQueues()
    setError('')
    setServices(result.services)
    setPlaceName(result.place?.name || '')
    setSelectedServiceId((current) => (
      result.services.some((service) => service.id === current) ? current : result.services[0]?.id ?? null
    ))
  }

  useEffect(() => {
    let active = true
    api.getAdminQueues()
      .then((result) => {
        if (!active) return
        setServices(result.services)
        setPlaceName(result.place?.name || '')
        setError('')
        setSelectedServiceId(result.services[0]?.id ?? null)
      })
      .catch((loadError) => {
        if (active) setError(loadError.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    const intervalId = setInterval(() => {
      api.getAdminQueues()
        .then((result) => {
          if (!active) return
          setServices(result.services)
          setPlaceName(result.place?.name || '')
        })
        .catch((refreshError) => {
          if (active) setError(refreshError.message)
        })
    }, 5000)
    return () => {
      active = false
      clearInterval(intervalId)
    }
  }, [])

  function openEditor(service) {
    setSelectedServiceId(service?.id ?? null)
    setDraft(service ? { ...emptyService, ...service } : { ...emptyService })
    setEditing(true)
    setError('')
  }

  async function updateService(serviceId, updates) {
    setError('')
    try {
      await api.updateService(serviceId, updates)
      await refreshQueues()
    } catch (updateError) {
      setError(updateError.message)
    }
  }

  async function saveService(event) {
    event.preventDefault()
    const values = {
      name: draft.name,
      description: draft.description,
      duration: Number(draft.duration),
      maxInLine: Number(draft.maxInLine),
      priority: draft.priority,
      status: draft.status,
      opens: draft.opens,
      closes: draft.closes,
      appointments: draft.appointments,
    }

    setError('')
    try {
      const result = selectedServiceId
        ? await api.updateService(selectedServiceId, values)
        : await api.createService(values)
      await refreshQueues()
      const service = result.service
      if (service) setSelectedServiceId(service.id)
      setEditing(false)
    } catch (saveError) {
      setError(saveError.message)
    }
  }

  async function deleteService() {
    if (!selectedServiceId) {
      setEditing(false)
      return
    }
    // Warn before deleting, especially when people are still in line
    const service = services.find((item) => item.id === selectedServiceId)
    const inLine = (service?.waiting || 0) + (service?.nowServing ? 1 : 0)
    const name = service?.name || 'this service'
    const warning = inLine > 0
      ? `${inLine} ${inLine === 1 ? 'person is' : 'people are'} in line for ${name}. Deleting it will cancel their tickets and notify them. Delete anyway?`
      : `Delete ${name}? Its past visits stay in History and Reports.`
    if (!window.confirm(warning)) return

    setError('')
    try {
      await api.deleteService(selectedServiceId)
      await refreshQueues()
      setEditing(false)
    } catch (deleteError) {
      setError(deleteError.message)
    }
  }

  async function runQueueAction(action) {
    setError('')
    try {
      await action()
      await refreshQueues()
    } catch (actionError) {
      setError(actionError.message)
    }
  }

  function navigateTo(page) {
    setActivePage(page)
    if (page === 'services' && !selectedServiceId && services[0]) openEditor(services[0])
  }

  function createService() {
    navigateTo('services')
    openEditor(null)
  }

  const totalWaiting = services.reduce((total, service) => total + service.waiting, 0)
  const openServices = services.filter((service) => service.status === 'Open').length
  // Average estimated wait for a new arrival, across the open services
  const openWithEstimate = services.filter((service) => service.status === 'Open')
  const averageEstimatedWait = openWithEstimate.length
    ? Math.round(openWithEstimate.reduce((total, service) => total + service.wait, 0) / openWithEstimate.length)
    : null
  // Average time people actually waited today, across every service (weighted by people called)
  const calledToday = services.reduce((total, service) => total + (service.calledToday || 0), 0)
  const averageWait = calledToday
    ? Math.round(services.reduce((total, service) => total + (service.averageWaitToday || 0) * (service.calledToday || 0), 0) / calledToday)
    : null
  const currentlyServing = services.filter((service) => service.nowServing).length
  const averageDuration = services.length
    ? Math.round(services.reduce((total, service) => total + service.averageDuration, 0) / services.length)
    : 0

  return (
    <div className="admin-shell">
      <header className="admin-nav">
        <a className="admin-brand" href="#overview" onClick={(event) => { event.preventDefault(); navigateTo('overview') }}>
          QueueSmart
        </a>
        <nav className="admin-tabs" aria-label="Administrator navigation">
          {Object.entries(TABS).map(([page, label]) => (
            <button key={page} type="button" className={activePage === page ? 'admin-tab active' : 'admin-tab'} onClick={() => navigateTo(page)}>
              {label}
            </button>
          ))}
        </nav>
        <div className="admin-account">
          <span>{placeName || 'Administrator'}</span>
          <button className="admin-signout" type="button" onClick={() => { signOut(); goTo('admin-sign-in') }}>Sign out</button>
        </div>
      </header>

      <main className="admin-main">
        {error && <p className="error" role="alert">{error}</p>}
        {loading ? <p role="status">Loading queue data…</p> : (
          <>
            {activePage === 'overview' && (
              <AdminDashboard
                services={services}
                today={`${placeName} · ${today}`}
                totalWaiting={totalWaiting}
                openServices={openServices}
                averageWait={averageWait}
                averageEstimatedWait={averageEstimatedWait}
                currentlyServing={currentlyServing}
                averageDuration={averageDuration}
                onCreate={createService}
                onManage={(serviceId) => { setSelectedServiceId(serviceId); setShowAllQueues(false); navigateTo('queues') }}
                onToggleStatus={(service) => updateService(service.id, { status: service.status === 'Open' ? 'Paused' : 'Open' })}
                onServeNext={(serviceId) => runQueueAction(() => api.serveNext(serviceId))}
                onComplete={(serviceId) => runQueueAction(() => api.completeServing(serviceId))}
                onNoShow={(serviceId) => runQueueAction(() => api.markNoShow(serviceId))}
                onArrived={(serviceId) => runQueueAction(() => api.staffCheckIn(serviceId))}
              />
            )}
            {activePage === 'queues' && (
              <QueueManagement
                services={services}
                selectedService={selectedService}
                showAllQueues={showAllQueues}
                nowServing={selectedService?.nowServing}
                onSelectService={(serviceId) => {
                  setShowAllQueues(serviceId === 'all')
                  if (serviceId !== 'all') setSelectedServiceId(Number(serviceId))
                }}
                onUpdateService={updateService}
                onServeNext={() => runQueueAction(() => api.serveNext(selectedService.id))}
                onComplete={() => runQueueAction(() => api.completeServing(selectedService.id))}
                onNoShow={() => runQueueAction(() => api.markNoShow(selectedService.id))}
                onArrived={() => runQueueAction(() => api.staffCheckIn(selectedService.id))}
                onMoveQueue={(ticketId, position) => runQueueAction(() => api.updateQueueTicket(selectedService.id, ticketId, { position }))}
                onUpdatePriority={(ticketId, priority) => runQueueAction(() => api.updateQueueTicket(selectedService.id, ticketId, { priority }))}
                onRemoveFromQueue={(ticketId) => runQueueAction(() => api.removeQueueTicket(ticketId))}
                onCreateService={createService}
              />
            )}
            {activePage === 'history' && <AdminHistory />}
            {activePage === 'reports' && <AdminReports services={services} />}
            {activePage === 'profile' && <AdminProfile onPlaceRenamed={setPlaceName} />}
            {activePage === 'services' && (
              <ServiceManagement
                services={services}
                selectedService={selectedService}
                selectedServiceId={selectedServiceId}
                draft={draft}
                editing={editing}
                onOpenEditor={openEditor}
                onDraftChange={(field, value) => setDraft((current) => ({ ...current, [field]: value }))}
                onSave={saveService}
                onCancel={() => setEditing(false)}
                onDelete={deleteService}
              />
            )}
          </>
        )}
      </main>
    </div>
  )
}

export default AdminWorkspace
