/**
Shows the stills captured from the recording, newest first, down the side of
the player.

VisualScopy puts captured images beside the video as they are taken, so the
doctor can see what will go into the report without leaving the player. This is
that panel. Clicking a capture seeks back to the moment it was taken, which is
how a doctor checks whether a still is the one they wanted.

Not covered by tests: this project has no DOM test tooling, and adding one
would mean a new dependency in upstream's manifest. The list logic it renders
is tested separately in captures.test.ts.
*/

import { memo } from 'react';
import { useTranslation } from 'react-i18next';

import type { Capture } from './captures';
import { captureFileName } from './captures';
import styles from './CapturePanel.module.css';

function CapturePanel({ captures, toFileUrl, onSeek, onRemove, formatTime }: {
  captures: readonly Capture[],
  toFileUrl: (path: string) => string,
  onSeek: (time: number) => void,
  onRemove: (path: string) => void,
  formatTime: (time: number) => string,
}) {
  const { t } = useTranslation();

  return (
    <aside className={styles['panel']} aria-label={t('Captured images')}>
      <div className={styles['head']}>
        <div className={styles['title']}>{t('Captures')}</div>
        <div className={styles['count']}>
          {captures.length === 0 ? t('None yet') : t('{{count}} image(s)', { count: captures.length })}
        </div>
      </div>

      {captures.length === 0 ? (
        <p className={styles['empty']}>
          {t('Stills you capture while reviewing appear here, and are written into the procedure folder.')}
        </p>
      ) : (
        <div className={styles['list']}>
          {captures.map(({ path, time }) => (
            <button
              key={path}
              type="button"
              className={styles['item']}
              onClick={() => onSeek(time)}
              title={captureFileName(path)}
            >
              <img className={styles['thumb']} src={toFileUrl(path)} alt={t('Capture at {{time}}', { time: formatTime(time) })} />
              <span className={styles['meta']}>
                <span className={styles['time']}>{formatTime(time)}</span>
                <span
                  className={styles['remove']}
                  role="button"
                  tabIndex={0}
                  aria-label={t('Remove from this list')}
                  onClick={(e) => { e.stopPropagation(); onRemove(path); }}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); onRemove(path); } }}
                >
                  {t('Hide')}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </aside>
  );
}

export default memo(CapturePanel);
