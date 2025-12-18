/**
 * Production logger that prefixes all logs with "Miraista:"
 * Makes it easy to filter logs from APK: adb logcat | grep Miraista
 */

const PREFIX = 'Miraista:';

export const logger = {
  log: (...args: any[]) => {
    console.log(PREFIX, ...args);
  },
  
  error: (...args: any[]) => {
    console.error(PREFIX, ...args);
  },
  
  warn: (...args: any[]) => {
    console.warn(PREFIX, ...args);
  },
  
  info: (...args: any[]) => {
    console.log(PREFIX, ...args);
  },
  
  debug: (...args: any[]) => {
    if (__DEV__) {
      console.log(PREFIX, '[DEBUG]', ...args);
    }
  },
};
