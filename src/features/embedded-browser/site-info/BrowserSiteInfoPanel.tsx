import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import type { BrowserSiteInfoOverlayProps, BrowserSiteInfoOverlayResult } from '@/service/overlay/types';
import { getDateTimeFormatter, getNumberFormatter } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { SiteInfoCard } from './BrowserSiteInfoPanel.styles';

type Page = 'home' | 'connection' | 'certificate' | 'cookies' | 'settings' | 'about';

export function BrowserSiteInfoPanel({ props, onResolve, onCancel }: {
  props: BrowserSiteInfoOverlayProps;
  onResolve: (result: BrowserSiteInfoOverlayResult) => void;
  onCancel: () => void;
}) {
  const { t, locale } = useI18n();
  const [page, setPage] = useState<Page>('home');
  const [chainIndex, chooseCertificate] = useState(0);
  const heading = useId();
  const chainLabel = useId();
  const card = useRef<HTMLElement>(null);
  const focusNext = useRef('');
  const keyboardNavigation = useRef(false);
  const status = props.security?.status ?? 'unknown';
  const certificates = props.security?.certificates ?? [];
  const certificate = certificates[chainIndex] ?? certificates[0];
  const headingText = page === 'home' ? props.host : t(`browser.siteInfo.${page}`);
  const title = (page === 'connection' || page === 'certificate') ? props.host : undefined;
  const y = `clamp(6px, calc(${props.anchor.bottomFraction * 100}vh + 5px), calc(100vh - 60px))`;
  function visit(next: Page) {
    focusNext.current = next === 'home' || (next === 'connection' && page === 'certificate') ? page : 'back';
    chooseCertificate(0);
    setPage(next);
  }
  useLayoutEffect(() => {
    const target = keyboardNavigation.current && focusNext.current
      ? card.current?.querySelector<HTMLButtonElement>(`[data-site-action="${focusNext.current}"]`) : null;
    (target ?? card.current)?.focus();
  }, [page]);
  const line = (label: string, value: string | number | undefined) => value !== undefined && value !== '' ?
    <><dt>{label}</dt><dd>{value}</dd></> : null;
  function row(action: string, label: string, glyph: ReactNode, click: () => void, note?: string) {
    return <button type="button" className="site-info-row" data-site-action={action} onClick={click}>
      {glyph}<span>{label}{note && <small>{note}</small>}</span><OutlineIcon name="chevron-right" />
    </button>;
  }
  const unavailable = t('browser.siteInfo.unavailable');
  function date(time: number | null) {
    return time == null ? unavailable : getDateTimeFormatter(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(time);
  }
  return <div style={{ position: 'fixed', inset: 0 }} onClick={event => { if (event.target === event.currentTarget) onCancel(); }}>
    <SiteInfoCard ref={card} tabIndex={-1} data-browser-site-panel={page} data-connection-state={status} role="dialog" aria-modal="true" aria-labelledby={heading}
      style={{ top: y, left: `clamp(8px, ${props.anchor.leftFraction * 100}vw, max(8px, calc(100vw - 328px)))`,
        maxHeight: `calc(100vh - ${y} - 6px)` }}
      onPointerDownCapture={() => { keyboardNavigation.current = false; }}
      onKeyDown={event => {
        keyboardNavigation.current = true;
        if (event.key === 'Escape') { event.preventDefault(); onCancel(); return; }
        if (event.key !== 'Tab') return;
        const controls = event.currentTarget.querySelectorAll<HTMLElement>('button, select');
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && (event.target === first || event.target === card.current)) { event.preventDefault(); last?.focus(); }
        if (!event.shiftKey && event.target === last) { event.preventDefault(); first?.focus(); }
      }}>
      <header>
        {page !== 'home' && <button type="button" className="site-info-icon" data-site-action="back" aria-label={t('browser.siteInfo.back')}
          onClick={() => visit(page === 'certificate' ? 'connection' : 'home')}><OutlineIcon name="back" /></button>}
        <h2 id={heading} title={title}>{headingText}</h2>
        <button type="button" className="site-info-icon" data-site-action="close" aria-label={t('browser.siteInfo.close')} onClick={onCancel}>
          <OutlineIcon name="close" variant="rounded" /></button>
      </header>
      {page === 'home' && <>
        {row('connection', t(`browser.siteInfo.${status}`), status === 'secure' ? <OutlineIcon name="lock" variant="rounded" />
          : status === 'unknown' ? <OutlineIcon name="help" /> : <OutlineIcon name="alert" />, () => visit('connection'))}
        {row('cookies', t('browser.siteInfo.cookies'), <OutlineIcon name="cookie" />, () => visit('cookies'))}
        {row('settings', t('browser.siteInfo.settings'), <OutlineIcon name="settings" />, () => visit('settings'))}
        <hr />
        {row('about', t('browser.siteInfo.about'), <OutlineIcon name="browser" />, () => visit('about'), props.title)}
      </>}
      {page === 'connection' && <>
        <div className="site-info-details">
          <strong>{t(`browser.siteInfo.${status}`)}</strong><p>{t(`browser.siteInfo.${status}Detail`)}</p>
          <dl>{line(t('browser.siteInfo.origin'), props.origin)}
            {line(t('browser.siteInfo.protocol'), props.security?.protocol)}
            {line(t('browser.siteInfo.cipher'), props.security?.cipher)}
            {line(t('browser.siteInfo.error'), props.security?.error)}</dl>
        </div>
        {certificate && row('certificate', t('browser.siteInfo.certificate'), <OutlineIcon name="file" />, () => visit('certificate'))}
      </>}
      {page === 'certificate' && <div className="site-info-details">
        {certificates.length > 1 && <><label htmlFor={chainLabel}>{t('browser.siteInfo.chain')}</label>
          <select id={chainLabel} value={certificate ? certificates.indexOf(certificate) : 0}
            onChange={event => chooseCertificate(Number(event.target.value))}>
            {certificates.map((cert, index) => <option key={index} value={index}>{cert.subject || cert.fingerprint256}</option>)}
          </select></>}
        {certificate ? <dl>
          {line(t('browser.siteInfo.subject'), certificate.subject)}
          {line(t('browser.siteInfo.issuer'), certificate.issuer)}
          {line(t('browser.siteInfo.validFrom'), date(certificate.validFrom))}
          {line(t('browser.siteInfo.validTo'), date(certificate.validTo))}
          {line(t('browser.siteInfo.serial'), certificate.serialNumber)}
          {line(t('browser.siteInfo.fingerprint'), certificate.fingerprint256)}
        </dl> : <p>{unavailable}</p>}
      </div>}
      {page === 'about' && <dl className="site-info-details">{line(t('browser.siteInfo.title'), props.title || props.host)}
        {line(t('browser.siteInfo.origin'), props.origin)}</dl>}
      {page === 'cookies' && <><dl className="site-info-details">{line(t('browser.siteInfo.origin'), props.origin)}
        {line(t('browser.siteInfo.cookieCount'), props.cookieCount == null ? unavailable : getNumberFormatter(locale).format(props.cookieCount))}</dl>
        {row('open-cookies', t('browser.siteInfo.manageCookies'), <OutlineIcon name="cookie" />, () => onResolve({ type: 'open-cookies' }))}</>}
      {page === 'settings' && <><dl className="site-info-details">{line(t('browser.siteInfo.origin'), props.origin)}
        {line(t('browser.siteInfo.fileSystem'), props.security ? t(`browser.siteInfo.${props.security.fileSystemPermission}`) : unavailable)}</dl>
        {row('open-settings', t('browser.siteInfo.openSettings'), <OutlineIcon name="settings" />, () => onResolve({ type: 'open-settings' }))}</>}
    </SiteInfoCard>
  </div>;
}
