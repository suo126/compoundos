'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';

interface TabErrorBoundaryProps {
  tabName: string;
  onResetToToday?: () => void;
  children: ReactNode;
}

interface TabErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class TabErrorBoundary extends Component<
  TabErrorBoundaryProps,
  TabErrorBoundaryState
> {
  state: TabErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): TabErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || '当前模块发生渲染异常',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[TabErrorBoundary:${this.props.tabName}]`, error, info.componentStack);
  }

  componentDidUpdate(prevProps: TabErrorBoundaryProps) {
    if (prevProps.tabName !== this.props.tabName && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <section
        role="alert"
        className="tactile-card mx-auto my-6 max-w-lg rounded-2xl border border-[#ff6b81]/30 p-6 text-center"
      >
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#ff6b81]/15 text-[#ff6b81]">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <h2 className="text-base font-bold text-[#f7f8fc]">
          当前专栏渲染中断
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-[#a1a7b8]">
          {this.state.message}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#ffb627] px-4 py-2 text-xs font-semibold text-[#14161f] hover:brightness-105"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重试当前栏目
          </button>
          {this.props.onResetToToday && (
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                this.props.onResetToToday?.();
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-medium text-[#e4e7f0] hover:bg-white/[0.08]"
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
