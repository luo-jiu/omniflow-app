import React from 'react'
import { subscribeCredentialAutoFilled, subscribeCredentialCaptured } from '../services/embedded-browser-password.api'
import EmbeddedBrowserAutoFillBar from './EmbeddedBrowserAutoFillBar'
import EmbeddedBrowserPasswordSaveBar from './EmbeddedBrowserPasswordSaveBar'

export default function BrowserCredentialBars({ tabId }: { tabId?: string | null }) {
  const [offer, setOffer] = React.useState<EmbeddedBrowserCapturedCredentialEvent | null>(null)
  const [filled, setFilled] = React.useState<EmbeddedBrowserAutoFilledEvent | null>(null)
  React.useEffect(() => {
    if (!tabId) return
    const stopOffers = subscribeCredentialCaptured(event => { if (event.tabId === tabId) setOffer(event) })
    const stopFills = subscribeCredentialAutoFilled(event => { if (event.tabId === tabId) setFilled(event) })
    const stopNavigation = window.electronEmbeddedBrowser?.onStateChange(event => {
      if (event.tabId === tabId && (event.details === 'did-navigate' || event.details?.startsWith('render-process-gone:'))) {
        setFilled(null)
      }
    })
    return () => { stopOffers(); stopFills(); stopNavigation?.() }
  }, [tabId])
  React.useEffect(() => {
    if (!offer) return
    const timer = setTimeout(() => setOffer(null), 60_000)
    return () => clearTimeout(timer)
  }, [offer])
  if (offer?.tabId === tabId && offer) return <EmbeddedBrowserPasswordSaveBar key={offer.credentialRequestId}
    {...offer} onDismiss={() => setOffer(current => current === offer ? null : current)} />
  if (filled?.tabId === tabId && filled) return <EmbeddedBrowserAutoFillBar key={filled.documentId}
    {...filled} onDismiss={() => setFilled(null)} onUsernameFilled={username =>
      setFilled(current => current?.documentId === filled.documentId ? { ...current, filledUsername: username } : current)} />
  return null
}
