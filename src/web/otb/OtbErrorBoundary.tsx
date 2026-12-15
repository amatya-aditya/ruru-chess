/** Local ErrorBoundary so any unexpected error in the OTB tab never affects the rest of Ruru. */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { L } from '../i18n.ts';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class OtbErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[OTB Tournaments]', error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="otb-error-boundary">
        <div className="otb-error-card">
          <AlertTriangle size={24} />
          <h3>{L('Σφάλμα προβολής τουρνουά OTB', 'OTB Tournaments view error')}</h3>
          <p>{this.state.error.message || L('Προέκυψε απρόσμενο σφάλμα.', 'An unexpected error occurred.')}</p>
          <button className="primary" onClick={() => this.setState({ error: null })}>
            <RotateCcw size={14} />
            {L('Επανάληψη', 'Retry')}
          </button>
        </div>
      </div>
    );
  }
}
