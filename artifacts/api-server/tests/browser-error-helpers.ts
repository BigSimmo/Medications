import { expect, type ConsoleMessage, type Page } from '@playwright/test';

interface BrowserErrorCapture {
  consoleErrors: string[];
  pageErrors: string[];
}

const BENIGN_CONSOLE_ERROR_PATTERNS = [
  /\bnet::ERR_ABORTED\b/i,
  /\bAbortError\b.*\babort/i,
  /\bThe operation was aborted\b/i,
];

function isBenignConsoleError(message: string): boolean {
  return BENIGN_CONSOLE_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

function formatConsoleMessage(message: ConsoleMessage): string {
  return message.text();
}

export function captureBrowserErrors(page: Page): BrowserErrorCapture {
  const capture: BrowserErrorCapture = { consoleErrors: [], pageErrors: [] };
  page.on('console', (message) => {
    if (message.type() === 'error') capture.consoleErrors.push(formatConsoleMessage(message));
  });
  page.on('pageerror', (error) => capture.pageErrors.push(error.message));
  return capture;
}

export function expectNoUnexpectedBrowserErrors(capture: BrowserErrorCapture, context: string): void {
  expect(capture.pageErrors, `${context}: browser page errors`).toEqual([]);
  const unexpectedConsoleErrors = capture.consoleErrors.filter((message) => !isBenignConsoleError(message));
  expect(unexpectedConsoleErrors, `${context}: unexpected browser console errors`).toEqual([]);
}
