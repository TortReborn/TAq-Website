/** The login page, set to return here afterwards. Browser only. */
export function loginPathFromHere(): string {
  return `/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
}
