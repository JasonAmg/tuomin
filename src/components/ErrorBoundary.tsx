// src/components/ErrorBoundary.tsx
// 全局错误边界：React 渲染崩溃时显示错误信息，而不是白屏。
import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="p-6 text-sm text-red-700">
          <h2 className="font-bold text-lg mb-2">应用出错</h2>
          <pre className="bg-red-50 border border-red-200 rounded p-3 overflow-auto whitespace-pre-wrap">
            {this.state.error.stack ?? this.state.error.message}
          </pre>
          <p className="mt-3 text-gray-600">请刷新或重启应用。若持续出现，请把上方错误信息反馈给开发者。</p>
        </div>
      );
    }
    return this.props.children;
  }
}
