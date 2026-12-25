import { Icon } from '../ui/primitives';

/** True on the Taurus test site (its address contains "staging"), so it can't be mistaken for the live app. */
export const isTestSite = (host: string = typeof location === 'undefined' ? '' : location.hostname): boolean => /staging/i.test(host);

export function TestSiteBanner() {
  if (!isTestSite()) return null;
  return (
    <div className="mode-banner mode-banner--test" role="status">
      <Icon name="info" />
      <span>
        <strong>Taurus test site.</strong> New features are tried here first, against the test Notion workspace. The Taurus live
        site is unaffected.
      </span>
    </div>
  );
}
