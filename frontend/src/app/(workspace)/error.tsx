'use client';
export default function Error({ reset }: { reset: () => void }) {
  return <section className="ws-card" role="alert"><h1>Your workspace could not be loaded</h1><p className="ws-muted">Please try again. If this continues, sign in again.</p><button className="ws-button" onClick={reset}>Try again</button></section>;
}
