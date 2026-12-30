import i18n from 'i18next';

import { runFfmpegStartupCheck, getFfmpegPath } from './ffmpeg';
import { openSendReportDialog } from './reporting';
import { isMasBuild } from './util';


/*
  Endocare: upstream fetched a banner config from the upstream author's server on
  every launch and rendered whatever URL it returned inside an iframe on the
  start screen, with a click handler opening a second URL in the browser. Both
  URLs were chosen by a third party at runtime, so what a clinician saw there
  could change at any time without a new build. Removed: a clinical workstation
  should not render remote third-party content, and should not announce each
  launch to an outside server.
*/

export async function runStartupCheck({ customFfPath, onError }: { customFfPath: string | undefined, onError: (error: { title: string, message: string }) => void }) {
  try {
    return await runFfmpegStartupCheck();
  } catch (err) {
    if (err instanceof Error && !isMasBuild) {
      if ('code' in err && err.code === 'ENOENT') {
        onError({
          title: i18n.t('Fatal: FFmpeg executable not found'),
          message: [
            i18n.t('Make sure that the FFmpeg executable exists:'),
            '',
            getFfmpegPath(),
            ...(customFfPath != null ? [
              '',
              i18n.t('You have configured a custom FFmpeg directory. You may change or reset it in Settings.'),
            ] : []),
          ].join('\n'),
        });
        return undefined;
      }

      if ('code' in err && typeof err.code === 'string' && ['EPERM', 'EACCES', 'ENOENT'].includes(err.code)) {
        onError({
          title: i18n.t('Fatal: FFmpeg not accessible'),
          message: [
            i18n.t('Error code: {{errorCode}}. This could mean that anti-virus or something else is blocking the execution of FFmpeg. Make sure the following file exists and is executable:', { errorCode: err.code }),
            '',
            getFfmpegPath(),
            '',
            i18n.t('Read more: {{url}}', { url: 'https://github.com/mifi/lossless-cut/issues/1114' }),
          ].join('\n'),
        });
        return undefined;
      }
    }

    openSendReportDialog({ message: i18n.t('FFmpeg is non-functional'), err });
    return undefined;
  }
}
