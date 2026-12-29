import i18n from 'i18next';
import { Trans } from 'react-i18next';

import CopyClipboardButton from './components/CopyClipboardButton';
import { isMasBuild, isWindowsStoreBuild, isExecaError, appVersion, appPath } from './util';
import getSwal from './swal';

const remote = window.require('@electron/remote');
const { platform, arch } = remote.require('./index.js');


// This cannot be a radix dialog, because it needs to be called even if the React tree is broken.
export function openSendReportDialog({ err, message, state }: {
  err?: unknown | undefined,
  message?: string,
  state?: unknown,
}) {
  /*
    Endocare: upstream sends people to GitHub discussions, Discord, a public
    bug tracker or the upstream author's personal email. The report below
    carries the app state, and in this app that includes the paths of patient
    folders, which are named after the MRN. Publishing one would disclose
    patient identifiers, so this version names no outside destination at all.
  */
  const reportInstructions = (
    <>
      <p>{i18n.t('Send this report to your own IT or support team.')}</p>
      <p style={{ fontWeight: 600 }}>
        {i18n.t('It may contain patient identifiers, such as folder names taken from the MRN. Do not post it anywhere outside the hospital, and remove anything identifying before you send it.')}
      </p>
    </>
  );

  const errorText = (() => {
    if (err == null) return 'No error occurred.';
    // eslint-disable-next-line @typescript-eslint/no-base-to-string -- err can be anything
    return err instanceof Error ? err.stack : String(err);
  })();

  const jsonReport = JSON.stringify({
    err: isExecaError(err) && {
      code: err.code,
      isTerminated: err.isTerminated,
      failed: err.failed,
      timedOut: err.timedOut,
      isCanceled: err.isCanceled,
      exitCode: err.exitCode,
      signal: err.signal,
      signalDescription: err.signalDescription,
    },

    state,

    appPath,
    platform,
    arch,
    version: appVersion,
    isWindowsStoreBuild,
    isMasBuild,
  }, null, 2);

  const lines = [
    ...(message != null ? [message] : []),
    errorText,
    '',
    'App state:',
    jsonReport,
  ];

  const text = lines.join('\n');

  getSwal().ReactSwal.fire({
    showCloseButton: true,
    title: i18n.t('Send problem report'),
    showConfirmButton: false,
    html: (
      <div style={{ textAlign: 'left', overflow: 'auto', maxHeight: 300, overflowY: 'auto' }}>
        {reportInstructions}

        <p style={{ marginBottom: 0 }}><Trans>Include the following text:</Trans> <CopyClipboardButton text={text} /></p>

        <div style={{ fontWeight: 600, fontSize: '.75em', fontFamily: 'monospace', whiteSpace: 'pre-wrap', color: 'var(--gray-11)', backgroundColor: 'var(--gray-3)', padding: '.3em' }} contentEditable suppressContentEditableWarning>
          {text}
        </div>
      </div>
    ),
  });
}
