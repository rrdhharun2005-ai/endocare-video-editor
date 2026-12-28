/**
A strip showing which patient and procedure the editor is working on.

It is always visible once a procedure is open, because the cost of editing the
wrong patient's video is high and a title bar is easy to ignore. Channels are
listed so it is obvious that all four directories exist.

Not covered by tests: this project has no DOM test tooling, and adding one
would mean a new dependency in upstream's manifest. The logic it renders is
tested separately in session.test.ts and api.test.ts.
*/

import { memo } from 'react';
import { useTranslation } from 'react-i18next';

import type { ProcedureLaunchState } from './useProcedureLaunch';
import styles from './ProcedureBar.module.css';

function ProcedureBar({ procedure, starting, error, blocked, clearError }: ProcedureLaunchState) {
  const { t } = useTranslation();

  if (error != null || blocked != null) {
    return (
      <div className={`${styles['bar']} ${styles['problem']}`} role="alert">
        <span>{blocked ?? error}</span>
        <button type="button" className={styles['dismiss']} onClick={clearError}>
          {t('Dismiss')}
        </button>
      </div>
    );
  }

  if (starting) {
    return (
      <div className={styles['bar']}>
        <span>{t('Starting procedure…')}</span>
      </div>
    );
  }

  if (procedure == null) return null;

  return (
    <div className={styles['bar']}>
      <span className={styles['patient']}>
        {procedure.patientName ?? procedure.patientId}
      </span>
      <span className={styles['meta']}>
        {procedure.patientName != null && `${procedure.patientId} · `}
        {t('Order')} {procedure.hisOrderId}
        {procedure.procedureType != null && ` · ${procedure.procedureType}`}
      </span>

      <div className={styles['channels']}>
        {procedure.channels.map((channel) => (
          <span key={channel.channel} className={styles['channel']} title={channel.relativePath}>
            {channel.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export default memo(ProcedureBar);
