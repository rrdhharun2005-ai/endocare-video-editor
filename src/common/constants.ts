import { githubUrl } from './links.ts';

export { githubUrl } from './links.ts';

/*
  Endocare: upstream routed about a dozen links through losslesscut.app, which
  redirected them onward, so the destination of a link in the app was decided
  by a server outside this repository. Those are gone; the only external
  destination left is the licence text, which the GPL requires us to offer,
  and it points straight at our own repository.

  Anything added here must also be allowed in main/endocare/hardening.ts, or
  opening it is refused at runtime.
*/
export const licensesUrl = `${githubUrl}/blob/endocare-main/LICENSE`;
