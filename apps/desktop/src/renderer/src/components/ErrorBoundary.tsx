import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** 渲染层兜底：组件树抛错时展示可恢复页面，而不是整窗白屏 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[renderer] 界面渲染异常", error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash-screen" role="alert">
        <div className="crash-card">
          <h1>界面出了点问题</h1>
          <p>重新加载界面通常就能恢复；如果反复出现，可以到设置里导出诊断包反馈。</p>
          <pre className="crash-detail">{String(this.state.error?.message || this.state.error).slice(0, 300)}</pre>
          <div className="crash-actions">
            <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
              重新加载界面
            </button>
            <button type="button" className="btn-quiet" onClick={() => this.setState({ error: null })}>
              返回应用
            </button>
          </div>
        </div>
      </div>
    );
  }
}
