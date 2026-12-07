import { ReleaseList } from '../versioning/ReleaseList';
import { releases } from '../versioning/releases';
import { getAppVersion } from '../versioning/version';

export const handle = { title: 'Releases · Hedgile' };

/** Static: the list is compiled into the app, no API call. */
export default function Releases() {
  return <ReleaseList releases={releases} currentVersion={getAppVersion().version} />;
}
