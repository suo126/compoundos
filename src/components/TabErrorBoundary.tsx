'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RotateCcw, Trash2, WifiOff } from 'lucide-react';
import {
  clearCompoundOsCorruptedCache,
  isChunkLoadError,
} from '@/lib/storage-hygiene';
import { captureClientException } from '@/lib/observability-client';

interface TabErrorBoundaryProps {
  tabName: string;
  onResetToToday?: () => void;
  children: ReactNode;
}

interface TabErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
  message: string;
}

export class TabErrorBoundary extends Component<
  TabErrorBoundaryProps,
  TabErrorBoundaryState
> {
  state: TabErrorBoundaryState = { hasError: false, isChunkError: false, message: '' };

  static getDerivedStateFromError(error: Error): TabErrorBoundaryState {
    return {
      hasError: true,
      isChunkError: isChunkLoadError(error),
      message: error?.message || '当前模块发生渲染异常',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[TabErrorBoundary:${this.props.tabName}]`, error, info.componentStack);
    captureClientException(error, {
      tags: { boundary: 'tab', tab: this.props.tabName },
      extra: { componentStack: info.componentStack },
    });
  }

  componentDidUpdate(prevProps: TabErrorBoundaryProps) {
    if (prevProps.tabName !== this.props.tabName && this.state.hasError) {
      this.setState({ hasError: false, isChunkError: false, message: '' });
    }
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const offline =
      typeof navigator !== 'undefined' && navigator.onLine === false;
    const isOfflineChunk = this.state.isChunkError || offline;

    return (
      <section
        role="alert"
        className="tactile-card mx-auto my-6 max-w-lg rounded-[24px] border-coral-accent/35 p-6 text-center"
      >
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-coral-accent/15 text-coral-ink">
          {isOfflineChunk ? (
            <WifiOff className="h-5 w-5 text-amber-ink" />
          ) : (
            <AlertTriangle className="h-5 w-5" />
          )}
        </div>
        <h2 className="text-base font-bold text-ink">
          {isOfflineChunk ? '离线模式下该专栏暂未缓存' : '当前专栏渲染中断'}
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
          {isOfflineChunk
            ? '当前处于离线状态且该专栏分包尚未缓存，请恢复网络后重试，或返回已缓存的「今日总览」。'
            : this.state.message}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, isChunkError: false, message: '' })}
            className="btn-primary inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重试当前栏目
          </button>
          {!isOfflineChunk && (
            <button
              type="button"
              onClick={() => {
                clearCompoundOsCorruptedCache();
                this.setState({ hasError: false, isChunkError: false, message: '' });
              }}
              className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium"
            >
              <Trash2 className="h-3.5 w-3.5" />
              清理损坏本地缓存
            </button>
          )}
          {this.props.onResetToToday && (
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, isChunkError: false, message: '' });
                this.props.onResetToToday?.();
              }}
              className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium"
            >
              <Home className="h-3.5 w-3.5" />
              回到今日总览
            </button>
          )}
        </div>
      </section>
    );
  }
}
