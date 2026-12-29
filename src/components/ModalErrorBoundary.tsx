'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw, Trash2, WifiOff, X } from 'lucide-react';
import {
  clearCompoundOsCorruptedCache,
  isChunkLoadError,
} from '@/lib/storage-hygiene';
import { captureClientException } from '@/lib/observability-client';
import { ModalShell } from './ModalShell';

interface ModalErrorBoundaryProps {
  modalName: string;
  open: boolean;
  onClose?: () => void;
  /** PinGate 等强制认证弹窗不可随意关闭 */
  closeDisabled?: boolean;
  children: ReactNode;
}

interface ModalErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
  message: string;
}

/**
 * 独立动态弹窗错误边界：
 * 拦截离线态未缓存的 next/dynamic() ChunkLoadError 或弹窗内部异常，
 * 避免打崩整个 AppShell 与侧边栏，并提供原地重试与安全关闭能力。
 */
export class ModalErrorBoundary extends Component<
  ModalErrorBoundaryProps,
  ModalErrorBoundaryState
> {
  state: ModalErrorBoundaryState = {
    hasError: false,
    isChunkError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ModalErrorBoundaryState {
    const chunkErr = isChunkLoadError(error);
    return {
      hasError: true,
      isChunkError: chunkErr,
      message: error?.message || '弹窗组件加载失败',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(
      `[ModalErrorBoundary:${this.props.modalName}]`,
      error,
      info.componentStack,
    );
    captureClientException(error, {
      tags: { boundary: 'modal', modal: this.props.modalName },
      extra: { componentStack: info.componentStack },
    });
  }

  componentDidUpdate(prevProps: ModalErrorBoundaryProps) {
    if (!this.props.open && prevProps.open && this.state.hasError) {
      this.setState({ hasError: false, isChunkError: false, message: '' });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, isChunkError: false, message: '' });
  };

  handleClearCacheAndRetry = () => {
    clearCompoundOsCorruptedCache();
    this.setState({ hasError: false, isChunkError: false, message: '' });
  };

  handleClose = () => {
    if (this.props.closeDisabled) return;
    this.setState({ hasError: false, isChunkError: false, message: '' });
    this.props.onClose?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (!this.props.open) {
      return null;
    }

    const offline =
      typeof navigator !== 'undefined' && navigator.onLine === false;
    const isOfflineChunk = this.state.isChunkError || offline;

    return (
      <ModalShell
        open
        onClose={this.handleClose}
        closeDisabled={Boolean(this.props.closeDisabled)}
        ariaLabel={`${this.props.modalName} 加载降级提示`}
        panelClassName="surface-elevated w-full max-w-md rounded-t-3xl p-6 text-center sm:rounded-[24px]"
      >
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-accent/15 text-amber-ink">
          {isOfflineChunk ? (
            <WifiOff className="h-5 w-5" />
          ) : (
            <AlertTriangle className="h-5 w-5 text-coral-ink" />
          )}
        </div>

        <h2 className="text-base font-bold text-ink">
          {isOfflineChunk
            ? `离线态暂未缓存「${this.props.modalName}」`
            : `「${this.props.modalName}」遇到临时异常`}
        </h2>

        <p className="mt-2 text-xs leading-relaxed text-ink-muted">
          {isOfflineChunk
            ? '当前网络已断开且该弹窗分包尚未写入本地缓存。你的主工作台与本地数据完全不受影响，恢复网络后点击重试即可打开。'
            : this.state.message}
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={this.handleRetry}
            className="btn-primary inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>重试加载</span>
          </button>

          {!isOfflineChunk && (
            <button
              type="button"
              onClick={this.handleClearCacheAndRetry}
              className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>清理本地缓存</span>
            </button>
          )}

          {!this.props.closeDisabled && this.props.onClose && (
            <button
              type="button"
              onClick={this.handleClose}
              className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium"
            >
              <X className="h-3.5 w-3.5" />
              <span>关闭</span>
            </button>
          )}
        </div>
      </ModalShell>
    );
  }
}
