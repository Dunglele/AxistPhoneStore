export function recoverPageLoad(error: unknown) {
  console.error('Could not load the requested page module.', error);
  return { default: PageLoadRecovery };
}

function PageLoadRecovery() {
  return (
    <main aria-labelledby="page-load-title" className="mx-auto max-w-lg p-6">
      <h1 id="page-load-title" className="text-2xl font-semibold">This page couldn’t load</h1>
      <p role="alert" className="my-4">A new version may be available. Check your connection and refresh to try again.</p>
      <button type="button" className="rounded-md border px-4 py-2" onClick={() => window.location.reload()}>
        Refresh page
      </button>
    </main>
  );
}
