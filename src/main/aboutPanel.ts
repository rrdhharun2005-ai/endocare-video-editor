import type { AboutPanelOptionsOptions } from 'electron';
// eslint-disable-next-line import-js/no-extraneous-dependencies
import { app } from 'electron';
import { t } from 'i18next';

import { appName, copyrightYear } from './common.js';
import { isLinux } from './util.js';
import isStoreBuild from './isStoreBuild.js';


export function getAboutPanelOptions() {
  const appVersion = app.getVersion();

  const aboutPanelLines = [
    // Endocare: the upstream project URL and the decoration on the copyright
    // line are gone; this is an internal hospital tool, not the LosslessCut
    // product. The copyright itself and the modification notice below are
    // required by GPL-2.0-only and must stay.
    `${t('Copyright')} © 2016-${copyrightYear} Mikael Finstad`,
    '',
    // GPL-2.0-only requires that modified versions say so, and the upstream
    // copyright above must stay. Do not remove either line.
    t('Based on LosslessCut, modified for ENDOCARE. Licensed under GPL-2.0-only.'),
  ];

  const aboutPanelOptions: AboutPanelOptionsOptions = {
    applicationName: appName,
    copyright: aboutPanelLines.join('\n'),
    version: '', // not very useful (supported on MacOS only, and same as applicationVersion)
  };

  // https://github.com/electron/electron/issues/18918
  // https://github.com/mifi/lossless-cut/issues/1537
  if (isLinux) {
    aboutPanelOptions.applicationVersion = appVersion;
  } else if (isStoreBuild) {
    // https://github.com/mifi/lossless-cut/issues/1882
    aboutPanelOptions.applicationVersion = t('{{appStoreType}} edition, based on GitHub v{{appVersion}}', { appStoreType: process.windowsStore ? 'Microsoft Store' : 'App Store', appVersion });
  }

  return aboutPanelOptions;
}
