import winston from 'winston';
import util from 'node:util';
// eslint-disable-next-line import-js/no-extraneous-dependencies
import { app } from 'electron';
import { join } from 'node:path';
// eslint-disable-next-line import-js/no-extraneous-dependencies
import type { TransformableInfo } from 'logform';

import { redactPatientIdentifiers } from './endocare/redact.js';


// https://mifi.no/blog/winston-electron-logger/

// https://github.com/winstonjs/winston/issues/1427
const combineMessageAndSplat = () => ({
  transform(info: TransformableInfo) {
    // eslint-disable-next-line unicorn-js/no-unreadable-object-destructuring -- TODO fix (new rule in @mifi/lint-config)
    const { [Symbol.for('splat')]: args = [], message } = info;
    // @ts-expect-error incorrect type
    // eslint-disable-next-line no-param-reassign
    info.message = util.format(message, ...args);
    return info;
  },
});

const createLogger = () => winston.createLogger({
  format: winston.format.combine(
    winston.format.timestamp(),
    combineMessageAndSplat(),
    // Redact last, after splat has been folded into the message, so that a
    // patient directory passed as an argument is caught as well as one
    // written into the message itself. Both transports go through this.
    winston.format.printf((info) => redactPatientIdentifiers(`${info['timestamp']} ${info.level}: ${info.message}`)),
  ),
});

const logDirPath = app.isPackaged ? app.getPath('userData') : '.';
export const logFilePath = join(logDirPath, 'app.log');

const logger = createLogger();
logger.add(new winston.transports.Console());
logger.add(new winston.transports.File({ level: 'debug', filename: logFilePath, options: { flags: 'a' }, maxsize: 1e6, maxFiles: 100, tailable: true }));

export default logger;
