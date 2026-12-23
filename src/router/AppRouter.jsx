import { useEffect } from 'react';
import Metadata from '../metadata/Metadata';
import SiteLayout from '../layout/SiteLayout';
import Home from '../pages/Home';
import Help from '../pages/Help';
import Privacy from '../pages/Privacy';
import Terms from '../pages/Terms';
import Rules from '../pages/Rules';
import Status from '../pages/Status';
import NotFound from '../pages/NotFound';
import Matrix from '../pages/Matrix';
import Calls from '../pages/Calls';
import CallTest from '../pages/CallTest';
import TeamSpeak from '../pages/TeamSpeak';
import WhyCKConflux from '../pages/WhyCKConflux';
import Security from '../pages/Security';
import Support from '../pages/Support';
import Membership from '../pages/Membership';
import Join from '../pages/Join';
import About from '../pages/About';
import Migrate from '../pages/Migrate';
import Foundry from '../pages/Foundry';
import MigrationLayout from '../layout/MigrationLayout';
import CampaignLayout from '../layout/CampaignLayout';
import RegisterEvent from '../pages/RegisterEvent';
import { useRouter } from './Router';

const routes = {'/': <Home />, '/about': <About />, '/join': <Join />, '/migrate': <Migrate />, '/register-event': <RegisterEvent />, '/why-ck-conflux': <WhyCKConflux />, '/matrix': <Matrix />, '/calls': <Calls />, '/call-test': <CallTest />, '/membership': <Membership />, '/teamspeak': <TeamSpeak />, '/foundry': <Foundry />, '/security': <Security />, '/help': <Help />, '/support': <Support />, '/status': <Status />, '/privacy': <Privacy />, '/terms': <Terms />, '/rules': <Rules />};

export default function AppRouter() {
  const { pathname, navigationKey } = useRouter();
  const page = routes[pathname] ?? <NotFound />;
  useEffect(() => {
    if (navigationKey === 0) return;
    const heading = document.querySelector('#main-content h1');
    if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus(); }
  }, [navigationKey]);
  const layout = pathname === '/migrate'
    ? <MigrationLayout>{page}</MigrationLayout>
    : pathname === '/register-event'
      ? <CampaignLayout label="Registration event">{page}</CampaignLayout>
      : <SiteLayout>{page}</SiteLayout>;
  return <><Metadata pathname={pathname} />{layout}</>;
}
