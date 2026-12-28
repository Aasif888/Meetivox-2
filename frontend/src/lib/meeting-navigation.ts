type NavigationEvent = Event & { navigationType: string; destination: { url: string } };

/** Keep browser Back in the call until the user confirms the existing leave dialog. */
export function guardMeetingNavigation(requestLeave: () => void) {
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  const guardKey = '__meetivoxCall';
  const currentUrl = location.href;
  const currentState = { ...history.state };
  const navigate = (event: Event) => {
    const next = event as NavigationEvent;
    if (next.navigationType === 'traverse' && event.cancelable && next.destination.url !== location.href) {
      event.preventDefault();
      requestLeave();
    }
  };
  const pop = (event: PopStateEvent) => {
    // A same-page history entry catches Back before Next.js changes the route.
    event.stopImmediatePropagation();
    history.pushState({ ...currentState, [guardKey]: currentUrl }, '', currentUrl);
    requestLeave();
  };
  const unload = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = '';
  };
  if (navigation) navigation.addEventListener('navigate', navigate);
  else {
    // Reuse the marker after Strict Mode remounts or a return to this call.
    if (history.state?.[guardKey] !== currentUrl) history.pushState({ ...currentState, [guardKey]: currentUrl }, '', currentUrl);
    window.addEventListener('popstate', pop, { capture: true });
  }
  window.addEventListener('beforeunload', unload);
  return () => {
    navigation?.removeEventListener('navigate', navigate);
    window.removeEventListener('popstate', pop, { capture: true });
    window.removeEventListener('beforeunload', unload);
  };
}
