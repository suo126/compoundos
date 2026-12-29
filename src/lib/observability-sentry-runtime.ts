'use client';

// Minimal re-export shim so bundlers statically tree-shake @sentry/replay,
// @sentry/feedback, and unused tracing integrations out of the async client chunk.
export { captureException, init } from '@sentry/browser';
