'use client';

/**
 * Sign out from a click handler. Logging out is a state change, so it goes
 * over POST: a plain GET link could be triggered by any third-party page
 * (an <img src>, a redirect) to sign a member out without their say-so.
 * Keep the anchor's href for middle-click/open-in-new-tab discoverability;
 * this handler intercepts the ordinary click.
 */
export async function logoutAndRedirect(event?: { preventDefault: () => void }): Promise<void> {
  event?.preventDefault();
  try {
    await fetch('/api/auth/discord/logout', { method: 'POST', credentials: 'same-origin' });
  } finally {
    window.location.href = '/login';
  }
}

/** Sign out of every browser. Throws a message to show if the server couldn't do it. */
export async function logoutEverywhere(): Promise<void> {
  const response = await fetch('/api/auth/discord/logout-everywhere', { method: 'POST', credentials: 'same-origin' })
    .catch(() => null);
  // 401 means this browser is already signed out, so there is nothing left to end here.
  if (!response?.ok && response?.status !== 401) {
    throw new Error('Could not log you out everywhere. Try again.');
  }
  window.location.href = '/login';
}
