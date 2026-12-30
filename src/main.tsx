import '@fontsource-variable/onest';
import { render } from 'preact';
import { App } from './components/App';
import { CrashScreen } from './components/CrashScreen';
import { Planner } from './planner/Planner';
import './styles/index.css';

// The build without a server leaves all of this out.
const sync = __SYNC__ ? await (await import('./sync')).openSharing() : null;
const planner = new Planner(undefined, undefined, sync?.sharing);

render(
  <CrashScreen onRescue={() => planner.library.saveFile()}>
    <App planner={planner} />
  </CrashScreen>,
  document.getElementById('app')!,
);
sync?.report(planner);
