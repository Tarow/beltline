import { Component, type ComponentChildren } from 'preact';

interface CrashScreenProps {
  children: ComponentChildren;
  /** Saves the plans as a file. */
  onRescue: () => void;
}

/** Takes over when drawing the app fails, so that nobody is left with a blank page and no way to their plans. */
export class CrashScreen extends Component<CrashScreenProps, { hasFailed: boolean }> {
  state = { hasFailed: false };

  static getDerivedStateFromError = () => ({ hasFailed: true });

  componentDidCatch(error: unknown) {
    console.error(error);
  }

  render({ children, onRescue }: CrashScreenProps) {
    if (!this.state.hasFailed) return children;
    return (
      <div class="crash" role="alert">
        <h1>Something went wrong</h1>
        <p>Your plans are still saved in this browser. Loading the page again usually helps.</p>
        <p>
          <button type="button" onClick={() => location.reload()}>
            Load again
          </button>{' '}
          <button type="button" onClick={onRescue}>
            Save a backup
          </button>
        </p>
      </div>
    );
  }
}
