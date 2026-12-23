export const SITE_URL = 'https://ckconflux.com';
const summary = 'Private community chat and secure messaging with Element on Matrix, plus voice and video calls through MatrixRTC—free, federated, decentralized communication with end-to-end encryption.';
const descriptions = {
  '/': summary,
  '/about': 'Learn who operates CK Conflux, how Element and Matrix differ from the community, and where to find support, notices, and availability information.',
  '/migrate': 'Legacy ColonelKrud users can create a new CK Conflux Matrix account with the migration registration code.',
  '/register-event': 'Request the current CK Conflux free community registration token after an anti-automation check.',
  '/join': 'Learn who can join CK Conflux, how to get a registration token, and how to create and secure your Matrix account.',
  '/why-ck-conflux': 'Learn why CK Conflux offers community communication without platform lock-in.',
  '/matrix': 'Understand Matrix, CK Conflux, Element, federation, rooms, Spaces, and your Matrix ID.',
  '/calls': 'Use Element Call for Matrix-integrated voice, video, and screen sharing powered by MatrixRTC.',
  '/call-test': 'Check your speakers, microphone and optional camera locally before joining an Element call. No account needed.',
  '/membership': 'Learn about free community communication, included media storage, voluntary support, and account administration at CK Conflux.',
  '/security': 'Learn about Matrix encryption, secure backup, recovery keys, device verification, and federation boundaries.',
  '/privacy': 'Understand the CK Conflux-wide privacy model and service-specific data practices.',
  '/status': 'Find CK Conflux service status information.',
  '/help': 'Find CK Conflux onboarding guidance, frequently asked questions, and support resources.',
  '/support': 'Find the right CK Conflux route for learning, accounts, recovery, moderation, privacy, outages, or membership.',
  '/teamspeak': 'Connect to the optional CK Conflux TeamSpeak 6 Beta service and understand its limitations.',
  '/foundry': 'Choose a CK Conflux Foundry Virtual Tabletop server, view its weekly schedule and live status, and join your game.',
  '/terms': 'Read the CK Conflux terms of use.',
  '/rules': 'Read the CK Conflux community server rules.',
};
const labels = {'/':'Home','/about':'About CK Conflux','/join':'Join CK Conflux','/migrate':'ColonelKrud Migration','/register-event':'Autumn 2026 Community Registration','/why-ck-conflux':'Why CK Conflux','/matrix':'Matrix and Element','/calls':'Element Call','/call-test':'Test my call','/membership':'Membership','/security':'Security','/privacy':'Privacy Policy','/status':'Status','/help':'Help','/support':'Support','/teamspeak':'TeamSpeak 6 Beta','/foundry':'Foundry VTT','/terms':'Terms of Use','/rules':'Server Rules'};

export const ROUTE_PATHS = Object.freeze(Object.keys(labels));

export function getPageMetadata(pathname) {
  const known = Object.hasOwn(labels, pathname);
  const title = known && pathname === '/' ? 'CK Conflux' : `${known ? labels[pathname] : 'Page Not Found'} | CK Conflux`;
  return {
    title,
    description: known ? descriptions[pathname] : 'The requested CK Conflux page could not be found.',
    url: `${SITE_URL}${pathname}`,
    known,
    robots: pathname === '/migrate' || pathname === '/register-event' || !known ? 'noindex, nofollow' : null,
  };
}
